/**
 * PKCS#10 证书签名请求（CSR）生成与解析。
 * 生成用 WebCrypto 生成密钥并对 CertificationRequestInfo 签名；
 * 解析复用 cert.ts 的 ASN.1 解码器，并在本地验证自签名。
 */

import {
  decodeOid,
  parseDer,
  parseGeneralNames,
  parseName,
  parsePublicKey,
  valueOf,
  type CertName
} from './cert';
import {
  asciiBytes,
  base64ToBytes,
  bytesToPem,
  derBitString,
  derContext,
  derIa5String,
  derInteger,
  derNull,
  derOctetString,
  derOid,
  derPrintableString,
  derSequence,
  derSet,
  derTag,
  derUtf8String,
  hexToBytes,
  parsePemBlocks
} from './der';

export type CsrKeyKind =
  | 'rsa-2048'
  | 'rsa-3072'
  | 'rsa-4096'
  | 'ecdsa-p256'
  | 'ecdsa-p384'
  | 'ecdsa-p521';

export const CSR_KEY_KINDS: { kind: CsrKeyKind; label: string; note: string }[] = [
  { kind: 'rsa-2048', label: 'RSA 2048', note: '兼容性最好，大多数 CA 都接受' },
  { kind: 'rsa-3072', label: 'RSA 3072', note: '更安全，生成稍慢' },
  { kind: 'rsa-4096', label: 'RSA 4096', note: '最安全，生成可能需要几秒' },
  { kind: 'ecdsa-p256', label: 'ECDSA P-256', note: '密钥短、速度快，现代 CA 普遍支持' },
  { kind: 'ecdsa-p384', label: 'ECDSA P-384', note: '安全性更高' },
  { kind: 'ecdsa-p521', label: 'ECDSA P-521', note: '曲线最长，兼容性稍差' }
];

export type CsrSubjectInput = {
  commonName: string;
  organization: string;
  organizationalUnit: string;
  country: string;
  state: string;
  locality: string;
  email: string;
};

export type CsrGenerateInput = {
  keyKind: CsrKeyKind;
  subject: CsrSubjectInput;
  dnsNames: string[];
  ipAddresses: string[];
};

export type GeneratedCsr = {
  csrPem: string;
  privateKeyPem: string;
  publicKeyPem: string;
  keyLabel: string;
};

export type CsrInfo = {
  pem: string;
  derLength: number;
  version: string;
  subject: CertName;
  publicKeyAlgorithm: string;
  publicKeyDetail: string;
  signatureAlgorithm: string;
  dnsNames: string[];
  ipAddresses: string[];
  otherSans: string[];
  selfSignature: 'valid' | 'invalid' | 'unknown';
  sha256: string;
};

function subtle(): SubtleCrypto {
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    throw new Error('当前环境不支持 WebCrypto（需要 HTTPS 或 localhost）。');
  }
  return crypto.subtle;
}

/* ---------- 生成 ---------- */

function encodeName(subject: CsrSubjectInput): Uint8Array {
  const rdns: Uint8Array[] = [];
  function add(oid: string, raw: string, type: 'utf8' | 'printable' | 'ia5'): void {
    const value = raw.trim();
    if (value === '') return;
    const encoded =
      type === 'printable' ? derPrintableString(value) : type === 'ia5' ? derIa5String(value) : derUtf8String(value);
    rdns.push(derSet(derSequence(derOid(oid), encoded)));
  }

  const country = subject.country.trim().toUpperCase();
  if (country !== '' && !/^[A-Z]{2}$/.test(country)) {
    throw new Error('国家代码 C 应为两位字母，例如 CN、US。');
  }
  const email = subject.email.trim();
  if (email !== '' && !/^[^\s@]+@[^\s@]+$/.test(email)) {
    throw new Error('邮箱格式不正确。');
  }

  add('2.5.4.6', country, 'printable');
  add('2.5.4.8', subject.state, 'utf8');
  add('2.5.4.7', subject.locality, 'utf8');
  add('2.5.4.10', subject.organization, 'utf8');
  add('2.5.4.11', subject.organizationalUnit, 'utf8');
  add('2.5.4.3', subject.commonName, 'utf8');
  add('1.2.840.113549.1.9.1', email, 'ia5');

  if (rdns.length === 0) {
    throw new Error('请至少填写一个主题字段（推荐填写常用名称 CN）。');
  }
  return derSequence(...rdns);
}

export function ipToBytes(ip: string): Uint8Array {
  const text = ip.trim();
  if (text === '') throw new Error('IP 地址不能为空。');
  if (text.includes(':')) {
    const parseGroups = (part: string): number[] => {
      if (part === '') return [];
      return part.split(':').map((group) => {
        if (!/^[0-9a-fA-F]{1,4}$/.test(group)) throw new Error(`IPv6 地址写法不对：${ip}`);
        return parseInt(group, 16);
      });
    };
    const doubleIndex = text.indexOf('::');
    let groups: number[];
    if (doubleIndex >= 0) {
      const left = parseGroups(text.slice(0, doubleIndex));
      const right = parseGroups(text.slice(doubleIndex + 2));
      const fill = 8 - left.length - right.length;
      if (fill < 0) throw new Error(`IPv6 地址写法不对：${ip}`);
      groups = [...left, ...new Array<number>(fill).fill(0), ...right];
    } else {
      groups = parseGroups(text);
    }
    if (groups.length !== 8) throw new Error(`IPv6 地址写法不对：${ip}`);
    const out = new Uint8Array(16);
    groups.forEach((group, index) => {
      out[index * 2] = (group >> 8) & 0xff;
      out[index * 2 + 1] = group & 0xff;
    });
    return out;
  }

  const parts = text.split('.');
  if (parts.length !== 4) throw new Error(`IPv4 地址写法不对：${ip}`);
  const out = new Uint8Array(4);
  parts.forEach((part, index) => {
    if (!/^\d{1,3}$/.test(part)) throw new Error(`IPv4 地址写法不对：${ip}`);
    const value = Number(part);
    if (value < 0 || value > 255) throw new Error(`IPv4 地址写法不对：${ip}`);
    out[index] = value;
  });
  return out;
}

function encodeAttributes(dnsNames: string[], ipAddresses: string[]): Uint8Array {
  const names: Uint8Array[] = [];
  for (const raw of dnsNames) {
    const value = raw.trim();
    if (value === '') continue;
    for (const ch of value) {
      if (ch.charCodeAt(0) > 0x7f) throw new Error(`域名只能包含 ASCII 字符：${value}`);
    }
    if (!/^(\*\.)?[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*$/.test(value)) {
      throw new Error(`域名写法不对：${value}`);
    }
    names.push(derContext(2, false, asciiBytes(value)));
  }
  for (const raw of ipAddresses) {
    const value = raw.trim();
    if (value === '') continue;
    names.push(derContext(7, false, ipToBytes(value)));
  }
  if (names.length === 0) return derContext(0, true, new Uint8Array(0));

  const generalNames = derSequence(...names);
  const extension = derSequence(derOid('2.5.29.17'), derOctetString(generalNames));
  const attribute = derSequence(derOid('1.2.840.113549.1.9.14'), derSet(derSequence(extension)));
  return derContext(0, true, attribute);
}

function derIntegerFromBytes(source: Uint8Array): Uint8Array {
  let start = 0;
  while (start < source.length - 1 && source[start] === 0) start += 1;
  const body = Array.from(source.subarray(start));
  if (body.length === 0) return derInteger(0);
  if ((body[0] & 0x80) !== 0) body.unshift(0);
  return derTag(0x02, Uint8Array.from(body));
}

/** WebCrypto 的 ECDSA 签名是 r || s 的定长拼接，CSR 里需要转成 DER 的 SEQUENCE { r, s } */
function ecdsaRawToDer(raw: Uint8Array): Uint8Array {
  const half = Math.floor(raw.length / 2);
  return derSequence(
    derIntegerFromBytes(raw.subarray(0, half)),
    derIntegerFromBytes(raw.subarray(half))
  );
}

function derSignatureToRaw(signature: Uint8Array, size: number): Uint8Array {
  const node = parseDer(signature);
  if (node.children.length !== 2) throw new Error('签名格式不对。');
  const out = new Uint8Array(size * 2);
  const values = node.children.map((child) => valueOf(signature, child));
  for (let i = 0; i < 2; i += 1) {
    let bytes = values[i];
    let start = 0;
    while (start < bytes.length - 1 && bytes[start] === 0) start += 1;
    bytes = bytes.subarray(start);
    if (bytes.length > size) throw new Error('签名长度超出曲线大小。');
    out.set(bytes, i * size + (size - bytes.length));
  }
  return out;
}

type KeyPlan = {
  pair: CryptoKeyPair;
  keyType: 'rsa' | 'ecdsa';
  hash: string;
  signatureAlgorithm: Uint8Array;
  label: string;
  privateDer: Uint8Array;
  publicDer: Uint8Array;
};

async function createKeyPlan(kind: CsrKeyKind): Promise<KeyPlan> {
  const api = subtle();
  let pair: CryptoKeyPair;
  let keyType: 'rsa' | 'ecdsa';
  let hash: string;
  let signatureAlgorithm: Uint8Array;
  let label: string;

  if (kind.startsWith('rsa-')) {
    const bits = Number(kind.slice(4));
    pair = (await api.generateKey(
      {
        name: 'RSASSA-PKCS1-v1_5',
        modulusLength: bits,
        publicExponent: new Uint8Array([1, 0, 1]),
        hash: 'SHA-256'
      },
      true,
      ['sign', 'verify']
    )) as CryptoKeyPair;
    keyType = 'rsa';
    hash = 'SHA-256';
    signatureAlgorithm = derSequence(derOid('1.2.840.113549.1.1.11'), derNull());
    label = `RSA ${bits} · SHA-256`;
  } else {
    const specs: Record<'ecdsa-p256' | 'ecdsa-p384' | 'ecdsa-p521', { curve: string; hash: string; oid: string }> = {
      'ecdsa-p256': { curve: 'P-256', hash: 'SHA-256', oid: '1.2.840.10045.4.3.2' },
      'ecdsa-p384': { curve: 'P-384', hash: 'SHA-384', oid: '1.2.840.10045.4.3.3' },
      'ecdsa-p521': { curve: 'P-521', hash: 'SHA-512', oid: '1.2.840.10045.4.3.4' }
    };
    const spec = specs[kind as 'ecdsa-p256' | 'ecdsa-p384' | 'ecdsa-p521'];
    if (!spec) throw new Error('不支持的密钥类型。');
    pair = (await api.generateKey(
      { name: 'ECDSA', namedCurve: spec.curve },
      true,
      ['sign', 'verify']
    )) as CryptoKeyPair;
    keyType = 'ecdsa';
    hash = spec.hash;
    signatureAlgorithm = derSequence(derOid(spec.oid));
    label = `ECDSA ${spec.curve} · ${spec.hash}`;
  }

  const [privateDer, publicDer] = await Promise.all([
    api.exportKey('pkcs8', pair.privateKey),
    api.exportKey('spki', pair.publicKey)
  ]);
  return {
    pair,
    keyType,
    hash,
    signatureAlgorithm,
    label,
    privateDer: new Uint8Array(privateDer),
    publicDer: new Uint8Array(publicDer)
  };
}

/** 生成密钥对并签发 PKCS#10 CSR（PEM） */
export async function generateCsr(input: CsrGenerateInput): Promise<GeneratedCsr> {
  const subjectDer = encodeName(input.subject);
  const attributesDer = encodeAttributes(input.dnsNames, input.ipAddresses);
  const plan = await createKeyPlan(input.keyKind);

  const infoDer = derSequence(derInteger(0), subjectDer, plan.publicDer, attributesDer);
  const infoBytes = new Uint8Array(infoDer);
  let signature: Uint8Array;
  if (plan.keyType === 'rsa') {
    signature = new Uint8Array(
      await subtle().sign('RSASSA-PKCS1-v1_5', plan.pair.privateKey, infoBytes)
    );
  } else {
    const raw = new Uint8Array(
      await subtle().sign({ name: 'ECDSA', hash: plan.hash }, plan.pair.privateKey, infoBytes)
    );
    signature = ecdsaRawToDer(raw);
  }

  const csrDer = derSequence(infoDer, plan.signatureAlgorithm, derBitString(signature, 0));
  return {
    csrPem: bytesToPem('CERTIFICATE REQUEST', csrDer),
    privateKeyPem: bytesToPem('PRIVATE KEY', plan.privateDer),
    publicKeyPem: bytesToPem('PUBLIC KEY', plan.publicDer),
    keyLabel: plan.label
  };
}

/* ---------- 解析 ---------- */

const SIGNATURE_ALGORITHMS: Record<string, string> = {
  '1.2.840.113549.1.1.5': 'SHA-1 with RSA',
  '1.2.840.113549.1.1.11': 'SHA-256 with RSA',
  '1.2.840.113549.1.1.12': 'SHA-384 with RSA',
  '1.2.840.113549.1.1.13': 'SHA-512 with RSA',
  '1.2.840.10045.4.3.2': 'ECDSA with SHA-256',
  '1.2.840.10045.4.3.3': 'ECDSA with SHA-384',
  '1.2.840.10045.4.3.4': 'ECDSA with SHA-512',
  '1.3.101.112': 'Ed25519'
};

const RSA_HASHES: Record<string, string> = {
  '1.2.840.113549.1.1.5': 'SHA-1',
  '1.2.840.113549.1.1.11': 'SHA-256',
  '1.2.840.113549.1.1.12': 'SHA-384',
  '1.2.840.113549.1.1.13': 'SHA-512'
};

const ECDSA_SPECS: Record<string, { hash: string; curve: string; size: number }> = {
  '1.2.840.10045.4.3.2': { hash: 'SHA-256', curve: 'P-256', size: 32 },
  '1.2.840.10045.4.3.3': { hash: 'SHA-384', curve: 'P-384', size: 48 },
  '1.2.840.10045.4.3.4': { hash: 'SHA-512', curve: 'P-521', size: 66 }
};

function bytesToNumber(bytes: Uint8Array): number {
  let value = 0;
  for (const byte of bytes) value = value * 256 + byte;
  return value;
}

function parseCsrSans(
  der: Uint8Array,
  attributes: ReturnType<typeof parseDer> | undefined
): { dnsNames: string[]; ipAddresses: string[]; otherSans: string[] } {
  const dnsNames: string[] = [];
  const ipAddresses: string[] = [];
  const otherSans: string[] = [];
  if (!attributes) return { dnsNames, ipAddresses, otherSans };
  for (const attribute of attributes.children) {
    const typeNode = attribute.children[0];
    const valuesNode = attribute.children[1];
    if (!typeNode || !valuesNode) continue;
    if (decodeOid(valueOf(der, typeNode)) !== '1.2.840.113549.1.9.14') continue;
    const extensionsNode = valuesNode.children[0];
    if (!extensionsNode) continue;
    for (const extension of extensionsNode.children) {
      const oidNode = extension.children[0];
      const valueNode = extension.children[extension.children.length - 1];
      if (!oidNode || !valueNode || valueNode === oidNode) continue;
      if (decodeOid(valueOf(der, oidNode)) !== '2.5.29.17') continue;
      const entries = parseGeneralNames(new Uint8Array(valueOf(der, valueNode)));
      for (const entry of entries) {
        if (entry.type === 'DNS') dnsNames.push(entry.value);
        else if (entry.type === 'IP') ipAddresses.push(entry.value);
        else otherSans.push(`${entry.type}:${entry.value}`);
      }
    }
  }
  return { dnsNames, ipAddresses, otherSans };
}

async function verifyCsrSignature(
  algorithmOid: string,
  spkiDer: Uint8Array,
  infoDer: Uint8Array,
  signature: Uint8Array
): Promise<'valid' | 'invalid' | 'unknown'> {
  try {
    const api = subtle();
    const spki = new Uint8Array(spkiDer);
    const info = new Uint8Array(infoDer);
    const sig = new Uint8Array(signature);
    const rsaHash = RSA_HASHES[algorithmOid];
    if (rsaHash) {
      const key = await api.importKey(
        'spki',
        spki,
        { name: 'RSASSA-PKCS1-v1_5', hash: rsaHash },
        false,
        ['verify']
      );
      const ok = await api.verify('RSASSA-PKCS1-v1_5', key, sig, info);
      return ok ? 'valid' : 'invalid';
    }
    const ecdsa = ECDSA_SPECS[algorithmOid];
    if (ecdsa) {
      const key = await api.importKey(
        'spki',
        spki,
        { name: 'ECDSA', namedCurve: ecdsa.curve },
        false,
        ['verify']
      );
      const raw = new Uint8Array(derSignatureToRaw(sig, ecdsa.size));
      const ok = await api.verify({ name: 'ECDSA', hash: ecdsa.hash }, key, raw, info);
      return ok ? 'valid' : 'invalid';
    }
    return 'unknown';
  } catch {
    return 'unknown';
  }
}

async function digestHex(bytes: Uint8Array, algorithm: 'SHA-256'): Promise<string> {
  const digest = new Uint8Array(await subtle().digest(algorithm, new Uint8Array(bytes)));
  let out = '';
  for (const byte of digest) out += byte.toString(16).padStart(2, '0');
  return out;
}

/** 解析 DER 编码的 PKCS#10 CSR */
export async function parseCsrDer(der: Uint8Array): Promise<CsrInfo> {
  if (der.length === 0) throw new Error('数据为空。');
  const root = parseDer(der);
  if (root.tag !== 0x10) throw new Error('这不是 PKCS#10 请求（顶层不是 SEQUENCE）。');
  const [infoNode, algorithmNode, signatureNode] = root.children;
  if (!infoNode || !algorithmNode || !signatureNode) throw new Error('CSR 结构不完整。');
  if (infoNode.tag !== 0x10) throw new Error('CSR 的请求信息不是 SEQUENCE。');

  const [versionNode, subjectNode, spkiNode, attributesNode] = infoNode.children;
  if (!versionNode || !subjectNode || !spkiNode) throw new Error('CSR 缺少版本、主题或公钥字段。');

  const versionValue = bytesToNumber(valueOf(der, versionNode));
  const subject = parseName(der, subjectNode);
  const publicKey = parsePublicKey(der, spkiNode);

  const algorithmOidNode = algorithmNode.children[0];
  if (!algorithmOidNode) throw new Error('CSR 缺少签名算法。');
  const algorithmOid = decodeOid(valueOf(der, algorithmOidNode));
  const signatureAlgorithm = SIGNATURE_ALGORITHMS[algorithmOid] ?? algorithmOid;

  const sans = parseCsrSans(der, attributesNode);

  const signatureBits = valueOf(der, signatureNode);
  const signature = signatureBits.length > 0 ? signatureBits.subarray(1) : signatureBits;
  const infoDer = new Uint8Array(der.subarray(infoNode.start, infoNode.valueEnd));
  const spkiDer = new Uint8Array(der.subarray(spkiNode.start, spkiNode.valueEnd));
  const selfSignature = await verifyCsrSignature(algorithmOid, spkiDer, infoDer, signature);

  return {
    pem: bytesToPem('CERTIFICATE REQUEST', der),
    derLength: der.length,
    version: versionValue === 0 ? 'v1 (0)' : String(versionValue),
    subject,
    publicKeyAlgorithm: publicKey.algorithm,
    publicKeyDetail: publicKey.detail,
    signatureAlgorithm,
    dnsNames: sans.dnsNames,
    ipAddresses: sans.ipAddresses,
    otherSans: sans.otherSans,
    selfSignature,
    sha256: await digestHex(der, 'SHA-256')
  };
}

/** 解析粘贴的文本：PEM 的第一张 CSR，或 Base64 / 十六进制编码的 DER */
export async function parseCsrFromText(text: string): Promise<CsrInfo> {
  const blocks = parsePemBlocks(text).filter((block) =>
    block.label.toUpperCase().endsWith('CERTIFICATE REQUEST')
  );
  if (blocks.length > 0) return parseCsrDer(blocks[0].der);
  const body = text.trim();
  if (body !== '') {
    try {
      return await parseCsrDer(base64ToBytes(body));
    } catch {
      // 继续尝试十六进制
    }
    try {
      return await parseCsrDer(hexToBytes(body));
    } catch {
      // 都不行时给出下面的统一提示
    }
  }
  throw new Error(
    '没有找到可解析的 CSR：请粘贴以 -----BEGIN CERTIFICATE REQUEST----- 开头的 PEM，或 Base64 / 十六进制编码的 DER。'
  );
}

/** 解析上传文件：PEM 文本或二进制 DER */
export async function parseCsrFile(bytes: Uint8Array): Promise<CsrInfo> {
  if (bytes.length === 0) throw new Error('文件是空的。');
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, Math.min(bytes.length, 4096)));
  if (head.includes('-----BEGIN')) {
    return parseCsrFromText(new TextDecoder('utf-8').decode(bytes));
  }
  return parseCsrDer(bytes);
}
