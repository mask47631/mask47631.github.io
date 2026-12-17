// DNS over HTTPS（DoH）：浏览器直接向公共解析器查询，不经过自建代理。
// Cloudflare 与 Google 并列查询，各自的结果都保留，由页面比较是否一致。

export type DnsType = 'A' | 'AAAA' | 'CNAME' | 'MX' | 'TXT' | 'NS' | 'SOA' | 'PTR';

export const DNS_TYPES: DnsType[] = ['A', 'AAAA', 'CNAME', 'MX', 'TXT', 'NS', 'SOA', 'PTR'];

export type DnsResolverId = 'cloudflare' | 'google';

type DnsResolver = {
  id: DnsResolverId;
  label: string;
  host: string;
  url: (name: string, type: DnsType) => string;
};

export const DNS_RESOLVERS: DnsResolver[] = [
  {
    id: 'cloudflare',
    label: 'Cloudflare',
    host: 'cloudflare-dns.com',
    url: (name, type) =>
      `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(name)}&type=${type}`
  },
  {
    id: 'google',
    label: 'Google',
    host: 'dns.google',
    url: (name, type) =>
      `https://dns.google/resolve?name=${encodeURIComponent(name)}&type=${type}`
  }
];

export type DnsAnswer = {
  name: string;
  type: string;
  /** 存活时间，秒 */
  ttl: number;
  data: string;
};

export type DnsResult = {
  resolver: DnsResolverId;
  label: string;
  host: string;
  state: 'ok' | 'error';
  answers: DnsAnswer[];
  rcode: number | null;
  rcodeText: string;
  /** DNSSEC 验证通过（AD 位），解析器没给则为 null */
  authenticated: boolean | null;
  /** 耗时，毫秒 */
  elapsed: number;
  error: string;
};

export type DnsQuery = {
  name: string;
  type: DnsType;
  /** 输入被改写时的说明，例如 IP 自动转成 PTR 反查 */
  note: string;
};

export type DnsComparison = {
  same: boolean;
  text: string;
};

const TIMEOUT = 8000;

const TYPE_NAMES: Record<number, string> = {
  1: 'A',
  2: 'NS',
  5: 'CNAME',
  6: 'SOA',
  12: 'PTR',
  13: 'HINFO',
  15: 'MX',
  16: 'TXT',
  17: 'RP',
  28: 'AAAA',
  33: 'SRV',
  35: 'NAPTR',
  43: 'DS',
  46: 'RRSIG',
  48: 'DNSKEY',
  64: 'SVCB',
  65: 'HTTPS',
  99: 'SPF',
  257: 'CAA'
};

const RCODES: Record<number, string> = {
  0: 'NOERROR（查询成功）',
  1: 'FORMERR（请求格式错误）',
  2: 'SERVFAIL（解析器内部失败）',
  3: 'NXDOMAIN（域名不存在）',
  4: 'NOTIMP（不支持的查询）',
  5: 'REFUSED（被拒绝）'
};

function text(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return '';
}

function typeName(value: unknown): string {
  if (typeof value === 'number' && Number.isFinite(value)) return TYPE_NAMES[value] ?? `TYPE${value}`;
  if (typeof value === 'string' && value.trim()) return value.trim().toUpperCase();
  return '未知';
}

export function rcodeText(rcode: number | null): string {
  if (rcode === null) return '未知';
  return RCODES[rcode] ?? `RCODE ${rcode}`;
}

/** TXT 记录常带引号，展示时去掉最外层的一对 */
function cleanData(type: string, data: string): string {
  if (type !== 'TXT') return data;
  const trimmed = data.trim();
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return trimmed.slice(1, -1).replace(/\\"/g, '"');
  }
  return trimmed;
}

function parseAnswers(value: unknown): DnsAnswer[] {
  if (!Array.isArray(value)) return [];
  const answers: DnsAnswer[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const row = item as Record<string, unknown>;
    const data = text(row.data);
    if (!data) continue;
    const type = typeName(row.type);
    const ttl = typeof row.TTL === 'number' && Number.isFinite(row.TTL) ? row.TTL : 0;
    answers.push({ name: text(row.name), type, ttl, data: cleanData(type, data) });
  }
  return answers;
}

function rcodeOf(data: Record<string, unknown>): number | null {
  const raw = data.Status ?? data.rcode;
  return typeof raw === 'number' && Number.isFinite(raw) ? raw : null;
}

class HttpError extends Error {}

/** 请求一个解析器；超时与取消分开报，都带中文说明 */
async function requestJson(
  url: string,
  signal: AbortSignal
): Promise<{ data: Record<string, unknown>; elapsed: number }> {
  const started = performance.now();
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), TIMEOUT);
  const cancel = () => controller.abort();
  signal.addEventListener('abort', cancel);

  let body: string;
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      cache: 'no-store',
      headers: { Accept: 'application/dns-json' }
    });
    if (!response.ok) {
      const message =
        response.status === 429 ? '请求太频繁，请稍后再试' : `请求失败（错误码 ${response.status}）`;
      throw new HttpError(message);
    }
    body = await response.text();
  } catch (cause) {
    if (cause instanceof HttpError) throw cause;
    if (signal.aborted) throw new Error('查询已取消');
    if (controller.signal.aborted) throw new Error('请求超时');
    throw new Error('无法连接解析器，可能是网络不通或被浏览器拦截');
  } finally {
    window.clearTimeout(timer);
    signal.removeEventListener('abort', cancel);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    throw new Error('解析器返回的数据无法解析');
  }
  if (!parsed || typeof parsed !== 'object') throw new Error('解析器返回的数据无法解析');
  return { data: parsed as Record<string, unknown>, elapsed: Math.round(performance.now() - started) };
}

async function queryOne(
  resolver: DnsResolver,
  name: string,
  type: DnsType,
  signal: AbortSignal
): Promise<DnsResult> {
  const base = { resolver: resolver.id, label: resolver.label, host: resolver.host };
  try {
    const { data, elapsed } = await requestJson(resolver.url(name, type), signal);
    const rcode = rcodeOf(data);
    return {
      ...base,
      state: 'ok',
      answers: parseAnswers(data.Answer),
      rcode,
      rcodeText: rcodeText(rcode),
      authenticated: typeof data.AD === 'boolean' ? data.AD : null,
      elapsed,
      error: ''
    };
  } catch (cause) {
    return {
      ...base,
      state: 'error',
      answers: [],
      rcode: null,
      rcodeText: '—',
      authenticated: null,
      elapsed: 0,
      error: cause instanceof Error ? cause.message : '查询失败'
    };
  }
}

/** 同时向两个解析器查询；单个失败不影响另一个，结果按解析器顺序返回 */
export function queryDns(name: string, type: DnsType, signal: AbortSignal): Promise<DnsResult[]> {
  return Promise.all(DNS_RESOLVERS.map((resolver) => queryOne(resolver, name, type, signal)));
}

function sample(keys: string[]): string {
  const head = keys.slice(0, 2).join('、');
  return keys.length > 2 ? `${head} 等` : head;
}

/** 比较两个解析器的答案，只看类型和数据，不看 TTL */
export function compareDns(results: DnsResult[]): DnsComparison {
  const [first, second] = results;
  if (!first || !second) return { same: false, text: '只有一个解析器的结果，无法比较。' };
  if (first.state !== 'ok' || second.state !== 'ok') {
    const failed = [first, second]
      .filter((result) => result.state !== 'ok')
      .map((result) => result.label)
      .join('、');
    return { same: false, text: `${failed} 查询失败，无法比较两个解析器的结果。` };
  }

  const key = (answer: DnsAnswer) => `${answer.type} ${answer.data}`;
  const left = new Set(first.answers.map(key));
  const right = new Set(second.answers.map(key));
  const onlyLeft = [...left].filter((item) => !right.has(item));
  const onlyRight = [...right].filter((item) => !left.has(item));

  if (onlyLeft.length === 0 && onlyRight.length === 0) {
    if (left.size === 0) return { same: true, text: '两个解析器都没有返回答案，结果一致。' };
    return { same: true, text: `两个解析器的结果一致，共 ${left.size} 条答案。` };
  }

  const parts: string[] = [];
  if (onlyLeft.length > 0) {
    parts.push(`仅 ${first.label} 有 ${onlyLeft.length} 条（${sample(onlyLeft)}）`);
  }
  if (onlyRight.length > 0) {
    parts.push(`仅 ${second.label} 有 ${onlyRight.length} 条（${sample(onlyRight)}）`);
  }
  return { same: false, text: `两个解析器的结果不一致：${parts.join('；')}。` };
}

// ---------- 地址解析 ----------

function parseIpv4(value: string): number[] | null {
  const parts = value.split('.');
  if (parts.length !== 4) return null;
  const octets: number[] = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const octet = Number(part);
    if (octet > 255) return null;
    octets.push(octet);
  }
  return octets;
}

/** 把 IPv6 展开成 8 个 16 位分组，失败返回 null */
function parseIpv6(value: string): number[] | null {
  const zone = value.indexOf('%');
  const address = zone >= 0 ? value.slice(0, zone) : value;
  if (!address.includes(':')) return null;

  const halves = address.split('::');
  if (halves.length > 2) return null;

  const groups: number[] = [];
  const read = (part: string): number[] | null => {
    if (!part) return [];
    const out: number[] = [];
    for (const piece of part.split(':')) {
      if (!piece) return null;
      if (piece.includes('.')) {
        const v4 = parseIpv4(piece);
        if (!v4) return null;
        out.push((v4[0] << 8) | v4[1], (v4[2] << 8) | v4[3]);
        continue;
      }
      if (!/^[0-9a-f]{1,4}$/i.test(piece)) return null;
      out.push(parseInt(piece, 16));
    }
    return out;
  };

  if (halves.length === 1) {
    const all = read(halves[0]);
    if (!all || all.length !== 8) return null;
    return all;
  }

  const head = read(halves[0]);
  const tail = read(halves[1]);
  if (!head || !tail) return null;
  const missing = 8 - head.length - tail.length;
  if (missing < 1) return null;
  groups.push(...head);
  for (let i = 0; i < missing; i++) groups.push(0);
  groups.push(...tail);
  return groups;
}

/** 是 IPv4 还是 IPv6，都不是返回 0 */
export function ipVersion(value: string): 4 | 6 | 0 {
  const address = value.trim();
  if (!address) return 0;
  if (parseIpv4(address)) return 4;
  if (parseIpv6(address)) return 6;
  return 0;
}

/** IP 反查用的域名：IPv4 用 in-addr.arpa，IPv6 用 ip6.arpa */
export function ptrName(value: string): string | null {
  const address = value.trim();
  const v4 = parseIpv4(address);
  if (v4) return `${v4[3]}.${v4[2]}.${v4[1]}.${v4[0]}.in-addr.arpa`;

  const v6 = parseIpv6(address);
  if (!v6) return null;
  const nibbles: string[] = [];
  for (const group of v6) {
    const hex = group.toString(16).padStart(4, '0');
    for (let i = 3; i >= 0; i--) nibbles.push(hex[i]);
  }
  return `${nibbles.join('.')}.ip6.arpa`;
}

/** 把输入整理成要查询的域名；输入是 IP 时自动改成 PTR 反查 */
export function normalizeQuery(input: string, type: DnsType): DnsQuery {
  const raw = input.trim();
  if (!raw) throw new Error('请输入域名或 IP 地址');

  const version = ipVersion(raw);
  if (version) {
    const name = ptrName(raw);
    if (!name) throw new Error('IP 地址格式不正确');
    return {
      name,
      type: 'PTR',
      note: `检测到 IPv${version} 地址，已改为 PTR 反查：${name}`
    };
  }

  if (/^[0-9.]+$/.test(raw) || raw.includes(':')) throw new Error('IP 地址格式不正确');
  if (/[\s/?#@\\]/.test(raw)) throw new Error('域名格式不正确');

  let host: string;
  try {
    // 交给浏览器做 IDN 转码，同时校验写法
    host = new URL(`http://${raw}`).hostname;
  } catch {
    throw new Error('域名格式不正确');
  }
  const name = host.replace(/\.$/, '');
  if (!name || !name.includes('.')) throw new Error('请输入完整域名，例如 example.com');
  return { name, type, note: '' };
}
