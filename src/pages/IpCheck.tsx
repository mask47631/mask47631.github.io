import { useEffect, useRef, useState } from 'react';
import Layout from '../components/Layout';
import { usePageTitle } from '../hooks/usePageTitle';
import { copyText } from '../lib/clipboard';
import {
  detect,
  fetchQuality,
  fetchRisk,
  groupByIp,
  IP_SERVICES,
  networkTypeLabel,
  type Check,
  type IpQuality,
  type IpResult,
  type IpRisk
} from '../lib/ip';
import { gatherCandidates, type RtcCandidate } from '../lib/rtc';

type CopyState = '' | 'ok' | 'error';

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

function waiting<T>(): Lookup<T> {
  return { state: 'pending', data: null, error: '' };
}

type RtcState = {
  state: 'pending' | 'ok' | 'error';
  candidates: RtcCandidate[];
  error: string;
};

const RTC_LABELS: Record<RtcCandidate['type'], string> = {
  srflx: '公网地址',
  host: '本地地址',
  relay: '中继地址'
};

const STATE_WORDS: Record<Check['state'], string> = { yes: '是', no: '否', unknown: '未知' };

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

function Tags({ checks, risk = false }: { checks: Check[]; risk?: boolean }) {
  return (
    <ul className="ip-tags">
      {checks.map((check) => {
        // 风险项命中标红，地址类型命中只做强调
        const on = check.state === 'yes' ? (risk ? ' is-hit' : ' is-on') : '';
        return (
          <li className={`ip-tag${on}`} key={check.label}>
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

export default function IpCheck() {
  usePageTitle('IP 检测');

  const [results, setResults] = useState<IpResult[]>(emptyResults);
  const [lookups, setLookups] = useState<IpLookup[]>([]);
  const [rtc, setRtc] = useState<RtcState>({ state: 'pending', candidates: [], error: '' });
  const [running, setRunning] = useState(false);
  const [copyState, setCopyState] = useState<CopyState>('');
  // 重新检测或离开页面时，中断上一轮还没返回的请求
  const controller = useRef<AbortController | null>(null);

  async function run() {
    controller.current?.abort();
    const current = new AbortController();
    controller.current = current;
    setRunning(true);
    setCopyState('');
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
    if (!current.signal.aborted) setRunning(false);
  }

  useEffect(() => {
    void run();
    return () => controller.current?.abort();
  }, []);

  async function copy(ip: string) {
    let ok = true;
    try {
      await copyText(ip);
    } catch {
      ok = false;
    }
    setCopyState(ok ? 'ok' : 'error');
    window.setTimeout(() => setCopyState(''), 1500);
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

  return (
    <Layout>
      <h1 className="page-title">IP 检测</h1>
      <p className="lead">
        向多个外部服务查询你当前的出口 IP，并对比它们各自看到的结果，同时查询网络类型与风险标记、用 WebRTC 收集本机地址。请求由浏览器直接发往这些服务，本页面不保存任何数据。
      </p>

      <div className="toolbar">
        <button type="button" className="btn btn-primary" onClick={() => void run()} disabled={running}>
          {running ? '正在检测…' : '重新检测'}
        </button>
        <button
          type="button"
          className="btn"
          onClick={() => copy(groups[0].ip)}
          disabled={groups.length === 0}
        >
          {copyState === 'ok' ? '已复制' : copyState === 'error' ? '复制失败' : '复制 IP'}
        </button>
      </div>

      <p
        className={status.kind ? `status ${status.kind}` : 'status'}
        role="status"
        aria-live="polite"
      >
        {status.text}
      </p>

      {groups.length > 0 && (
        <section className="ip-card">
          <h2 className="ip-title">出口 IP</h2>
          <ul className="ip-list">
            {groups.map((group) => (
              <li className="ip-group" key={group.ip}>
                <code className="ip-value">{group.ip}</code>
                <span className="ip-detail">
                  IPv{group.version} · {group.hosts.length} 个服务：{group.hosts.join('、')}
                </span>
              </li>
            ))}
          </ul>
          {groups.length > 1 && (
            <p className="ip-note">
              各服务看到的 IP 不一致，常见原因是同时有 IPv4 和 IPv6，或者走了代理、分流。
            </p>
          )}
        </section>
      )}

      <section className="ip-card">
        <h2 className="ip-title">各服务结果</h2>
        <ul className="ip-list ip-table">
          {results.map((result) => (
            <li className="ip-row" key={result.id}>
              <span className="ip-host">{result.host}</span>
              {result.state === 'ok' && <code className="ip-value">{result.ip}</code>}
              {result.state === 'ok' && <span className="ip-meta">{result.elapsed} ms</span>}
              {result.state === 'ok' && result.detail && (
                <span className="ip-detail">{result.detail}</span>
              )}
              {result.state === 'error' && <span className="ip-error">{result.error}</span>}
              {result.state === 'pending' && <span className="ip-pending">检测中…</span>}
            </li>
          ))}
        </ul>
      </section>

      <section className="ip-card">
        <h2 className="ip-title">IP 质量与网络类型</h2>
        {lookups.length === 0 &&
          (pending > 0 ? (
            <p className="ip-pending">正在查询…</p>
          ) : (
            <p className="ip-error">没有查询到出口 IP，无法查询质量信息。</p>
          ))}
        {lookups.map((lookup) => (
          <div className="ip-lookup" key={lookup.ip}>
            <h3 className="ip-lookup-title">{lookup.ip}</h3>
            <div className="ip-sources">
              <QualitySource lookup={lookup.quality} />
              <RiskSource lookup={lookup.risk} />
            </div>
          </div>
        ))}
        <p className="ip-note">
          数据来自 ipregistry 的公开试用 key 和 ip.net.coffee 的内部接口，两者都可能被限流。这些标记是第三方数据库的判断，不是权威结论。两个接口都按 IP 查询，各服务返回多个 IP 时会逐个查询，IP 越多越容易触发限流。
        </p>
      </section>

      <section className="ip-card">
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

      <p className="ip-note">
        显示的是各服务看到的公网出口 IP。使用代理或 VPN 时，看到的是代理的 IP；同一局域网内的设备通常共用一个出口 IP。
      </p>
    </Layout>
  );
}
