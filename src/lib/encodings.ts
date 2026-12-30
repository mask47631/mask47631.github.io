/**
 * 编码与哈希之外的补充编码：Base32、Base58、Base85（RFC 1924）、
 * 摩尔斯电码、Punycode 与凯撒移位。全部在本地完成。
 */

import { CodecError, utf8Decode, utf8Encode, type Bytes } from './codec';

/* ---------- Base32（RFC 4648） ---------- */

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const BASE32_VALUES = new Int8Array(128).fill(-1);
for (let i = 0; i < BASE32_ALPHABET.length; i += 1) {
  BASE32_VALUES[BASE32_ALPHABET.charCodeAt(i)] = i;
  // 解码时同时接受小写
  BASE32_VALUES[BASE32_ALPHABET.toLowerCase().charCodeAt(i)] = i;
}

export function bytesToBase32(bytes: Bytes): string {
  let out = '';
  let value = 0;
  let bits = 0;
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
    value &= (1 << bits) - 1;
  }
  if (bits > 0) out += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  while (out.length % 8 !== 0) out += '=';
  return out;
}

export function base32ToBytes(text: string): Bytes {
  const body = text.replace(/\s+/g, '').replace(/=+$/, '').toUpperCase();
  if (body === '') return new Uint8Array(0);
  const out: number[] = [];
  let value = 0;
  let bits = 0;
  for (const ch of body) {
    const code = ch.charCodeAt(0);
    const digit = code < 128 ? BASE32_VALUES[code] : -1;
    if (digit < 0) throw new CodecError(`含有非 Base32 字符「${ch}」`);
    value = (value << 5) | digit;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      out.push((value >>> bits) & 0xff);
      value &= (1 << bits) - 1;
    }
  }
  return new Uint8Array(out);
}

export function encodeBase32(text: string): string {
  return bytesToBase32(utf8Encode(text));
}

export function decodeBase32(text: string): string {
  return utf8Decode(base32ToBytes(text), 'Base32 解码出的字节');
}

/* ---------- Base58（比特币字母表） ---------- */

const BASE58_ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const BASE58_VALUES = new Int8Array(128).fill(-1);
for (let i = 0; i < BASE58_ALPHABET.length; i += 1) {
  BASE58_VALUES[BASE58_ALPHABET.charCodeAt(i)] = i;
}

export function bytesToBase58(bytes: Bytes): string {
  let zeros = 0;
  while (zeros < bytes.length && bytes[zeros] === 0) zeros += 1;
  if (zeros === bytes.length) return '1'.repeat(zeros);

  const digits: number[] = [0];
  for (let i = zeros; i < bytes.length; i += 1) {
    let carry = bytes[i];
    for (let j = 0; j < digits.length; j += 1) {
      carry += digits[j] << 8;
      digits[j] = carry % 58;
      carry = Math.floor(carry / 58);
    }
    while (carry > 0) {
      digits.push(carry % 58);
      carry = Math.floor(carry / 58);
    }
  }
  let out = '1'.repeat(zeros);
  for (let i = digits.length - 1; i >= 0; i -= 1) out += BASE58_ALPHABET[digits[i]];
  return out;
}

export function base58ToBytes(text: string): Bytes {
  const body = text.replace(/\s+/g, '');
  if (body === '') return new Uint8Array(0);
  let zeros = 0;
  while (zeros < body.length && body[zeros] === '1') zeros += 1;

  const bytes: number[] = [];
  for (let i = zeros; i < body.length; i += 1) {
    const ch = body[i];
    const code = ch.charCodeAt(0);
    const digit = code < 128 ? BASE58_VALUES[code] : -1;
    if (digit < 0) throw new CodecError(`含有非 Base58 字符「${ch}」`);
    let carry = digit;
    for (let j = 0; j < bytes.length; j += 1) {
      carry += bytes[j] * 58;
      bytes[j] = carry & 0xff;
      carry >>= 8;
    }
    while (carry > 0) {
      bytes.push(carry & 0xff);
      carry >>= 8;
    }
  }
  const out = new Uint8Array(zeros + bytes.length);
  for (let i = 0; i < bytes.length; i += 1) out[zeros + i] = bytes[bytes.length - 1 - i];
  return out;
}

export function encodeBase58(text: string): string {
  return bytesToBase58(utf8Encode(text));
}

export function decodeBase58(text: string): string {
  return utf8Decode(base58ToBytes(text), 'Base58 解码出的字节');
}

/* ---------- Base85（RFC 1924） ---------- */

const BASE85_ALPHABET =
  '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz!#$%&()*+-;<=>?@^_`{|}~';
const BASE85_VALUES = new Int8Array(128).fill(-1);
for (let i = 0; i < BASE85_ALPHABET.length; i += 1) {
  BASE85_VALUES[BASE85_ALPHABET.charCodeAt(i)] = i;
}

/** 每 5 个字符表示 4 个字节；末尾不足 4 字节时按零补齐再截掉多余字符 */
export function bytesToBase85(bytes: Bytes): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 4) {
    const size = Math.min(4, bytes.length - i);
    let value = 0;
    for (let j = 0; j < 4; j += 1) value = value * 256 + (j < size ? bytes[i + j] : 0);
    const chars: string[] = new Array(5);
    for (let j = 4; j >= 0; j -= 1) {
      chars[j] = BASE85_ALPHABET[value % 85];
      value = Math.floor(value / 85);
    }
    out += chars.slice(0, Math.ceil((size * 5) / 4)).join('');
  }
  return out;
}

export function base85ToBytes(text: string): Bytes {
  const body = text.replace(/\s+/g, '');
  if (body === '') return new Uint8Array(0);
  if (body.length % 5 === 1) {
    throw new CodecError('Base85 长度不对：有效长度除以 5 的余数只能是 0、2、3、4');
  }
  const outLength = Math.floor((body.length * 4) / 5);
  const padded = body + '~'.repeat((5 - (body.length % 5)) % 5);
  const out: number[] = [];
  for (let i = 0; i < padded.length; i += 5) {
    let value = 0;
    for (let j = 0; j < 5; j += 1) {
      const ch = padded[i + j];
      const code = ch.charCodeAt(0);
      const digit = code < 128 ? BASE85_VALUES[code] : -1;
      if (digit < 0) throw new CodecError(`含有非 Base85 字符「${ch}」`);
      value = value * 85 + digit;
    }
    if (value > 0xffffffff) throw new CodecError('Base85 数据无效：分组超出 32 位范围');
    out.push((value >>> 24) & 0xff, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff);
  }
  return new Uint8Array(out.slice(0, outLength));
}

export function encodeBase85(text: string): string {
  return bytesToBase85(utf8Encode(text));
}

export function decodeBase85(text: string): string {
  return utf8Decode(base85ToBytes(text), 'Base85 解码出的字节');
}

/* ---------- 摩尔斯电码 ---------- */

const MORSE_MAP: Record<string, string> = {
  A: '.-',
  B: '-...',
  C: '-.-.',
  D: '-..',
  E: '.',
  F: '..-.',
  G: '--.',
  H: '....',
  I: '..',
  J: '.---',
  K: '-.-',
  L: '.-..',
  M: '--',
  N: '-.',
  O: '---',
  P: '.--.',
  Q: '--.-',
  R: '.-.',
  S: '...',
  T: '-',
  U: '..-',
  V: '...-',
  W: '.--',
  X: '-..-',
  Y: '-.--',
  Z: '--..',
  '0': '-----',
  '1': '.----',
  '2': '..---',
  '3': '...--',
  '4': '....-',
  '5': '.....',
  '6': '-....',
  '7': '--...',
  '8': '---..',
  '9': '----.',
  '.': '.-.-.-',
  ',': '--..--',
  '?': '..--..',
  "'": '.----.',
  '!': '-.-.--',
  '/': '-..-.',
  '(': '-.--.',
  ')': '-.--.-',
  '&': '.-...',
  ':': '---...',
  ';': '-.-.-.',
  '=': '-...-',
  '+': '.-.-.',
  '-': '-....-',
  _: '..--.-',
  '"': '.-..-.',
  $: '...-..-',
  '@': '.--.-.'
};

const MORSE_REVERSE: Record<string, string> = {};
for (const [char, code] of Object.entries(MORSE_MAP)) MORSE_REVERSE[code] = char;

/** 字母之间用空格分隔，单词之间用 / 分隔 */
export function encodeMorse(text: string): string {
  const words = text.trim().toUpperCase().split(/\s+/).filter((word) => word !== '');
  if (words.length === 0) throw new CodecError('请输入内容');
  return words
    .map((word) =>
      Array.from(word)
        .map((ch) => {
          const code = MORSE_MAP[ch];
          if (!code) throw new CodecError(`摩尔斯电码不支持字符「${ch}」`);
          return code;
        })
        .join(' ')
    )
    .join(' / ');
}

export function decodeMorse(text: string): string {
  const body = text.trim().replace(/\|/g, '/');
  if (body === '') throw new CodecError('请输入摩尔斯电码');
  return body
    .split('/')
    .map((word) =>
      word
        .trim()
        .split(/\s+/)
        .filter((code) => code !== '')
        .map((code) => {
          const char = MORSE_REVERSE[code];
          if (!char) throw new CodecError(`无法识别的摩尔斯码「${code}」`);
          return char;
        })
        .join('')
    )
    .filter((word) => word !== '')
    .join(' ');
}

/* ---------- Punycode（RFC 3492） ---------- */

const PUNY_BASE = 36;
const PUNY_TMIN = 1;
const PUNY_TMAX = 26;
const PUNY_SKEW = 38;
const PUNY_DAMP = 700;
const PUNY_INITIAL_BIAS = 72;
const PUNY_INITIAL_N = 128;
const PUNY_MAX_INT = 2147483647;

function punyAdapt(delta: number, numPoints: number, firstTime: boolean): number {
  let value = firstTime ? Math.floor(delta / PUNY_DAMP) : delta >> 1;
  value += Math.floor(value / numPoints);
  let k = 0;
  while (value > ((PUNY_BASE - PUNY_TMIN) * PUNY_TMAX) >> 1) {
    value = Math.floor(value / (PUNY_BASE - PUNY_TMIN));
    k += PUNY_BASE;
  }
  return k + Math.floor(((PUNY_BASE - PUNY_TMIN + 1) * value) / (value + PUNY_SKEW));
}

function punyDigitToChar(digit: number): string {
  return String.fromCharCode(digit + 22 + 75 * (digit < 26 ? 1 : 0));
}

function punyCharToDigit(code: number): number {
  if (code >= 0x30 && code <= 0x39) return code - 22;
  if (code >= 0x61 && code <= 0x7a) return code - 97;
  if (code >= 0x41 && code <= 0x5a) return code - 65;
  return -1;
}

export function punycodeEncode(input: string): string {
  const codePoints = Array.from(input).map((ch) => ch.codePointAt(0) ?? 0);
  let output = '';
  for (const code of codePoints) if (code < 0x80) output += String.fromCharCode(code);
  const basicLength = output.length;
  let handled = basicLength;
  if (basicLength > 0) output += '-';

  let n = PUNY_INITIAL_N;
  let delta = 0;
  let bias = PUNY_INITIAL_BIAS;

  while (handled < codePoints.length) {
    let m = PUNY_MAX_INT;
    for (const code of codePoints) if (code >= n && code < m) m = code;
    if (m - n > Math.floor((PUNY_MAX_INT - delta) / (handled + 1))) {
      throw new CodecError('Punycode 编码溢出');
    }
    delta += (m - n) * (handled + 1);
    n = m;
    for (const code of codePoints) {
      if (code < n) {
        delta += 1;
        if (delta > PUNY_MAX_INT) throw new CodecError('Punycode 编码溢出');
      } else if (code === n) {
        let q = delta;
        for (let k = PUNY_BASE; ; k += PUNY_BASE) {
          const t = k <= bias ? PUNY_TMIN : k >= bias + PUNY_TMAX ? PUNY_TMAX : k - bias;
          if (q < t) break;
          const baseMinusT = PUNY_BASE - t;
          output += punyDigitToChar(t + ((q - t) % baseMinusT));
          q = Math.floor((q - t) / baseMinusT);
        }
        output += punyDigitToChar(q);
        bias = punyAdapt(delta, handled + 1, handled === basicLength);
        delta = 0;
        handled += 1;
      }
    }
    delta += 1;
    n += 1;
  }
  return output;
}

export function punycodeDecode(input: string): string {
  const text = input.trim().replace(/^xn--/i, '');
  if (text === '') throw new CodecError('请输入要解码的 Punycode');
  const codePoints = Array.from(text).map((ch) => ch.charCodeAt(0));
  const output: number[] = [];
  let start = 0;
  const delimiter = text.lastIndexOf('-');
  if (delimiter >= 0) {
    for (let i = 0; i < delimiter; i += 1) {
      if (codePoints[i] >= 0x80) throw new CodecError('Punycode 的基本部分只能是 ASCII 字符');
      output.push(codePoints[i]);
    }
    start = delimiter + 1;
  }

  let n = PUNY_INITIAL_N;
  let i = 0;
  let bias = PUNY_INITIAL_BIAS;
  let index = start;

  while (index < text.length) {
    const oldI = i;
    let w = 1;
    for (let k = PUNY_BASE; ; k += PUNY_BASE) {
      if (index >= text.length) throw new CodecError('Punycode 输入不完整');
      const digit = punyCharToDigit(text.charCodeAt(index));
      index += 1;
      if (digit < 0) throw new CodecError('Punycode 含有无法识别的字符');
      if (digit > Math.floor((PUNY_MAX_INT - i) / w)) throw new CodecError('Punycode 解码溢出');
      i += digit * w;
      const t = k <= bias ? PUNY_TMIN : k >= bias + PUNY_TMAX ? PUNY_TMAX : k - bias;
      if (digit < t) break;
      const baseMinusT = PUNY_BASE - t;
      if (w > Math.floor(PUNY_MAX_INT / baseMinusT)) throw new CodecError('Punycode 解码溢出');
      w *= baseMinusT;
    }
    const out = output.length + 1;
    bias = punyAdapt(i - oldI, out, oldI === 0);
    n += Math.floor(i / out);
    i %= out;
    if (n > 0x10ffff) throw new CodecError('Punycode 解码结果超出 Unicode 范围');
    output.splice(i, 0, n);
    i += 1;
  }
  return String.fromCodePoint(...output);
}

export function encodePunycode(text: string): string {
  return punycodeEncode(text);
}

export function decodePunycode(text: string): string {
  return punycodeDecode(text);
}

/* ---------- 凯撒移位 ---------- */

/** 只移动 A-Z 与 a-z，其他字符原样保留；shift 可为负数 */
export function caesarShift(text: string, shift: number): string {
  const offset = ((shift % 26) + 26) % 26;
  let out = '';
  for (const ch of text) {
    const code = ch.charCodeAt(0);
    if (code >= 65 && code <= 90) {
      out += String.fromCharCode(((code - 65 + offset) % 26) + 65);
    } else if (code >= 97 && code <= 122) {
      out += String.fromCharCode(((code - 97 + offset) % 26) + 97);
    } else {
      out += ch;
    }
  }
  return out;
}
