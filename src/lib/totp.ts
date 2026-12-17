/**
 * TOTP（基于时间的一次性口令）纯逻辑：Base32 解码、otpauth 链接解析、验证码生成。
 * 不依赖 React，全部在浏览器本地计算。
 */

export type TotpAlgorithm = 'SHA1' | 'SHA256' | 'SHA512';

export type TotpSecret = {
  /** 解码后的密钥字节 */
  key: Uint8Array;
  /** 规范化后的 Base32 文本，只用于展示 */
  secretText: string;
  /** 验证码位数 */
  digits: number;
  /** 周期（秒） */
  period: number;
  algorithm: TotpAlgorithm;
  /** 签发方，来自 otpauth 链接 */
  issuer: string;
  /** 账号，来自 otpauth 链接 */
  account: string;
  /** 输入是否为 otpauth:// 链接 */
  fromUri: boolean;
};

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

const HASH_NAMES: Record<TotpAlgorithm, string> = {
  SHA1: 'SHA-1',
  SHA256: 'SHA-256',
  SHA512: 'SHA-512'
};

/** 去掉空白、连字符、下划线和填充字符后的 Base32 文本 */
export function normalizeBase32(input: string): string {
  return input.replace(/[\s\-_]/g, '').toUpperCase().replace(/=+$/, '');
}

/** Base32 解码，出错时抛出带中文提示的 Error */
export function base32Decode(input: string): Uint8Array {
  const text = normalizeBase32(input);
  if (text === '') throw new Error('密钥为空');
  const out: number[] = [];
  let bits = 0;
  let value = 0;
  for (const char of text) {
    const index = BASE32_ALPHABET.indexOf(char);
    if (index < 0) {
      throw new Error(`密钥含有无效字符「${char}」，Base32 只允许 A–Z 和 2–7。`);
    }
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Uint8Array.from(out);
}

function parseAlgorithm(raw: string | null): TotpAlgorithm {
  if (raw === null) return 'SHA1';
  const text = raw.trim().toUpperCase();
  if (text === 'SHA1' || text === 'SHA256' || text === 'SHA512') return text;
  throw new Error('algorithm 参数只能是 SHA1、SHA256 或 SHA512。');
}

function parseOtpauth(input: string): TotpSecret {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw new Error('otpauth 链接格式不正确，请检查是否粘贴完整。');
  }
  if (url.protocol.toLowerCase() !== 'otpauth:') {
    throw new Error('只支持 otpauth:// 链接。');
  }
  const kind = url.host.toLowerCase();
  if (kind !== 'totp') {
    throw new Error(
      kind === 'hotp' ? '暂不支持 HOTP（基于计数）链接。' : 'otpauth 链接的类型必须是 totp。'
    );
  }

  const rawPath = url.pathname.replace(/^\//, '');
  let label = rawPath;
  try {
    label = decodeURIComponent(rawPath);
  } catch {
    // 标签不是合法百分号编码时按原样使用
  }
  const colon = label.indexOf(':');
  const labelIssuer = colon >= 0 ? label.slice(0, colon).trim() : '';
  const account = (colon >= 0 ? label.slice(colon + 1) : label).trim();

  const params = url.searchParams;
  const secretParam = params.get('secret') ?? '';
  if (secretParam.trim() === '') throw new Error('otpauth 链接缺少 secret 参数。');
  const key = base32Decode(secretParam);
  if (key.length < 5) throw new Error('密钥太短，请检查链接里的 secret 是否完整。');

  let digits = 6;
  const digitsParam = params.get('digits');
  if (digitsParam !== null) {
    const value = Number(digitsParam);
    if (!Number.isInteger(value) || value < 6 || value > 10) {
      throw new Error('digits 参数必须是 6 到 10 之间的整数。');
    }
    digits = value;
  }

  let period = 30;
  const periodParam = params.get('period');
  if (periodParam !== null) {
    const value = Number(periodParam);
    if (!Number.isInteger(value) || value < 1 || value > 600) {
      throw new Error('period 参数必须是 1 到 600 之间的整数（秒）。');
    }
    period = value;
  }

  const issuer = (params.get('issuer') ?? '').trim() || labelIssuer;

  return {
    key,
    secretText: normalizeBase32(secretParam),
    digits,
    period,
    algorithm: parseAlgorithm(params.get('algorithm')),
    issuer,
    account,
    fromUri: true
  };
}

/**
 * 解析用户输入：Base32 密钥或 otpauth://totp 链接。
 * 出错时抛出 Error，message 是给用户看的中文提示。
 */
export function parseTotpInput(input: string): TotpSecret {
  const text = input.trim();
  if (text === '') throw new Error('请输入 Base32 密钥或 otpauth:// 链接。');
  if (/^otpauth:/i.test(text)) return parseOtpauth(text);

  const key = base32Decode(text);
  if (key.length < 5) throw new Error('密钥太短，请检查是否粘贴完整（一般至少 16 个字符）。');
  return {
    key,
    secretText: normalizeBase32(text),
    digits: 6,
    period: 30,
    algorithm: 'SHA1',
    issuer: '',
    account: '',
    fromUri: false
  };
}

/** 某个时间点所在的计数器值 */
export function counterOf(period: number, timeMs: number): number {
  return Math.floor(timeMs / 1000 / period);
}

/** 距离下一个周期还剩多少秒 */
export function secondsRemaining(period: number, timeMs: number): number {
  const elapsed = ((Math.floor(timeMs / 1000) % period) + period) % period;
  return period - elapsed;
}

/** 把验证码按三位一组分开，方便核对 */
export function splitCode(code: string): string {
  return code.replace(/(\d{3})(?=\d)/g, '$1 ');
}

/** 生成指定时间点的验证码 */
export async function generateTotp(secret: TotpSecret, timeMs: number): Promise<string> {
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    throw new Error('当前环境不支持 WebCrypto（需要 HTTPS 或 localhost），无法生成验证码。');
  }
  const counter = counterOf(secret.period, timeMs);
  const data = new Uint8Array(8);
  let rest = counter;
  for (let i = 7; i >= 0; i -= 1) {
    data[i] = rest % 256;
    rest = Math.floor(rest / 256);
  }

  const key = await crypto.subtle.importKey(
    'raw',
    new Uint8Array(secret.key),
    { name: 'HMAC', hash: { name: HASH_NAMES[secret.algorithm] } },
    false,
    ['sign']
  );
  const hash = new Uint8Array(await crypto.subtle.sign('HMAC', key, data));

  const offset = hash[hash.length - 1] & 0x0f;
  const binary =
    ((hash[offset] & 0x7f) << 24) |
    (hash[offset + 1] << 16) |
    (hash[offset + 2] << 8) |
    hash[offset + 3];
  const code = binary % 10 ** secret.digits;
  return String(code).padStart(secret.digits, '0');
}
