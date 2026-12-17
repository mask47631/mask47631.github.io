/**
 * 密钥对生成（WebCrypto）与 PGP（openpgp，按需懒加载）相关逻辑。
 * 全部在浏览器本地完成，不上传、不保存。
 */

import type { PrivateKey } from 'openpgp';

export type KeyKind =
  | 'rsa-2048'
  | 'rsa-3072'
  | 'rsa-4096'
  | 'ecdsa-p256'
  | 'ecdsa-p384'
  | 'ecdsa-p521'
  | 'ed25519';

export type KeyKindInfo = {
  kind: KeyKind;
  label: string;
  note: string;
};

export const KEY_KINDS: KeyKindInfo[] = [
  { kind: 'rsa-2048', label: 'RSA-OAEP 2048', note: '通用，兼容性最好' },
  { kind: 'rsa-3072', label: 'RSA-OAEP 3072', note: '更安全，生成稍慢' },
  { kind: 'rsa-4096', label: 'RSA-OAEP 4096', note: '最安全，生成可能需要几秒' },
  { kind: 'ecdsa-p256', label: 'ECDSA P-256', note: '密钥短、速度快' },
  { kind: 'ecdsa-p384', label: 'ECDSA P-384', note: '安全性更高' },
  { kind: 'ecdsa-p521', label: 'ECDSA P-521', note: '曲线最长，签名最慢' },
  { kind: 'ed25519', label: 'Ed25519', note: '部分浏览器不支持' }
];

export type GeneratedKeyPair = {
  kind: KeyKind;
  label: string;
  /** PKCS#8 私钥 PEM */
  privateKeyPem: string;
  /** SPKI 公钥 PEM */
  publicKeyPem: string;
  /** 私钥 JWK，浏览器不支持导出时为空串 */
  privateKeyJwk: string;
  /** 公钥 JWK，浏览器不支持导出时为空串 */
  publicKeyJwk: string;
  /** 公钥 SHA-256 指纹 */
  fingerprint: string;
};

function subtle(): SubtleCrypto {
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    throw new Error('当前环境不支持 WebCrypto（需要 HTTPS 或 localhost），无法生成密钥。');
  }
  return crypto.subtle;
}

/** 字节转 Base64 */
export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

/** DER 转 PEM，64 个字符一行 */
export function toPem(label: string, der: Uint8Array): string {
  const base64 = bytesToBase64(der);
  const lines: string[] = [];
  for (let i = 0; i < base64.length; i += 64) {
    lines.push(base64.slice(i, i + 64));
  }
  return `-----BEGIN ${label}-----\n${lines.join('\n')}\n-----END ${label}-----\n`;
}

/** 字节转十六进制，默认用冒号分隔 */
export function toHex(bytes: Uint8Array, separator = ':'): string {
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += 1) {
    parts.push(bytes[i].toString(16).padStart(2, '0').toUpperCase());
  }
  return parts.join(separator);
}

/** 计算 SHA-1 或 SHA-256 指纹 */
export async function fingerprint(
  bytes: Uint8Array,
  algorithm: 'SHA-1' | 'SHA-256'
): Promise<string> {
  const digest = new Uint8Array(await subtle().digest(algorithm, new Uint8Array(bytes)));
  return toHex(digest);
}

/** 用 Blob + <a download> 下载内容，用完释放对象地址 */
export function downloadBlob(
  filename: string,
  content: string | Uint8Array,
  mime = 'text/plain;charset=utf-8'
): void {
  const part: BlobPart = typeof content === 'string' ? content : new Uint8Array(content);
  const url = URL.createObjectURL(new Blob([part], { type: mime }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

async function generatePair(
  algorithm: AlgorithmIdentifier,
  usages: KeyUsage[]
): Promise<CryptoKeyPair> {
  const result = await subtle().generateKey(algorithm, true, usages);
  if (!('privateKey' in result)) throw new Error('密钥生成失败。');
  return result;
}

let ed25519Support: Promise<boolean> | null = null;

/** 检测当前浏览器是否支持 Ed25519（WebCrypto），结果只检测一次 */
export function supportsEd25519(): Promise<boolean> {
  if (ed25519Support === null) {
    ed25519Support = (async () => {
      try {
        const pair = await generatePair({ name: 'Ed25519' }, ['sign', 'verify']);
        await subtle().exportKey('pkcs8', pair.privateKey);
        return true;
      } catch {
        return false;
      }
    })();
  }
  return ed25519Support;
}

async function exportJwk(key: CryptoKey): Promise<string> {
  try {
    const jwk = await subtle().exportKey('jwk', key);
    return JSON.stringify(jwk, null, 2);
  } catch {
    return '';
  }
}

/** 生成密钥对并导出 PEM / JWK / 指纹 */
export async function generateKeyPair(kind: KeyKind): Promise<GeneratedKeyPair> {
  const api = subtle();
  let pair: CryptoKeyPair;
  let label: string;

  switch (kind) {
    case 'rsa-2048':
    case 'rsa-3072':
    case 'rsa-4096': {
      const bits = Number(kind.slice(4));
      const params: RsaHashedKeyGenParams = {
        name: 'RSA-OAEP',
        modulusLength: bits,
        publicExponent: new Uint8Array([1, 0, 1]),
        hash: 'SHA-256'
      };
      pair = await generatePair(params, ['encrypt', 'decrypt']);
      label = `RSA-OAEP ${bits}`;
      break;
    }
    case 'ecdsa-p256':
    case 'ecdsa-p384':
    case 'ecdsa-p521': {
      const curves: Record<'ecdsa-p256' | 'ecdsa-p384' | 'ecdsa-p521', string> = {
        'ecdsa-p256': 'P-256',
        'ecdsa-p384': 'P-384',
        'ecdsa-p521': 'P-521'
      };
      const curve = curves[kind];
      const params: EcKeyGenParams = { name: 'ECDSA', namedCurve: curve };
      pair = await generatePair(params, ['sign', 'verify']);
      label = `ECDSA ${curve}`;
      break;
    }
    case 'ed25519': {
      pair = await generatePair({ name: 'Ed25519' }, ['sign', 'verify']);
      label = 'Ed25519';
      break;
    }
    default:
      throw new Error('不支持的密钥类型。');
  }

  const [privateDer, publicDer, privateKeyJwk, publicKeyJwk] = await Promise.all([
    api.exportKey('pkcs8', pair.privateKey),
    api.exportKey('spki', pair.publicKey),
    exportJwk(pair.privateKey),
    exportJwk(pair.publicKey)
  ]);
  const publicBytes = new Uint8Array(publicDer);

  return {
    kind,
    label,
    privateKeyPem: toPem('PRIVATE KEY', new Uint8Array(privateDer)),
    publicKeyPem: toPem('PUBLIC KEY', publicBytes),
    privateKeyJwk,
    publicKeyJwk,
    fingerprint: await fingerprint(publicBytes, 'SHA-256')
  };
}

/* ########################## PGP ########################## */

export type PgpKeyPair = {
  /** ASCII 装甲的私钥 */
  privateKey: string;
  publicKey: string;
  revocationCertificate: string;
  fingerprint: string;
  keyId: string;
  userIds: string[];
};

export type PgpSignature = {
  keyId: string;
  valid: boolean;
  message: string;
};

export type PgpTextResult = {
  text: string;
  signatures: PgpSignature[];
};

/** 只取用到的 openpgp 接口形状，避免页面直接依赖库的类型 */
type OpenpgpModule = typeof import('openpgp');
type VerifyEntry = { keyID: { toHex(): string }; verified: Promise<true> };

function reason(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

async function loadOpenpgp(): Promise<OpenpgpModule> {
  try {
    return await import('openpgp');
  } catch (cause) {
    throw new Error(`PGP 模块加载失败：${reason(cause)}`);
  }
}

/** 生成 PGP 密钥对；passphrase 为空串时不加口令保护 */
export async function generatePgpKey(
  name: string,
  email: string,
  passphrase: string
): Promise<PgpKeyPair> {
  const openpgp = await loadOpenpgp();
  const userIDs: { name: string; email: string }[] = [];
  if (name.trim() !== '') userIDs.push({ name: name.trim(), email: email.trim() });
  else userIDs.push({ name: '', email: email.trim() });

  const generated = await openpgp
    .generateKey({
      userIDs,
      passphrase: passphrase === '' ? undefined : passphrase,
      format: 'armored'
    })
    .catch((cause: unknown) => {
      throw new Error(`生成 PGP 密钥失败：${reason(cause)}`);
    });

  const key = await openpgp.readKey({ armoredKey: generated.publicKey });
  return {
    privateKey: generated.privateKey,
    publicKey: generated.publicKey,
    revocationCertificate: generated.revocationCertificate,
    fingerprint: key.getFingerprint(),
    keyId: key.getKeyID().toHex().toUpperCase(),
    userIds: key.getUserIDs()
  };
}

async function readPublicKey(openpgp: OpenpgpModule, armored: string) {
  const text = armored.trim();
  if (text === '') throw new Error('请粘贴对方的公钥。');
  try {
    return (await openpgp.readKey({ armoredKey: text })).toPublic();
  } catch (cause) {
    throw new Error(`公钥解析失败：${reason(cause)}`);
  }
}

async function readPrivateKey(
  openpgp: OpenpgpModule,
  armored: string,
  passphrase: string
): Promise<PrivateKey> {
  const text = armored.trim();
  if (text === '') throw new Error('请粘贴自己的私钥。');
  let key: PrivateKey;
  try {
    key = await openpgp.readPrivateKey({ armoredKey: text });
  } catch (cause) {
    throw new Error(`私钥解析失败：${reason(cause)}`);
  }
  if (key.isDecrypted()) return key;
  if (passphrase === '') throw new Error('该私钥受口令保护，请输入口令。');
  try {
    return await openpgp.decryptKey({ privateKey: key, passphrase });
  } catch {
    throw new Error('私钥解锁失败，请确认口令是否正确。');
  }
}

async function collectSignatures(entries: VerifyEntry[]): Promise<PgpSignature[]> {
  return Promise.all(
    entries.map(async (entry) => {
      const keyId = entry.keyID.toHex().toUpperCase();
      try {
        await entry.verified;
        return { keyId, valid: true, message: '签名有效' };
      } catch (cause) {
        return { keyId, valid: false, message: `签名无效：${reason(cause)}` };
      }
    })
  );
}

/** 用对方公钥加密文本，返回 ASCII 装甲的密文 */
export async function pgpEncrypt(text: string, publicKey: string): Promise<string> {
  const openpgp = await loadOpenpgp();
  if (text === '') throw new Error('请输入要加密的文本。');
  const key = await readPublicKey(openpgp, publicKey);
  try {
    const message = await openpgp.createMessage({ text });
    return await openpgp.encrypt({ message, encryptionKeys: key, format: 'armored' });
  } catch (cause) {
    throw new Error(`加密失败：${reason(cause)}`);
  }
}

/** 用自己的私钥解密，返回明文和消息里的签名 */
export async function pgpDecrypt(
  armored: string,
  privateKey: string,
  passphrase: string
): Promise<PgpTextResult> {
  const openpgp = await loadOpenpgp();
  const messageText = armored.trim();
  if (messageText === '') throw new Error('请粘贴要解密的 PGP 密文。');
  const key = await readPrivateKey(openpgp, privateKey, passphrase);
  try {
    const message = await openpgp.readMessage({ armoredMessage: messageText });
    const result = await openpgp.decrypt({ message, decryptionKeys: key });
    return {
      text: result.data,
      signatures: await collectSignatures(result.signatures)
    };
  } catch (cause) {
    throw new Error(`解密失败：${reason(cause)}`);
  }
}

/** 对文本做明文签名，返回带签名的明文消息 */
export async function pgpSign(
  text: string,
  privateKey: string,
  passphrase: string
): Promise<string> {
  const openpgp = await loadOpenpgp();
  if (text === '') throw new Error('请输入要签名的文本。');
  const key = await readPrivateKey(openpgp, privateKey, passphrase);
  try {
    const message = await openpgp.createCleartextMessage({ text });
    return await openpgp.sign({ message, signingKeys: key, format: 'armored' });
  } catch (cause) {
    throw new Error(`签名失败：${reason(cause)}`);
  }
}

/** 用公钥验证带签名的消息（明文签名或签名消息），返回原文和验签结果 */
export async function pgpVerify(text: string, publicKey: string): Promise<PgpTextResult> {
  const openpgp = await loadOpenpgp();
  const input = text.trim();
  if (input === '') throw new Error('请粘贴带签名的 PGP 消息。');
  const key = await readPublicKey(openpgp, publicKey);
  try {
    if (input.includes('-----BEGIN PGP SIGNED MESSAGE-----')) {
      const message = await openpgp.readCleartextMessage({ cleartextMessage: input });
      const signatures = await message.verify([key]);
      return { text: message.getText(), signatures: await collectSignatures(signatures) };
    }
    const message = await openpgp.readMessage({ armoredMessage: input });
    const result = await openpgp.verify({ message, verificationKeys: key });
    return { text: result.data, signatures: await collectSignatures(result.signatures) };
  } catch (cause) {
    throw new Error(`验签失败：${reason(cause)}`);
  }
}
