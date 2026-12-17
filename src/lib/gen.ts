/**
 * 随机与唯一值生成：全部使用浏览器的加密随机数（crypto.getRandomValues），
 * 不使用 Math.random，也不访问网络。
 */

const UPPER = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const LOWER = 'abcdefghijklmnopqrstuvwxyz';
const DIGITS = '0123456789';
const SYMBOLS = '!@#$%^&*()-_=+[]{}<>?/|~';
/** 易混字符：0 与 O、1 与 l 与 I，以及竖线 */
const SIMILAR = '0O1lI|';

export type CharsetOptions = {
  upper: boolean;
  lower: boolean;
  digits: boolean;
  symbols: boolean;
  excludeSimilar: boolean;
};

export type UuidVersion = 'v4' | 'v7';

/** 字符集勾选项，页面按这个顺序渲染 */
export const CHARSET_FIELDS: Array<{ key: keyof CharsetOptions; label: string; hint: string }> = [
  { key: 'upper', label: '大写字母', hint: 'A–Z' },
  { key: 'lower', label: '小写字母', hint: 'a–z' },
  { key: 'digits', label: '数字', hint: '0–9' },
  { key: 'symbols', label: '符号', hint: '!@#$%^&*()…' },
  { key: 'excludeSimilar', label: '排除易混字符', hint: '去掉 0 O 1 l I |' }
];

export const DEFAULT_CHARSET: CharsetOptions = {
  upper: true,
  lower: true,
  digits: true,
  symbols: false,
  excludeSimilar: false
};

export const STRING_MIN_LENGTH = 4;
export const STRING_MAX_LENGTH = 128;
export const BATCH_MIN = 1;
export const BATCH_MAX = 1000;

const HEX = '0123456789abcdef';

/** 加密随机字节 */
export function randomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return bytes;
}

function randomUint32(): number {
  const buffer = new Uint32Array(1);
  crypto.getRandomValues(buffer);
  return buffer[0];
}

/** [0, bound) 的均匀随机整数；用拒绝采样避免取模偏差 */
export function randomInt(bound: number): number {
  const limit = Math.floor(0x100000000 / bound) * bound;
  let value = randomUint32();
  while (value >= limit) value = randomUint32();
  return value % bound;
}

function toHex(bytes: Uint8Array): string {
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += HEX[bytes[i] >> 4] + HEX[bytes[i] & 0x0f];
  }
  return hex;
}

/** 把 16 字节写成 8-4-4-4-12 的 UUID 文本 */
export function formatUuid(bytes: Uint8Array): string {
  const hex = toHex(bytes);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

/** UUID v4：128 位随机数，版本位与变体位按规范固定 */
export function uuidV4(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = randomBytes(16);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  return formatUuid(bytes);
}

// v7 的前 48 位是毫秒时间戳，同一毫秒内用 12 位序号保证单调递增且不重复
let lastMs = -1;
let sequence = 0;

/**
 * UUID v7：前 48 位为毫秒时间戳，按时间有序，适合做数据库主键。
 * 同一毫秒内递增序号；系统时钟回拨时沿用上一次的时间戳，保证仍然有序。
 */
export function uuidV7(now: number = Date.now()): string {
  let ms = Math.floor(now);
  if (ms <= lastMs) {
    ms = lastMs;
    sequence += 1;
    if (sequence > 0xfff) {
      ms = lastMs + 1;
      sequence = 0;
    }
  } else {
    sequence = randomInt(0x1000);
  }
  lastMs = ms;

  const bytes = randomBytes(16);
  const high = Math.floor(ms / 0x100000000);
  const low = ms % 0x100000000;
  bytes[0] = (high >>> 8) & 0xff;
  bytes[1] = high & 0xff;
  bytes[2] = (low >>> 24) & 0xff;
  bytes[3] = (low >>> 16) & 0xff;
  bytes[4] = (low >>> 8) & 0xff;
  bytes[5] = low & 0xff;
  bytes[6] = 0x70 | ((sequence >>> 8) & 0x0f);
  bytes[7] = sequence & 0xff;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  return formatUuid(bytes);
}

export function generateUuids(version: UuidVersion, count: number): string[] {
  const list: string[] = [];
  for (let i = 0; i < count; i++) {
    list.push(version === 'v4' ? uuidV4() : uuidV7());
  }
  return list;
}

/** 按勾选项拼出可用字符集，字符不重复 */
export function buildCharset(options: CharsetOptions): string {
  let chars = '';
  if (options.upper) chars += UPPER;
  if (options.lower) chars += LOWER;
  if (options.digits) chars += DIGITS;
  if (options.symbols) chars += SYMBOLS;
  if (options.excludeSimilar) {
    for (const char of SIMILAR) chars = chars.split(char).join('');
  }
  return chars;
}

/** 从字符集里等概率取字符生成随机串 */
export function randomString(length: number, charset: string): string {
  if (charset.length === 0) return '';
  let text = '';
  for (let i = 0; i < length; i++) {
    text += charset[randomInt(charset.length)];
  }
  return text;
}

/** 熵（bit）：长度 × log2(字符集大小) */
export function entropyBits(length: number, charsetSize: number): number {
  if (length <= 0 || charsetSize <= 1) return 0;
  return length * Math.log2(charsetSize);
}

export type Strength = '极弱' | '弱' | '一般' | '强' | '很强';

/** 按熵给出强度评级 */
export function strengthLabel(bits: number): Strength {
  if (bits < 28) return '极弱';
  if (bits < 36) return '弱';
  if (bits < 60) return '一般';
  if (bits < 128) return '强';
  return '很强';
}

/** 解析范围内的整数，非法输入返回 null */
export function parseCount(text: string, min: number, max: number): number | null {
  const trimmed = text.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const value = Number(trimmed);
  if (!Number.isSafeInteger(value) || value < min || value > max) return null;
  return value;
}
