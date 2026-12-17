/**
 * 时区与计时页面的纯逻辑：时区列表、时区格式化与换算、日期差、计时显示、提示音与桌面通知。
 * 不依赖 React，全部在浏览器本地完成。
 */

/* ---------- 时区列表 ---------- */

/** Intl.supportedValuesOf 不可用时的内置常见时区 */
const FALLBACK_ZONES = [
  'UTC',
  'Asia/Shanghai',
  'Asia/Hong_Kong',
  'Asia/Tokyo',
  'Asia/Seoul',
  'Asia/Singapore',
  'Asia/Kolkata',
  'Asia/Dubai',
  'Asia/Bangkok',
  'Asia/Jakarta',
  'Europe/London',
  'Europe/Paris',
  'Europe/Berlin',
  'Europe/Madrid',
  'Europe/Rome',
  'Europe/Amsterdam',
  'Europe/Moscow',
  'Europe/Istanbul',
  'Africa/Cairo',
  'Africa/Johannesburg',
  'Africa/Lagos',
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'America/Toronto',
  'America/Vancouver',
  'America/Mexico_City',
  'America/Sao_Paulo',
  'America/Argentina/Buenos_Aires',
  'America/Anchorage',
  'Pacific/Honolulu',
  'Australia/Sydney',
  'Australia/Melbourne',
  'Australia/Perth',
  'Pacific/Auckland'
];

/** 常用时区，界面上做成快捷添加按钮 */
export const COMMON_ZONES = [
  'UTC',
  'Asia/Shanghai',
  'Asia/Tokyo',
  'Asia/Singapore',
  'Asia/Kolkata',
  'Asia/Dubai',
  'Europe/London',
  'Europe/Paris',
  'Europe/Moscow',
  'America/New_York',
  'America/Los_Angeles',
  'America/Sao_Paulo',
  'Australia/Sydney',
  'Pacific/Auckland'
];

/** 常见时区的中文说明，只用于显示，查不到时显示 IANA 名称 */
const ZONE_LABELS: Record<string, string> = {
  UTC: '协调世界时',
  'Asia/Shanghai': '中国标准时间',
  'Asia/Hong_Kong': '香港',
  'Asia/Macau': '澳门',
  'Asia/Taipei': '台北',
  'Asia/Tokyo': '东京',
  'Asia/Seoul': '首尔',
  'Asia/Singapore': '新加坡',
  'Asia/Bangkok': '曼谷',
  'Asia/Jakarta': '雅加达',
  'Asia/Kolkata': '印度标准时间',
  'Asia/Dubai': '迪拜',
  'Asia/Tehran': '德黑兰',
  'Asia/Jerusalem': '耶路撒冷',
  'Europe/London': '伦敦',
  'Europe/Paris': '巴黎',
  'Europe/Berlin': '柏林',
  'Europe/Madrid': '马德里',
  'Europe/Rome': '罗马',
  'Europe/Amsterdam': '阿姆斯特丹',
  'Europe/Zurich': '苏黎世',
  'Europe/Athens': '雅典',
  'Europe/Moscow': '莫斯科',
  'Europe/Istanbul': '伊斯坦布尔',
  'Africa/Cairo': '开罗',
  'Africa/Lagos': '拉各斯',
  'Africa/Johannesburg': '约翰内斯堡',
  'America/New_York': '纽约',
  'America/Chicago': '芝加哥',
  'America/Denver': '丹佛',
  'America/Los_Angeles': '洛杉矶',
  'America/Toronto': '多伦多',
  'America/Vancouver': '温哥华',
  'America/Mexico_City': '墨西哥城',
  'America/Sao_Paulo': '圣保罗',
  'America/Argentina/Buenos_Aires': '布宜诺斯艾利斯',
  'America/Anchorage': '安克雷奇',
  'Pacific/Honolulu': '檀香山',
  'Australia/Sydney': '悉尼',
  'Australia/Melbourne': '墨尔本',
  'Australia/Perth': '珀斯',
  'Pacific/Auckland': '奥克兰'
};

const WEEKDAYS = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
const MS_PER_SECOND = 1000;
const MS_PER_MINUTE = 60 * MS_PER_SECOND;
const MS_PER_HOUR = 60 * MS_PER_MINUTE;
const MS_PER_DAY = 24 * MS_PER_HOUR;

function pad(value: number): string {
  return String(Math.abs(Math.trunc(value))).padStart(2, '0');
}

function pad3(value: number): string {
  return String(Math.abs(Math.trunc(value))).padStart(3, '0');
}

/** 时区能否被 Intl 识别 */
export function isValidTimeZone(timeZone: string): boolean {
  if (typeof timeZone !== 'string' || timeZone.trim() === '') return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone });
    return true;
  } catch {
    return false;
  }
}

/** 浏览器所在时区，取不到时退回 UTC */
export function localTimeZone(): string {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return zone && isValidTimeZone(zone) ? zone : 'UTC';
  } catch {
    return 'UTC';
  }
}

/**
 * 可选时区列表：优先用 Intl.supportedValuesOf('timeZone')，
 * 该接口不存在或不可用时退回内置常见时区。
 */
export function listTimeZones(): string[] {
  const found = new Set<string>();
  // lib 里可能没有这个类型，做存在性判断后用最小声明处理
  const intl = Intl as unknown as {
    supportedValuesOf?: (key: string) => string[];
  };
  if (typeof intl.supportedValuesOf === 'function') {
    try {
      for (const zone of intl.supportedValuesOf('timeZone')) {
        if (typeof zone === 'string' && isValidTimeZone(zone)) found.add(zone);
      }
    } catch {
      // 某些环境会直接抛错，继续走内置列表
    }
  }
  if (found.size === 0) {
    for (const zone of FALLBACK_ZONES) {
      if (isValidTimeZone(zone)) found.add(zone);
    }
  }
  const local = localTimeZone();
  if (isValidTimeZone(local)) found.add(local);
  return Array.from(found).sort((a, b) => a.localeCompare(b));
}

/** 时区的中文说明 */
export function zoneLabel(timeZone: string): string {
  return ZONE_LABELS[timeZone] ?? '';
}

/** 搜索框里匹配时区：名称或中文说明命中即可 */
export function matchZone(timeZone: string, keyword: string): boolean {
  const text = keyword.trim().toLowerCase();
  if (text === '') return true;
  return (
    timeZone.toLowerCase().includes(text) || zoneLabel(timeZone).toLowerCase().includes(text)
  );
}

/* ---------- 时区内的日期时间 ---------- */

export type ZonedParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
};

const partsFormatters = new Map<string, Intl.DateTimeFormat>();

function partsFormatter(timeZone: string): Intl.DateTimeFormat {
  let formatter = partsFormatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    });
    partsFormatters.set(timeZone, formatter);
  }
  return formatter;
}

/** 某一时刻在指定时区的墙上时间 */
export function zonedParts(ms: number, timeZone: string): ZonedParts {
  const parts = partsFormatter(timeZone).formatToParts(new Date(ms));
  const out: ZonedParts = { year: 1970, month: 1, day: 1, hour: 0, minute: 0, second: 0 };
  for (const part of parts) {
    switch (part.type) {
      case 'year':
        out.year = Number(part.value);
        break;
      case 'month':
        out.month = Number(part.value);
        break;
      case 'day':
        out.day = Number(part.value);
        break;
      case 'hour':
        // 个别实现会给出 "24"
        out.hour = Number(part.value) % 24;
        break;
      case 'minute':
        out.minute = Number(part.value);
        break;
      case 'second':
        out.second = Number(part.value);
        break;
      default:
        break;
    }
  }
  return out;
}

/** 用年月日时分秒构造 UTC 时间戳，兼容 0–99 的年份 */
function utcFromFields(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number
): number {
  const date = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  if (year >= 0 && year < 100) date.setUTCFullYear(year);
  return date.getTime();
}

/** 指定时区在某一时刻相对 UTC 的偏移（分钟，东为正） */
export function zoneOffsetMinutes(timeZone: string, ms: number): number {
  const parts = zonedParts(ms, timeZone);
  const asUtc = utcFromFields(
    parts.year,
    parts.month,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second
  );
  const base = Math.floor(ms / MS_PER_SECOND) * MS_PER_SECOND;
  return Math.round((asUtc - base) / MS_PER_MINUTE);
}

/** 偏移的可读形式，UTC+08:00 */
export function formatOffset(minutes: number): string {
  const sign = minutes >= 0 ? '+' : '-';
  const distance = Math.abs(minutes);
  return `UTC${sign}${pad(Math.floor(distance / 60))}:${pad(distance % 60)}`;
}

const nameFormatters = new Map<string, Intl.DateTimeFormat>();

/** Intl 的 timeZoneName 短格式，例如 EDT、EST、GMT+8 */
export function zoneShortName(timeZone: string, ms: number): string {
  let formatter = nameFormatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'short' });
    nameFormatters.set(timeZone, formatter);
  }
  const part = formatter.formatToParts(new Date(ms)).find((item) => item.type === 'timeZoneName');
  return part ? part.value : '';
}

const standardOffsets = new Map<string, number>();

/** 该时区当年的标准时间偏移：按月采样取最小值 */
function standardOffsetMinutes(timeZone: string, year: number): number {
  const key = `${timeZone}|${year}`;
  const cached = standardOffsets.get(key);
  if (cached !== undefined) return cached;
  let smallest = Number.POSITIVE_INFINITY;
  for (let month = 1; month <= 12; month += 1) {
    const sample = utcFromFields(year, month, 15, 12, 0, 0);
    smallest = Math.min(smallest, zoneOffsetMinutes(timeZone, sample));
  }
  const result = Number.isFinite(smallest) ? smallest : 0;
  standardOffsets.set(key, result);
  return result;
}

/**
 * 是否处于夏令时。先看 Intl 的 timeZoneName 短格式是否直接写明夏令时，
 * 写明就以它为准；否则和当年的标准时间偏移比较，偏移更大即为夏令时。
 */
export function isDaylightSaving(timeZone: string, ms: number): boolean {
  const name = zoneShortName(timeZone, ms);
  if (/DST|Daylight|Summer|夏令时|夏令時間/i.test(name)) return true;
  const year = zonedParts(ms, timeZone).year;
  return zoneOffsetMinutes(timeZone, ms) > standardOffsetMinutes(timeZone, year);
}

/** 时钟上的时间部分，12 小时制带上午 / 下午 */
export function formatTime(parts: ZonedParts, hour12: boolean): string {
  if (!hour12) return `${pad(parts.hour)}:${pad(parts.minute)}:${pad(parts.second)}`;
  const period = parts.hour < 12 ? '上午' : '下午';
  const hour = parts.hour % 12 === 0 ? 12 : parts.hour % 12;
  return `${period} ${hour}:${pad(parts.minute)}:${pad(parts.second)}`;
}

export function formatDate(parts: ZonedParts): string {
  return `${String(parts.year).padStart(4, '0')}-${pad(parts.month)}-${pad(parts.day)}`;
}

/** 把日期部分换算成「天序号」，用来比较两个日期相差几天 */
function dayIndex(year: number, month: number, day: number): number {
  return Math.round(utcFromFields(year, month, day, 0, 0, 0) / MS_PER_DAY);
}

function weekdayOf(year: number, month: number, day: number): string {
  // 1970-01-01 是星期四
  const index = dayIndex(year, month, day);
  return WEEKDAYS[((index + 4) % 7 + 7) % 7];
}

/** 与本地的时差说明，正数表示该时区的钟比本地快 */
export function diffLabel(diffMinutes: number): string {
  if (diffMinutes === 0) return '与本地相同';
  const distance = Math.abs(diffMinutes);
  const hours = Math.floor(distance / 60);
  const minutes = distance % 60;
  const pieces: string[] = [];
  if (hours > 0) pieces.push(`${hours} 小时`);
  if (minutes > 0) pieces.push(`${minutes} 分钟`);
  return `比本地${diffMinutes > 0 ? '快' : '慢'} ${pieces.join(' ')}`;
}

/** 相对某个基准时区的偏移差，带正负号，例如 +1 小时、-2 小时 30 分钟 */
export function formatDiff(diffMinutes: number): string {
  if (diffMinutes === 0) return '0';
  const sign = diffMinutes > 0 ? '+' : '-';
  const distance = Math.abs(diffMinutes);
  const hours = Math.floor(distance / 60);
  const minutes = distance % 60;
  const pieces: string[] = [];
  if (hours > 0) pieces.push(`${hours} 小时`);
  if (minutes > 0) pieces.push(`${minutes} 分钟`);
  return `${sign}${pieces.join(' ')}`;
}

/** 日期相对基准时区偏移了几天的说明 */
export function dayShiftText(dayShift: number): string {
  if (dayShift === 0) return '';
  return dayShift > 0 ? `日期晚 ${dayShift} 天` : `日期早 ${Math.abs(dayShift)} 天`;
}

export type ZoneInfo = {
  timeZone: string;
  label: string;
  time: string;
  date: string;
  weekday: string;
  /** timeZoneName 短格式，例如 EDT */
  shortName: string;
  offsetMinutes: number;
  offsetLabel: string;
  /** 相对本地的偏移差（分钟） */
  diffMinutes: number;
  diffText: string;
  isDst: boolean;
  /** 日期比本地早一天为 -1，晚一天为 1 */
  dayShift: number;
};

/** 某一时刻在指定时区的完整显示信息 */
export function describeZone(
  ms: number,
  timeZone: string,
  hour12: boolean,
  baseZone: string = localTimeZone()
): ZoneInfo {
  const parts = zonedParts(ms, timeZone);
  const offsetMinutes = zoneOffsetMinutes(timeZone, ms);
  const baseOffset = zoneOffsetMinutes(baseZone, ms);
  const baseParts = zonedParts(ms, baseZone);
  const diffMinutes = offsetMinutes - baseOffset;
  return {
    timeZone,
    label: zoneLabel(timeZone),
    time: formatTime(parts, hour12),
    date: formatDate(parts),
    weekday: weekdayOf(parts.year, parts.month, parts.day),
    shortName: zoneShortName(timeZone, ms),
    offsetMinutes,
    offsetLabel: formatOffset(offsetMinutes),
    diffMinutes,
    diffText: diffLabel(diffMinutes),
    isDst: isDaylightSaving(timeZone, ms),
    dayShift: dayIndex(parts.year, parts.month, parts.day) - dayIndex(baseParts.year, baseParts.month, baseParts.day)
  };
}

/* ---------- 墙上时间 ↔ 时间戳 ---------- */

const WALL_PATTERN = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?$/;

/** 解析 YYYY-MM-DD[THH:mm[:ss]]，日期不存在时返回 null */
export function parseWallClock(value: string): ZonedParts | null {
  const match = WALL_PATTERN.exec(value.trim());
  if (!match) return null;
  const [, yearText, monthText, dayText, hourText, minuteText, secondText] = match;
  const parts: ZonedParts = {
    year: Number(yearText),
    month: Number(monthText),
    day: Number(dayText),
    hour: hourText === undefined ? 0 : Number(hourText),
    minute: minuteText === undefined ? 0 : Number(minuteText),
    second: secondText === undefined ? 0 : Number(secondText)
  };
  if (
    !Number.isInteger(parts.year) ||
    parts.month < 1 ||
    parts.month > 12 ||
    parts.day < 1 ||
    parts.day > 31 ||
    parts.hour > 23 ||
    parts.minute > 59 ||
    parts.second > 59
  ) {
    return null;
  }
  // 2026-02-30 这类不存在的日期会被自动顺延，这里要拒绝
  const probe = new Date(utcFromFields(parts.year, parts.month, parts.day, 0, 0, 0));
  if (probe.getUTCMonth() !== parts.month - 1 || probe.getUTCDate() !== parts.day) return null;
  return parts;
}

/** <input type="datetime-local"> 的值，按浏览器本地时区解析 */
export function localWallToMs(value: string): number | null {
  const parts = parseWallClock(value);
  if (!parts) return null;
  const date = new Date(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second
  );
  if (Number.isNaN(date.getTime())) return null;
  if (date.getDate() !== parts.day || date.getMonth() !== parts.month - 1) return null;
  return date.getTime();
}

function sameWall(a: ZonedParts, b: ZonedParts): boolean {
  return (
    a.year === b.year &&
    a.month === b.month &&
    a.day === b.day &&
    a.hour === b.hour &&
    a.minute === b.minute &&
    a.second === b.second
  );
}

/**
 * 把某时区的墙上时间换算成时间戳。
 * 夏令时回拨造成重叠时取较早的那一次；跳变造成的不存在时刻返回 null。
 */
export function zonedWallToMs(value: string, timeZone: string): number | null {
  const fields = parseWallClock(value);
  if (!fields || !isValidTimeZone(timeZone)) return null;
  const target = utcFromFields(
    fields.year,
    fields.month,
    fields.day,
    fields.hour,
    fields.minute,
    fields.second
  );
  let guess = target - zoneOffsetMinutes(timeZone, target) * MS_PER_MINUTE;
  for (let round = 0; round < 4; round += 1) {
    const next = target - zoneOffsetMinutes(timeZone, guess) * MS_PER_MINUTE;
    if (next === guess) break;
    guess = next;
  }
  if (sameWall(zonedParts(guess, timeZone), fields)) return guess;
  // 迭代没收敛，在前后两小时内再试一次，重叠时刻取较早的那个
  let best: number | null = null;
  const shifts = [MS_PER_HOUR, -MS_PER_HOUR, 2 * MS_PER_HOUR, -2 * MS_PER_HOUR];
  for (const shift of shifts) {
    const candidate = target - zoneOffsetMinutes(timeZone, guess + shift) * MS_PER_MINUTE;
    if (!sameWall(zonedParts(candidate, timeZone), fields)) continue;
    if (best === null || candidate < best) best = candidate;
  }
  return best;
}

/** 某一时刻在指定时区的 datetime-local 值 */
export function toWallValue(ms: number, timeZone: string): string {
  const parts = zonedParts(ms, timeZone);
  return `${formatDate(parts)}T${pad(parts.hour)}:${pad(parts.minute)}:${pad(parts.second)}`;
}

/* ---------- 日期差 ---------- */

export type DateDiff = {
  /** 结束早于开始时为 -1 */
  direction: 1 | -1 | 0;
  /** 按年、月、日、时、分、秒逐级借位的差 */
  years: number;
  months: number;
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  totalMs: number;
  /** 精确总时长按 24 小时一天拆分 */
  spanDays: number;
  spanHours: number;
  spanMinutes: number;
  spanSeconds: number;
  totalHours: number;
  totalMinutes: number;
  totalSeconds: number;
  /** 按日统计：是否包含首尾日 */
  includeEnds: boolean;
  /** 按日统计的天数 */
  countedDays: number;
  weeks: number;
  weekRemainderDays: number;
  workdays: number;
  weekendDays: number;
};

function addMonthsClamped(date: Date, months: number): Date {
  const target = new Date(date.getTime());
  const day = date.getDate();
  target.setDate(1);
  target.setMonth(date.getMonth() + months);
  const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  target.setDate(Math.min(day, lastDay));
  target.setHours(date.getHours(), date.getMinutes(), date.getSeconds(), date.getMilliseconds());
  return target;
}

/** 统计 [first, last] 这段日期里的工作日与周末天数 */
function countDayKinds(first: number, last: number): { workdays: number; weekendDays: number } {
  if (last < first) return { workdays: 0, weekendDays: 0 };
  const total = last - first + 1;
  const fullWeeks = Math.floor(total / 7);
  let workdays = fullWeeks * 5;
  let weekendDays = fullWeeks * 2;
  let weekday = ((first + 4) % 7 + 7) % 7;
  for (let index = 0; index < total % 7; index += 1) {
    if (weekday === 0 || weekday === 6) weekendDays += 1;
    else workdays += 1;
    weekday = (weekday + 1) % 7;
  }
  return { workdays, weekendDays };
}

/**
 * 两个日期时间之间的差。
 * 精确时长按实际时间差计算；按日统计默认不含首尾日，includeEnds 为真时两端都算。
 */
export function diffDateTimes(startMs: number, endMs: number, includeEnds: boolean): DateDiff | null {
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) return null;
  const direction: 1 | -1 | 0 = endMs === startMs ? 0 : endMs > startMs ? 1 : -1;
  const from = direction >= 0 ? startMs : endMs;
  const to = direction >= 0 ? endMs : startMs;
  const fromDate = new Date(from);
  const toDate = new Date(to);

  let months =
    (toDate.getFullYear() - fromDate.getFullYear()) * 12 + (toDate.getMonth() - fromDate.getMonth());
  while (months > 0 && addMonthsClamped(fromDate, months) > toDate) months -= 1;
  while (addMonthsClamped(fromDate, months + 1) <= toDate) months += 1;
  const anchor = addMonthsClamped(fromDate, months);

  let days = toDate.getDate() - anchor.getDate();
  let hours = toDate.getHours() - anchor.getHours();
  let minutes = toDate.getMinutes() - anchor.getMinutes();
  let seconds = toDate.getSeconds() - anchor.getSeconds();
  if (toDate.getMilliseconds() < anchor.getMilliseconds()) seconds -= 1;
  if (seconds < 0) {
    seconds += 60;
    minutes -= 1;
  }
  if (minutes < 0) {
    minutes += 60;
    hours -= 1;
  }
  if (hours < 0) {
    hours += 24;
    days -= 1;
  }
  if (days < 0) {
    days += new Date(toDate.getFullYear(), toDate.getMonth(), 0).getDate();
  }

  const totalMs = to - from;
  const spanDays = Math.floor(totalMs / MS_PER_DAY);
  const spanHours = Math.floor((totalMs % MS_PER_DAY) / MS_PER_HOUR);
  const spanMinutes = Math.floor((totalMs % MS_PER_HOUR) / MS_PER_MINUTE);
  const spanSeconds = Math.floor((totalMs % MS_PER_MINUTE) / MS_PER_SECOND);

  const fromDay = dayIndex(fromDate.getFullYear(), fromDate.getMonth() + 1, fromDate.getDate());
  const toDay = dayIndex(toDate.getFullYear(), toDate.getMonth() + 1, toDate.getDate());
  const first = includeEnds ? fromDay : fromDay + 1;
  const last = includeEnds ? toDay : toDay - 1;
  const countedDays = Math.max(0, last - first + 1);
  const kinds = countDayKinds(first, last);

  return {
    direction,
    years: Math.floor(months / 12),
    months: months % 12,
    days,
    hours,
    minutes,
    seconds,
    totalMs,
    spanDays,
    spanHours,
    spanMinutes,
    spanSeconds,
    totalHours: totalMs / MS_PER_HOUR,
    totalMinutes: totalMs / MS_PER_MINUTE,
    totalSeconds: totalMs / MS_PER_SECOND,
    includeEnds,
    countedDays,
    weeks: Math.floor(countedDays / 7),
    weekRemainderDays: countedDays % 7,
    workdays: kinds.workdays,
    weekendDays: kinds.weekendDays
  };
}

/* ---------- 计时显示 ---------- */

/** 秒表：mm:ss.cc，超过一小时带小时 */
export function formatStopwatch(ms: number): string {
  const safe = Math.max(0, ms);
  const minutes = Math.floor(safe / MS_PER_MINUTE);
  const seconds = Math.floor((safe % MS_PER_MINUTE) / MS_PER_SECOND);
  const centis = Math.floor((safe % MS_PER_SECOND) / 10);
  const hours = Math.floor(minutes / 60);
  const clock = `${pad(minutes % 60)}:${pad(seconds)}.${pad3(centis).slice(0, 2)}`;
  return hours > 0 ? `${hours}:${clock}` : clock;
}

/** 倒计时：HH:MM:SS，不足一小时时省掉小时 */
export function formatCountdown(ms: number): string {
  // 向上取整，避免最后不到一秒时显示 00:00
  const safe = Math.max(0, Math.ceil(ms / MS_PER_SECOND)) * MS_PER_SECOND;
  const hours = Math.floor(safe / MS_PER_HOUR);
  const minutes = Math.floor((safe % MS_PER_HOUR) / MS_PER_MINUTE);
  const seconds = Math.floor((safe % MS_PER_MINUTE) / MS_PER_SECOND);
  return hours > 0
    ? `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`
    : `${pad(minutes)}:${pad(seconds)}`;
}

/** 时、分、秒合成毫秒，非法或为零返回 null */
export function durationFromParts(hours: number, minutes: number, seconds: number): number | null {
  const values = [hours, minutes, seconds];
  if (values.some((value) => !Number.isFinite(value) || value < 0)) return null;
  const total =
    Math.floor(hours) * MS_PER_HOUR + Math.floor(minutes) * MS_PER_MINUTE + Math.floor(seconds) * MS_PER_SECOND;
  if (total <= 0 || total > 99 * MS_PER_HOUR + 59 * MS_PER_MINUTE + 59 * MS_PER_SECOND) return null;
  return total;
}

/* ---------- 提示音（Web Audio 合成） ---------- */

type AudioContextCtor = new () => AudioContext;
type ChimeKind = 'end' | 'work' | 'break';

let audioContext: AudioContext | null = null;

function audioContextCtor(): AudioContextCtor | null {
  const scope = window as unknown as {
    AudioContext?: AudioContextCtor;
    webkitAudioContext?: AudioContextCtor;
  };
  return scope.AudioContext ?? scope.webkitAudioContext ?? null;
}

/** 在用户手势里调用：提前创建并解锁音频上下文 */
export function primeAudio(): boolean {
  try {
    if (!audioContext) {
      const Ctor = audioContextCtor();
      if (!Ctor) return false;
      audioContext = new Ctor();
    }
    if (audioContext.state === 'suspended') void audioContext.resume();
    return true;
  } catch {
    return false;
  }
}

const CHIMES: Record<ChimeKind, Array<[number, number, number]>> = {
  // [频率 Hz, 起始偏移秒, 时长秒]
  end: [
    [880, 0, 0.18],
    [880, 0.25, 0.18],
    [1174.66, 0.5, 0.4]
  ],
  work: [
    [659.25, 0, 0.2],
    [880, 0.25, 0.45]
  ],
  break: [
    [880, 0, 0.2],
    [659.25, 0.25, 0.2],
    [523.25, 0.5, 0.45]
  ]
};

/** 播放到点提示音，不支持或被拦截时返回 false */
export function playChime(kind: ChimeKind = 'end'): boolean {
  try {
    if (!primeAudio() || !audioContext) return false;
    const context = audioContext;
    const start = context.currentTime + 0.02;
    for (const [frequency, offset, length] of CHIMES[kind]) {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = 'sine';
      oscillator.frequency.value = frequency;
      const begin = start + offset;
      gain.gain.setValueAtTime(0.0001, begin);
      gain.gain.exponentialRampToValueAtTime(0.25, begin + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, begin + length);
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start(begin);
      oscillator.stop(begin + length + 0.05);
    }
    return true;
  } catch {
    return false;
  }
}

/* ---------- 桌面通知 ---------- */

export type NoticeState = 'unsupported' | 'default' | 'granted' | 'denied';

export function notificationState(): NoticeState {
  if (typeof Notification === 'undefined') return 'unsupported';
  return Notification.permission;
}

/** 请求通知授权，结果仍以 Notification.permission 为准 */
export async function requestNotificationPermission(): Promise<NoticeState> {
  if (typeof Notification === 'undefined') return 'unsupported';
  if (Notification.permission !== 'default') return Notification.permission;
  try {
    const result = await Notification.requestPermission();
    if (result === 'granted' || result === 'denied') return result;
    return Notification.permission;
  } catch {
    return Notification.permission;
  }
}

/** 发送桌面通知，未授权或失败时返回 false，由页面退回文字提示 */
export function sendNotification(title: string, body: string): boolean {
  if (notificationState() !== 'granted') return false;
  try {
    new Notification(title, { body, tag: 'clock' });
    return true;
  } catch {
    return false;
  }
}
