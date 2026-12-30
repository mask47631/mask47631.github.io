import { useEffect, useRef, useState } from 'react';
import Layout from '../components/Layout';
import { usePageTitle } from '../hooks/usePageTitle';
import { copyText } from '../lib/clipboard';
import {
  SPEED_PROFILES,
  fetchServerInfo,
  isAbortError,
  measureDownload,
  measurePing,
  measureUpload,
  type PingSummary,
  type ServerInfo,
  type SpeedProgress,
  type SpeedProfile
} from '../lib/speedtest';
import styles from './SpeedTest.module.css';

type Phase = 'idle' | 'ping' | 'download' | 'upload' | 'done' | 'error';

function formatMb(bytes: number): string {
  return `${(bytes / 1e6).toFixed(bytes >= 10e6 ? 0 : 1)} MB`;
}

export default function SpeedTest() {
  usePageTitle('网速测试');

  const [profileId, setProfileId] = useState<SpeedProfile['id']>('standard');
  const [phase, setPhase] = useState<Phase>('idle');
  const [ping, setPing] = useState<PingSummary | null>(null);
  const [download, setDownload] = useState<number | null>(null);
  const [upload, setUpload] = useState<number | null>(null);
  const [progress, setProgress] = useState<SpeedProgress | null>(null);
  const [error, setError] = useState('');
  const [info, setInfo] = useState<ServerInfo | null>(null);
  const [infoFailed, setInfoFailed] = useState(false);
  const [copied, setCopied] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const profile = SPEED_PROFILES.find((item) => item.id === profileId) ?? SPEED_PROFILES[1];
  const running = phase === 'ping' || phase === 'download' || phase === 'upload';

  useEffect(() => {
    const controller = new AbortController();
    fetchServerInfo(controller.signal).then(
      (value) => {
        if (!controller.signal.aborted) setInfo(value);
      },
      () => {
        if (!controller.signal.aborted) setInfoFailed(true);
      }
    );
    return () => {
      controller.abort();
      abortRef.current?.abort();
    };
  }, []);

  async function start() {
    if (running) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setPhase('ping');
    setPing(null);
    setDownload(null);
    setUpload(null);
    setProgress(null);
    setError('');
    setCopied(false);

    try {
      const pingResult = await measurePing(8, controller.signal);
      setPing(pingResult);
      setPhase('download');
      const downResult = await measureDownload(
        profile.downloadBytes,
        (value) => setProgress(value),
        controller.signal
      );
      setDownload(downResult.mbps);
      setProgress(null);
      setPhase('upload');
      const upResult = await measureUpload(
        profile.uploadBytes,
        (value) => setProgress(value),
        controller.signal
      );
      setUpload(upResult.mbps);
      setProgress(null);
      setPhase('done');
    } catch (cause) {
      setProgress(null);
      if (isAbortError(cause)) {
        setPhase('idle');
        setError('已取消测速，下面保留了已完成的部分。');
      } else {
        setPhase('error');
        setError(cause instanceof Error ? cause.message : '测速失败，请检查网络后重试。');
      }
    } finally {
      abortRef.current = null;
    }
  }

  function stop() {
    abortRef.current?.abort();
  }

  async function copySummary() {
    const lines = [
      `下载：${download === null ? '未测' : `${download.toFixed(1)} Mbps`}`,
      `上传：${upload === null ? '未测' : `${upload.toFixed(1)} Mbps`}`,
      `延迟：${ping === null ? '未测' : `${ping.avg.toFixed(1)} ms（最低 ${ping.min.toFixed(1)} ms，抖动 ${ping.jitter.toFixed(1)} ms）`}`,
      `测速节点：${nodeText === '' ? '未知' : nodeText}`,
      `测速时间：${new Date().toLocaleString('zh-CN')}`
    ];
    try {
      await copyText(lines.join('\n'));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  }

  const nodeText = info
    ? [info.colo, info.city, info.country].filter((part) => part !== '').join(' · ')
    : '';

  const percent =
    progress === null || progress.total <= 0
      ? 0
      : Math.min(100, Math.round((progress.loaded / progress.total) * 100));

  const phaseText: Record<Phase, string> = {
    idle: error !== '' ? error : '点击「开始测速」依次测量延迟、下载和上传速度。',
    ping: '正在测量延迟…',
    download: `正在下载测试数据…（${formatMb(profile.downloadBytes)}）`,
    upload: `正在上传测试数据…（${formatMb(profile.uploadBytes)}）`,
    done: '测速完成。',
    error: error
  };

  return (
    <Layout>
      <h1 className="page-title">网速测试</h1>
      <p className="lead">
        通过 speed.cloudflare.com 的公开测速端点测量延迟、抖动、下载与上传速度。请求由浏览器直接发往 Cloudflare，本页不保存任何结果。
      </p>

      <section className="time-card">
        <h2 className="time-title">测试设置</h2>
        <div className="form-grid">
          <label className="field-block">
            数据量
            <select
              value={profileId}
              disabled={running}
              onChange={(event) => setProfileId(event.target.value as SpeedProfile['id'])}
            >
              {SPEED_PROFILES.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
            <span className="field-hint">
              数据量越大结果越稳定，也会消耗更多流量；测速期间请尽量不要同时下载或看视频。
            </span>
          </label>
        </div>

        <div className="toolbar">
          <button type="button" className="btn btn-primary" onClick={() => void start()} disabled={running}>
            {running ? '测速中…' : '开始测速'}
          </button>
          <button type="button" className="btn" onClick={stop} disabled={!running}>
            停止
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => void copySummary()}
            disabled={ping === null && download === null && upload === null}
          >
            {copied ? '已复制' : '复制结果'}
          </button>
        </div>

        <p className={phase === 'error' ? 'status error' : 'status'} role="status" aria-live="polite">
          {phaseText[phase]}
        </p>

        {running && phase !== 'ping' && (
          <div className={styles.progress}>
            <div className={styles.bar} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
              <span className={styles.barFill} style={{ width: `${percent}%` }} />
            </div>
            <p className={styles.progressText}>
              {progress === null
                ? '准备中…'
                : `${formatMb(progress.loaded)} / ${formatMb(progress.total)} · ${progress.mbps.toFixed(1)} Mbps（${percent}%）`}
            </p>
          </div>
        )}
      </section>

      <section className="time-card">
        <h2 className="time-title">测试结果</h2>
        <dl className={styles.cards}>
          <div className={styles.card}>
            <dt>下载</dt>
            <dd>
              {download === null ? '—' : download.toFixed(1)}
              <span className={styles.unit}>Mbps</span>
            </dd>
          </div>
          <div className={styles.card}>
            <dt>上传</dt>
            <dd>
              {upload === null ? '—' : upload.toFixed(1)}
              <span className={styles.unit}>Mbps</span>
            </dd>
          </div>
          <div className={styles.card}>
            <dt>延迟</dt>
            <dd>
              {ping === null ? '—' : ping.avg.toFixed(1)}
              <span className={styles.unit}>ms</span>
            </dd>
          </div>
          <div className={styles.card}>
            <dt>抖动</dt>
            <dd>
              {ping === null ? '—' : ping.jitter.toFixed(1)}
              <span className={styles.unit}>ms</span>
            </dd>
          </div>
        </dl>
        {ping !== null && (
          <p className="ip-note">
            延迟共采样 {ping.samples.length} 次，最低 {ping.min.toFixed(1)} ms；抖动是相邻两次延迟差的平均值。
          </p>
        )}
      </section>

      <section className="time-card">
        <h2 className="time-title">测速节点</h2>
        {info && (nodeText !== '' || info.clientIp !== '' || info.asn !== '') && (
          <ul className={styles.info}>
            {nodeText !== '' && (
              <li>
                <span>节点</span>
                <code>{nodeText}</code>
              </li>
            )}
            {info.clientIp !== '' && (
              <li>
                <span>出口 IP</span>
                <code>{info.clientIp}</code>
              </li>
            )}
            {info.asn !== '' && (
              <li>
                <span>ASN</span>
                <code>{info.asn}</code>
              </li>
            )}
          </ul>
        )}
        {!info && !infoFailed && <p className="status">正在读取测速节点信息…</p>}
        {infoFailed && <p className="status">未能读取测速节点信息（不影响测速）。</p>}
        {info && nodeText === '' && info.asn === '' && (
          <p className="status">
            Cloudflare 的跨域规则只允许浏览器读取出口 IP，节点名称与 ASN 无法读取，不影响测速结果。
          </p>
        )}
        <p className="ip-note">
          下载与上传通过浏览器单连接测量，结果受 Wi-Fi / 蜂窝网络、设备性能和同时进行的其他流量影响，通常略低于专业测速 App；延迟包含浏览器到测速节点的往返时间。测速会消耗与所选数据量相当的流量。
        </p>
      </section>
    </Layout>
  );
}
