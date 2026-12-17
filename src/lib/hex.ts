/** 十六进制查看器最多读取的字节数；超过这个大小的文件只读前一部分 */
export const MAX_VIEW_BYTES = 8 * 1024 * 1024;

/** 每行多少字节 */
export const BYTES_PER_ROW = 16;

/** 每页显示多少行，一页 4 KB */
export const ROWS_PER_PAGE = 256;

/** 搜索最多返回多少处匹配 */
export const MAX_MATCHES = 500;

/** 计算哈希时每次读入多少字节 */
export const HASH_CHUNK_BYTES = 2 * 1024 * 1024;

/** 计算哈希时能读入的最大文件：整个文件都要放进内存 */
export const MAX_HASH_BYTES = 1024 * 1024 * 1024;

/** 一行十六进制：偏移、每字节的两位十六进制、对应的 ASCII 字符 */
export type HexRow = {
  offset: number;
  hex: string[];
  ascii: string[];
};

export type HashKind = 'sha1' | 'sha256' | 'sha512' | 'md5' | 'crc32';

export type HashEntry = {
  kind: HashKind;
  label: string;
  value: string;
};

/** 提供哪些哈希算法，以及各自的说明 */
export const HASH_KINDS: Array<{ kind: HashKind; label: string; note: string }> = [
  { kind: 'sha1', label: 'SHA-1', note: '已不推荐用于安全用途，常用于和旧系统比对文件' },
  { kind: 'sha256', label: 'SHA-256', note: '目前最常用的文件校验算法' },
  { kind: 'sha512', label: 'SHA-512', note: '更长，安全性更高' },
  { kind: 'md5', label: 'MD5', note: '本页面自行实现，仅用于校验文件是否一致，不能用于安全用途' },
  { kind: 'crc32', label: 'CRC32', note: '很短的校验值，常见于压缩包与网络协议' }
];

/** 期望值比对的结果 */
export type ExpectedResult = {
  state: 'empty' | 'match' | 'mismatch' | 'unknown';
  text: string;
};

/** 偏移显示成 8 位十六进制 */
export function formatOffset(offset: number): string {
  return offset.toString(16).toUpperCase().padStart(8, '0');
}

/** 把 [start, end) 之间的字节排成十六进制行，行的起点对齐到 16 字节 */
export function buildHexRows(bytes: Uint8Array, start: number, end: number): HexRow[] {
  const rows: HexRow[] = [];
  const from = Math.max(0, Math.floor(start / BYTES_PER_ROW) * BYTES_PER_ROW);
  const to = Math.min(end, bytes.length);
  for (let offset = from; offset < to; offset += BYTES_PER_ROW) {
    const stop = Math.min(offset + BYTES_PER_ROW, to);
    const hex: string[] = [];
    const ascii: string[] = [];
    for (let i = offset; i < stop; i++) {
      const value = bytes[i];
      hex.push(value.toString(16).toUpperCase().padStart(2, '0'));
      // 只显示可打印的 ASCII，其余用点代替
      ascii.push(value >= 0x20 && value <= 0x7e ? String.fromCharCode(value) : '.');
    }
    rows.push({ offset, hex, ascii });
  }
  return rows;
}

/** 把 "4d 5a 90 00"、"4D5A"、"0x4D,0x5A" 这类写法解析成字节；不是合法的十六进制时返回 null */
export function parseHexPattern(text: string): Uint8Array | null {
  // 十六进制里没有 x，所以可以去掉所有 0x 前缀和分隔符
  const cleaned = text
    .trim()
    .replace(/[\s,:_-]/g, '')
    .replace(/0[xX]/g, '');
  if (cleaned.length < 2 || cleaned.length % 2 !== 0) return null;
  if (!/^[0-9a-fA-F]+$/.test(cleaned)) return null;
  const bytes = new Uint8Array(cleaned.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = Number.parseInt(cleaned.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

/** 文本按 UTF-8 编码成字节 */
export function encodeSearchText(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

/** 在 haystack 里找出 needle 出现的全部位置，最多返回 limit 个 */
export function findAll(haystack: Uint8Array, needle: Uint8Array, limit: number): number[] {
  const hits: number[] = [];
  if (needle.length === 0) return hits;
  const last = haystack.length - needle.length;
  const first = needle[0];
  for (let i = 0; i <= last; i++) {
    if (haystack[i] !== first) continue;
    let matched = true;
    for (let j = 1; j < needle.length; j++) {
      if (haystack[i + j] !== needle[j]) {
        matched = false;
        break;
      }
    }
    if (matched) {
      hits.push(i);
      if (hits.length >= limit) break;
    }
  }
  return hits;
}

/** 把跳转目标解析成偏移：支持十进制和 0x 开头的十六进制；超出已读取范围时返回 null */
export function parseOffset(text: string, limit: number): number | null {
  const trimmed = text.trim().toLowerCase();
  if (trimmed === '') return null;
  let value: number;
  if (/^0x[0-9a-f]+$/.test(trimmed)) {
    value = Number.parseInt(trimmed.slice(2), 16);
  } else if (/^\d+$/.test(trimmed)) {
    value = Number(trimmed);
  } else {
    return null;
  }
  if (!Number.isSafeInteger(value) || value < 0 || value >= limit) return null;
  return value;
}

/** 只读文件开头的若干字节，用于十六进制查看 */
export async function readHead(
  file: File,
  limit: number = MAX_VIEW_BYTES
): Promise<{ bytes: Uint8Array; truncated: boolean }> {
  const size = Math.min(file.size, limit);
  const bytes = new Uint8Array(await file.slice(0, size).arrayBuffer());
  return { bytes, truncated: file.size > size };
}

/** 分块把整个文件读进内存，每读一块回调一次进度（0 到 1） */
export async function readFileBytes(
  file: File,
  onProgress?: (ratio: number) => void
): Promise<Uint8Array<ArrayBuffer>> {
  if (file.size > MAX_HASH_BYTES) {
    throw new Error(`文件超过 ${formatSize(MAX_HASH_BYTES)}，浏览器内存可能不够，请换一个较小的文件。`);
  }
  const bytes = new Uint8Array(file.size);
  let offset = 0;
  if (file.size === 0) onProgress?.(1);
  while (offset < file.size) {
    const end = Math.min(offset + HASH_CHUNK_BYTES, file.size);
    const chunk = new Uint8Array(await file.slice(offset, end).arrayBuffer());
    bytes.set(chunk, offset);
    offset = end;
    onProgress?.(offset / file.size);
  }
  return bytes;
}

/** 字节转成小写十六进制字符串 */
export function hexString(bytes: Uint8Array): string {
  let text = '';
  for (let i = 0; i < bytes.length; i++) {
    text += bytes[i].toString(16).padStart(2, '0');
  }
  return text;
}

/** 文件大小显示成人类易读的形式 */
export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} 字节`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

// 每个字节的循环左移位数
const MD5_SHIFTS = [
  7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14,
  20, 5, 9, 14, 20, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 6, 10, 15, 21, 6, 10,
  15, 21, 6, 10, 15, 21, 6, 10, 15, 21
];

// 每一步用的常数，取 sin 的绝对值乘 2 的 32 次方
const MD5_CONSTANTS = (() => {
  const table = new Uint32Array(64);
  for (let i = 0; i < 64; i++) {
    table[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) >>> 0;
  }
  return table;
})();

/**
 * MD5 摘要，自行实现，仅用于校验文件是否一致。
 * MD5 已被攻破，不能用于安全用途；需要安全性时请用 SHA-256。
 */
export function md5(bytes: Uint8Array): string {
  // 原始长度（字节）后面补一个 0x80、若干个 0，再加 8 字节的比特长度，总长凑成 64 的倍数
  const total = Math.ceil((bytes.length + 9) / 64) * 64;
  const data = new Uint8Array(total);
  data.set(bytes);
  data[bytes.length] = 0x80;
  const view = new DataView(data.buffer);
  const bitLength = bytes.length * 8;
  view.setUint32(total - 8, bitLength >>> 0, true);
  view.setUint32(total - 4, Math.floor(bitLength / 4294967296) >>> 0, true);

  let a0 = 0x67452301;
  let b0 = 0xefcdab89;
  let c0 = 0x98badcfe;
  let d0 = 0x10325476;
  const words = new Uint32Array(16);

  for (let chunk = 0; chunk < total; chunk += 64) {
    for (let i = 0; i < 16; i++) words[i] = view.getUint32(chunk + i * 4, true);
    let a = a0;
    let b = b0;
    let c = c0;
    let d = d0;
    for (let i = 0; i < 64; i++) {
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
      const sum = (f + a + MD5_CONSTANTS[i] + words[g]) >>> 0;
      const shift = MD5_SHIFTS[i];
      const rotated = ((sum << shift) | (sum >>> (32 - shift))) >>> 0;
      a = d;
      d = c;
      c = b;
      b = (b + rotated) >>> 0;
    }
    a0 = (a0 + a) >>> 0;
    b0 = (b0 + b) >>> 0;
    c0 = (c0 + c) >>> 0;
    d0 = (d0 + d) >>> 0;
  }

  // 四个 32 位结果按小端序输出
  const out = new Uint8Array(16);
  const result = new DataView(out.buffer);
  result.setUint32(0, a0, true);
  result.setUint32(4, b0, true);
  result.setUint32(8, c0, true);
  result.setUint32(12, d0, true);
  return hexString(out);
}

// CRC32 用的查表：多项式 0xEDB88320
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let value = i;
    for (let bit = 0; bit < 8; bit++) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[i] = value >>> 0;
  }
  return table;
})();

/** CRC32 校验值，输出 8 位小写十六进制 */
export function crc32(bytes: Uint8Array): string {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return ((crc ^ 0xffffffff) >>> 0).toString(16).padStart(8, '0');
}

const DIGEST_NAMES: Record<'sha1' | 'sha256' | 'sha512', string> = {
  sha1: 'SHA-1',
  sha256: 'SHA-256',
  sha512: 'SHA-512'
};

/** 计算指定算法的哈希值，输出小写十六进制 */
export async function computeHash(
  kind: HashKind,
  bytes: Uint8Array<ArrayBuffer>
): Promise<string> {
  if (kind === 'md5') return md5(bytes);
  if (kind === 'crc32') return crc32(bytes);
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('当前环境不支持 Web Crypto（需要 HTTPS 或 localhost），无法计算 SHA 系列哈希。');
  }
  const digest = await subtle.digest(DIGEST_NAMES[kind], bytes);
  return hexString(new Uint8Array(digest));
}

/** 把用户填的期望值和算出的结果比对；各种算法的长度互不相同，据此判断是哪一种 */
export function compareExpected(expected: string, results: HashEntry[]): ExpectedResult {
  const cleaned = expected.trim().replace(/[\s:-]/g, '').toLowerCase();
  if (cleaned === '') return { state: 'empty', text: '' };
  const hit = results.find((entry) => entry.value.toLowerCase() === cleaned);
  if (hit) return { state: 'match', text: `与 ${hit.label} 的结果一致。` };
  const sameLength = results.find((entry) => entry.value.length === cleaned.length);
  if (!sameLength) {
    return {
      state: 'unknown',
      text: `期望值有 ${cleaned.length} 位，和已算出的任何一种哈希的长度都不符。`
    };
  }
  return { state: 'mismatch', text: `与 ${sameLength.label} 的结果不一致。` };
}
