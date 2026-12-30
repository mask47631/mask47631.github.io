/**
 * X.509 证书解析：自带的最小 ASN.1 DER 解析器 + 常见 OID 名称表，不依赖第三方库。
 * 全部在浏览器本地完成，不上传。
 */

export type Asn1Node = {
  /** 标签类别：0 通用、1 应用、2 上下文、3 私有 */
  cls: number;
  /** 标签号 */
  tag: number;
  constructed: boolean;
  /** 标签字节在数据里的偏移 */
  start: number;
  valueStart: number;
  /** 内容结束位置（不含） */
  valueEnd: number;
  children: Asn1Node[];
};

export type CertNameEntry = { oid: string; name: string; value: string };
export type CertName = { text: string; entries: CertNameEntry[] };
export type SanEntry = { type: 'DNS' | 'IP' | 'URI' | 'EMAIL' | 'OTHER'; value: string };
export type CertExtension = { oid: string; name: string; critical: boolean };
export type BasicConstraints = { isCa: boolean; pathLength: number | null };

export type CertInfo = {
  /** 由 DER 还原出的 PEM，方便复制或下载 */
  pem: string;
  derLength: number;
  version: string;
  serial: string;
  signatureAlgorithm: string;
  signatureAlgorithmOid: string;
  issuer: CertName;
  subject: CertName;
  notBefore: number;
  notAfter: number;
  publicKeyAlgorithm: string;
  /** 长度或曲线说明，例如「2048 位」「P-256（256 位）」 */
  publicKeyDetail: string;
  publicKeyBits: number | null;
  curve: string;
  subjectAltNames: SanEntry[];
  basicConstraints: BasicConstraints | null;
  /** 密钥用法，扩展不存在时为 null */
  keyUsage: string[] | null;
  /** 扩展密钥用法，扩展不存在时为 null */
  extKeyUsage: string[] | null;
  isSelfSigned: boolean;
  /** 自签名验证结果；不是自签名时为 null */
  selfSignature: 'valid' | 'invalid' | 'unknown' | null;
  sha1: string;
  sha256: string;
  extensions: CertExtension[];
};

export type CertResult = {
  pem: string;
  cert: CertInfo | null;
  /** 解析失败时的中文提示 */
  error: string;
};

export type Validity = {
  state: 'expired' | 'pending' | 'valid';
  days: number;
  text: string;
};

const TAG = {
  boolean: 0x01,
  integer: 0x02,
  bitString: 0x03,
  octetString: 0x04,
  oid: 0x06,
  utf8String: 0x0c,
  numericString: 0x12,
  printableString: 0x13,
  t61String: 0x14,
  ia5String: 0x16,
  utcTime: 0x17,
  generalizedTime: 0x18,
  universalString: 0x1c,
  bmpString: 0x1e,
  sequence: 0x10,
  set: 0x11
} as const;

const NAME_OIDS: Record<string, string> = {
  '2.5.4.3': 'CN',
  '2.5.4.4': 'SN',
  '2.5.4.5': 'serialNumber',
  '2.5.4.6': 'C',
  '2.5.4.7': 'L',
  '2.5.4.8': 'ST',
  '2.5.4.9': 'street',
  '2.5.4.10': 'O',
  '2.5.4.11': 'OU',
  '2.5.4.12': 'title',
  '2.5.4.15': 'businessCategory',
  '2.5.4.17': 'postalCode',
  '2.5.4.42': 'GN',
  '2.5.4.43': 'initials',
  '2.5.4.44': 'generationQualifier',
  '2.5.4.46': 'dnQualifier',
  '2.5.4.65': 'pseudonym',
  '0.9.2342.19200300.100.1.1': 'UID',
  '0.9.2342.19200300.100.1.25': 'DC',
  '1.2.840.113549.1.9.1': 'emailAddress',
  '1.3.6.1.4.1.311.60.2.1.1': 'jurisdictionL',
  '1.3.6.1.4.1.311.60.2.1.2': 'jurisdictionST',
  '1.3.6.1.4.1.311.60.2.1.3': 'jurisdictionC'
};

const EXTENSION_NAMES: Record<string, string> = {
  '2.5.29.9': '主题目录属性',
  '2.5.29.14': '主题密钥标识',
  '2.5.29.15': '密钥用法',
  '2.5.29.16': '私钥使用期限',
  '2.5.29.17': '主体备用名称',
  '2.5.29.18': '颁发者备用名称',
  '2.5.29.19': '基本约束',
  '2.5.29.30': '名称约束',
  '2.5.29.31': '吊销列表分发点',
  '2.5.29.32': '证书策略',
  '2.5.29.33': '策略映射',
  '2.5.29.35': '授权密钥标识',
  '2.5.29.36': '策略约束',
  '2.5.29.37': '扩展密钥用法',
  '2.5.29.54': '禁止任意策略',
  '1.3.6.1.5.5.7.1.1': '授权信息访问',
  '1.3.6.1.5.5.7.1.3': '合格声明',
  '1.3.6.1.5.5.7.1.24': 'TLS 特性',
  '1.3.6.1.4.1.11129.2.4.2': '签名证书时间戳',
  '1.2.840.113533.7.65.0': 'Entrust 版本'
};

const EKU_NAMES: Record<string, string> = {
  '2.5.29.37.0': '任意扩展密钥用法',
  '1.3.6.1.5.5.7.3.1': '服务器认证',
  '1.3.6.1.5.5.7.3.2': '客户端认证',
  '1.3.6.1.5.5.7.3.3': '代码签名',
  '1.3.6.1.5.5.7.3.4': '邮件保护',
  '1.3.6.1.5.5.7.3.5': 'IPSec 端系统',
  '1.3.6.1.5.5.7.3.6': 'IPSec 隧道',
  '1.3.6.1.5.5.7.3.7': 'IPSec 用户',
  '1.3.6.1.5.5.7.3.8': '时间戳',
  '1.3.6.1.5.5.7.3.9': 'OCSP 签名',
  '1.3.6.1.5.5.7.3.10': 'EAP',
  '1.3.6.1.5.5.7.3.17': 'IPSec IKE',
  '1.3.6.1.4.1.311.10.3.4': '加密文件系统',
  '1.3.6.1.4.1.311.20.2.2': '智能卡登录'
};

const KEY_USAGE_BITS = [
  '数字签名',
  '不可否认',
  '密钥加密',
  '数据加密',
  '密钥协商',
  '证书签发',
  '吊销列表签发',
  '仅加密',
  '仅解密'
];

const SIGNATURE_ALGORITHMS: Record<string, string> = {
  '1.2.840.113549.1.1.2': 'md2WithRSA',
  '1.2.840.113549.1.1.4': 'md5WithRSA',
  '1.2.840.113549.1.1.5': 'sha1WithRSA',
  '1.2.840.113549.1.1.10': 'RSASSA-PSS',
  '1.2.840.113549.1.1.11': 'sha256WithRSA',
  '1.2.840.113549.1.1.12': 'sha384WithRSA',
  '1.2.840.113549.1.1.13': 'sha512WithRSA',
  '1.2.840.10040.4.3': 'dsa-with-sha1',
  '2.16.840.1.101.3.4.3.2': 'dsa-with-sha256',
  '1.2.840.10045.4.1': 'ecdsa-with-SHA1',
  '1.2.840.10045.4.3.2': 'ecdsa-with-SHA256',
  '1.2.840.10045.4.3.3': 'ecdsa-with-SHA384',
  '1.2.840.10045.4.3.4': 'ecdsa-with-SHA512',
  '1.3.101.112': 'Ed25519',
  '1.3.101.113': 'Ed448'
};

const PUBLIC_KEY_ALGORITHMS: Record<string, string> = {
  '1.2.840.113549.1.1.1': 'RSA',
  '1.2.840.113549.1.1.7': 'RSA-OAEP',
  '1.2.840.113549.1.1.10': 'RSA-PSS',
  '1.2.840.10045.2.1': 'EC',
  '1.3.101.112': 'Ed25519',
  '1.3.101.113': 'Ed448',
  '1.3.101.110': 'X25519',
  '1.3.101.111': 'X448',
  '1.2.840.10040.4.1': 'DSA',
  '1.2.840.10046.2.1': 'DH'
};

const CURVES: Record<string, { name: string; bits: number }> = {
  '1.2.840.10045.3.1.1': { name: 'P-192', bits: 192 },
  '1.2.840.10045.3.1.7': { name: 'P-256', bits: 256 },
  '1.3.132.0.33': { name: 'P-224', bits: 224 },
  '1.3.132.0.34': { name: 'P-384', bits: 384 },
  '1.3.132.0.35': { name: 'P-521', bits: 521 },
  '1.3.132.0.10': { name: 'secp256k1', bits: 256 },
  '1.3.36.3.3.2.8.1.1.7': { name: 'brainpoolP256r1', bits: 256 },
  '1.3.36.3.3.2.8.1.1.11': { name: 'brainpoolP384r1', bits: 384 },
  '1.3.36.3.3.2.8.1.1.13': { name: 'brainpoolP512r1', bits: 512 }
};

/** 可以交给 WebCrypto 验证的签名算法 */
const VERIFY_PLANS: Record<string, { name: string; hash: string | null }> = {
  '1.2.840.113549.1.1.5': { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-1' },
  '1.2.840.113549.1.1.11': { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
  '1.2.840.113549.1.1.12': { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-384' },
  '1.2.840.113549.1.1.13': { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-512' },
  '1.2.840.10045.4.1': { name: 'ECDSA', hash: 'SHA-1' },
  '1.2.840.10045.4.3.2': { name: 'ECDSA', hash: 'SHA-256' },
  '1.2.840.10045.4.3.3': { name: 'ECDSA', hash: 'SHA-384' },
  '1.2.840.10045.4.3.4': { name: 'ECDSA', hash: 'SHA-512' },
  '1.3.101.112': { name: 'Ed25519', hash: null }
};

export function valueOf(bytes: Uint8Array, node: Asn1Node): Uint8Array {
  return bytes.subarray(node.valueStart, node.valueEnd);
}

function readNode(bytes: Uint8Array, start: number, limit: number): Asn1Node {
  if (start + 2 > limit) throw new Error('ASN.1 数据不完整。');
  const first = bytes[start];
  const constructed = (first & 0x20) !== 0;
  const cls = (first & 0xc0) >> 6;
  let tag = first & 0x1f;
  let pos = start + 1;
  if (tag === 0x1f) {
    tag = 0;
    let byte = 0;
    do {
      if (pos >= limit) throw new Error('ASN.1 标签不完整。');
      byte = bytes[pos];
      pos += 1;
      tag = tag * 128 + (byte & 0x7f);
      if (tag > 0xffffff) throw new Error('ASN.1 标签号超出支持范围。');
    } while ((byte & 0x80) !== 0);
  }

  if (pos >= limit) throw new Error('ASN.1 长度字段不完整。');
  let length = bytes[pos];
  pos += 1;
  if ((length & 0x80) !== 0) {
    const count = length & 0x7f;
    if (count === 0) throw new Error('不支持不定长编码，证书必须是 DER。');
    if (count > 4) throw new Error('ASN.1 长度超出支持范围。');
    if (pos + count > limit) throw new Error('ASN.1 长度字段不完整。');
    length = 0;
    for (let i = 0; i < count; i += 1) {
      length = length * 256 + bytes[pos + i];
    }
    pos += count;
  }

  const valueEnd = pos + length;
  if (valueEnd > limit) throw new Error('ASN.1 内容超出数据范围。');

  const children: Asn1Node[] = [];
  if (constructed) {
    let childStart = pos;
    while (childStart < valueEnd) {
      const child = readNode(bytes, childStart, valueEnd);
      children.push(child);
      childStart = child.valueEnd;
    }
  }

  return { cls, tag, constructed, start, valueStart: pos, valueEnd, children };
}

/** 解析一段完整的 DER，要求恰好是一个 TLV */
export function parseDer(bytes: Uint8Array): Asn1Node {
  if (bytes.length === 0) throw new Error('数据为空。');
  const node = readNode(bytes, 0, bytes.length);
  if (node.valueEnd !== bytes.length) throw new Error('数据末尾有多余内容，不是合法的 DER。');
  return node;
}

export function decodeOid(bytes: Uint8Array): string {
  if (bytes.length === 0) return '';
  const first = bytes[0];
  const parts: number[] =
    first < 40 ? [0, first] : first < 80 ? [1, first - 40] : [2, first - 80];
  let value = 0;
  for (let i = 1; i < bytes.length; i += 1) {
    const byte = bytes[i];
    value = value * 128 + (byte & 0x7f);
    if ((byte & 0x80) === 0) {
      parts.push(value);
      value = 0;
    }
  }
  return parts.join('.');
}

function toHex(bytes: Uint8Array): string {
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += 1) {
    parts.push(bytes[i].toString(16).padStart(2, '0').toUpperCase());
  }
  return parts.join(':');
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(text: string): Uint8Array {
  const binary = atob(text.replace(/\s+/g, ''));
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

/** DER 证书转 PEM */
export function derToPem(der: Uint8Array): string {
  const base64 = bytesToBase64(der);
  const lines: string[] = [];
  for (let i = 0; i < base64.length; i += 64) {
    lines.push(base64.slice(i, i + 64));
  }
  return `-----BEGIN CERTIFICATE-----\n${lines.join('\n')}\n-----END CERTIFICATE-----\n`;
}

function integerToNumber(bytes: Uint8Array): number {
  let value = 0;
  for (let i = 0; i < bytes.length; i += 1) {
    value = value * 256 + bytes[i];
  }
  return value;
}

function bitLength(bytes: Uint8Array): number {
  let start = 0;
  while (start < bytes.length - 1 && bytes[start] === 0) start += 1;
  const rest = bytes.length - start;
  if (rest === 0) return 0;
  let bits = 0;
  let byte = bytes[start];
  while (byte > 0) {
    bits += 1;
    byte = byte >> 1;
  }
  return bits + (rest - 1) * 8;
}

function decodeText(tag: number, bytes: Uint8Array): string {
  if (tag === TAG.bmpString) {
    let out = '';
    for (let i = 0; i + 1 < bytes.length; i += 2) {
      out += String.fromCharCode((bytes[i] << 8) | bytes[i + 1]);
    }
    return out;
  }
  if (tag === TAG.universalString) {
    let out = '';
    for (let i = 0; i + 3 < bytes.length; i += 4) {
      const code =
        (((bytes[i] << 24) >>> 0) + (bytes[i + 1] << 16) + (bytes[i + 2] << 8) + bytes[i + 3]) >>> 0;
      out += String.fromCodePoint(code);
    }
    return out;
  }
  // UTF8String、PrintableString、IA5String、T61String 等按 UTF-8 解码，遇到非 UTF-8 字节由浏览器替换
  return new TextDecoder('utf-8').decode(bytes);
}

function parseAsn1Time(tag: number, bytes: Uint8Array): number {
  if (tag !== TAG.utcTime && tag !== TAG.generalizedTime) {
    throw new Error('证书的有效期字段不是时间类型。');
  }
  const text = new TextDecoder('ascii').decode(bytes).trim();
  const match = /^(\d{2}|\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?(?:\.\d+)?(Z|[+-]\d{2}\d{2})?$/.exec(
    text
  );
  if (!match) throw new Error('无法解析证书里的时间字段。');
  const yearText = match[1];
  const second = match[6] ?? '00';
  const zone = match[7] ?? 'Z';
  let year = Number(yearText);
  if (yearText.length === 2) year += year < 50 ? 2000 : 1900;
  let ms = Date.UTC(
    year,
    Number(match[2]) - 1,
    Number(match[3]),
    Number(match[4]),
    Number(match[5]),
    Number(second)
  );
  if (zone !== 'Z') {
    const sign = zone[0] === '-' ? -1 : 1;
    const offset = (Number(zone.slice(1, 3)) * 60 + Number(zone.slice(3, 5))) * 60000;
    ms -= sign * offset;
  }
  if (Number.isNaN(ms)) throw new Error('无法解析证书里的时间字段。');
  return ms;
}

export function parseName(bytes: Uint8Array, node: Asn1Node): CertName {
  const entries: CertNameEntry[] = [];
  for (const rdn of node.children) {
    for (const atv of rdn.children) {
      const oidNode = atv.children[0];
      const valueNode = atv.children[1];
      if (!oidNode || !valueNode) continue;
      const oid = decodeOid(valueOf(bytes, oidNode));
      entries.push({
        oid,
        name: NAME_OIDS[oid] ?? oid,
        value: decodeText(valueNode.tag, valueOf(bytes, valueNode))
      });
    }
  }
  const text = entries.map((entry) => `${entry.name}=${entry.value}`).join(', ');
  return { text, entries };
}

function formatIpv6(bytes: Uint8Array): string {
  const groups: number[] = [];
  for (let i = 0; i + 1 < bytes.length; i += 2) {
    groups.push((bytes[i] << 8) | bytes[i + 1]);
  }
  let bestStart = -1;
  let bestLength = 1;
  let start = -1;
  for (let i = 0; i <= groups.length; i += 1) {
    if (i < groups.length && groups[i] === 0) {
      if (start < 0) start = i;
    } else if (start >= 0) {
      if (i - start > bestLength) {
        bestStart = start;
        bestLength = i - start;
      }
      start = -1;
    }
  }
  if (bestStart < 0) return groups.map((group) => group.toString(16)).join(':');
  const head = groups
    .slice(0, bestStart)
    .map((group) => group.toString(16))
    .join(':');
  const tail = groups
    .slice(bestStart + bestLength)
    .map((group) => group.toString(16))
    .join(':');
  return `${head}::${tail}`;
}

export function parseGeneralNames(bytes: Uint8Array): SanEntry[] {
  const node = parseDer(bytes);
  const entries: SanEntry[] = [];
  for (const child of node.children) {
    if (child.cls !== 2) continue;
    const value = valueOf(bytes, child);
    switch (child.tag) {
      case 1:
        entries.push({ type: 'EMAIL', value: decodeText(TAG.ia5String, value) });
        break;
      case 2:
        entries.push({ type: 'DNS', value: decodeText(TAG.ia5String, value) });
        break;
      case 6:
        entries.push({ type: 'URI', value: decodeText(TAG.ia5String, value) });
        break;
      case 7:
        if (value.length === 4) {
          entries.push({ type: 'IP', value: Array.from(value).join('.') });
        } else if (value.length === 16) {
          entries.push({ type: 'IP', value: formatIpv6(value) });
        } else {
          entries.push({ type: 'OTHER', value: `IP（${value.length} 字节）${toHex(value)}` });
        }
        break;
      case 4: {
        const inner = child.children[0];
        if (inner) entries.push({ type: 'OTHER', value: parseName(bytes, inner).text });
        break;
      }
      case 8:
        entries.push({ type: 'OTHER', value: decodeOid(value) });
        break;
      case 0: {
        // otherName：SEQUENCE { OID, [0] EXPLICIT 值 }
        const sequence = child.children[0];
        const oidNode = sequence?.children[0];
        const wrapper = sequence?.children[1];
        const inner = wrapper?.children[0] ?? wrapper;
        if (oidNode && inner) {
          const oid = decodeOid(valueOf(bytes, oidNode));
          const text = decodeText(TAG.utf8String, valueOf(bytes, inner));
          entries.push({ type: 'OTHER', value: `${NAME_OIDS[oid] ?? oid}：${text}` });
        }
        break;
      }
      default:
        entries.push({ type: 'OTHER', value: `未识别的名称类型 [${child.tag}]` });
        break;
    }
  }
  return entries;
}

function parseKeyUsage(der: Uint8Array): string[] {
  const node = parseDer(der);
  const bytes = valueOf(der, node);
  if (bytes.length < 2) return [];
  const unused = bytes[0];
  const content = bytes.subarray(1);
  const total = content.length * 8 - unused;
  const names: string[] = [];
  for (let i = 0; i < KEY_USAGE_BITS.length && i < total; i += 1) {
    const byte = content[i >> 3];
    if (((byte >> (7 - (i & 7))) & 1) === 1) names.push(KEY_USAGE_BITS[i]);
  }
  return names;
}

function parseBasicConstraints(bytes: Uint8Array): BasicConstraints {
  const node = parseDer(bytes);
  let isCa = false;
  let pathLength: number | null = null;
  for (const child of node.children) {
    if (child.tag === TAG.boolean) isCa = valueOf(bytes, child)[0] !== 0;
    else if (child.tag === TAG.integer) pathLength = integerToNumber(valueOf(bytes, child));
  }
  return { isCa, pathLength };
}

type PublicKeyInfo = {
  algorithm: string;
  detail: string;
  bits: number | null;
  curve: string;
};

export function parsePublicKey(bytes: Uint8Array, node: Asn1Node): PublicKeyInfo {
  const algorithmNode = node.children[0];
  const keyNode = node.children[1];
  if (!algorithmNode || !keyNode) throw new Error('证书的公钥信息不完整。');
  const oidNode = algorithmNode.children[0];
  if (!oidNode) throw new Error('证书的公钥算法不完整。');
  const oid = decodeOid(valueOf(bytes, oidNode));
  const algorithm = PUBLIC_KEY_ALGORITHMS[oid] ?? oid;
  const paramsNode = algorithmNode.children[1];
  const keyBytes = valueOf(bytes, keyNode);
  const bitString = keyBytes.length > 0 ? keyBytes.subarray(1) : keyBytes;

  if (oid === '1.2.840.113549.1.1.1' || oid === '1.2.840.113549.1.1.10') {
    try {
      const inner = parseDer(bitString);
      const modulus = inner.children[0];
      const bits = modulus ? bitLength(valueOf(bitString, modulus)) : null;
      return {
        algorithm,
        detail: bits === null ? '长度未知' : `${bits} 位`,
        bits,
        curve: ''
      };
    } catch {
      return { algorithm, detail: '长度未知', bits: null, curve: '' };
    }
  }

  if (oid === '1.2.840.10045.2.1') {
    let curve = '';
    let bits: number | null = null;
    if (paramsNode && paramsNode.tag === TAG.oid) {
      const curveOid = decodeOid(valueOf(bytes, paramsNode));
      const known = CURVES[curveOid];
      curve = known ? known.name : curveOid;
      bits = known ? known.bits : null;
    }
    const detail = curve === '' ? '曲线未知' : bits === null ? curve : `${curve}（${bits} 位）`;
    return { algorithm, detail, bits, curve };
  }

  if (oid === '1.2.840.10040.4.1') {
    try {
      const inner = parseDer(bitString);
      const p = inner.children[0];
      const bits = p ? bitLength(valueOf(bitString, p)) : null;
      return { algorithm, detail: bits === null ? '长度未知' : `${bits} 位`, bits, curve: '' };
    } catch {
      return { algorithm, detail: '长度未知', bits: null, curve: '' };
    }
  }

  if (oid === '1.3.101.112' || oid === '1.3.101.110') {
    return { algorithm, detail: '255 位', bits: 255, curve: '' };
  }
  if (oid === '1.3.101.113' || oid === '1.3.101.111') {
    return { algorithm, detail: '448 位', bits: 448, curve: '' };
  }
  return { algorithm, detail: '', bits: null, curve: '' };
}

type CertStructure = Omit<CertInfo, 'sha1' | 'sha256' | 'selfSignature' | 'pem'> & {
  tbs: Asn1Node;
  signature: Uint8Array;
  spki: Uint8Array;
};

function parseStructure(der: Uint8Array): CertStructure {
  const root = parseDer(der);
  if (root.tag !== TAG.sequence) throw new Error('这不是 X.509 证书（顶层不是 SEQUENCE）。');
  const tbs = root.children[0];
  const signatureAlgorithmNode = root.children[1];
  const signatureNode = root.children[2];
  if (!tbs || !signatureAlgorithmNode || !signatureNode) {
    throw new Error('证书结构不完整。');
  }

  const fields = tbs.children;
  let index = 0;
  let version = 'v1';
  const first = fields[0];
  if (first && first.cls === 2 && first.tag === 0) {
    const inner = first.children[0];
    const number = inner ? integerToNumber(valueOf(der, inner)) : -1;
    version = number === 0 ? 'v1' : number === 1 ? 'v2' : number === 2 ? 'v3' : `未知（${number}）`;
    index = 1;
  }

  const serialNode = fields[index];
  const innerSignatureNode = fields[index + 1];
  const issuerNode = fields[index + 2];
  const validityNode = fields[index + 3];
  const subjectNode = fields[index + 4];
  const spkiNode = fields[index + 5];
  if (!serialNode || !innerSignatureNode || !issuerNode || !validityNode || !subjectNode || !spkiNode) {
    throw new Error('证书的主体结构不完整。');
  }
  if (serialNode.tag !== TAG.integer) throw new Error('证书的序列号字段格式不正确。');

  const serialBytes = valueOf(der, serialNode);
  let serialStart = 0;
  while (serialStart < serialBytes.length - 1 && serialBytes[serialStart] === 0) serialStart += 1;

  const signatureOidNode = signatureAlgorithmNode.children[0];
  if (!signatureOidNode) throw new Error('证书的签名算法不完整。');
  const signatureAlgorithmOid = decodeOid(valueOf(der, signatureOidNode));

  const notBeforeNode = validityNode.children[0];
  const notAfterNode = validityNode.children[1];
  if (!notBeforeNode || !notAfterNode) throw new Error('证书的有效期不完整。');
  const notBefore = parseAsn1Time(notBeforeNode.tag, valueOf(der, notBeforeNode));
  const notAfter = parseAsn1Time(notAfterNode.tag, valueOf(der, notAfterNode));

  const issuer = parseName(der, issuerNode);
  const subject = parseName(der, subjectNode);
  const publicKey = parsePublicKey(der, spkiNode);

  const extensions: CertExtension[] = [];
  let subjectAltNames: SanEntry[] = [];
  let basicConstraints: BasicConstraints | null = null;
  let keyUsage: string[] | null = null;
  let extKeyUsage: string[] | null = null;

  const extensionsWrapper = fields.find((node) => node.cls === 2 && node.tag === 3);
  const extensionList = extensionsWrapper?.children[0];
  for (const extension of extensionList?.children ?? []) {
    const oidNode = extension.children[0];
    const valueNode = extension.children[extension.children.length - 1];
    if (!oidNode || !valueNode || extension.children.length < 2) continue;
    const oid = decodeOid(valueOf(der, oidNode));
    let critical = false;
    for (const child of extension.children) {
      if (child.tag === TAG.boolean) critical = valueOf(der, child)[0] !== 0;
    }
    extensions.push({ oid, name: EXTENSION_NAMES[oid] ?? oid, critical });

    const value = valueOf(der, valueNode);
    try {
      if (oid === '2.5.29.17') {
        subjectAltNames = parseGeneralNames(value);
      } else if (oid === '2.5.29.19') {
        basicConstraints = parseBasicConstraints(value);
      } else if (oid === '2.5.29.15') {
        keyUsage = parseKeyUsage(value);
      } else if (oid === '2.5.29.37') {
        const list = parseDer(value);
        extKeyUsage = list.children.map((node) => {
          const ekuOid = decodeOid(valueOf(value, node));
          return EKU_NAMES[ekuOid] ?? ekuOid;
        });
      }
    } catch {
      // 单个扩展解析失败不影响其余字段
    }
  }

  const issuerBytes = der.subarray(issuerNode.start, issuerNode.valueEnd);
  const subjectBytes = der.subarray(subjectNode.start, subjectNode.valueEnd);
  let isSelfSigned = issuerBytes.length === subjectBytes.length;
  if (isSelfSigned) {
    for (let i = 0; i < issuerBytes.length; i += 1) {
      if (issuerBytes[i] !== subjectBytes[i]) {
        isSelfSigned = false;
        break;
      }
    }
  }

  const signatureBytes = valueOf(der, signatureNode);
  const signature = signatureBytes.length > 0 ? signatureBytes.subarray(1) : signatureBytes;

  return {
    derLength: der.length,
    version,
    serial: toHex(serialBytes.subarray(serialStart)),
    signatureAlgorithm: SIGNATURE_ALGORITHMS[signatureAlgorithmOid] ?? signatureAlgorithmOid,
    signatureAlgorithmOid,
    issuer,
    subject,
    notBefore,
    notAfter,
    publicKeyAlgorithm: publicKey.algorithm,
    publicKeyDetail: publicKey.detail,
    publicKeyBits: publicKey.bits,
    curve: publicKey.curve,
    subjectAltNames,
    basicConstraints,
    keyUsage,
    extKeyUsage,
    isSelfSigned,
    extensions,
    tbs,
    signature,
    spki: der.subarray(spkiNode.start, spkiNode.valueEnd)
  };
}

/** X.509 里的 ECDSA 签名是 DER 编码的 r、s，WebCrypto 需要定长的 r‖s */
function ecdsaDerToRaw(signature: Uint8Array, size: number): Uint8Array | null {
  let node: Asn1Node;
  try {
    node = parseDer(signature);
  } catch {
    return null;
  }
  const r = node.children[0];
  const s = node.children[1];
  if (!r || !s) return null;
  const out = new Uint8Array(size * 2);
  const write = (bytes: Uint8Array, offset: number): boolean => {
    let start = 0;
    while (start < bytes.length - 1 && bytes[start] === 0) start += 1;
    const trimmed = bytes.subarray(start);
    if (trimmed.length > size) return false;
    out.set(trimmed, offset + size - trimmed.length);
    return true;
  };
  if (!write(valueOf(signature, r), 0) || !write(valueOf(signature, s), size)) return null;
  return out;
}

async function checkSelfSignature(
  der: Uint8Array,
  structure: CertStructure
): Promise<'valid' | 'invalid' | 'unknown'> {
  const plan = VERIFY_PLANS[structure.signatureAlgorithmOid];
  if (!plan || typeof crypto === 'undefined' || !crypto.subtle) return 'unknown';
  // 导入 ECDSA 公钥必须带 namedCurve，验证时 ECDSA 需要 hash、RSASSA-PKCS1-v1_5 不需要
  const importParams: { name: string; hash?: { name: string }; namedCurve?: string } = {
    name: plan.name
  };
  if (plan.hash) importParams.hash = { name: plan.hash };
  if (plan.name === 'ECDSA') {
    if (structure.curve === '') return 'unknown';
    importParams.namedCurve = structure.curve;
  }

  let data = structure.signature;
  if (plan.name === 'ECDSA') {
    const size = structure.publicKeyBits === null ? null : Math.ceil(structure.publicKeyBits / 8);
    const raw = size === null ? null : ecdsaDerToRaw(structure.signature, size);
    if (raw === null) return 'unknown';
    data = raw;
  }

  try {
    const key = await crypto.subtle.importKey(
      'spki',
      new Uint8Array(structure.spki),
      importParams,
      false,
      ['verify']
    );
    const verifyParams: { name: string; hash?: { name: string } } = { name: plan.name };
    if (plan.hash && plan.name === 'ECDSA') verifyParams.hash = { name: plan.hash };
    const ok = await crypto.subtle.verify(
      verifyParams,
      key,
      new Uint8Array(data),
      new Uint8Array(der.subarray(structure.tbs.start, structure.tbs.valueEnd))
    );
    return ok ? 'valid' : 'invalid';
  } catch {
    return 'unknown';
  }
}

async function digestHex(bytes: Uint8Array, algorithm: 'SHA-1' | 'SHA-256'): Promise<string> {
  if (typeof crypto === 'undefined' || !crypto.subtle) return '当前环境不支持 WebCrypto';
  const digest = new Uint8Array(await crypto.subtle.digest(algorithm, new Uint8Array(bytes)));
  return toHex(digest);
}

/** 解析一张 DER 编码的证书，出错时抛出带中文提示的 Error */
export async function parseCertificate(der: Uint8Array): Promise<CertInfo> {
  const structure = parseStructure(der);
  const [sha1, sha256] = await Promise.all([
    digestHex(der, 'SHA-1'),
    digestHex(der, 'SHA-256')
  ]);
  const selfSignature = structure.isSelfSigned ? await checkSelfSignature(der, structure) : null;

  return {
    pem: derToPem(der),
    derLength: structure.derLength,
    version: structure.version,
    serial: structure.serial,
    signatureAlgorithm: structure.signatureAlgorithm,
    signatureAlgorithmOid: structure.signatureAlgorithmOid,
    issuer: structure.issuer,
    subject: structure.subject,
    notBefore: structure.notBefore,
    notAfter: structure.notAfter,
    publicKeyAlgorithm: structure.publicKeyAlgorithm,
    publicKeyDetail: structure.publicKeyDetail,
    publicKeyBits: structure.publicKeyBits,
    curve: structure.curve,
    subjectAltNames: structure.subjectAltNames,
    basicConstraints: structure.basicConstraints,
    keyUsage: structure.keyUsage,
    extKeyUsage: structure.extKeyUsage,
    isSelfSigned: structure.isSelfSigned,
    selfSignature,
    sha1,
    sha256,
    extensions: structure.extensions
  };
}

async function parseBlocks(blocks: { pem: string; der: Uint8Array | null }[]): Promise<CertResult[]> {
  return Promise.all(
    blocks.map(async (block) => {
      if (block.der === null) {
        return { pem: block.pem, cert: null, error: 'PEM 内容不是合法的 Base64。' };
      }
      try {
        return { pem: block.pem, cert: await parseCertificate(block.der), error: '' };
      } catch (cause) {
        const message = cause instanceof Error ? cause.message : '解析失败';
        return { pem: block.pem, cert: null, error: message };
      }
    })
  );
}

const PEM_BLOCK = /-----BEGIN ([A-Za-z0-9 ]+)-----([\s\S]*?)-----END \1-----/g;

/** 解析粘贴的 PEM 文本，逐个返回证书；一个失败不影响其他 */
export async function parseCertificatesFromText(text: string): Promise<CertResult[]> {
  const blocks: { pem: string; der: Uint8Array | null }[] = [];
  for (const match of text.matchAll(PEM_BLOCK)) {
    const label = match[1].toUpperCase();
    if (!label.endsWith('CERTIFICATE')) continue;
    try {
      blocks.push({ pem: match[0], der: base64ToBytes(match[2]) });
    } catch {
      blocks.push({ pem: match[0], der: null });
    }
  }
  if (blocks.length === 0) {
    throw new Error('没有找到 PEM 证书，请粘贴以 -----BEGIN CERTIFICATE----- 开头的文本。');
  }
  return parseBlocks(blocks);
}

/** 解析上传的文件内容：PEM 文本（含多张证书）或二进制 DER */
export async function parseCertificateFile(bytes: Uint8Array): Promise<CertResult[]> {
  if (bytes.length === 0) throw new Error('文件是空的。');
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, Math.min(bytes.length, 4096)));
  if (head.includes('-----BEGIN')) {
    return parseCertificatesFromText(new TextDecoder('utf-8').decode(bytes));
  }
  return parseBlocks([{ pem: derToPem(bytes), der: bytes }]);
}

/** 按本地时区格式化时间，例如 2026-01-02 03:04:05 (UTC+08:00) */
export function formatCertTime(ms: number): string {
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return '无法解析';
  const pad = (value: number) => String(value).padStart(2, '0');
  const offset = -date.getTimezoneOffset();
  const sign = offset >= 0 ? '+' : '-';
  const absolute = Math.abs(offset);
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ` +
    `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())} ` +
    `(UTC${sign}${pad(Math.floor(absolute / 60))}:${pad(absolute % 60)})`
  );
}

const DAY = 86400000;

/** 有效期状态：已过期、尚未生效或仍在有效期内 */
export function describeValidity(notBefore: number, notAfter: number, now: number): Validity {
  if (now > notAfter) {
    const days = Math.ceil((now - notAfter) / DAY);
    return { state: 'expired', days, text: `已过期 ${days} 天` };
  }
  if (now < notBefore) {
    const days = Math.ceil((notBefore - now) / DAY);
    return { state: 'pending', days, text: `尚未生效，${days} 天后生效` };
  }
  const days = Math.floor((notAfter - now) / DAY);
  return { state: 'valid', days, text: days > 0 ? `有效，剩余 ${days} 天` : '有效，今天到期' };
}
