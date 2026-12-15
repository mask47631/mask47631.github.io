export type TimestampUnit = 'auto' | 's' | 'ms';

export type TimestampInfo = {
  /** 本地时间，YYYY-MM-DD HH:mm:ss */
  local: string;
  /** UTC 时间，ISO 格式 */
  utc: string;
  weekday: string;
  /** 相对当前时间的描述 */
  relative: string;
  /** 时区偏移，UTC+08:00 */
  offset: string;
};

const WEEKDAYS = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
const MAX_MS = 8.64e15;

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

// 自动判断：10 位及以下按秒，11 位及以上按毫秒
export function parseTimestamp(input: string, unit: TimestampUnit): number | null {
  const text = input.trim();
  if (!/^-?\d+$/.test(text)) return null;
  const value = Number(text);
  if (!Number.isSafeInteger(value)) return null;
  if (unit === 'ms') return value;
  if (unit === 's') return value * 1000;
  return text.replace('-', '').length <= 10 ? value * 1000 : value;
}

function relativeText(ms: number, nowMs: number): string {
  const diff = ms - nowMs;
  const distance = Math.abs(diff);
  const suffix = diff < 0 ? '前' : '后';
  const units: Array<[string, number]> = [
    ['年', 365 * 24 * 3600 * 1000],
    ['个月', 30 * 24 * 3600 * 1000],
    ['天', 24 * 3600 * 1000],
    ['小时', 3600 * 1000],
    ['分钟', 60 * 1000],
    ['秒', 1000]
  ];
  for (const [label, size] of units) {
    if (distance >= size) return `${Math.floor(distance / size)} ${label}${suffix}`;
  }
  return '刚刚';
}

export function describeTimestamp(ms: number, nowMs: number): TimestampInfo | null {
  if (!Number.isFinite(ms) || Math.abs(ms) > MAX_MS) return null;
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return null;

  const offsetMinutes = -date.getTimezoneOffset();
  const offsetDistance = Math.abs(offsetMinutes);
  return {
    local: `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`,
    utc: date.toISOString(),
    weekday: WEEKDAYS[date.getDay()],
    relative: relativeText(ms, nowMs),
    offset: `UTC${offsetMinutes >= 0 ? '+' : '-'}${pad(Math.floor(offsetDistance / 60))}:${pad(offsetDistance % 60)}`
  };
}

// 输入格式为 <input type="datetime-local"> 的值，按本地时间解析
export function datetimeToMs(value: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(value.trim());
  if (!match) return null;
  const [, year, month, day, hour, minute, second] = match;
  const date = new Date(
    Number(year),
    Number(month) - 1,
    Number(day),
    Number(hour),
    Number(minute),
    Number(second ?? 0)
  );
  if (Number.isNaN(date.getTime())) return null;
  // 2026-02-30 这类不存在的日期会被自动顺延，这里要拒绝
  if (date.getDate() !== Number(day) || date.getMonth() !== Number(month) - 1) return null;
  return date.getTime();
}

export function toDatetimeValue(ms: number): string {
  const date = new Date(ms);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}
