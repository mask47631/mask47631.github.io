/**
 * 5 字段 Cron 表达式（分 时 日 月 周）的解析、中文描述与下次执行时间。
 * 时间按浏览器所在时区计算。
 */

export type CronField = {
  raw: string;
  /** 允许的取值，升序且不重复 */
  values: number[];
  /** 是否为通配（*、? 或每 1 步） */
  any: boolean;
  /** 步长，只有 /n 写法时有值 */
  step: number | null;
  /** 区间起止，只有 a-b 写法时有值 */
  range: [number, number] | null;
};

export type CronFields = {
  minute: CronField;
  hour: CronField;
  dayOfMonth: CronField;
  month: CronField;
  dayOfWeek: CronField;
};

export type CronParse = { ok: true; fields: CronFields } | { ok: false; error: string };

export type CronDetail = {
  label: string;
  text: string;
  /** 取值概览，过长时截断 */
  values: string;
};

export type CronDescription = {
  summary: string;
  details: CronDetail[];
};

export type CronRuns = {
  dates: Date[];
  /** 搜索范围内没凑够次数 */
  limited: boolean;
};

type Spec = {
  label: string;
  min: number;
  max: number;
  unit: string;
  anyText: string;
  names: Record<string, number>;
  allowQuestion: boolean;
  /** 周字段把 7 归一成 0（周日） */
  wrap: boolean;
};

const MONTH_NAMES: Record<string, number> = {
  JAN: 1,
  FEB: 2,
  MAR: 3,
  APR: 4,
  MAY: 5,
  JUN: 6,
  JUL: 7,
  AUG: 8,
  SEP: 9,
  OCT: 10,
  NOV: 11,
  DEC: 12
};

const DAY_NAMES: Record<string, number> = {
  SUN: 0,
  MON: 1,
  TUE: 2,
  WED: 3,
  THU: 4,
  FRI: 5,
  SAT: 6
};

const SPECS: Spec[] = [
  { label: '分钟', min: 0, max: 59, unit: '分钟', anyText: '每分钟', names: {}, allowQuestion: false, wrap: false },
  { label: '小时', min: 0, max: 23, unit: '小时', anyText: '每小时', names: {}, allowQuestion: false, wrap: false },
  { label: '日', min: 1, max: 31, unit: '日', anyText: '每天', names: {}, allowQuestion: true, wrap: false },
  { label: '月', min: 1, max: 12, unit: '月', anyText: '每月', names: MONTH_NAMES, allowQuestion: false, wrap: false },
  { label: '周', min: 0, max: 7, unit: '周', anyText: '每周', names: DAY_NAMES, allowQuestion: true, wrap: true }
];

const WEEK_NAMES = ['日', '一', '二', '三', '四', '五', '六'];

export const CRON_EXAMPLES: Array<{ expr: string; label: string }> = [
  { expr: '* * * * *', label: '每分钟' },
  { expr: '*/5 * * * *', label: '每 5 分钟' },
  { expr: '0 * * * *', label: '每小时整点' },
  { expr: '30 9 * * *', label: '每天 09:30' },
  { expr: '0 9 * * 1-5', label: '工作日 09:00' },
  { expr: '0 2 * * 1', label: '每周一 02:00' },
  { expr: '0 0 * * 0', label: '每周日 00:00' },
  { expr: '0 0 1 * *', label: '每月 1 日 00:00' },
  { expr: '0 0 1 1 *', label: '每年 1 月 1 日' },
  { expr: '*/15 9-18 * * 1-5', label: '工作日 9–18 点每 15 分钟' }
];

const MAX_SEARCH_YEARS = 5;
const MAX_STEPS = 400000;
const MAX_VALUE_PREVIEW = 12;

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

type FieldResult = { ok: true; field: CronField } | { ok: false; error: string };

function parseValue(token: string, spec: Spec): number | null {
  if (token in spec.names) return spec.names[token];
  if (!/^\d+$/.test(token)) return null;
  const value = Number(token);
  if (value < spec.min || value > spec.max) return null;
  return value;
}

function fullRange(spec: Spec): number[] {
  const values: number[] = [];
  const top = spec.wrap ? 6 : spec.max;
  for (let value = spec.min; value <= top; value++) values.push(value);
  return values;
}

function parseField(raw: string, spec: Spec): FieldResult {
  const text = raw.trim().toUpperCase();
  const fail = (error: string): FieldResult => ({ ok: false, error });

  if (text === '') return fail(`「${spec.label}」字段不能为空。`);
  if (text === '?') {
    if (!spec.allowQuestion) return fail(`「${spec.label}」字段不支持 ?，请改用 *。`);
    return { ok: true, field: { raw, values: fullRange(spec), any: true, step: null, range: null } };
  }

  const parts = text.split(',');
  const values = new Set<number>();
  let any = false;
  let step: number | null = null;
  let range: [number, number] | null = null;

  for (const part of parts) {
    if (part === '') return fail(`「${spec.label}」字段里有空的列表项。`);
    const pieces = part.split('/');
    if (pieces.length > 2) return fail(`「${spec.label}」字段的步长写法不对：${part}。`);
    const base = pieces[0];
    let partStep: number | null = null;
    if (pieces.length === 2) {
      if (!/^\d+$/.test(pieces[1]) || Number(pieces[1]) < 1) {
        return fail(`「${spec.label}」字段的步长必须是正整数：${part}。`);
      }
      partStep = Number(pieces[1]);
    }

    let from: number;
    let to: number;
    let isRange = false;
    if (base === '*') {
      from = spec.min;
      to = spec.wrap ? 6 : spec.max;
    } else if (base.includes('-')) {
      const bounds = base.split('-');
      if (bounds.length !== 2 || bounds[0] === '' || bounds[1] === '') {
        return fail(`「${spec.label}」字段的范围写法不对：${part}。`);
      }
      const start = parseValue(bounds[0], spec);
      const end = parseValue(bounds[1], spec);
      if (start === null) return fail(`「${spec.label}」字段无法识别：${bounds[0]}。`);
      if (end === null) return fail(`「${spec.label}」字段无法识别：${bounds[1]}。`);
      if (start > end) return fail(`「${spec.label}」字段的范围起点不能大于终点：${part}。`);
      from = start;
      to = end;
      isRange = true;
    } else {
      const value = parseValue(base, spec);
      if (value === null) {
        return fail(
          `「${spec.label}」字段无法识别或超出范围（${spec.min}–${spec.max}）：${base}。`
        );
      }
      from = value;
      to = partStep === null ? value : spec.wrap ? 6 : spec.max;
    }

    const increment = partStep ?? 1;
    for (let value = from; value <= to; value += increment) {
      values.add(spec.wrap && value === 7 ? 0 : value);
    }

    if (parts.length === 1) {
      any = base === '*' && (partStep === null || partStep === 1);
      step = partStep;
      range = isRange ? [from, to] : null;
    }
  }

  const sorted = Array.from(values).sort((a, b) => a - b);
  return { ok: true, field: { raw, values: sorted, any, step, range } };
}

/** 解析 5 字段表达式，非法时返回中文错误 */
export function parseCron(expression: string): CronParse {
  const trimmed = expression.trim();
  if (trimmed === '') return { ok: false, error: '请输入 Cron 表达式。' };

  const parts = trimmed.split(/\s+/);
  if (parts.length !== 5) {
    return {
      ok: false,
      error: `需要 5 个字段（分 时 日 月 周），当前是 ${parts.length} 个。`
    };
  }

  const parsed: CronField[] = [];
  for (let i = 0; i < SPECS.length; i++) {
    const result = parseField(parts[i], SPECS[i]);
    if (!result.ok) return { ok: false, error: result.error };
    parsed.push(result.field);
  }

  return {
    ok: true,
    fields: {
      minute: parsed[0],
      hour: parsed[1],
      dayOfMonth: parsed[2],
      month: parsed[3],
      dayOfWeek: parsed[4]
    }
  };
}

function joinValues(values: number[]): string {
  const parts: string[] = [];
  let index = 0;
  while (index < values.length) {
    let end = index;
    while (end + 1 < values.length && values[end + 1] === values[end] + 1) end += 1;
    if (end - index >= 2) {
      parts.push(`${values[index]}–${values[end]}`);
    } else {
      for (let i = index; i <= end; i++) parts.push(String(values[i]));
    }
    index = end + 1;
  }
  return parts.join('、');
}

function joinWeek(values: number[]): string {
  if (values.length === 1) return WEEK_NAMES[values[0]];
  const parts: string[] = [];
  let index = 0;
  while (index < values.length) {
    let end = index;
    while (end + 1 < values.length && values[end + 1] === values[end] + 1) end += 1;
    if (end - index >= 2) {
      parts.push(`${WEEK_NAMES[values[index]]}至${WEEK_NAMES[values[end]]}`);
    } else {
      for (let i = index; i <= end; i++) parts.push(WEEK_NAMES[values[i]]);
    }
    index = end + 1;
  }
  return parts.join('、');
}

function isFullStep(field: CronField, spec: Spec): boolean {
  return field.range === null && field.step !== null && field.values[0] === spec.min;
}

function fieldText(field: CronField, spec: Spec): string {
  const unit = spec.unit;
  if (field.any) return spec.anyText;
  // 周字段用星期名描述
  if (spec.wrap) {
    const step = field.step === null ? '' : `（每 ${field.step} 天）`;
    return `${joinWeek(field.values)}${step}`;
  }
  if (field.step !== null) {
    if (isFullStep(field, spec)) return `每 ${field.step} ${unit}`;
    const bounds = field.range ?? [field.values[0], field.values[field.values.length - 1]];
    return `${bounds[0]}–${bounds[1]} 之间每 ${field.step} ${unit}`;
  }
  if (field.range !== null) return `${field.range[0]}–${field.range[1]} ${unit}`;
  if (spec.wrap) return `${joinWeek(field.values)}`;
  return `${joinValues(field.values)} ${unit}`;
}

function minutePart(field: CronField): string {
  if (field.any) return '每分钟';
  if (field.step !== null) {
    if (isFullStep(field, SPECS[0])) return `每 ${field.step} 分钟`;
    const bounds = field.range ?? [field.values[0], field.values[field.values.length - 1]];
    return `${bounds[0]}–${bounds[1]} 分之间每 ${field.step} 分钟`;
  }
  if (field.range !== null) return `${field.range[0]}–${field.range[1]} 分`;
  return `${joinValues(field.values)} 分`;
}

function hourPart(field: CronField): string {
  if (field.values.length === 1) return `${field.values[0]} 时`;
  return `${joinValues(field.values)} 时`;
}

function timeText(minute: CronField, hour: CronField): string {
  if (hour.any && minute.any) return '每分钟';
  if (hour.any) {
    if (minute.step !== null && isFullStep(minute, SPECS[0])) return `每 ${minute.step} 分钟`;
    if (minute.values.length === 1 && minute.values[0] === 0) return '每小时整点';
    return `每小时的${minutePart(minute)}`;
  }
  if (minute.any) return `${hourPart(hour)}每分钟`;
  if (minute.step !== null && isFullStep(minute, SPECS[0])) {
    return `${hourPart(hour)}每 ${minute.step} 分钟`;
  }
  if (hour.values.length === 1 && minute.values.length === 1) {
    return `${pad(hour.values[0])}:${pad(minute.values[0])}`;
  }
  return `${hourPart(hour)}的${minutePart(minute)}`;
}

function dayText(dayOfMonth: CronField, dayOfWeek: CronField): string {
  const domRestricted = !dayOfMonth.any;
  const dowRestricted = !dayOfWeek.any;
  if (domRestricted && dowRestricted) {
    return `每月 ${domValues(dayOfMonth)} 日或每周${joinWeek(dayOfWeek.values)}`;
  }
  if (domRestricted) {
    if (dayOfMonth.step !== null && isFullStep(dayOfMonth, SPECS[2])) {
      return `每 ${dayOfMonth.step} 天`;
    }
    return `每月 ${domValues(dayOfMonth)} 日`;
  }
  if (dowRestricted) return `每周${joinWeek(dayOfWeek.values)}`;
  return '每天';
}

function domValues(field: CronField): string {
  if (field.range !== null) return `${field.range[0]}–${field.range[1]}`;
  return joinValues(field.values);
}

/** 中文描述：一句总结加五个字段的说明 */
export function describeCron(fields: CronFields): CronDescription {
  const specs = [
    { field: fields.minute, spec: SPECS[0] },
    { field: fields.hour, spec: SPECS[1] },
    { field: fields.dayOfMonth, spec: SPECS[2] },
    { field: fields.month, spec: SPECS[3] },
    { field: fields.dayOfWeek, spec: SPECS[4] }
  ];

  const details: CronDetail[] = specs.map(({ field, spec }) => {
    const preview = field.values.slice(0, MAX_VALUE_PREVIEW).join(', ');
    const values = field.values.length > MAX_VALUE_PREVIEW ? `${preview}, …` : preview;
    return { label: spec.label, text: fieldText(field, spec), values };
  });

  const monthPart = fields.month.any ? '' : `${joinValues(fields.month.values)} 月`;
  let dayPart = dayText(fields.dayOfMonth, fields.dayOfWeek);
  // 月份已经限定时，日期不必再写「每月」
  if (monthPart !== '' && dayPart.startsWith('每月 ')) {
    dayPart = dayPart.slice('每月 '.length);
  }
  const time = timeText(fields.minute, fields.hour);
  const parts: string[] = [];
  if (monthPart !== '') parts.push(`每年 ${monthPart}`);
  if (dayPart !== '每天' || !/^每/.test(time)) parts.push(dayPart);
  parts.push(time);
  const text = parts.join(' ');
  const summary = /[\dA-Za-z]$/.test(text) ? `${text} 执行` : `${text}执行`;

  return { summary, details };
}

/**
 * 从 from 的下一分钟起找出未来 count 次执行时间。
 * 日与周同时被限定时按「或」匹配（与常见 Cron 实现一致）。
 */
export function nextRuns(fields: CronFields, count: number, from: Date): CronRuns {
  const dates: Date[] = [];
  const months = new Set(fields.month.values);
  const days = new Set(fields.dayOfMonth.values);
  const weekdays = new Set(fields.dayOfWeek.values);
  const hours = new Set(fields.hour.values);
  const minutes = new Set(fields.minute.values);
  const domRestricted = !fields.dayOfMonth.any;
  const dowRestricted = !fields.dayOfWeek.any;

  const limit = new Date(from.getTime());
  limit.setFullYear(limit.getFullYear() + MAX_SEARCH_YEARS);

  const start = new Date(from.getTime());
  start.setSeconds(0, 0);
  let cursor = new Date(start.getTime() + 60000);

  let steps = 0;
  while (dates.length < count && cursor.getTime() <= limit.getTime() && steps < MAX_STEPS) {
    steps += 1;
    const year = cursor.getFullYear();
    const month = cursor.getMonth() + 1;
    const day = cursor.getDate();
    const hour = cursor.getHours();

    if (!months.has(month)) {
      cursor = new Date(year, month, 1, 0, 0, 0, 0);
      continue;
    }

    const weekday = cursor.getDay();
    const dayOk = domRestricted && dowRestricted
      ? days.has(day) || weekdays.has(weekday)
      : domRestricted
        ? days.has(day)
        : dowRestricted
          ? weekdays.has(weekday)
          : true;
    if (!dayOk) {
      cursor = new Date(year, month - 1, day + 1, 0, 0, 0, 0);
      continue;
    }

    if (!hours.has(hour)) {
      cursor = new Date(year, month - 1, day, hour + 1, 0, 0, 0);
      continue;
    }

    if (!minutes.has(cursor.getMinutes())) {
      cursor = new Date(cursor.getTime() + 60000);
      continue;
    }

    dates.push(cursor);
    cursor = new Date(cursor.getTime() + 60000);
  }

  return { dates, limited: dates.length < count };
}

const WEEKDAYS = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];

/** 本地时间文本：2026-01-01 09:00（星期四） */
export function formatRun(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}（${WEEKDAYS[date.getDay()]}）`;
}

/** 时区文本：UTC+08:00 */
export function timezoneText(date: Date = new Date()): string {
  const offset = -date.getTimezoneOffset();
  const sign = offset < 0 ? '-' : '+';
  const distance = Math.abs(offset);
  return `UTC${sign}${pad(Math.floor(distance / 60))}:${pad(distance % 60)}`;
}
