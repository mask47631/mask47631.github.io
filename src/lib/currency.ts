// 汇率：浏览器直接向 frankfurter.dev（欧洲央行参考汇率）取数，不经过自建代理。
// 这里只放纯逻辑与请求，页面负责界面和状态。

export const API_BASE = 'https://api.frankfurter.dev/v1';

/** 请求超时，毫秒 */
const TIMEOUT = 8000;

/** 金额上限，超过就提示用户 */
export const MAX_AMOUNT = 1e12;

export type CurrencyOption = {
  code: string;
  /** 常用币种给中文名，其余用接口返回的英文名 */
  name: string;
};

export type RateMap = Record<string, number>;

export type LatestRates = {
  base: string;
  /** 数据日期，例如 2026-12-16 */
  date: string;
  rates: RateMap;
};

export type HistoryPoint = {
  date: string;
  rate: number;
};

/** 常用币种：既给中文名称，也是「常见币种一览」里列出的币种 */
export const POPULAR_CURRENCIES: readonly CurrencyOption[] = [
  { code: 'USD', name: '美元' },
  { code: 'EUR', name: '欧元' },
  { code: 'CNY', name: '人民币' },
  { code: 'HKD', name: '港元' },
  { code: 'JPY', name: '日元' },
  { code: 'GBP', name: '英镑' },
  { code: 'KRW', name: '韩元' },
  { code: 'AUD', name: '澳大利亚元' },
  { code: 'CAD', name: '加拿大元' },
  { code: 'CHF', name: '瑞士法郎' },
  { code: 'SGD', name: '新加坡元' },
  { code: 'NZD', name: '新西兰元' },
  { code: 'THB', name: '泰铢' },
  { code: 'INR', name: '印度卢比' }
];

const POPULAR_CODES = new Set(POPULAR_CURRENCIES.map((item) => item.code));

/** 走势可选的区间天数 */
export const RANGE_DAYS = [30, 90, 365] as const;

export type RangeDays = (typeof RANGE_DAYS)[number];

export function isPopular(code: string): boolean {
  return POPULAR_CODES.has(code);
}

// ---------- 请求 ----------

/** 同一会话内的内存缓存，键是请求地址 */
const cache = new Map<string, unknown>();

class HttpError extends Error {}

function httpMessage(status: number): string {
  if (status === 404) return '接口没有找到对应的数据';
  if (status === 422) return '接口不接受这组币种';
  if (status === 429) return '请求太频繁，请稍后再试';
  return `请求失败（错误码 ${status}）`;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

function finiteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** 请求一个地址；超时与取消分开报，都带中文说明 */
async function requestJson(url: string, signal: AbortSignal): Promise<Record<string, unknown>> {
  if (signal.aborted) throw new Error('请求已取消');

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), TIMEOUT);
  const cancel = () => controller.abort();
  signal.addEventListener('abort', cancel);

  let body: string;
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' }
    });
    if (!response.ok) throw new HttpError(httpMessage(response.status));
    body = await response.text();
  } catch (cause) {
    if (cause instanceof HttpError) throw cause;
    if (signal.aborted) throw new Error('请求已取消');
    if (controller.signal.aborted) throw new Error('请求超时（8 秒），请检查网络后重试');
    throw new Error('无法连接汇率接口，可能是网络不通或被浏览器拦截');
  } finally {
    window.clearTimeout(timer);
    signal.removeEventListener('abort', cancel);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    throw new Error('接口返回的数据无法解析');
  }
  if (!parsed || typeof parsed !== 'object') throw new Error('接口返回的数据无法解析');
  return parsed as Record<string, unknown>;
}

/** 命中内存缓存就不再发请求；解析失败不写缓存 */
async function requestCached<T>(
  url: string,
  signal: AbortSignal,
  parse: (data: Record<string, unknown>) => T
): Promise<T> {
  if (signal.aborted) throw new Error('请求已取消');
  const hit = cache.get(url);
  if (hit !== undefined) return hit as T;

  const value = parse(await requestJson(url, signal));
  cache.set(url, value);
  return value;
}

function parseCurrencies(data: Record<string, unknown>): Record<string, string> {
  const names: Record<string, string> = {};
  for (const [code, name] of Object.entries(data)) {
    if (/^[A-Z]{3}$/.test(code) && typeof name === 'string' && name.trim() !== '') {
      names[code] = name.trim();
    }
  }
  return names;
}

/** 币种列表：接口返回 { 代码: 英文名 } */
export function fetchCurrencies(signal: AbortSignal): Promise<Record<string, string>> {
  return requestCached(`${API_BASE}/currencies`, signal, parseCurrencies);
}

function parseLatest(data: Record<string, unknown>): LatestRates {
  const base = typeof data.base === 'string' ? data.base.toUpperCase() : '';
  if (!base) throw new Error('接口返回的数据无法解析');

  const rates: RateMap = {};
  for (const [code, value] of Object.entries(asRecord(data.rates))) {
    const rate = finiteNumber(value);
    if (rate !== null && rate > 0) rates[code.toUpperCase()] = rate;
  }
  return { base, date: typeof data.date === 'string' ? data.date : '', rates };
}

/** 最新汇率：base 兑 symbols。base 自身不在请求里，汇率按 1 处理 */
export function fetchLatest(
  base: string,
  symbols: string[],
  signal: AbortSignal
): Promise<LatestRates> {
  const wanted = [...new Set(symbols.map((code) => code.toUpperCase()))].filter(
    (code) => code !== base
  );
  if (wanted.length === 0) return Promise.resolve({ base, date: '', rates: {} });

  const url = `${API_BASE}/latest?base=${encodeURIComponent(base)}&symbols=${encodeURIComponent(
    wanted.join(',')
  )}`;
  return requestCached(url, signal, parseLatest);
}

function parseHistory(data: Record<string, unknown>, symbol: string): HistoryPoint[] {
  const points: HistoryPoint[] = [];
  for (const [date, value] of Object.entries(asRecord(data.rates))) {
    const rate = finiteNumber(asRecord(value)[symbol]);
    if (/^\d{4}-\d{2}-\d{2}$/.test(date) && rate !== null && rate > 0) {
      points.push({ date, rate });
    }
  }
  points.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  return points;
}

/**
 * 历史区间：base 兑 symbol 在 start 之后的数据。
 * 接口只返回有数据的日期，周末和节假日没有记录。
 */
export function fetchHistory(
  base: string,
  symbol: string,
  start: string,
  signal: AbortSignal
): Promise<HistoryPoint[]> {
  if (base === symbol) return Promise.resolve([]);

  const url = `${API_BASE}/${start}..?base=${encodeURIComponent(base)}&symbols=${encodeURIComponent(
    symbol
  )}`;
  return requestCached(url, signal, (data) => parseHistory(data, symbol));
}

// ---------- 币种选项 ----------

/**
 * 下拉选项：常用币种在前（中文名），其余按代码排序（接口返回的英文名）。
 * names 为空（列表还没拿到或获取失败）时只给常用币种。
 */
export function currencyOptions(names: Record<string, string>): CurrencyOption[] {
  const known = new Set(Object.keys(names));
  const hasList = known.size > 0;

  const popular = POPULAR_CURRENCIES.filter((item) => !hasList || known.has(item.code)).map(
    (item) => ({ code: item.code, name: item.name })
  );
  const others = [...known]
    .filter((code) => !POPULAR_CODES.has(code))
    .sort()
    .map((code) => ({ code, name: names[code] }));
  return [...popular, ...others];
}

// ---------- 金额 ----------

export type AmountResult =
  | { ok: true; value: number }
  | { ok: false; kind: 'empty' | 'invalid' | 'negative' | 'too-large'; message: string };

const GROUPED = /^[+-]?\d{1,3}(,\d{3})+(\.\d+)?$/;
const PLAIN = /^[+-]?(\d+(\.\d+)?|\.\d+)$/;

/** 校验金额：空、非数字、负数、过大各给一条中文提示 */
export function parseAmount(input: string): AmountResult {
  const text = input.trim().replace(/，/g, ',');
  if (text === '') return { ok: false, kind: 'empty', message: '请输入金额。' };

  if (!GROUPED.test(text) && !PLAIN.test(text)) {
    return { ok: false, kind: 'invalid', message: '金额不是数字，请输入例如 100 或 12.5 这样的数字。' };
  }

  const value = Number(text.replace(/,/g, ''));
  if (!Number.isFinite(value)) {
    return { ok: false, kind: 'invalid', message: '金额不是有效的数字。' };
  }
  if (value < 0) return { ok: false, kind: 'negative', message: '金额不能为负数。' };
  if (value > MAX_AMOUNT) {
    return {
      ok: false,
      kind: 'too-large',
      message: `金额过大，请输入不超过 ${formatAmount(MAX_AMOUNT)} 的金额。`
    };
  }
  return { ok: true, value };
}

const formatters = new Map<string, Intl.NumberFormat>();

function formatter(min: number, max: number): Intl.NumberFormat {
  const key = `${min}-${max}`;
  let item = formatters.get(key);
  if (!item) {
    item = new Intl.NumberFormat('zh-CN', {
      minimumFractionDigits: min,
      maximumFractionDigits: max
    });
    formatters.set(key, item);
  }
  return item;
}

/** 金额：大的数保留 2 位小数，越小的数保留越多 */
export function formatAmount(value: number): string {
  if (!Number.isFinite(value)) return '—';
  const abs = Math.abs(value);
  if (abs === 0 || abs >= 1) return formatter(2, 2).format(value);
  if (abs >= 0.01) return formatter(2, 4).format(value);
  return formatter(2, 6).format(value);
}

/** 汇率：按大小保留 2 到 8 位小数 */
export function formatRate(rate: number): string {
  if (!Number.isFinite(rate) || rate <= 0) return '—';
  if (rate >= 100) return formatter(2, 2).format(rate);
  if (rate >= 1) return formatter(4, 4).format(rate);
  if (rate >= 0.01) return formatter(4, 6).format(rate);
  return formatter(6, 8).format(rate);
}

/** 带正负号的数，用于涨跌 */
export function formatSigned(value: number): string {
  if (!Number.isFinite(value)) return '—';
  return `${value > 0 ? '+' : ''}${formatter(4, 6).format(value)}`;
}

export function formatPercent(value: number): string {
  if (!Number.isFinite(value)) return '—';
  return `${value > 0 ? '+' : ''}${formatter(2, 2).format(value)}%`;
}

// ---------- 换算 ----------

export function convert(amount: number, rate: number): number {
  return amount * rate;
}

/** base 兑 code 的汇率；同一币种为 1，接口没给则为 null */
export function rateBetween(base: string, code: string, rates: RateMap): number | null {
  if (code === base) return 1;
  const rate = rates[code];
  return typeof rate === 'number' && Number.isFinite(rate) && rate > 0 ? rate : null;
}

// ---------- 日期 ----------

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function isoDate(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/** 往前推 days 天的日期，格式 YYYY-MM-DD（按本地日期） */
export function rangeStart(days: number, from: Date = new Date()): string {
  const date = new Date(from.getTime());
  date.setDate(date.getDate() - days);
  return isoDate(date);
}

// ---------- 走势 ----------

export type HistorySummary = {
  first: HistoryPoint;
  last: HistoryPoint;
  max: HistoryPoint;
  min: HistoryPoint;
  /** 末值减首值 */
  change: number;
  /** 涨跌百分比，首值为 0 时为 null */
  changePercent: number | null;
};

export function summarizeHistory(points: HistoryPoint[]): HistorySummary | null {
  if (points.length === 0) return null;

  let max = points[0];
  let min = points[0];
  for (const point of points) {
    if (point.rate > max.rate) max = point;
    if (point.rate < min.rate) min = point;
  }

  const first = points[0];
  const last = points[points.length - 1];
  const change = last.rate - first.rate;
  return {
    first,
    last,
    max,
    min,
    change,
    changePercent: first.rate === 0 ? null : (change / first.rate) * 100
  };
}

export type ChartPoint = HistoryPoint & { x: number; y: number };

export type Chart = {
  width: number;
  height: number;
  /** 绘图区边界 */
  plot: { left: number; right: number; top: number; bottom: number };
  points: ChartPoint[];
  /** polyline 的 points 属性 */
  polyline: string;
  first: ChartPoint;
  last: ChartPoint;
  max: ChartPoint;
  min: ChartPoint;
};

export type ChartPadding = { top: number; right: number; bottom: number; left: number };

const DEFAULT_PADDING: ChartPadding = { top: 28, right: 20, bottom: 44, left: 20 };

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * 把走势数据排成折线坐标。
 * 横坐标按有数据的日期等距排列，没有数据的日期（周末、节假日）自然跳过。
 */
export function buildChart(
  points: HistoryPoint[],
  width = 640,
  height = 240,
  padding: ChartPadding = DEFAULT_PADDING
): Chart | null {
  if (points.length === 0) return null;

  const left = padding.left;
  const right = width - padding.right;
  const top = padding.top;
  const bottom = height - padding.bottom;
  if (right <= left || bottom <= top) return null;

  let maxRate = points[0].rate;
  let minRate = points[0].rate;
  for (const point of points) {
    if (point.rate > maxRate) maxRate = point.rate;
    if (point.rate < minRate) minRate = point.rate;
  }
  const span = maxRate - minRate;

  const last = points.length - 1;
  const placed: ChartPoint[] = points.map((point, index) => {
    const x = last === 0 ? (left + right) / 2 : left + ((right - left) * index) / last;
    const y = span === 0 ? (top + bottom) / 2 : top + ((maxRate - point.rate) / span) * (bottom - top);
    return { date: point.date, rate: point.rate, x: round(x), y: round(y) };
  });

  let max = placed[0];
  let min = placed[0];
  for (const point of placed) {
    if (point.rate > max.rate) max = point;
    if (point.rate < min.rate) min = point;
  }

  return {
    width,
    height,
    plot: { left, right, top, bottom },
    points: placed,
    polyline: placed.map((point) => `${point.x},${point.y}`).join(' '),
    first: placed[0],
    last: placed[placed.length - 1],
    max,
    min
  };
}
