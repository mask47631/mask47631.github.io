/**
 * OpenSSH 公钥解析与指纹计算：支持 authorized_keys 里的 ssh-rsa、ssh-ed25519、
 * ecdsa-sha2-nistp256/384/521、ssh-dss 与 sk-* 安全密钥，以及带选项的行。
 */

import { md5, type Bytes } from './codec';
import { bytesToBase64 } from './der';

export type SshKeyInfo = {
  /** 公钥类型，例如 ssh-ed25519 */
  type: string;
  bits: number | null;
  comment: string;
  /** base64 编码的公钥主体 */
  base64: string;
  blob: Uint8Array;
  /** SHA256:xxxx（OpenSSH 默认展示方式） */
  sha256: string;
  /** MD5:aa:bb:... */
  md5: string;
};

export class SshKeyError extends Error {}

class WireReader {
  private offset = 0;
  private readonly bytes: Uint8Array;

  constructor(bytes: Uint8Array) {
    this.bytes = bytes;
  }

  private uint32(): number {
    if (this.offset + 4 > this.bytes.length) throw new SshKeyError('公钥数据不完整。');
    const value =
      ((this.bytes[this.offset] << 24) |
        (this.bytes[this.offset + 1] << 16) |
        (this.bytes[this.offset + 2] << 8) |
        this.bytes[this.offset + 3]) >>>
      0;
    this.offset += 4;
    return value;
  }

  string(): Uint8Array {
    const length = this.uint32();
    if (length > this.bytes.length - this.offset) throw new SshKeyError('公钥数据长度超出范围。');
    const value = this.bytes.subarray(this.offset, this.offset + length);
    this.offset += length;
    return value;
  }

  ascii(): string {
    return new TextDecoder('ascii').decode(this.string());
  }
}

function bitLength(bytes: Uint8Array): number {
  let start = 0;
  while (start < bytes.length - 1 && bytes[start] === 0) start += 1;
  if (bytes[start] === 0) return 0;
  let bits = 0;
  let byte = bytes[start];
  while (byte > 0) {
    bits += 1;
    byte >>= 1;
  }
  return bits + (bytes.length - start - 1) * 8;
}

function base64ToBytes(text: string): Uint8Array {
  const body = text.trim();
  if (body === '' || !/^[A-Za-z0-9+/]+={0,2}$/.test(body)) {
    throw new SshKeyError('公钥不是合法的 Base64。');
  }
  const binary = atob(body + '='.repeat((4 - (body.length % 4)) % 4));
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

function detectBits(type: string, reader: WireReader): number | null {
  const plain = type.replace('@openssh.com', '');
  if (plain === 'ssh-rsa' || plain === 'ssh-rsa-cert-v01') {
    reader.string();
    const modulus = reader.string();
    return bitLength(modulus);
  }
  if (plain === 'ssh-ed25519' || plain === 'sk-ssh-ed25519') {
    const key = reader.string();
    if (plain.startsWith('sk-')) reader.string();
    return key.length * 8;
  }
  if (plain.startsWith('ecdsa-sha2-') || plain.startsWith('sk-ecdsa-sha2-')) {
    const curve = new TextDecoder('ascii').decode(reader.string());
    reader.string();
    if (plain.startsWith('sk-')) reader.string();
    const known: Record<string, number> = {
      nistp256: 256,
      nistp384: 384,
      nistp521: 521
    };
    return known[curve] ?? null;
  }
  if (plain === 'ssh-dss' || plain === 'ssh-dss-cert-v01') {
    const p = reader.string();
    return bitLength(p);
  }
  return null;
}

function formatMd5(bytes: Uint8Array): string {
  const parts: string[] = [];
  for (const byte of bytes) parts.push(byte.toString(16).padStart(2, '0'));
  return `MD5:${parts.join(':')}`;
}

/** 解析一行 OpenSSH 公钥（authorized_keys 格式，可带前缀选项与结尾注释） */
export async function parseSshPublicKey(line: string): Promise<SshKeyInfo> {
  const trimmed = line.trim();
  if (trimmed === '' || trimmed.startsWith('#')) throw new SshKeyError('空行或注释行。');
  const tokens = trimmed.split(/\s+/);
  let typeIndex = -1;
  for (let i = 0; i < tokens.length - 1; i += 1) {
    if (/^(ssh-|ecdsa-|sk-)/.test(tokens[i]) && /^[A-Za-z0-9+/]+={0,2}$/.test(tokens[i + 1])) {
      typeIndex = i;
      break;
    }
  }
  if (typeIndex < 0) {
    throw new SshKeyError('无法识别 OpenSSH 公钥格式，应类似 ssh-ed25519 AAAA… 注释。');
  }
  const type = tokens[typeIndex];
  const base64 = tokens[typeIndex + 1];
  const comment = tokens.slice(typeIndex + 2).join(' ');
  const blob = base64ToBytes(base64);
  const reader = new WireReader(blob);
  const wireType = reader.ascii();
  if (wireType !== type) {
    throw new SshKeyError(`公钥类型不一致：行首是 ${type}，内容里是 ${wireType}。`);
  }

  let bits: number | null = null;
  try {
    bits = detectBits(type, reader);
  } catch {
    bits = null;
  }

  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(blob)));
  const sha256 = `SHA256:${bytesToBase64(digest).replace(/=+$/, '')}`;
  const md5Bytes = md5(new Uint8Array(blob) as Bytes);

  return {
    type,
    bits,
    comment,
    base64,
    blob,
    sha256,
    md5: formatMd5(md5Bytes)
  };
}

export type SshParseResult = {
  keys: SshKeyInfo[];
  errors: Array<{ line: number; message: string }>;
};

/** 解析多行文本，逐行返回公钥或错误 */
export async function parseSshPublicKeyText(text: string): Promise<SshParseResult> {
  const keys: SshKeyInfo[] = [];
  const errors: Array<{ line: number; message: string }> = [];
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (line === '' || line.startsWith('#')) continue;
    try {
      keys.push(await parseSshPublicKey(line));
    } catch (cause) {
      errors.push({
        line: i + 1,
        message: cause instanceof Error ? cause.message : '解析失败。'
      });
    }
  }
  return { keys, errors };
}
