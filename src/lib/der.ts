/**
 * 最小 ASN.1 DER 编码器与 PEM / 十六进制工具，用于生成 CSR 和 PEM ↔ DER 互转。
 */

export function concatBytes(...parts: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const part of parts) total += part.length;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

export function asciiBytes(text: string): Uint8Array {
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code > 0x7f) throw new Error('内容包含非 ASCII 字符。');
    out[i] = code;
  }
  return out;
}

export function utf8Bytes(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

export function derLength(length: number): Uint8Array {
  if (length < 0x80) return Uint8Array.of(length);
  const bytes: number[] = [];
  let value = length;
  while (value > 0) {
    bytes.unshift(value & 0xff);
    value = Math.floor(value / 256);
  }
  return Uint8Array.from([0x80 | bytes.length, ...bytes]);
}

/** 按标签与内容组装 TLV */
export function derTag(tag: number, content: Uint8Array): Uint8Array {
  return concatBytes(Uint8Array.of(tag), derLength(content.length), content);
}

export function derSequence(...items: Uint8Array[]): Uint8Array {
  return derTag(0x30, concatBytes(...items));
}

export function derSet(...items: Uint8Array[]): Uint8Array {
  return derTag(0x31, concatBytes(...items));
}

export function derNull(): Uint8Array {
  return Uint8Array.of(0x05, 0x00);
}

/** 非负整数的最短补码表示；最高位为 1 时补一个 0x00 */
export function derInteger(value: number | bigint): Uint8Array {
  let current = BigInt(value);
  if (current < 0n) throw new Error('DER 整数编码只支持非负数。');
  if (current === 0n) return derTag(0x02, Uint8Array.of(0));
  const bytes: number[] = [];
  while (current > 0n) {
    bytes.unshift(Number(current & 0xffn));
    current >>= 8n;
  }
  if ((bytes[0] & 0x80) !== 0) bytes.unshift(0);
  return derTag(0x02, Uint8Array.from(bytes));
}

function encodeOidArc(value: number): number[] {
  if (value < 0) throw new Error('OID 弧不能为负数。');
  const out = [value & 0x7f];
  let rest = Math.floor(value / 128);
  while (rest > 0) {
    out.unshift((rest & 0x7f) | 0x80);
    rest = Math.floor(rest / 128);
  }
  return out;
}

export function derOid(oid: string): Uint8Array {
  const arcs = oid.split('.').map((part) => Number(part));
  if (arcs.length < 2 || arcs.some((arc) => !Number.isInteger(arc) || arc < 0)) {
    throw new Error(`OID 写法不对：${oid}`);
  }
  const bytes: number[] = [...encodeOidArc(arcs[0] * 40 + arcs[1])];
  for (let i = 2; i < arcs.length; i += 1) bytes.push(...encodeOidArc(arcs[i]));
  return derTag(0x06, Uint8Array.from(bytes));
}

export function derOctetString(content: Uint8Array): Uint8Array {
  return derTag(0x04, content);
}

export function derBitString(content: Uint8Array, unusedBits = 0): Uint8Array {
  return derTag(0x03, concatBytes(Uint8Array.of(unusedBits), content));
}

export function derUtf8String(text: string): Uint8Array {
  return derTag(0x0c, utf8Bytes(text));
}

export function derPrintableString(text: string): Uint8Array {
  return derTag(0x13, asciiBytes(text));
}

export function derIa5String(text: string): Uint8Array {
  return derTag(0x16, asciiBytes(text));
}

/** 上下文标签；constructed 为 true 时是 [tag] IMPLICIT 构造类型 (0xA0 | tag) */
export function derContext(tag: number, constructed: boolean, content: Uint8Array): Uint8Array {
  return derTag((constructed ? 0xa0 : 0x80) | tag, content);
}

/* ---------- Base64 / PEM / Hex ---------- */

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

export function base64ToBytes(text: string): Uint8Array {
  const body = text.replace(/\s+/g, '');
  if (body === '') return new Uint8Array(0);
  if (!/^[A-Za-z0-9+/_-]*={0,2}$/.test(body)) {
    throw new Error('Base64 含有非法字符。');
  }
  const normalized = body.replace(/-/g, '+').replace(/_/g, '/').replace(/=+$/, '');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

export function bytesToPem(label: string, der: Uint8Array): string {
  const base64 = bytesToBase64(der);
  const lines: string[] = [];
  for (let i = 0; i < base64.length; i += 64) lines.push(base64.slice(i, i + 64));
  return `-----BEGIN ${label}-----\n${lines.join('\n')}\n-----END ${label}-----\n`;
}

export type PemBlock = { label: string; der: Uint8Array };

/** 解析文本里的全部 PEM 块；Base64 损坏时抛错 */
export function parsePemBlocks(text: string): PemBlock[] {
  const blocks: PemBlock[] = [];
  const pattern = /-----BEGIN ([A-Za-z0-9 ]+)-----([\s\S]*?)-----END \1-----/g;
  for (const match of text.matchAll(pattern)) {
    blocks.push({ label: match[1], der: base64ToBytes(match[2]) });
  }
  return blocks;
}

export function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) out += bytes[i].toString(16).padStart(2, '0').toUpperCase();
  return out;
}

/** 解析十六进制字符串，忽略空格、换行、冒号、逗号与开头的 0x */
export function hexToBytes(text: string): Uint8Array {
  let body = text.replace(/[\s:,]/g, '');
  if (body.slice(0, 2).toLowerCase() === '0x') body = body.slice(2);
  if (body === '') throw new Error('请输入 DER 的十六进制内容。');
  if (!/^[0-9a-fA-F]+$/.test(body)) throw new Error('含有非十六进制字符。');
  if (body.length % 2 !== 0) throw new Error('十六进制位数应为偶数。');
  const out = new Uint8Array(body.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = parseInt(body.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}
