import { useEffect, useState } from 'react';
import Layout from '../components/Layout';
import { usePageTitle } from '../hooks/usePageTitle';
import { copyText } from '../lib/clipboard';
import {
  datetimeToMs,
  describeTimestamp,
  parseTimestamp,
  toDatetimeValue,
  type TimestampUnit
} from '../lib/time';

type CopyState = { id: string; ok: boolean } | null;

function ValueRow({
  id,
  label,
  value,
  copyState,
  onCopy
}: {
  id: string;
  label: string;
  value: string;
  copyState: CopyState;
  onCopy: (id: string, value: string) => void;
}) {
  return (
    <div className="time-row">
      <span className="time-label">{label}</span>
      <code className="time-value">{value}</code>
      <button type="button" className="btn" onClick={() => onCopy(id, value)}>
        {copyState?.id === id ? (copyState.ok ? '已复制' : '复制失败') : '复制'}
      </button>
    </div>
  );
}

export default function Timestamp() {
  usePageTitle('时间戳工具');

  const [now, setNow] = useState(() => Date.now());
  const [stamp, setStamp] = useState('');
  const [unit, setUnit] = useState<TimestampUnit>('auto');
  const [datetime, setDatetime] = useState(() => toDatetimeValue(Date.now()));
  const [copyState, setCopyState] = useState<CopyState>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  async function copy(id: string, value: string) {
    let ok = true;
    try {
      await copyText(value);
    } catch {
      ok = false;
    }
    setCopyState({ id, ok });
    window.setTimeout(() => {
      setCopyState((current) => (current?.id === id ? null : current));
    }, 1500);
  }

  const nowInfo = describeTimestamp(now, now);
  const stampMs = stamp.trim() === '' ? null : parseTimestamp(stamp, unit);
  const stampInfo = stampMs === null ? null : describeTimestamp(stampMs, now);
  const datetimeMs = datetimeToMs(datetime);

  return (
    <Layout>
      <h1 className="page-title">时间戳工具</h1>
      <p className="lead">Unix 时间戳与日期时间互转，按浏览器所在时区显示。</p>

      <section className="time-card">
        <h2 className="time-title">当前时间</h2>
        <ValueRow
          id="now-s"
          label="秒"
          value={String(Math.floor(now / 1000))}
          copyState={copyState}
          onCopy={copy}
        />
        <ValueRow id="now-ms" label="毫秒" value={String(now)} copyState={copyState} onCopy={copy} />
        {nowInfo && (
          <ValueRow
            id="now-local"
            label="本地时间"
            value={`${nowInfo.local}（${nowInfo.offset}）`}
            copyState={copyState}
            onCopy={copy}
          />
        )}
      </section>

      <section className="time-card">
        <h2 className="time-title">时间戳 → 时间</h2>
        <div className="time-inputs">
          <label className="field-block">
            时间戳
            <input
              value={stamp}
              onChange={(event) => setStamp(event.target.value)}
              placeholder="例如 1794691845"
              inputMode="numeric"
              spellCheck={false}
            />
          </label>
          <label className="field-block">
            单位
            <select
              value={unit}
              onChange={(event) => setUnit(event.target.value as TimestampUnit)}
            >
              <option value="auto">自动判断</option>
              <option value="s">秒</option>
              <option value="ms">毫秒</option>
            </select>
          </label>
        </div>

        {stamp.trim() === '' && <p className="status">输入时间戳后显示对应的时间。</p>}
        {stamp.trim() !== '' && stampMs === null && (
          <p className="status error">请输入整数时间戳。</p>
        )}
        {stampMs !== null && stampInfo === null && (
          <p className="status error">超出可表示的时间范围。</p>
        )}
        {stampInfo && (
          <>
            <ValueRow
              id="stamp-local"
              label="本地时间"
              value={`${stampInfo.local}（${stampInfo.offset}）`}
              copyState={copyState}
              onCopy={copy}
            />
            <ValueRow
              id="stamp-utc"
              label="UTC 时间"
              value={stampInfo.utc}
              copyState={copyState}
              onCopy={copy}
            />
            <ValueRow
              id="stamp-relative"
              label="相对时间"
              value={`${stampInfo.weekday} · ${stampInfo.relative}`}
              copyState={copyState}
              onCopy={copy}
            />
          </>
        )}
      </section>

      <section className="time-card">
        <h2 className="time-title">时间 → 时间戳</h2>
        <label className="field-block time-field">
          日期时间
          <input
            type="datetime-local"
            step={1}
            value={datetime}
            onChange={(event) => setDatetime(event.target.value)}
          />
        </label>

        {datetimeMs === null ? (
          <p className="status error">请输入有效的日期时间。</p>
        ) : (
          <>
            <ValueRow
              id="date-s"
              label="秒"
              value={String(Math.floor(datetimeMs / 1000))}
              copyState={copyState}
              onCopy={copy}
            />
            <ValueRow
              id="date-ms"
              label="毫秒"
              value={String(datetimeMs)}
              copyState={copyState}
              onCopy={copy}
            />
          </>
        )}
      </section>
    </Layout>
  );
}
