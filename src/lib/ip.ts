// 出口 IP 由外部服务返回，这里只负责请求、解析和汇总。
// 列表里的接口都允许浏览器跨域访问，页面部署在静态托管上也能直接请求。

export type IpInfo = {
  ip: string;
  /** 服务顺带返回的归属地、运营商等信息，没有则为空 */
  detail: string;
};

export type IpService = {
  id: string;
  /** 请求地址 */
  url: string;
  /** 展示用的主机名 */
  host: string;
  parse: (body: string) => IpInfo;
};

export type IpResult = IpInfo & {
  id: string;
  host: string;
  state: 'pending' | 'ok' | 'error';
  /** 耗时，毫秒 */
  elapsed: number;
  error: string;
};

export type IpGroup = {
  ip: string;
  version: 4 | 6;
  /** 返回这个 IP 的服务主机名 */
  hosts: string[];
};

const TIMEOUT = 8000;

const IPV4_EXACT = /^(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(?:\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;
const IPV4_SEARCH = /\b(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(?:\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}\b/;

function text(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return '';
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

function join(...parts: unknown[]): string {
  return parts.map(text).filter(Boolean).join(' ');
}

function describe(place: string, network: string): string {
  return [place, network].filter(Boolean).join(' · ');
}

/** 校验 IP 并统一写法：IPv4 原样返回，IPv6 交给浏览器的地址解析器压成最简形式，方便比较是否相同 */
function normalizeIp(value: string): string | null {
  const ip = value.trim();
  if (IPV4_EXACT.test(ip)) return ip;
  if (!ip.includes(':')) return null;
  try {
    return new URL(`http://[${ip}]/`).hostname.slice(1, -1);
  } catch {
    return null;
  }
}

/** 从纯文本响应里找出 IP：有的服务只返回 IP，有的把它夹在文字或 ip= 字段里 */
function findIp(body: string): string {
  const whole = normalizeIp(body);
  if (whole) return whole;

  const v4 = IPV4_SEARCH.exec(body);
  if (v4) return v4[0];

  for (const token of body.split(/\s+/)) {
    if (!token.includes(':')) continue;
    const ip = normalizeIp(token.replace(/^[^0-9a-f:]+/i, '').replace(/[^0-9a-f:]+$/i, ''));
    if (ip) return ip;
  }
  return '';
}

function ipOf(value: unknown): string {
  const ip = normalizeIp(text(value));
  if (!ip) throw new Error('返回内容里没有 IP');
  return ip;
}

function json(body: string): Record<string, unknown> {
  let data: unknown;
  try {
    data = JSON.parse(body);
  } catch {
    throw new Error('返回的数据无法解析');
  }
  if (!data || typeof data !== 'object') throw new Error('返回的数据无法解析');
  return data as Record<string, unknown>;
}

/** 取 label 之后的文字，压缩空白 */
function after(body: string, label: string): string {
  const index = body.indexOf(label);
  return index < 0 ? '' : body.slice(index + label.length).replace(/\s+/g, ' ').trim();
}

/** Cloudflare trace 的响应是每行一个 key=value */
function traceFields(body: string): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const line of body.split('\n')) {
    const index = line.indexOf('=');
    if (index > 0) fields[line.slice(0, index).trim()] = line.slice(index + 1).trim();
  }
  return fields;
}

function plain(body: string): IpInfo {
  return { ip: ipOf(findIp(body)), detail: '' };
}

function service(id: string, url: string, parse: (body: string) => IpInfo): IpService {
  return { id, url, host: new URL(url).host, parse };
}

export const IP_SERVICES: IpService[] = [
  service('ipify', 'https://api.ipify.org?format=json', (body) => {
    const data = json(body);
    return { ip: ipOf(data.ip), detail: '' };
  }),
  service('ipinfo', 'https://ipinfo.io/json', (body) => {
    const data = json(body);
    return {
      ip: ipOf(data.ip),
      detail: describe(join(data.country, data.region, data.city), text(data.org))
    };
  }),
  service('ipwhois', 'https://ipwho.is/', (body) => {
    const data = json(body);
    if (data.success === false) throw new Error(text(data.message) || '服务返回错误');
    const connection = record(data.connection);
    const asn = text(connection.asn);
    return {
      ip: ipOf(data.ip),
      detail: describe(
        join(data.country, data.region, data.city),
        join(asn ? `AS${asn}` : '', connection.org)
      )
    };
  }),
  service('geojs', 'https://get.geojs.io/v1/ip/geo.json', (body) => {
    const data = json(body);
    return {
      ip: ipOf(data.ip),
      detail: describe(join(data.country, data.region, data.city), text(data.organization))
    };
  }),
  service('cloudflare', 'https://www.cloudflare.com/cdn-cgi/trace', (body) => {
    const fields = traceFields(body);
    return {
      ip: ipOf(fields.ip),
      detail: describe(text(fields.loc), fields.colo ? `节点 ${fields.colo}` : '')
    };
  }),
  service('icanhazip', 'https://icanhazip.com', plain),
  service('aws', 'https://checkip.amazonaws.com', plain),
  service('seeip', 'https://api.seeip.org/jsonip', (body) => {
    const data = json(body);
    return { ip: ipOf(data.ip), detail: '' };
  }),
  service('identme', 'https://ident.me', plain),
  service('ipsb', 'https://api.ip.sb/ip', plain),
  service('dbip', 'https://api.db-ip.com/v2/free/self', (body) => {
    const data = json(body);
    return { ip: ipOf(data.ipAddress), detail: join(data.countryName, data.stateProv, data.city) };
  }),
  service('ipip', 'https://myip.ipip.net', (body) => ({
    ip: ipOf(findIp(body)),
    detail: after(body, '来自于：')
  }))
];

class HttpError extends Error {}

/** 请求一个地址；超时或出错时抛出带中文说明的异常 */
async function request(url: string, signal: AbortSignal): Promise<{ body: string; elapsed: number }> {
  const started = performance.now();
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), TIMEOUT);
  const cancel = () => controller.abort();
  signal.addEventListener('abort', cancel);

  let body: string;
  try {
    const response = await fetch(url, { signal: controller.signal, cache: 'no-store' });
    if (!response.ok) {
      const message =
        response.status === 429 ? '请求太频繁，请稍后再试' : `请求失败（错误码 ${response.status}）`;
      throw new HttpError(message);
    }
    body = await response.text();
  } catch (cause) {
    if (cause instanceof HttpError) throw cause;
    if (signal.aborted) throw new Error('检测已取消');
    if (controller.signal.aborted) throw new Error('请求超时');
    throw new Error('无法连接，可能是网络不通或被浏览器拦截');
  } finally {
    window.clearTimeout(timer);
    signal.removeEventListener('abort', cancel);
  }

  return { body, elapsed: Math.round(performance.now() - started) };
}

/** 向单个服务查询出口 IP */
export async function detect(
  target: IpService,
  signal: AbortSignal
): Promise<IpInfo & { elapsed: number }> {
  const { body, elapsed } = await request(target.url, signal);
  return { ...target.parse(body), elapsed };
}

/** 按 IP 归并成功的结果，返回数最多的排在最前面 */
export function groupByIp(results: IpResult[]): IpGroup[] {
  const groups = new Map<string, IpGroup>();
  for (const result of results) {
    if (result.state !== 'ok') continue;
    const group = groups.get(result.ip);
    if (group) {
      group.hosts.push(result.host);
    } else {
      const version = result.ip.includes(':') ? 6 : 4;
      groups.set(result.ip, { ip: result.ip, version, hosts: [result.host] });
    }
  }
  return [...groups.values()].sort((a, b) => b.hosts.length - a.hosts.length);
}

// ---------- IP 质量与网络类型 ----------

export type CheckState = 'yes' | 'no' | 'unknown';

export type Check = {
  label: string;
  state: CheckState;
};

function flag(value: unknown): CheckState {
  if (value === true) return 'yes';
  if (value === false) return 'no';
  return 'unknown';
}

export type IpQuality = {
  ip: string;
  /** 网络类型原始值，如 isp、hosting */
  networkType: string;
  company: string;
  asn: string;
  anycast: boolean;
  /** 风险检查 */
  checks: Check[];
};

// ipregistry 的公开试用 key，额度由所有使用者共用，可能被限流
const QUALITY_URL = 'https://api.ipregistry.co';
const QUALITY_KEY = 'tryout';

const NETWORK_TYPES: Record<string, string> = {
  isp: '运营商（ISP）',
  hosting: '机房 / 托管',
  business: '企业',
  education: '教育',
  government: '政府'
};

const SECURITY_CHECKS: [string, string][] = [
  ['is_vpn', 'VPN'],
  ['is_proxy', '代理'],
  ['is_residential_proxy', '住宅代理'],
  ['is_tor', 'Tor'],
  ['is_tor_exit', 'Tor 出口'],
  ['is_relay', '隐私中继'],
  ['is_cloud_provider', '云服务商'],
  ['is_anonymous', '匿名'],
  ['is_abuser', '滥用'],
  ['is_attacker', '攻击'],
  ['is_threat', '威胁'],
  ['is_bogon', '未分配地址']
];

/** 把网络类型换成中文说明，没有对应词时原样返回 */
export function networkTypeLabel(type: string): string {
  const value = type.trim();
  return NETWORK_TYPES[value.toLowerCase()] ?? value;
}

function parseQuality(body: string, ip: string): IpQuality {
  const data = json(body);
  // 缺少安全字段时不能当成"全部未命中"
  if (!data.security || typeof data.security !== 'object') throw new Error('服务没有返回质量信息');

  const company = record(data.company);
  const connection = record(data.connection);
  const security = record(data.security);
  const asn = text(connection.asn);
  return {
    // 查询时已经带了 IP，响应里没回显就用查询用的那个
    ip: normalizeIp(text(data.ip)) ?? ip,
    networkType: text(company.type) || text(connection.type),
    company: text(company.name),
    asn: asn ? `AS${asn}` : '',
    anycast: connection.is_anycast === true,
    checks: SECURITY_CHECKS.map(([key, label]) => ({ label, state: flag(security[key]) }))
  };
}

/** 按 IP 查询网络类型和风险标记 */
export async function fetchQuality(ip: string, signal: AbortSignal): Promise<IpQuality> {
  const { body } = await request(
    `${QUALITY_URL}/${encodeURIComponent(ip)}?key=${QUALITY_KEY}`,
    signal
  );
  return parseQuality(body, ip);
}

// ---------- ip.net.coffee 的 IP 风险接口 ----------

export type IpRisk = {
  /** 查询用的 IP；接口返回的 ip 字段可能是同网段的另一个地址，不能当成访问者的 IP */
  ip: string;
  networkType: string;
  company: string;
  asn: string;
  /** 数据中心、反向解析域名、RPKI 状态等附加信息 */
  detail: string;
  /** 地址类型：住宅、机房、广播 IP、移动网络 */
  types: Check[];
  /** 风险检查：VPN、代理、Tor、爬虫、滥用 */
  risks: Check[];
  /** 信任分，接口没给则为 null */
  trustScore: number | null;
  /** 滥用评分原文，如 "0 (Very Low)" */
  abuserScore: string;
};

// ip.net.coffee 网站内部接口，没有公开文档和限额说明
const RISK_URL = 'https://ip.net.coffee/api/iprisk';

const RISK_TYPES: [string, string][] = [
  ['isResidential', '住宅'],
  ['is_datacenter', '机房'],
  ['isBroadcast', '广播 IP'],
  ['is_mobile', '移动网络']
];

const RISK_CHECKS: [string, string][] = [
  ['is_vpn', 'VPN'],
  ['is_proxy', '代理'],
  ['is_tor', 'Tor'],
  ['is_crawler', '爬虫'],
  ['is_abuser', '滥用']
];

function parseRisk(body: string, ip: string): IpRisk {
  const data = json(body);
  const asn = text(data.asn);
  const score = data.trust_score;
  return {
    ip,
    networkType: text(data.company_type),
    company: text(data.company_name),
    asn: asn ? `AS${asn}` : '',
    detail: [
      data.datacenter_name ? `数据中心 ${text(data.datacenter_name)}` : '',
      data.rdns ? `rdns ${text(data.rdns)}` : '',
      data.rpki_status ? `RPKI ${text(data.rpki_status)}` : ''
    ]
      .filter(Boolean)
      .join(' · '),
    types: RISK_TYPES.map(([key, label]) => ({ label, state: flag(data[key]) })),
    risks: RISK_CHECKS.map(([key, label]) => ({ label, state: flag(data[key]) })),
    trustScore: typeof score === 'number' && Number.isFinite(score) ? score : null,
    abuserScore: text(data.abuser_score)
  };
}

/** 按 IP 查询网络类型、地址类型和风险标记 */
export async function fetchRisk(ip: string, signal: AbortSignal): Promise<IpRisk> {
  const { body } = await request(`${RISK_URL}/${encodeURIComponent(ip)}`, signal);
  return parseRisk(body, ip);
}

// ---------- 结果导出 ----------

export type ReportSection = {
  title: string;
  /** 段落文字 */
  lines?: string[];
  /** 键值行 */
  rows?: [string, string][];
  /** 表格 */
  table?: { head: string[]; rows: string[][] };
};

function cell(value: string): string {
  return value.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ').trim();
}

/** 把若干段落、键值行和表格拼成一份 Markdown 报告 */
export function reportToMarkdown(title: string, intro: string[], sections: ReportSection[]): string {
  const out: string[] = [`# ${title}`, ''];
  for (const line of intro) {
    if (line.trim()) out.push(line.trim(), '');
  }

  for (const section of sections) {
    out.push(`## ${section.title}`, '');
    for (const line of section.lines ?? []) {
      if (line.trim()) out.push(line.trim(), '');
    }
    if (section.rows && section.rows.length > 0) {
      out.push('| 项目 | 内容 |', '| --- | --- |');
      for (const [key, value] of section.rows) out.push(`| ${cell(key)} | ${cell(value)} |`);
      out.push('');
    }
    if (section.table && section.table.rows.length > 0) {
      out.push(`| ${section.table.head.map(cell).join(' | ')} |`);
      out.push(`| ${section.table.head.map(() => '---').join(' | ')} |`);
      for (const row of section.table.rows) out.push(`| ${row.map(cell).join(' | ')} |`);
      out.push('');
    }
  }

  return `${out.join('\n').trimEnd()}\n`;
}

