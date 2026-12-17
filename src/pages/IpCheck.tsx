import { useEffect, useRef, useState } from 'react';
import Layout from '../components/Layout';
import { usePageTitle } from '../hooks/usePageTitle';
import { copyText } from '../lib/clipboard';
import {
  DNS_TYPES,
  compareDns,
  normalizeQuery,
  ptrName,
  queryDns,
  type DnsQuery,
  type DnsResult,
  type DnsType
} from '../lib/dns';
import { collectFingerprint, type Fingerprint } from '../lib/fingerprint';
import {
  detect,
  fetchQuality,
  fetchRisk,
  groupByIp,
  IP_SERVICES,
  networkTypeLabel,
  reportToMarkdown,
  type Check,
  type CheckState,
  type IpQuality,
  type IpResult,
  type IpRisk,
  type ReportSection
} from '../lib/ip';
import {
  bytesText,
  msText,
  readConnection,
  readNavigationTiming,
  readResourceTimings,
  watchConnection,
  type ConnectionInfo,
  type NavigationTiming,
  type ResourceTarget,
  type ResourceTiming
} from '../lib/netdiag';
import { gatherCandidates, type RtcCandidate } from '../lib/rtc';
import { parseUserAgent, readClientHints, type ClientHints, type UaInfo } from '../lib/ua';
import {
  observeVitals,
  VITAL_LIMITS,
  VITAL_RATING_WORDS,
  type Vital,
  type VitalRating
} from '../lib/vitals';
import styles from './IpCheck.module.css';

/** 单个接口对某个 IP 的查询结果 */
type Lookup<T> = {
  state: 'pending' | 'ok' | 'error';
  data: T | null;
  error: string;
};

/** 一个出口 IP 的质量与风险查询 */
type IpLookup = {
  ip: string;
  quality: Lookup<IpQuality>;
  risk: Lookup<IpRisk>;
};

type RtcState = {
  state: 'pending' | 'ok' | 'error';
  candidates: RtcCandidate[];
  error: string;
};

type DnsState = {
  input: string;
  type: DnsType;
  running: boolean;
  query: DnsQuery | null;
  results: DnsResult[];
  error: string;
};

type FingerprintState = {
  state: 'pending' | 'ok' | 'error';
  data: Fingerprint | null;
  error: string;
};

type Viewport = {
  innerWidth: number;
  innerHeight: number;
  screenWidth: number;
  screenHeight: number;
  dpr: number;
  orientation: string;
};

type Copied = { key: string; ok: boolean };

type ExportState = { text: string; kind: '' | 'ok' | 'error' };

/** 导出用的结构化结果，Markdown 与 JSON 都从它生成 */
type Snapshot = {
  generatedAt: string;
  status: string;
  groups: { ip: string; version: number; hosts: string[] }[];
  services: { host: string; state: string; ip: string; detail: string; elapsed: number; error: string }[];
  lookups: {
    ip: string;
    summary: string;
    quality: Lookup<IpQuality>;
    risk: Lookup<IpRisk>;
  }[];
  rtc: RtcState;
  dns: { input: string; type: string; query: DnsQuery | null; results: DnsResult[]; comparison: string; error: string };
  fingerprint: Fingerprint | null;
  fingerprintError: string;
  ua: UaInfo;
  hints: ClientHints | null;
  viewport: Viewport;
  vitals: Vital[];
  connection: ConnectionInfo;
  timings: ResourceTiming[];
  navigation: NavigationTiming | null;
};

const SECTIONS = [
  { id: 'ip-summary', label: '出口 IP' },
  { id: 'ip-quality', label: 'IP 质量与风险' },
  { id: 'ip-services', label: '各服务结果' },
  { id: 'dns', label: 'DNS' },
  { id: 'webrtc', label: 'WebRTC' },
  { id: 'fingerprint', label: '指纹与隐私' },
  { id: 'env', label: '浏览器与环境' },
  { id: 'vitals', label: '性能' },
  { id: 'netdiag', label: '网络诊断' }
];

const RTC_LABELS: Record<RtcCandidate['type'], string> = {
  srflx: '公网地址',
  host: '本地地址',
  relay: '中继地址'
};

const STATE_WORDS: Record<Check['state'], string> = { yes: '是', no: '否', unknown: '未知' };

const SERVICE_STATE_WORDS: Record<IpResult['state'], string> = {
  pending: '进行中',
  ok: '成功',
  error: '失败'
};

const CHECK_ORDER: Record<CheckState, number> = { yes: 0, unknown: 1, no: 2 };

const SERVICE_TARGETS: ResourceTarget[] = IP_SERVICES.map((service) => ({
  id: service.id,
  label: service.host,
  url: service.url
}));

const EMPTY_DNS: DnsState = {
  input: '',
  type: 'PTR',
  running: false,
  query: null,
  results: [],
  error: ''
};

function waiting<T>(): Lookup<T> {
  return { state: 'pending', data: null, error: '' };
}

function emptyResults(): IpResult[] {
  return IP_SERVICES.map((service) => ({
    id: service.id,
    host: service.host,
    state: 'pending',
    ip: '',
    detail: '',
    elapsed: 0,
    error: ''
  }));
}

function errorText(cause: unknown): string {
  return cause instanceof Error ? cause.message : '查询失败';
}

function ownerText(company: string, asn: string): string {
  return [company, asn].filter(Boolean).join(' · ') || '未知';
}

/** 风险检查的汇总：命中的项目，或者全部未命中 */
function riskText(checks: Check[]): string {
  const hits = checks.filter((check) => check.state === 'yes').map((check) => check.label);
  if (hits.length > 0) return `命中 ${hits.length} 项：${hits.join('、')}。`;
  const unknown = checks.filter((check) => check.state === 'unknown').length;
  if (unknown > 0) return `${checks.length - unknown} 项检查未命中，${unknown} 项未知。`;
  return `${checks.length} 项检查全部未命中。`;
}

/** 两个接口合起来的一行风险结论 */
function lookupSummary(lookup: IpLookup): { text: string; hit: boolean } {
  const checks: Check[] = [];
  if (lookup.quality.data) checks.push(...lookup.quality.data.checks);
  if (lookup.risk.data) checks.push(...lookup.risk.data.risks);
  if (checks.length === 0) return { text: '风险汇总：还没有接口返回风险检查结果。', hit: false };

  const hits = checks.filter((check) => check.state === 'yes');
  const unknown = checks.filter((check) => check.state === 'unknown').length;
  const clean = checks.length - hits.length - unknown;
  if (hits.length > 0) {
    const labels = [...new Set(hits.map((check) => check.label))];
    return {
      text: `风险汇总：命中 ${hits.length} 项（${labels.join('、')}），未知 ${unknown} 项，未命中 ${clean} 项。`,
      hit: true
    };
  }
  if (unknown > 0) return { text: `风险汇总：未命中 ${clean} 项，另有 ${unknown} 项未知。`, hit: false };
  return { text: `风险汇总：${clean} 项检查全部未命中。`, hit: false };
}

function sortChecks(checks: Check[]): Check[] {
  return [...checks].sort((a, b) => CHECK_ORDER[a.state] - CHECK_ORDER[b.state]);
}

function orientationText(type: string): string {
  if (!type) return window.innerWidth >= window.innerHeight ? '横屏' : '竖屏';
  if (type.startsWith('portrait')) return `竖屏（${type}）`;
  if (type.startsWith('landscape')) return `横屏（${type}）`;
  return type;
}

function readViewport(): Viewport {
  const orientation = (screen as Screen & { orientation?: { type?: string } }).orientation;
  return {
    innerWidth: window.innerWidth,
    innerHeight: window.innerHeight,
    screenWidth: screen.width,
    screenHeight: screen.height,
    dpr: window.devicePixelRatio || 1,
    orientation: orientationText(orientation?.type ?? '')
  };
}

function download(fileName: string, text: string, mime: string): void {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

function stamp(): string {
  return new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
}

function Tags({ checks, risk = false }: { checks: Check[]; risk?: boolean }) {
  return (
    <ul className="ip-tags">
      {sortChecks(checks).map((check) => {
        // 风险项命中标红，地址类型命中只做强调
        const on = check.state === 'yes' ? (risk ? ' is-hit' : ' is-on') : '';
        const extra =
          check.state === 'unknown'
            ? ` ${styles.tag} ${styles.tagUnknown}`
            : check.state === 'no'
              ? ` ${styles.tag} ${styles.tagNo}`
              : ` ${styles.tag}`;
        return (
          <li className={`ip-tag${on}${extra}`} key={check.label}>
            {check.label} {STATE_WORDS[check.state]}
          </li>
        );
      })}
    </ul>
  );
}

function QualitySource({ lookup }: { lookup: Lookup<IpQuality> }) {
  const item = lookup.data;
  return (
    <div className="ip-source">
      <h4 className="ip-source-title">ipregistry</h4>
      {lookup.state === 'pending' && <p className="ip-pending">正在查询…</p>}
      {lookup.state === 'error' && <p className="ip-error">{lookup.error}</p>}
      {lookup.state === 'ok' && item && (
        <ul className="ip-list">
          <li className="ip-row">
            <span className="ip-host">网络类型</span>
            <span className="ip-text">
              {item.networkType ? networkTypeLabel(item.networkType) : '未知'}
            </span>
            {item.anycast && <span className="ip-detail">任播地址</span>}
          </li>
          <li className="ip-row">
            <span className="ip-host">所属网络</span>
            <span className="ip-text">{ownerText(item.company, item.asn)}</span>
          </li>
          <li className="ip-row">
            <span className="ip-host">风险检查</span>
            <Tags checks={item.checks} risk />
            <span
              className={item.checks.some((check) => check.state === 'yes') ? 'ip-detail is-hit' : 'ip-detail'}
            >
              {riskText(item.checks)}
            </span>
          </li>
        </ul>
      )}
    </div>
  );
}

function RiskSource({ lookup }: { lookup: Lookup<IpRisk> }) {
  const item = lookup.data;
  return (
    <div className="ip-source">
      <h4 className="ip-source-title">ip.net.coffee</h4>
      {lookup.state === 'pending' && <p className="ip-pending">正在查询…</p>}
      {lookup.state === 'error' && <p className="ip-error">{lookup.error}</p>}
      {lookup.state === 'ok' && item && (
        <ul className="ip-list">
          <li className="ip-row">
            <span className="ip-host">网络类型</span>
            <span className="ip-text">
              {item.networkType ? networkTypeLabel(item.networkType) : '未知'}
            </span>
          </li>
          <li className="ip-row">
            <span className="ip-host">所属网络</span>
            <span className="ip-text">{ownerText(item.company, item.asn)}</span>
            {item.detail && <span className="ip-detail">{item.detail}</span>}
          </li>
          <li className="ip-row">
            <span className="ip-host">地址类型</span>
            <Tags checks={item.types} />
          </li>
          <li className="ip-row">
            <span className="ip-host">风险检查</span>
            <Tags checks={item.risks} risk />
            <span
              className={item.risks.some((check) => check.state === 'yes') ? 'ip-detail is-hit' : 'ip-detail'}
            >
              {riskText(item.risks)}
            </span>
          </li>
          {item.trustScore !== null && (
            <li className="ip-row">
              <span className="ip-host">信任分</span>
              <span className="ip-text">{item.trustScore}</span>
              {item.abuserScore && <span className="ip-detail">滥用评分 {item.abuserScore}</span>}
            </li>
          )}
        </ul>
      )}
    </div>
  );
}

function ServiceTable({ results }: { results: IpResult[] }) {
  const slowest = results.reduce(
    (max, result) => (result.state === 'ok' && result.elapsed > max ? result.elapsed : max),
    0
  );
  return (
    <div className={styles.tableWrap}>
      <table className={styles.table}>
        <thead>
          <tr>
            <th>服务</th>
            <th>状态</th>
            <th>IP</th>
            <th>归属地</th>
            <th>耗时</th>
          </tr>
        </thead>
        <tbody>
          {results.map((result) => {
            const ratio =
              result.state === 'ok' && slowest > 0
                ? Math.min(100, Math.round((result.elapsed / slowest) * 100))
                : 0;
            return (
              <tr key={result.id} className={result.state === 'error' ? styles.rowFailed : undefined}>
                <td>{result.host}</td>
                <td>
                  {SERVICE_STATE_WORDS[result.state]}
                  {result.state === 'error' && <span className={styles.cellNote}>{result.error}</span>}
                </td>
                <td className={styles.mono}>{result.state === 'ok' ? result.ip : '—'}</td>
                <td>{result.state === 'ok' && result.detail ? result.detail : '—'}</td>
                <td>
                  {result.state === 'ok' && (
                    <>
                      <span className={styles.elapsed}>{result.elapsed} ms</span>
                      <span className={styles.bar}>
                        <span className={styles.barFill} style={{ width: `${ratio}%` }} />
                      </span>
                    </>
                  )}
                  {result.state === 'pending' && <span className={styles.elapsed}>检测中…</span>}
                  {result.state === 'error' && <span className={styles.elapsed}>—</span>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function AnswerTable({ answers }: { answers: DnsResult['answers'] }) {
  return (
    <div className={styles.tableWrap}>
      <table className={styles.table}>
        <thead>
          <tr>
            <th>类型</th>
            <th>TTL</th>
            <th>数据</th>
            <th>名称</th>
          </tr>
        </thead>
        <tbody>
          {answers.map((answer, index) => (
            <tr key={`${answer.type} ${answer.data} ${index}`}>
              <td className={styles.nowrap}>{answer.type}</td>
              <td className={styles.nowrap}>{answer.ttl} 秒</td>
              <td className={styles.mono}>{answer.data}</td>
              <td className={styles.mono}>{answer.name || '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function InfoList({ items }: { items: { label: string; value: string }[] }) {
  return (
    <ul className="ip-list">
      {items.map((item) => (
        <li className="ip-row" key={item.label}>
          <span className="ip-host">{item.label}</span>
          <span className="ip-text">{item.value}</span>
        </li>
      ))}
    </ul>
  );
}

function ratingClass(rating: VitalRating): string {
  if (rating === 'good') return `${styles.tag} ${styles.tagGood}`;
  if (rating === 'needs-improvement') return `${styles.tag} ${styles.tagFair}`;
  if (rating === 'poor') return `${styles.tag} ${styles.tagPoor}`;
  if (rating === 'pending') return `${styles.tag} ${styles.tagUnknown}`;
  return `${styles.tag} ${styles.tagNo}`;
}

function snapshotMarkdown(data: Snapshot): string {
  const sections: ReportSection[] = [];

  sections.push({
    title: '出口 IP',
    lines: [
      data.status,
      ...(data.groups.length > 1
        ? ['各服务看到的 IP 不一致，常见原因是同时有 IPv4 和 IPv6，或者走了代理、分流。']
        : [])
    ],
    table: {
      head: ['IP', '版本', '返回它的服务'],
      rows: data.groups.map((group) => [group.ip, `IPv${group.version}`, group.hosts.join('、')])
    }
  });

  sections.push({
    title: '各服务结果',
    table: {
      head: ['服务', '状态', 'IP', '归属地', '耗时'],
      rows: data.services.map((service) => [
        service.host,
        service.state,
        service.ip || '—',
        service.detail || '—',
        service.state === '成功' ? `${service.elapsed} ms` : '—'
      ])
    },
    lines: data.services
      .filter((service) => service.state === '失败')
      .map((service) => `${service.host}：${service.error}`)
  });

  for (const lookup of data.lookups) {
    const quality = lookup.quality.data;
    const risk = lookup.risk.data;
    const lines = [lookup.summary];
    if (lookup.quality.state === 'error') lines.push(`ipregistry：${lookup.quality.error}`);
    if (lookup.risk.state === 'error') lines.push(`ip.net.coffee：${lookup.risk.error}`);
    const rows: [string, string][] = [];
    if (quality) {
      rows.push(['ipregistry 网络类型', quality.networkType ? networkTypeLabel(quality.networkType) : '未知']);
      rows.push(['ipregistry 所属网络', ownerText(quality.company, quality.asn)]);
      if (quality.anycast) rows.push(['ipregistry 任播', '是']);
      rows.push([
        'ipregistry 风险检查',
        quality.checks.map((check) => `${check.label} ${STATE_WORDS[check.state]}`).join('、')
      ]);
    }
    if (risk) {
      rows.push(['ip.net.coffee 网络类型', risk.networkType ? networkTypeLabel(risk.networkType) : '未知']);
      rows.push(['ip.net.coffee 所属网络', ownerText(risk.company, risk.asn)]);
      if (risk.detail) rows.push(['ip.net.coffee 附加信息', risk.detail]);
      rows.push([
        'ip.net.coffee 地址类型',
        risk.types.map((check) => `${check.label} ${STATE_WORDS[check.state]}`).join('、')
      ]);
      rows.push([
        'ip.net.coffee 风险检查',
        risk.risks.map((check) => `${check.label} ${STATE_WORDS[check.state]}`).join('、')
      ]);
      if (risk.trustScore !== null) rows.push(['ip.net.coffee 信任分', String(risk.trustScore)]);
      if (risk.abuserScore) rows.push(['ip.net.coffee 滥用评分', risk.abuserScore]);
    }
    sections.push({ title: `IP 质量与风险：${lookup.ip}`, lines, rows });
  }

  sections.push({
    title: 'WebRTC',
    lines: [
      data.rtc.state === 'error' ? data.rtc.error : '',
      data.rtc.state === 'ok' && data.rtc.candidates.length === 0
        ? '没有收集到候选地址，可能是浏览器或扩展拦截了 WebRTC。'
        : ''
    ],
    table: {
      head: ['类型', '地址', '协议与端口', '备注'],
      rows: data.rtc.candidates.map((candidate) => [
        RTC_LABELS[candidate.type],
        candidate.address,
        `${candidate.protocol} ${candidate.port}`,
        candidate.mdns ? '浏览器用 mDNS 主机名隐藏了真实内网 IP' : ''
      ])
    }
  });

  sections.push({
    title: 'DNS 查询（DoH）',
    lines: [
      data.dns.query
        ? `查询 ${data.dns.query.name}，类型 ${data.dns.query.type}${data.dns.query.note ? `（${data.dns.query.note}）` : ''}`
        : '还没有查询。',
      data.dns.error,
      data.dns.comparison
    ],
    table: {
      head: ['解析器', '状态', '返回码', '耗时', '答案'],
      rows: data.dns.results.map((result) => [
        result.label,
        result.state === 'ok' ? '成功' : '失败',
        result.state === 'ok' ? result.rcodeText : result.error,
        result.state === 'ok' ? `${result.elapsed} ms` : '—',
        result.answers.map((answer) => `${answer.type} ${answer.data}（TTL ${answer.ttl}）`).join('；') || '无'
      ])
    }
  });

  const print = data.fingerprint;
  sections.push({
    title: '浏览器指纹与隐私',
    lines: [
      print
        ? `综合指纹哈希（${print.composite.algorithm}，${print.composite.parts} 个分量）：${print.composite.hash}`
        : data.fingerprintError || '还没有采集。',
      print ? `Canvas：${print.canvas.state === 'ok' ? print.canvas.hash : print.canvas.error}` : '',
      print
        ? `WebGL：${print.webgl.state === 'ok' ? `${print.webgl.vendor} / ${print.webgl.renderer}（${print.webgl.hash}）` : print.webgl.error}`
        : '',
      print ? `Audio：${print.audio.state === 'ok' ? print.audio.hash : print.audio.error}` : '',
      print
        ? `字体：已安装 ${print.fonts.installed.length} / ${print.fonts.installed.length + print.fonts.missing.length}（${print.fonts.installed.join('、') || '无'}）`
        : ''
    ],
    rows: print
      ? [
          ...print.navigator.map((item): [string, string] => [`navigator.${item.label}`, item.value]),
          ...print.timezone.map((item): [string, string] => [item.label, item.value]),
          ...print.screen.map((item): [string, string] => [`屏幕 ${item.label}`, item.value]),
          ...print.storage.map((item): [string, string] => [`存储 ${item.label}`, item.text])
        ]
      : undefined
  });

  const envRows: [string, string][] = [
    ['浏览器', `${data.ua.browser.name} ${data.ua.browser.version}`.trim()],
    ['系统', `${data.ua.system.name} ${data.ua.system.version}`.trim()],
    ['内核', `${data.ua.engine.name} ${data.ua.engine.version}`.trim()],
    ['User-Agent', data.ua.raw]
  ];
  if (data.hints && data.hints.supported) {
    envRows.push(['userAgentData 品牌', data.hints.brands.map((item) => `${item.name} ${item.version}`).join('、')]);
    envRows.push(['userAgentData 平台', data.hints.platform || '未知']);
    envRows.push([
      'userAgentData 移动设备',
      data.hints.mobile === null ? '未知' : data.hints.mobile ? '是' : '否'
    ]);
    for (const item of data.hints.high) envRows.push([item.label, item.value]);
  } else {
    envRows.push(['userAgentData', data.hints ? data.hints.error : '未读取']);
  }
  sections.push({
    title: '浏览器与环境',
    rows: envRows,
    lines: data.ua.notes
  });

  sections.push({
    title: '本页性能（Web Vitals 自测）',
    table: {
      head: ['指标', '数值', '评级', '说明'],
      rows: data.vitals.map((vital) => [
        vital.label,
        vital.text,
        VITAL_RATING_WORDS[vital.rating],
        vital.reason
      ])
    }
  });

  sections.push({
    title: '网络诊断',
    lines: [data.connection.supported ? '' : data.connection.reason],
    rows: [
      ['连接类型', data.connection.effectiveTypeLabel],
      ['往返时延 rtt', msText(data.connection.rtt)],
      ['下行带宽 downlink', data.connection.downlink === null ? '—' : `${data.connection.downlink} Mbps`],
      ['省流模式 saveData', data.connection.saveData === null ? '未提供' : data.connection.saveData ? '已开启' : '未开启'],
      ['物理连接', data.connection.type]
    ],
    table: {
      head: ['服务', 'DNS', 'TCP', 'TLS', 'TTFB', '总耗时'],
      rows: data.timings.map((timing) => [
        timing.label,
        msText(timing.dns),
        msText(timing.tcp),
        msText(timing.tls),
        msText(timing.ttfb),
        msText(timing.total)
      ])
    }
  });

  if (data.navigation) {
    sections.push({
      title: '最近一次导航',
      rows: [
        ['导航类型', data.navigation.type],
        ['协议', data.navigation.protocol || '未知'],
        ['TTFB', msText(data.navigation.ttfb)],
        ['DOM 可交互', msText(data.navigation.domInteractive)],
        ['DOMContentLoaded', msText(data.navigation.domContentLoaded)],
        ['load', msText(data.navigation.load)],
        ['传输大小', bytesText(data.navigation.transferSize)]
      ]
    });
  }

  sections.push({
    title: '视口',
    rows: [
      ['视口 innerWidth × innerHeight', `${data.viewport.innerWidth} × ${data.viewport.innerHeight}`],
      ['屏幕宽高', `${data.viewport.screenWidth} × ${data.viewport.screenHeight}`],
      ['设备像素比 DPR', String(data.viewport.dpr)],
      ['方向', data.viewport.orientation]
    ]
  });

  return reportToMarkdown(
    'IP 检测报告',
    [
      `生成时间：${data.generatedAt}`,
      '由 Mask47631网页工具箱的 IP 检测页面导出；页面不保存任何数据。'
    ],
    sections
  );
}

export default function IpCheck() {
  usePageTitle('IP 检测');

  const [results, setResults] = useState<IpResult[]>(emptyResults);
  const [lookups, setLookups] = useState<IpLookup[]>([]);
  const [rtc, setRtc] = useState<RtcState>({ state: 'pending', candidates: [], error: '' });
  const [running, setRunning] = useState(false);
  const [copied, setCopied] = useState<Copied | null>(null);
  // 重新检测或离开页面时，中断上一轮还没返回的请求
  const controller = useRef<AbortController | null>(null);

  const [dns, setDns] = useState<DnsState>(EMPTY_DNS);
  const dnsController = useRef<AbortController | null>(null);
  // 输入框没被用户改过，就跟着当前出口 IP 自动填 PTR 反查
  const dnsAuto = useRef(true);

  const [fingerprint, setFingerprint] = useState<FingerprintState>({
    state: 'pending',
    data: null,
    error: ''
  });
  const fingerprintController = useRef<AbortController | null>(null);

  const [ua] = useState<UaInfo>(() => parseUserAgent(navigator.userAgent));
  const [hints, setHints] = useState<ClientHints | null>(null);
  const [viewport, setViewport] = useState<Viewport>(readViewport);

  const [vitals, setVitals] = useState<Vital[]>([]);

  const [connection, setConnection] = useState<ConnectionInfo>(readConnection);
  const [timings, setTimings] = useState<ResourceTiming[]>([]);
  const [navigation, setNavigation] = useState<NavigationTiming | null>(null);

  const [exportOpen, setExportOpen] = useState(false);
  const [exportState, setExportState] = useState<ExportState>({ text: '', kind: '' });

  async function runDns(input: string, type: DnsType) {
    dnsController.current?.abort();
    const current = new AbortController();
    dnsController.current = current;

    let query: DnsQuery;
    try {
      query = normalizeQuery(input, type);
    } catch (cause) {
      setDns({ input, type, running: false, query: null, results: [], error: errorText(cause) });
      return;
    }

    setDns({ input, type: query.type, running: true, query, results: [], error: '' });

    let answers: DnsResult[];
    try {
      answers = await queryDns(query.name, query.type, current.signal);
    } catch (cause) {
      if (current.signal.aborted) return;
      setDns((previous) => ({ ...previous, running: false, error: errorText(cause) }));
      return;
    }
    if (current.signal.aborted) return;
    setDns((previous) => ({ ...previous, running: false, results: answers }));
  }

  async function collect() {
    fingerprintController.current?.abort();
    const current = new AbortController();
    fingerprintController.current = current;
    setFingerprint({ state: 'pending', data: null, error: '' });

    try {
      const data = await collectFingerprint(current.signal);
      if (!current.signal.aborted) setFingerprint({ state: 'ok', data, error: '' });
    } catch (cause) {
      if (current.signal.aborted) return;
      setFingerprint({ state: 'error', data: null, error: errorText(cause) });
    }
  }

  async function run() {
    controller.current?.abort();
    const current = new AbortController();
    controller.current = current;
    setRunning(true);
    setCopied(null);
    setResults(emptyResults());
    setLookups([]);
    setRtc({ state: 'pending', candidates: [], error: '' });

    // 不依赖出口 IP 的查询先并行发出
    const others = gatherCandidates(current.signal).then(
      (candidates) => {
        if (!current.signal.aborted) setRtc({ state: 'ok', candidates, error: '' });
      },
      (cause: unknown) => {
        if (current.signal.aborted) return;
        setRtc({ state: 'error', candidates: [], error: errorText(cause) });
      }
    );

    const settled = await Promise.all(
      IP_SERVICES.map(async (service) => {
        const patch = await detect(service, current.signal).then(
          (info) => ({ ...info, state: 'ok' as const, error: '' }),
          (cause: unknown) => ({
            ip: '',
            detail: '',
            elapsed: 0,
            state: 'error' as const,
            error: cause instanceof Error ? cause.message : '检测失败'
          })
        );
        const result: IpResult = { id: service.id, host: service.host, ...patch };
        if (!current.signal.aborted) {
          setResults((previous) => previous.map((item) => (item.id === service.id ? result : item)));
        }
        return result;
      })
    );

    // 两个接口都要按 IP 查询，等各服务的结果出来后，每个出口 IP 各查一遍
    const found = groupByIp(settled);
    if (!current.signal.aborted) {
      setLookups(
        found.map((group) => ({
          ip: group.ip,
          quality: waiting<IpQuality>(),
          risk: waiting<IpRisk>()
        }))
      );
    }
    const update = (ip: string, patch: (entry: IpLookup) => IpLookup) => {
      if (current.signal.aborted) return;
      setLookups((previous) => previous.map((entry) => (entry.ip === ip ? patch(entry) : entry)));
    };
    await Promise.all(
      found.flatMap((group) => [
        fetchQuality(group.ip, current.signal).then(
          (data) => update(group.ip, (entry) => ({ ...entry, quality: { state: 'ok', data, error: '' } })),
          (cause: unknown) =>
            update(group.ip, (entry) => ({
              ...entry,
              quality: { state: 'error', data: null, error: errorText(cause) }
            }))
        ),
        fetchRisk(group.ip, current.signal).then(
          (data) => update(group.ip, (entry) => ({ ...entry, risk: { state: 'ok', data, error: '' } })),
          (cause: unknown) =>
            update(group.ip, (entry) => ({
              ...entry,
              risk: { state: 'error', data: null, error: errorText(cause) }
            }))
        )
      ])
    );

    await others;
    if (current.signal.aborted) return;

    setTimings(readResourceTimings(SERVICE_TARGETS));
    setNavigation(readNavigationTiming());
    setRunning(false);

    // 默认填入当前出口 IP 的 PTR 反查
    if (dnsAuto.current && found.length > 0 && ptrName(found[0].ip)) {
      void runDns(found[0].ip, 'PTR');
    }
  }

  useEffect(() => {
    void run();
    void collect();
    const watcher = observeVitals(setVitals);
    let alive = true;
    void readClientHints().then((value) => {
      if (alive) setHints(value);
    });
    const onResize = () => setViewport(readViewport());
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    const unwatch = watchConnection(() => setConnection(readConnection()));

    return () => {
      alive = false;
      controller.current?.abort();
      dnsController.current?.abort();
      fingerprintController.current?.abort();
      watcher.stop();
      unwatch();
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
    };
  }, []);

  async function copy(key: string, text: string) {
    let ok = true;
    try {
      await copyText(text);
    } catch {
      ok = false;
    }
    setCopied({ key, ok });
    window.setTimeout(() => setCopied(null), 1500);
  }

  function buildSnapshot(): Snapshot {
    const groups = groupByIp(results);
    const pendingCount = results.filter((result) => result.state === 'pending').length;
    const failedCount = results.filter((result) => result.state === 'error').length;
    const succeeded = results.length - pendingCount - failedCount;
    const failure = failedCount > 0 ? `，另有 ${failedCount} 个服务失败` : '';

    let status = '';
    if (pendingCount > 0) {
      status = `正在检测，已完成 ${results.length - pendingCount} / ${results.length}。`;
    } else if (succeeded === 0) {
      status = '所有服务都没有返回结果，请检查网络后重试。';
    } else if (groups.length === 1) {
      status = `${succeeded} 个服务返回的 IP 一致${failure}。`;
    } else {
      status = `${succeeded} 个服务返回了 ${groups.length} 个不同的 IP${failure}。`;
    }

    return {
      generatedAt: new Date().toLocaleString('zh-CN'),
      status,
      groups: groups.map((group) => ({
        ip: group.ip,
        version: group.version,
        hosts: group.hosts
      })),
      services: results.map((result) => ({
        host: result.host,
        state: SERVICE_STATE_WORDS[result.state],
        ip: result.ip,
        detail: result.detail,
        elapsed: result.elapsed,
        error: result.error
      })),
      lookups: lookups.map((lookup) => ({
        ip: lookup.ip,
        summary: lookupSummary(lookup).text,
        quality: lookup.quality,
        risk: lookup.risk
      })),
      rtc,
      dns: {
        input: dns.input,
        type: dns.type,
        query: dns.query,
        results: dns.results,
        comparison: dns.results.length > 0 ? compareDns(dns.results).text : '',
        error: dns.error
      },
      fingerprint: fingerprint.data,
      fingerprintError: fingerprint.error,
      ua,
      hints,
      viewport,
      vitals,
      connection,
      timings,
      navigation
    };
  }

  async function exportCopy(format: 'markdown' | 'json') {
    const text =
      format === 'json' ? JSON.stringify(buildSnapshot(), null, 2) : snapshotMarkdown(buildSnapshot());
    let ok = true;
    try {
      await copyText(text);
    } catch {
      ok = false;
    }
    setExportState({
      text: ok ? `已复制 ${format === 'json' ? 'JSON' : 'Markdown'}（${text.length} 个字符）` : '复制失败',
      kind: ok ? 'ok' : 'error'
    });
  }

  function exportDownload(format: 'markdown' | 'json') {
    try {
      const text =
        format === 'json' ? JSON.stringify(buildSnapshot(), null, 2) : snapshotMarkdown(buildSnapshot());
      if (format === 'json') download(`ip-check-${stamp()}.json`, text, 'application/json');
      else download(`ip-check-${stamp()}.md`, text, 'text/markdown;charset=utf-8');
      setExportState({ text: '已开始下载', kind: 'ok' });
    } catch {
      setExportState({ text: '下载失败', kind: 'error' });
    }
  }

  const groups = groupByIp(results);
  const pending = results.filter((result) => result.state === 'pending').length;
  const failed = results.filter((result) => result.state === 'error').length;
  const succeeded = results.length - pending - failed;
  const failure = failed > 0 ? `，另有 ${failed} 个服务失败` : '';
  // WebRTC 看到的公网地址不在各服务的结果里
  const rtcMismatch =
    !running &&
    rtc.candidates.some(
      (candidate) => candidate.type === 'srflx' && !groups.some((group) => group.ip === candidate.address)
    );

  let status = { text: '', kind: '' as '' | 'ok' | 'error' };
  if (pending > 0) {
    status.text = `正在检测，已完成 ${results.length - pending} / ${results.length}。`;
  } else if (succeeded === 0) {
    status = { text: '所有服务都没有返回结果，请检查网络后重试。', kind: 'error' };
  } else if (groups.length === 1) {
    status = { text: `${succeeded} 个服务返回的 IP 一致${failure}。`, kind: 'ok' };
  } else {
    status.text = `${succeeded} 个服务返回了 ${groups.length} 个不同的 IP${failure}。`;
  }

  const comparison = dns.results.length > 0 ? compareDns(dns.results) : null;
  const limits = VITAL_LIMITS;

  return (
    <Layout>
      <h1 className="page-title">IP 检测</h1>
      <p className="lead">
        向多个外部服务查询你当前的出口 IP，并对比它们各自看到的结果，同时查询网络类型与风险标记、用 WebRTC 收集本机地址。请求由浏览器直接发往这些服务，本页面不保存任何数据。页面还提供 DNS（DoH）查询、浏览器指纹与隐私检测、User-Agent 解析、本页性能自测和网络诊断。
      </p>

      <div className="toolbar">
        <button type="button" className="btn btn-primary" onClick={() => void run()} disabled={running}>
          {running ? '正在检测…' : '重新检测'}
        </button>
        <button
          type="button"
          className="btn"
          onClick={() => void copy('primary', groups[0].ip)}
          disabled={groups.length === 0}
        >
          {copied?.key === 'primary' ? (copied.ok ? '已复制' : '复制失败') : '复制 IP'}
        </button>
        <button
          type="button"
          className="btn"
          onClick={() => setExportOpen((open) => !open)}
          aria-expanded={exportOpen}
        >
          导出结果
        </button>
      </div>

      {exportOpen && (
        <div className={styles.export}>
          <button type="button" className="btn btn-small" onClick={() => void exportCopy('markdown')}>
            复制 Markdown
          </button>
          <button type="button" className="btn btn-small" onClick={() => exportDownload('markdown')}>
            下载 Markdown
          </button>
          <button type="button" className="btn btn-small" onClick={() => void exportCopy('json')}>
            复制 JSON
          </button>
          <button type="button" className="btn btn-small" onClick={() => exportDownload('json')}>
            下载 JSON
          </button>
          {exportState.text && (
            <span
              className={exportState.kind === 'error' ? styles.exportError : styles.exportNote}
              role="status"
            >
              {exportState.text}
            </span>
          )}
        </div>
      )}

      <nav className={styles.nav} aria-label="页面导航">
        <ul className={styles.navList}>
          {SECTIONS.map((section) => (
            <li key={section.id}>
              <a className={styles.navLink} href={`#${section.id}`}>
                {section.label}
              </a>
            </li>
          ))}
        </ul>
      </nav>

      <p
        className={status.kind ? `status ${status.kind}` : 'status'}
        role="status"
        aria-live="polite"
      >
        {status.text}
      </p>

      <section className={`ip-card ${styles.section}`} id="ip-summary">
        <h2 className="ip-title">出口 IP</h2>
        {groups.length === 0 && pending > 0 && <p className="ip-pending">正在检测…</p>}
        {groups.length === 0 && pending === 0 && (
          <p className="ip-error">没有查询到出口 IP，请检查网络后重试。</p>
        )}
        {groups.length > 0 && (
          <div className={styles.hero}>
            {groups.map((group) => (
              <div className={styles.heroItem} key={group.ip}>
                <div className={styles.heroHead}>
                  <span className={styles.badge}>IPv{group.version}</span>
                  <code className={styles.heroIp}>{group.ip}</code>
                  <button
                    type="button"
                    className="btn btn-small"
                    onClick={() => void copy(group.ip, group.ip)}
                  >
                    {copied?.key === group.ip ? (copied.ok ? '已复制' : '复制失败') : '复制'}
                  </button>
                </div>
                <p className={styles.heroMeta}>
                  IPv{group.version} · {group.hosts.length} 个服务：{group.hosts.join('、')}
                </p>
              </div>
            ))}
          </div>
        )}
        <div
          className={styles.progress}
          role="img"
          aria-label={`成功 ${succeeded} 个，失败 ${failed} 个，进行中 ${pending} 个`}
        >
          <span className={styles.progressOk} style={{ flexGrow: succeeded }} />
          <span className={styles.progressFail} style={{ flexGrow: failed }} />
          <span className={styles.progressWait} style={{ flexGrow: pending }} />
        </div>
        <p className={styles.progressText}>
          各服务一致性：成功 {succeeded} · 失败 {failed} · 进行中 {pending}（共 {results.length} 个服务）
        </p>
        {groups.length > 1 && (
          <p className="ip-note">
            各服务看到的 IP 不一致，常见原因是同时有 IPv4 和 IPv6，或者走了代理、分流。
          </p>
        )}
      </section>

      <section className={`ip-card ${styles.section}`} id="ip-quality">
        <h2 className="ip-title">IP 质量与风险</h2>
        {lookups.length === 0 &&
          (pending > 0 ? (
            <p className="ip-pending">正在查询…</p>
          ) : (
            <p className="ip-error">没有查询到出口 IP，无法查询质量信息。</p>
          ))}
        {lookups.map((lookup) => {
          const summary = lookupSummary(lookup);
          return (
            <div className="ip-lookup" key={lookup.ip}>
              <h3 className="ip-lookup-title">{lookup.ip}</h3>
              <p className={summary.hit ? `${styles.riskSummary} ${styles.isHit}` : styles.riskSummary}>
                {summary.text}
              </p>
              <div className="ip-sources">
                <QualitySource lookup={lookup.quality} />
                <RiskSource lookup={lookup.risk} />
              </div>
            </div>
          );
        })}
        <p className="ip-note">
          数据来自 ipregistry 的公开试用 key 和 ip.net.coffee 的内部接口，两者都可能被限流。这些标记是第三方数据库的判断，不是权威结论。两个接口都按 IP 查询，各服务返回多个 IP 时会逐个查询，IP 越多越容易触发限流。标签里「未知」表示接口没有给出这一项的判断。
        </p>
      </section>

      <section className={`ip-card ${styles.section}`} id="ip-services">
        <h2 className="ip-title">各服务结果</h2>
        <ServiceTable results={results} />
        <p className="ip-note">耗时条按本轮最慢的服务等比显示，失败的服务只保留错误原因。</p>
      </section>

      <section className={`ip-card ${styles.section}`} id="dns">
        <h2 className="ip-title">DNS 查询（DoH）</h2>
        <p className="ip-note">
          同时向 Cloudflare 和 Google 的公共 DNS over HTTPS 解析器查询，两边结果并列显示并对比是否一致。输入 IP 时会自动改成 PTR 反查。默认填入当前出口 IP 的反查域名。
        </p>
        <form
          className={styles.dnsForm}
          onSubmit={(event) => {
            event.preventDefault();
            dnsAuto.current = false;
            void runDns(dns.input, dns.type);
          }}
        >
          <label className="field">
            域名或 IP
            <input
              className={styles.input}
              value={dns.input}
              placeholder="example.com 或 1.1.1.1"
              onChange={(event) => {
                dnsAuto.current = false;
                const value = event.target.value;
                setDns((previous) => ({ ...previous, input: value }));
              }}
            />
          </label>
          <label className="field">
            类型
            <select
              value={dns.type}
              onChange={(event) => {
                dnsAuto.current = false;
                const value = event.target.value as DnsType;
                setDns((previous) => ({ ...previous, type: value }));
              }}
            >
              {DNS_TYPES.map((type) => (
                <option key={type} value={type}>
                  {type}
                </option>
              ))}
            </select>
          </label>
          <button type="submit" className="btn btn-primary" disabled={dns.running}>
            {dns.running ? '查询中…' : '查询'}
          </button>
          {groups.length > 0 && (
            <button
              type="button"
              className="btn"
              onClick={() => {
                dnsAuto.current = false;
                void runDns(groups[0].ip, 'PTR');
              }}
            >
              反查当前出口 IP
            </button>
          )}
        </form>

        {dns.error && <p className="ip-error">{dns.error}</p>}
        {dns.query && (
          <p className="ip-note">
            查询 {dns.query.name} · 类型 {dns.query.type}
            {dns.query.note ? `（${dns.query.note}）` : ''}
          </p>
        )}
        {dns.running && <p className="ip-pending">正在向两个解析器查询…</p>}
        {!dns.running && comparison && (
          <p className={comparison.same ? styles.compare : `${styles.compare} ${styles.isDifferent}`}>
            {comparison.text}
          </p>
        )}
        {!dns.running && dns.results.length > 0 && (
          <div className="ip-sources">
            {dns.results.map((result) => (
              <div className="ip-source" key={result.resolver}>
                <h4 className="ip-source-title">
                  {result.label}（{result.host}）
                </h4>
                {result.state === 'error' && <p className="ip-error">{result.error}</p>}
                {result.state === 'ok' && (
                  <>
                    <ul className="ip-list">
                      <li className="ip-row">
                        <span className="ip-host">返回码</span>
                        <span className="ip-text">{result.rcodeText}</span>
                        <span className="ip-meta">{result.elapsed} ms</span>
                      </li>
                      <li className="ip-row">
                        <span className="ip-host">DNSSEC</span>
                        <span className="ip-text">
                          {result.authenticated === null
                            ? '解析器没有提供'
                            : result.authenticated
                              ? '已验证（AD = 1）'
                              : '未验证（AD = 0）'}
                        </span>
                      </li>
                    </ul>
                    {result.answers.length === 0 ? (
                      <p className="ip-pending">没有答案。</p>
                    ) : (
                      <AnswerTable answers={result.answers} />
                    )}
                  </>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      <section className={`ip-card ${styles.section}`} id="webrtc">
        <h2 className="ip-title">WebRTC 检测</h2>
        {rtc.state === 'pending' && <p className="ip-pending">正在收集候选地址…</p>}
        {rtc.state === 'error' && <p className="ip-error">{rtc.error}</p>}
        {rtc.state === 'ok' && rtc.candidates.length === 0 && (
          <p className="ip-pending">没有收集到候选地址，可能是浏览器或扩展拦截了 WebRTC。</p>
        )}
        {rtc.state === 'ok' && rtc.candidates.length > 0 && (
          <ul className="ip-list ip-table">
            {rtc.candidates.map((candidate) => (
              <li
                className="ip-row"
                key={`${candidate.type} ${candidate.address}:${candidate.port}`}
              >
                <span className="ip-host">{RTC_LABELS[candidate.type]}</span>
                <code className="ip-value">{candidate.address}</code>
                <span className="ip-meta">
                  {candidate.protocol} {candidate.port}
                </span>
                {candidate.mdns && (
                  <span className="ip-detail">浏览器用 mDNS 主机名隐藏了真实内网 IP</span>
                )}
              </li>
            ))}
          </ul>
        )}
        {rtcMismatch && (
          <p className="ip-note">
            WebRTC 看到的公网地址与上面各服务的结果不一致，可能是双栈网络，或者 WebRTC 没有走代理。
          </p>
        )}
        <p className="ip-note">
          WebRTC 会向 STUN 服务器（stun.cloudflare.com）询问自己的公网地址。浏览器常用 mDNS 主机名代替内网 IP，扩展也可能拦截 WebRTC。
        </p>
      </section>

      <section className={`ip-card ${styles.section}`} id="fingerprint">
        <h2 className="ip-title">浏览器指纹与隐私</h2>
        <p className="ip-note">
          以下数值全部在本机计算，不上传、不保存。设备、字体、显卡和浏览器的细微差异会组合成一个几乎唯一的指纹，网站可以用它跨站追踪你；浏览器扩展、隐私模式或禁用 JavaScript 都能改变这里的结果。
        </p>
        <div className="toolbar">
          <button
            type="button"
            className="btn btn-small"
            onClick={() => void collect()}
            disabled={fingerprint.state === 'pending'}
          >
            {fingerprint.state === 'pending' ? '正在采集…' : '重新采集'}
          </button>
        </div>
        {fingerprint.state === 'pending' && <p className="ip-pending">正在采集指纹…</p>}
        {fingerprint.state === 'error' && <p className="ip-error">{fingerprint.error}</p>}
        {fingerprint.state === 'ok' && fingerprint.data && (
          <>
            <div className={styles.composite}>
              <span className={styles.compositeLabel}>
                综合指纹哈希（{fingerprint.data.composite.algorithm}，{fingerprint.data.composite.parts} 个分量）
              </span>
              <code className={styles.compositeValue}>{fingerprint.data.composite.hash}</code>
              <button
                type="button"
                className="btn btn-small"
                onClick={() => void copy('composite', fingerprint.data?.composite.hash ?? '')}
              >
                {copied?.key === 'composite' ? (copied.ok ? '已复制' : '复制失败') : '复制'}
              </button>
            </div>

            <div className="ip-sources">
              <div className="ip-source">
                <h4 className="ip-source-title">Canvas 指纹</h4>
                {fingerprint.data.canvas.state === 'ok' ? (
                  <ul className="ip-list">
                    <li className="ip-row">
                      <span className="ip-host">{fingerprint.data.canvas.algorithm}</span>
                      <code className="ip-value">{fingerprint.data.canvas.hash}</code>
                    </li>
                  </ul>
                ) : (
                  <p className="ip-error">{fingerprint.data.canvas.error || '采集失败'}</p>
                )}
              </div>

              <div className="ip-source">
                <h4 className="ip-source-title">WebGL 指纹</h4>
                {fingerprint.data.webgl.state === 'ok' ? (
                  <ul className="ip-list">
                    <li className="ip-row">
                      <span className="ip-host">厂商 / 渲染器</span>
                      <span className="ip-text">
                        {fingerprint.data.webgl.vendor} / {fingerprint.data.webgl.renderer}
                      </span>
                      <span className="ip-detail">{fingerprint.data.webgl.version}</span>
                    </li>
                    <li className="ip-row">
                      <span className="ip-host">参数摘要</span>
                      <span className="ip-text">{fingerprint.data.webgl.summary}</span>
                      <code className="ip-value">{fingerprint.data.webgl.hash}</code>
                    </li>
                  </ul>
                ) : (
                  <p className="ip-error">{fingerprint.data.webgl.error || '采集失败'}</p>
                )}
              </div>

              <div className="ip-source">
                <h4 className="ip-source-title">Audio 指纹</h4>
                {fingerprint.data.audio.state === 'ok' ? (
                  <ul className="ip-list">
                    <li className="ip-row">
                      <span className="ip-host">离线渲染振荡器后哈希</span>
                      <code className="ip-value">{fingerprint.data.audio.hash}</code>
                    </li>
                  </ul>
                ) : (
                  <p className="ip-error">{fingerprint.data.audio.error || '采集失败'}</p>
                )}
              </div>

              <div className="ip-source">
                <h4 className="ip-source-title">常见字体</h4>
                {fingerprint.data.fonts.state === 'ok' ? (
                  <ul className="ip-list">
                    <li className="ip-row">
                      <span className="ip-host">
                        已安装 {fingerprint.data.fonts.installed.length} /{' '}
                        {fingerprint.data.fonts.installed.length + fingerprint.data.fonts.missing.length}
                      </span>
                      <span className="ip-text">
                        {fingerprint.data.fonts.installed.join('、') || '没有检测到候选字体'}
                      </span>
                      <code className="ip-value">{fingerprint.data.fonts.hash}</code>
                    </li>
                  </ul>
                ) : (
                  <p className="ip-error">{fingerprint.data.fonts.error || '采集失败'}</p>
                )}
              </div>
            </div>

            <h3 className={styles.subhead}>navigator</h3>
            <InfoList items={fingerprint.data.navigator} />
            <h3 className={styles.subhead}>时区</h3>
            <InfoList items={fingerprint.data.timezone} />
            <h3 className={styles.subhead}>屏幕</h3>
            <InfoList items={fingerprint.data.screen} />
            <h3 className={styles.subhead}>存储可用性</h3>
            <ul className="ip-list">
              {fingerprint.data.storage.map((item) => (
                <li className="ip-row" key={item.label}>
                  <span className="ip-host">{item.label}</span>
                  <span className={item.state === 'ok' ? 'ip-text' : 'ip-error'}>{item.text}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      <section className={`ip-card ${styles.section}`} id="env">
        <h2 className="ip-title">浏览器与环境</h2>
        <InfoList
          items={[
            { label: '浏览器', value: `${ua.browser.name} ${ua.browser.version}`.trim() },
            { label: '系统', value: `${ua.system.name} ${ua.system.version}`.trim() },
            { label: '内核', value: `${ua.engine.name} ${ua.engine.version}`.trim() },
            { label: 'User-Agent', value: ua.raw }
          ]}
        />
        {ua.notes.map((note) => (
          <p className="ip-note" key={note}>
            {note}
          </p>
        ))}

        <h3 className={styles.subhead}>navigator.userAgentData</h3>
        {!hints && <p className="ip-pending">正在读取…</p>}
        {hints && !hints.supported && <p className="ip-note">{hints.error}</p>}
        {hints && hints.supported && (
          <>
            <InfoList
              items={[
                {
                  label: '品牌与版本',
                  value: hints.brands.map((item) => `${item.name} ${item.version}`).join('、') || '未提供'
                },
                { label: '平台', value: hints.platform || '未提供' },
                { label: '移动设备', value: hints.mobile === null ? '未提供' : hints.mobile ? '是' : '否' },
                ...hints.high.map((item) => ({ label: item.label, value: item.value }))
              ]}
            />
            {hints.error && <p className="ip-error">{hints.error}</p>}
          </>
        )}

        <h3 className={styles.subhead}>视口</h3>
        <InfoList
          items={[
            {
              label: '视口 innerWidth × innerHeight',
              value: `${viewport.innerWidth} × ${viewport.innerHeight}`
            },
            { label: '屏幕宽高', value: `${viewport.screenWidth} × ${viewport.screenHeight}` },
            { label: '设备像素比 DPR', value: String(viewport.dpr) },
            { label: '方向', value: viewport.orientation }
          ]}
        />
      </section>

      <section className={`ip-card ${styles.section}`} id="vitals">
        <h2 className="ip-title">本页性能（Web Vitals 自测）</h2>
        <p className="ip-note">
          采集的是本页面自己的指标，从本次导航开始计时。INP 需要在页面上点击或按键后才有数据；不支持的指标会注明原因。
        </p>
        {vitals.length === 0 ? (
          <p className="ip-pending">正在采集…</p>
        ) : (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>指标</th>
                  <th>数值</th>
                  <th>评级</th>
                  <th>说明</th>
                </tr>
              </thead>
              <tbody>
                {vitals.map((vital) => (
                  <tr key={vital.id}>
                    <td className={styles.nowrap}>{vital.label}</td>
                    <td className={styles.nowrap}>{vital.text}</td>
                    <td>
                      <ul className="ip-tags">
                        <li className={`ip-tag ${ratingClass(vital.rating)}`}>
                          {VITAL_RATING_WORDS[vital.rating]}
                        </li>
                      </ul>
                    </td>
                    <td>{vital.reason || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="ip-note">
          评级阈值：LCP ≤ {limits.LCP[0] / 1000} s 好、≤ {limits.LCP[1] / 1000} s 需改进；CLS ≤ {limits.CLS[0]} 好、≤{' '}
          {limits.CLS[1]} 需改进；INP ≤ {limits.INP[0]} ms 好、≤ {limits.INP[1]} ms 需改进；FCP ≤{' '}
          {limits.FCP[0] / 1000} s 好、≤ {limits.FCP[1] / 1000} s 需改进。
        </p>
      </section>

      <section className={`ip-card ${styles.section}`} id="netdiag">
        <h2 className="ip-title">网络诊断</h2>
        <div className="toolbar">
          <button
            type="button"
            className="btn btn-small"
            onClick={() => {
              setConnection(readConnection());
              setTimings(readResourceTimings(SERVICE_TARGETS));
              setNavigation(readNavigationTiming());
            }}
          >
            刷新
          </button>
        </div>

        <h3 className={styles.subhead}>navigator.connection</h3>
        {!connection.supported ? (
          <p className="ip-note">{connection.reason}</p>
        ) : (
          <InfoList
            items={[
              { label: '连接类型 effectiveType', value: connection.effectiveTypeLabel },
              { label: '往返时延 rtt', value: msText(connection.rtt) },
              {
                label: '下行带宽 downlink',
                value: connection.downlink === null ? '未提供' : `${connection.downlink} Mbps`
              },
              {
                label: '省流模式 saveData',
                value: connection.saveData === null ? '未提供' : connection.saveData ? '已开启' : '未开启'
              },
              { label: '物理连接', value: connection.type }
            ]}
          />
        )}

        <h3 className={styles.subhead}>IP 服务请求耗时</h3>
        {timings.length === 0 ? (
          <p className="ip-pending">检测完成后显示各服务的资源计时。</p>
        ) : (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>服务</th>
                  <th>DNS</th>
                  <th>TCP</th>
                  <th>TLS</th>
                  <th>TTFB</th>
                  <th>总耗时</th>
                </tr>
              </thead>
              <tbody>
                {timings.map((timing) => (
                  <tr key={timing.id} className={timing.state === 'ok' ? undefined : styles.rowFailed}>
                    <td>
                      {timing.label}
                      {timing.note && <span className={styles.cellNote}>{timing.note}</span>}
                    </td>
                    <td className={styles.nowrap}>{msText(timing.dns)}</td>
                    <td className={styles.nowrap}>{msText(timing.tcp)}</td>
                    <td className={styles.nowrap}>{msText(timing.tls)}</td>
                    <td className={styles.nowrap}>{msText(timing.ttfb)}</td>
                    <td className={styles.nowrap}>{msText(timing.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="ip-note">
          耗时取自 PerformanceResourceTiming。跨域资源没有开放 Timing-Allow-Origin 时，浏览器只给出总耗时。
        </p>

        <h3 className={styles.subhead}>最近一次导航</h3>
        {!navigation ? (
          <p className="ip-note">浏览器没有提供导航计时。</p>
        ) : (
          <>
            <InfoList
              items={[
                { label: '导航类型', value: navigation.type },
                { label: '协议', value: navigation.protocol || '未知' },
                { label: '重定向', value: msText(navigation.redirect) },
                { label: 'DNS', value: msText(navigation.dns) },
                { label: 'TCP', value: msText(navigation.tcp) },
                { label: 'TLS', value: msText(navigation.tls) },
                { label: 'TTFB', value: msText(navigation.ttfb) },
                { label: 'DOM 可交互', value: msText(navigation.domInteractive) },
                { label: 'DOMContentLoaded', value: msText(navigation.domContentLoaded) },
                { label: 'load', value: msText(navigation.load) },
                { label: '传输大小', value: bytesText(navigation.transferSize) },
                { label: '解压后大小', value: bytesText(navigation.decodedBodySize) }
              ]}
            />
            {navigation.restricted && (
              <p className="ip-note">这次导航没有开放详细的分段耗时，只显示从导航开始算起的时间点。</p>
            )}
          </>
        )}
      </section>

      <p className="ip-note">
        显示的是各服务看到的公网出口 IP。使用代理或 VPN 时，看到的是代理的 IP；同一局域网内的设备通常共用一个出口 IP。
      </p>
    </Layout>
  );
}
