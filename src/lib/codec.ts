/**
 * 编码、哈希、加解密与进制转换的纯逻辑。
 * 全部在浏览器本地完成：不依赖 React，不访问网络，不读写本地存储。
 */

/** 字节数组；WebCrypto 的参数要求底层缓冲区不是 SharedArrayBuffer */
export type Bytes = Uint8Array<ArrayBuffer>;

/** 可以直接展示给用户的中文错误 */
export class CodecError extends Error {}

/** 把任意异常转成中文提示 */
export function describeError(cause: unknown, fallback: string): string {
  if (cause instanceof CodecError) return cause.message;
  if (cause instanceof Error && cause.message !== '') return `${fallback}：${cause.message}`;
  return fallback;
}

const encoder = new TextEncoder();
const strictDecoder = new TextDecoder('utf-8', { fatal: true });

export function utf8Encode(text: string): Bytes {
  return encoder.encode(text);
}

/** 按 UTF-8 解码，字节不合法时给出中文提示 */
export function utf8Decode(bytes: Bytes, what = '内容'): string {
  try {
    return strictDecoder.decode(bytes);
  } catch {
    throw new CodecError(`${what}不是合法的 UTF-8 文本`);
  }
}

/* ---------- Base64 ---------- */

const BASE64_STANDARD = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const BASE64_URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

// 标准与 URL-safe 两套字母表都接受，解码时不必先区分
const BASE64_VALUES = new Int8Array(128).fill(-1);
for (let i = 0; i < BASE64_STANDARD.length; i += 1) {
  BASE64_VALUES[BASE64_STANDARD.charCodeAt(i)] = i;
}
for (let i = 0; i < BASE64_URL.length; i += 1) {
  BASE64_VALUES[BASE64_URL.charCodeAt(i)] = i;
}

/** 文件转 Base64 时超过这个大小给出提示 */
export const BASE64_FILE_WARN_BYTES = 1024 * 1024;
/** 文件转 Base64 时超过这个大小直接拒绝，避免页面卡死 */
export const BASE64_FILE_MAX_BYTES = 8 * 1024 * 1024;

export function formatBytes(size: number): string {
  if (size < 1024) return `${size} 字节`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / 1024 / 1024).toFixed(1)} MB`;
}

/** 字节转 Base64；URL-safe 时用 - _ 代替 + / 并去掉末尾的 = */
export function bytesToBase64(bytes: Bytes, urlSafe = false): string {
  const alphabet = urlSafe ? BASE64_URL : BASE64_STANDARD;
  let out = '';
  let i = 0;
  for (; i + 2 < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
    out +=
      alphabet[(n >> 18) & 63] +
      alphabet[(n >> 12) & 63] +
      alphabet[(n >> 6) & 63] +
      alphabet[n & 63];
  }
  const rest = bytes.length - i;
  if (rest === 1) {
    const n = bytes[i] << 16;
    out += alphabet[(n >> 18) & 63] + alphabet[(n >> 12) & 63];
    if (!urlSafe) out += '==';
  } else if (rest === 2) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8);
    out += alphabet[(n >> 18) & 63] + alphabet[(n >> 12) & 63] + alphabet[(n >> 6) & 63];
    if (!urlSafe) out += '=';
  }
  return out;
}

/** Base64 转字节；忽略空白与末尾填充，两套字母表都接受 */
export function base64ToBytes(text: string): Bytes {
  const body = text.replace(/\s/g, '').replace(/=+$/, '');
  if (body.length % 4 === 1) {
    throw new CodecError('Base64 长度不对：去掉填充后不应正好余 1 个字符');
  }
  const out = new Uint8Array(Math.floor((body.length * 3) / 4));
  let acc = 0;
  let bits = 0;
  let pos = 0;
  for (const ch of body) {
    const code = ch.charCodeAt(0);
    const value = code < 128 ? BASE64_VALUES[code] : -1;
    if (value < 0) throw new CodecError(`含有非 Base64 字符「${ch}」`);
    acc = (acc << 6) | value;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[pos] = (acc >> bits) & 0xff;
      pos += 1;
    }
  }
  return out;
}

/** 文本按 UTF-8 编码后转 Base64 */
export function encodeBase64(text: string, urlSafe = false): string {
  return bytesToBase64(utf8Encode(text), urlSafe);
}

/** Base64 按 UTF-8 解码成文本 */
export function decodeBase64(text: string): string {
  return utf8Decode(base64ToBytes(text), 'Base64 解码出的字节');
}

/* ---------- URL 编码 ---------- */

export function encodeUrlComponent(text: string): string {
  try {
    return encodeURIComponent(text);
  } catch {
    throw new CodecError('含有无法编码的字符（不成对的代理项）');
  }
}

export function decodeUrlComponent(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    throw new CodecError(
      '解码失败：% 后面必须跟两位十六进制数，而且整体要构成合法的 UTF-8 字节序列（例如 %E4%B8%AD）。请检查有没有写了一半的 %，或被截断的转义。'
    );
  }
}

/* ---------- Unicode 转义 ---------- */

function hex4(code: number): string {
  return code.toString(16).padStart(4, '0');
}

/**
 * 把非 ASCII 字符写成 \uXXXX；超出基本平面的字符拆成一对代理项。
 * 反斜杠总是写成 \\，keepAscii 为 true 时其余可打印 ASCII 字符保持原样。
 */
export function encodeUnicode(text: string, keepAscii = true): string {
  let out = '';
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    if (code === 0x5c) {
      out += '\\\\';
    } else if (keepAscii && code >= 0x20 && code <= 0x7e) {
      out += ch;
    } else if (code > 0xffff) {
      const offset = code - 0x10000;
      out += `\\u${hex4(0xd800 + (offset >> 10))}\\u${hex4(0xdc00 + (offset & 0x3ff))}`;
    } else {
      out += `\\u${hex4(code)}`;
    }
  }
  return out;
}

const UNICODE_ESCAPE = /^\\u([0-9a-fA-F]{4})/;
const CODE_POINT_ESCAPE = /^\\u\{([0-9a-fA-F]{1,6})\}/;

/**
 * 把 \uXXXX 与 \u{XXXXX} 还原成字符，代理对会合并成一个码点。
 * 不成对的代理项直接报错，避免产生无法显示的字符串。
 */
export function decodeUnicode(text: string): string {
  let out = '';
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch !== '\\') {
      out += ch;
      i += 1;
      continue;
    }
    if (i + 1 >= text.length) throw new CodecError('末尾有一个孤立的反斜杠');
    const next = text[i + 1];
    if (next === 'u') {
      const point = CODE_POINT_ESCAPE.exec(text.slice(i));
      if (point) {
        const code = parseInt(point[1], 16);
        if (code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) {
          throw new CodecError(`\\u{${point[1]}} 超出 Unicode 范围`);
        }
        out += String.fromCodePoint(code);
        i += point[0].length;
        continue;
      }
      const unit = UNICODE_ESCAPE.exec(text.slice(i));
      if (!unit) {
        throw new CodecError(`第 ${i + 1} 个字符处的 \\u 后面不是 4 位十六进制数`);
      }
      const high = parseInt(unit[1], 16);
      i += 6;
      if (high >= 0xd800 && high <= 0xdbff) {
        const low = UNICODE_ESCAPE.exec(text.slice(i));
        const lowCode = low ? parseInt(low[1], 16) : -1;
        if (lowCode < 0xdc00 || lowCode > 0xdfff) {
          throw new CodecError(`高代理项 \\u${unit[1]} 后面没有配对的低代理项`);
        }
        out += String.fromCharCode(high, lowCode);
        i += 6;
      } else if (high >= 0xdc00 && high <= 0xdfff) {
        throw new CodecError(`低代理项 \\u${unit[1]} 前面没有配对的高代理项`);
      } else {
        out += String.fromCharCode(high);
      }
      continue;
    }
    if (next === '\\') {
      out += '\\';
      i += 2;
      continue;
    }
    // 其他转义（如 \n）原样保留，只还原 \\ 与 \u
    out += ch + next;
    i += 2;
  }
  return out;
}

/* ---------- 哈希 ---------- */

export type HashAlgorithm = 'MD5' | 'SHA-1' | 'SHA-256' | 'SHA-384' | 'SHA-512';

export const HASH_ALGORITHMS: readonly HashAlgorithm[] = [
  'SHA-1',
  'SHA-256',
  'SHA-384',
  'SHA-512',
  'MD5'
];

/** 计算哈希时超过这个大小的文件直接拒绝，避免一次读进内存 */
export const HASH_FILE_MAX_BYTES = 256 * 1024 * 1024;

export interface HashResult {
  algorithm: HashAlgorithm;
  /** 小写十六进制 */
  hex: string;
  base64: string;
}

function subtle(): SubtleCrypto {
  const web = globalThis.crypto;
  if (!web || !web.subtle) {
    throw new CodecError('当前环境不支持 WebCrypto，请通过 HTTPS 或 localhost 打开页面');
  }
  return web.subtle;
}

export function toHex(bytes: Bytes, upper = false): string {
  let out = '';
  for (const byte of bytes) out += (byte < 16 ? '0' : '') + byte.toString(16);
  return upper ? out.toUpperCase() : out;
}

const MD5_SHIFTS = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
const MD5_K = new Int32Array(64);
for (let i = 0; i < 64; i += 1) {
  MD5_K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) | 0;
}

function rotateLeft(value: number, bits: number): number {
  return (value << bits) | (value >>> (32 - bits));
}

/** 自写的 MD5（RFC 1321），只用于校验文件是否一致，不能用于安全用途 */
export function md5(data: Bytes): Bytes {
  const padded = new Uint8Array(Math.ceil((data.length + 9) / 64) * 64);
  padded.set(data);
  padded[data.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 8, (data.length * 8) >>> 0, true);
  view.setUint32(padded.length - 4, Math.floor(data.length / 0x20000000), true);

  const block = new Int32Array(16);
  let a0 = 0x67452301;
  let b0 = 0xefcdab89;
  let c0 = 0x98badcfe;
  let d0 = 0x10325476;

  for (let offset = 0; offset < padded.length; offset += 64) {
    for (let i = 0; i < 16; i += 1) block[i] = view.getInt32(offset + i * 4, true);
    let a = a0;
    let b = b0;
    let c = c0;
    let d = d0;
    for (let i = 0; i < 64; i += 1) {
      let f: number;
      let g: number;
      if (i < 16) {
        f = (b & c) | (~b & d);
        g = i;
      } else if (i < 32) {
        f = (d & b) | (~d & c);
        g = (5 * i + 1) % 16;
      } else if (i < 48) {
        f = b ^ c ^ d;
        g = (3 * i + 5) % 16;
      } else {
        f = c ^ (b | ~d);
        g = (7 * i) % 16;
      }
      const previous = d;
      d = c;
      c = b;
      const sum = (a + f + MD5_K[i] + block[g]) | 0;
      b = (b + rotateLeft(sum, MD5_SHIFTS[(i >> 4) * 4 + (i & 3)])) | 0;
      a = previous;
    }
    a0 = (a0 + a) | 0;
    b0 = (b0 + b) | 0;
    c0 = (c0 + c) | 0;
    d0 = (d0 + d) | 0;
  }

  const out = new Uint8Array(16);
  const outView = new DataView(out.buffer);
  outView.setInt32(0, a0, true);
  outView.setInt32(4, b0, true);
  outView.setInt32(8, c0, true);
  outView.setInt32(12, d0, true);
  return out;
}

/** 计算一种哈希，同时给出十六进制与 Base64 */
export async function hashBytes(algorithm: HashAlgorithm, data: Bytes): Promise<HashResult> {
  let bytes: Bytes;
  if (algorithm === 'MD5') {
    bytes = md5(data);
  } else {
    bytes = new Uint8Array(await subtle().digest(algorithm, data));
  }
  return { algorithm, hex: toHex(bytes), base64: bytesToBase64(bytes) };
}

/* ---------- HMAC ---------- */

export type HmacAlgorithm = 'SHA-1' | 'SHA-256' | 'SHA-512';

export const HMAC_ALGORITHMS: readonly HmacAlgorithm[] = ['SHA-1', 'SHA-256', 'SHA-512'];

/** 密钥按 UTF-8 处理，输出小写十六进制 */
export async function hmacHex(
  algorithm: HmacAlgorithm,
  key: string,
  message: Bytes
): Promise<string> {
  const web = subtle();
  const cryptoKey = await web.importKey(
    'raw',
    utf8Encode(key),
    { name: 'HMAC', hash: algorithm },
    false,
    ['sign']
  );
  const signature = await web.sign('HMAC', cryptoKey, message);
  return toHex(new Uint8Array(signature));
}

/* ---------- JWT ---------- */

export type JwtTimeName = 'exp' | 'iat' | 'nbf';

export interface JwtTime {
  name: JwtTimeName;
  /** 原始秒数 */
  seconds: number;
  local: string;
  utc: string;
}

export interface JwtInfo {
  header: Record<string, unknown>;
  payload: Record<string, unknown>;
  headerText: string;
  payloadText: string;
  signature: string;
  alg: string;
  typ: string;
  issuer: string;
  subject: string;
  audience: string;
  times: JwtTime[];
  /** 没有 exp 时为 null */
  expired: boolean | null;
  /** 没有 nbf 时为 null */
  notYetValid: boolean | null;
}

function pad2(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

export function formatLocalTime(ms: number): string {
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return '超出可表示的时间范围';
  return (
    `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ` +
    `${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`
  );
}

function claimText(value: unknown): string {
  if (value === undefined || value === null) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) return value.map(claimText).join('、');
  return JSON.stringify(value) ?? '';
}

function parseJsonObject(bytes: Bytes, part: string): Record<string, unknown> {
  const text = utf8Decode(bytes, `${part} `);
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new CodecError(`${part}不是合法的 JSON`);
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new CodecError(`${part}应为 JSON 对象`);
  }
  return value as Record<string, unknown>;
}

const JWT_TIME_NAMES: readonly JwtTimeName[] = ['exp', 'nbf', 'iat'];

/** 只做解码，不校验签名 */
export function decodeJwt(token: string, now: number = Date.now()): JwtInfo {
  const text = token.trim().replace(/^Bearer\s+/i, '');
  const parts = text.split('.');
  if (parts.length !== 3) {
    throw new CodecError('JWT 应由 header.payload.signature 三段组成，用英文点号分隔');
  }
  let headerBytes: Bytes;
  let payloadBytes: Bytes;
  try {
    headerBytes = base64ToBytes(parts[0]);
    payloadBytes = base64ToBytes(parts[1]);
  } catch {
    throw new CodecError('header 或 payload 不是合法的 Base64（URL-safe）编码');
  }
  const header = parseJsonObject(headerBytes, 'header（头部）');
  const payload = parseJsonObject(payloadBytes, 'payload（载荷）');

  const times: JwtTime[] = [];
  let expired: boolean | null = null;
  let notYetValid: boolean | null = null;
  for (const name of JWT_TIME_NAMES) {
    const value = payload[name];
    if (typeof value !== 'number' || !Number.isFinite(value)) continue;
    const ms = value * 1000;
    const date = new Date(ms);
    times.push({
      name,
      seconds: value,
      local: formatLocalTime(ms),
      utc: Number.isNaN(date.getTime()) ? '' : date.toISOString()
    });
    if (name === 'exp') expired = now >= ms;
    if (name === 'nbf') notYetValid = now < ms;
  }

  return {
    header,
    payload,
    headerText: JSON.stringify(header, null, 2),
    payloadText: JSON.stringify(payload, null, 2),
    signature: parts[2],
    alg: claimText(header.alg),
    typ: claimText(header.typ),
    issuer: claimText(payload.iss),
    subject: claimText(payload.sub),
    audience: claimText(payload.aud),
    times,
    expired,
    notYetValid
  };
}

/* ---------- AES-GCM ---------- */

export const AES_PREFIX = 'AES-GCM';
export const PBKDF2_ITERATIONS = 210000;
const SALT_BYTES = 16;
const IV_BYTES = 12;
const TAG_BYTES = 16;

function randomBytes(length: number): Bytes {
  const web = globalThis.crypto;
  if (!web || !web.getRandomValues) {
    throw new CodecError('当前环境不支持 WebCrypto，请通过 HTTPS 或 localhost 打开页面');
  }
  return web.getRandomValues(new Uint8Array(length));
}

async function deriveKey(password: string, salt: Bytes): Promise<CryptoKey> {
  const web = subtle();
  const material = await web.importKey('raw', utf8Encode(password), 'PBKDF2', false, ['deriveKey']);
  return web.deriveKey(
    { name: 'PBKDF2', salt, iterations: PBKDF2_ITERATIONS, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

/** 密文格式：AES-GCM$<盐 Base64>$<IV Base64>$<密文 Base64> */
export async function aesEncrypt(plainText: string, password: string): Promise<string> {
  if (password === '') throw new CodecError('请输入口令');
  const salt = randomBytes(SALT_BYTES);
  const iv = randomBytes(IV_BYTES);
  const key = await deriveKey(password, salt);
  const cipher = await subtle().encrypt({ name: 'AES-GCM', iv }, key, utf8Encode(plainText));
  return [
    AES_PREFIX,
    bytesToBase64(salt),
    bytesToBase64(iv),
    bytesToBase64(new Uint8Array(cipher))
  ].join('$');
}

export async function aesDecrypt(token: string, password: string): Promise<string> {
  if (password === '') throw new CodecError('请输入口令');
  const parts = token.trim().split('$');
  if (parts.length !== 4 || parts[0] !== AES_PREFIX) {
    throw new CodecError('格式不对：应为 AES-GCM$盐$IV$密文 四段，用 $ 分隔');
  }
  let salt: Bytes;
  let iv: Bytes;
  let data: Bytes;
  try {
    salt = base64ToBytes(parts[1]);
    iv = base64ToBytes(parts[2]);
    data = base64ToBytes(parts[3]);
  } catch {
    throw new CodecError('数据损坏：盐、IV 或密文不是合法的 Base64');
  }
  if (salt.length !== SALT_BYTES || iv.length !== IV_BYTES) {
    throw new CodecError(`格式不对：盐应为 ${SALT_BYTES} 字节、IV 应为 ${IV_BYTES} 字节`);
  }
  if (data.length < TAG_BYTES) {
    throw new CodecError(`数据损坏：密文不足 ${TAG_BYTES} 字节，缺少 GCM 认证标签`);
  }
  const key = await deriveKey(password, salt);
  let plain: ArrayBuffer;
  try {
    plain = await subtle().decrypt({ name: 'AES-GCM', iv }, key, data);
  } catch {
    throw new CodecError('口令错误，或密文被改动、截断、损坏（认证标签校验失败，这两种情况无法区分）');
  }
  return utf8Decode(new Uint8Array(plain), '解密出的字节');
}

/* ---------- 进制转换与位运算 ---------- */

export type Radix = 2 | 8 | 10 | 16;

export const RADIXES: readonly Radix[] = [10, 16, 2, 8];

const RADIX_PREFIX: Record<Radix, string> = { 2: '0b', 8: '0o', 10: '', 16: '0x' };
const RADIX_DIGITS = '0123456789abcdef';
/** 位宽换算成各进制位数时每位占的比特数 */
const RADIX_BITS: Record<Radix, number> = { 2: 1, 8: 3, 10: 1, 16: 4 };

/** 位宽上限，防止无意义的大数运算 */
export const MAX_WIDTH = 4096;
/** 不限位宽时移位位数上限 */
export const MAX_SHIFT = 100000n;

/** 按指定进制解析整数，支持正负号、前缀（0x / 0b / 0o）以及空白、下划线、逗号分隔 */
export function parseBigInt(text: string, radix: Radix): bigint {
  let body = text.replace(/[\s_,]/g, '');
  if (body === '') throw new CodecError('请输入数值');
  let negative = false;
  if (body[0] === '+' || body[0] === '-') {
    negative = body[0] === '-';
    body = body.slice(1);
  }
  const prefix = RADIX_PREFIX[radix];
  if (prefix !== '' && body.slice(0, prefix.length).toLowerCase() === prefix) {
    body = body.slice(prefix.length);
  }
  if (body === '') throw new CodecError('只有符号或前缀，没有数字');

  const base = BigInt(radix);
  let value = 0n;
  for (const ch of body) {
    const digit = RADIX_DIGITS.indexOf(ch.toLowerCase());
    if (digit < 0 || digit >= radix) {
      throw new CodecError(`「${ch}」不是 ${radix} 进制数字`);
    }
    value = value * base + BigInt(digit);
  }
  return negative ? -value : value;
}

/** 数值能否用 width 位有符号补码表示；width 为 0 表示不限 */
export function fitsWidth(value: bigint, width: number): boolean {
  if (width <= 0) return true;
  const limit = 1n << BigInt(width - 1);
  return value >= -limit && value < limit;
}

/**
 * 输出指定进制的字符串。
 * 给了位宽且数值在范围内时，二 / 八 / 十六进制按位宽补零（负数用补码表示），十进制仍是带符号的数值。
 */
export function formatRadix(value: bigint, radix: Radix, width = 0): string {
  if (width > 0 && radix !== 10 && fitsWidth(value, width)) {
    const bits = value & ((1n << BigInt(width)) - 1n);
    return bits.toString(radix).padStart(Math.ceil(width / RADIX_BITS[radix]), '0');
  }
  return value.toString(radix);
}

export type BitwiseOp = 'and' | 'or' | 'xor' | 'not' | 'shl' | 'shr';

/** 取 width 位补码并按有符号数解释 */
function toSigned(value: bigint, width: number): bigint {
  const size = 1n << BigInt(width);
  const masked = value & (size - 1n);
  return masked >= size >> 1n ? masked - size : masked;
}

/**
 * 位运算。不限位宽时按 BigInt 的补码语义运算，右移是算术右移；
 * 给了位宽时两个操作数和结果都按该位宽的有符号补码处理。
 * 移位时 b 是位数，位数不小于位宽时结果为 0（右移负数为 -1）。
 */
export function bitwise(op: BitwiseOp, a: bigint, b: bigint, width = 0): bigint {
  const wrap = (value: bigint): bigint => (width > 0 ? toSigned(value, width) : value);
  const left = wrap(a);
  const right = wrap(b);
  switch (op) {
    case 'and':
      return wrap(left & right);
    case 'or':
      return wrap(left | right);
    case 'xor':
      return wrap(left ^ right);
    case 'not':
      return wrap(~left);
    case 'shl':
    case 'shr': {
      if (b < 0n) throw new CodecError('移位位数不能为负数');
      if (width > 0 && b >= BigInt(width)) return op === 'shl' ? 0n : left < 0n ? -1n : 0n;
      if (b > MAX_SHIFT) throw new CodecError(`移位位数过大（最多 ${MAX_SHIFT} 位）`);
      return wrap(op === 'shl' ? left << b : left >> b);
    }
  }
}
