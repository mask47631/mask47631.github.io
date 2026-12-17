import { useEffect, useMemo, useState } from 'react';
import Layout from '../components/Layout';
import { usePageTitle } from '../hooks/usePageTitle';
import { copyText } from '../lib/clipboard';
import {
  buildChart,
  convert,
  currencyOptions,
  fetchCurrencies,
  fetchHistory,
  fetchLatest,
  formatAmount,
  formatPercent,
  formatRate,
  formatSigned,
  isPopular,
  parseAmount,
  POPULAR_CURRENCIES,
  RANGE_DAYS,
  rangeStart,
  rateBetween,
  summarizeHistory,
  type Chart,
  type HistoryPoint,
  type LatestRates,
  type RangeDays
} from '../lib/currency';
import styles from './Currency.module.css';

type LoadState = 'pending' | 'ok' | 'error';
type CopyState = { key: string; ok: boolean } | null;

function errorText(cause: unknown): string {
  return cause instanceof Error ? cause.message : '请求失败';
}

/** 折线上的标注靠近左右边缘时改成靠边对齐，避免被裁掉 */
function anchorOf(x: number, plot: Chart['plot']): 'start' | 'middle' | 'end' {
  if (x - plot.left < 60) return 'start';
  if (plot.right - x < 60) return 'end';
  return 'middle';
}

export default function Currency() {
  usePageTitle('汇率换算');

  const [amountText, setAmountText] = useState('100');
  const [from, setFrom] = useState('USD');
  const [to, setTo] = useState('CNY');
  const [days, setDays] = useState<RangeDays>(30);
  const [copyState, setCopyState] = useState<CopyState>(null);

  const [names, setNames] = useState<Record<string, string>>({});
  const [namesState, setNamesState] = useState<LoadState>('pending');
  const [namesError, setNamesError] = useState('');

  const [latest, setLatest] = useState<{ key: string; data: LatestRates } | null>(null);
  const [latestState, setLatestState] = useState<LoadState>('pending');
  const [latestError, setLatestError] = useState('');

  const [history, setHistory] = useState<{ key: string; points: HistoryPoint[] } | null>(null);
  const [historyState, setHistoryState] = useState<LoadState>('pending');
  const [historyError, setHistoryError] = useState('');

  const options = useMemo(() => currencyOptions(names), [names]);

  // 常见币种一览要用的币种：列表拿到后只保留接口支持的
  const overviewCodes = useMemo(() => {
    const known = Object.keys(names);
    if (known.length === 0) return POPULAR_CURRENCIES.map((item) => item.code);
    const supported = new Set(known);
    return POPULAR_CURRENCIES.map((item) => item.code).filter((code) => supported.has(code));
  }, [names]);

  // 最新汇率一次请求覆盖目标币种和一览里的全部币种
  const symbolsKey = useMemo(() => {
    const wanted = new Set([to, ...overviewCodes]);
    wanted.delete(from);
    return [...wanted].sort().join(',');
  }, [from, to, overviewCodes]);

  // 带上请求参数，结果回来时用来判断是不是当前这组币种的数据
  const latestKey = `${from}|${symbolsKey}`;
  const historyKey = `${from}|${to}|${days}`;

  useEffect(() => {
    const controller = new AbortController();
    fetchCurrencies(controller.signal).then(
      (value) => {
        if (controller.signal.aborted) return;
        setNames(value);
        setNamesState('ok');
        setNamesError('');
      },
      (cause: unknown) => {
        if (controller.signal.aborted) return;
        setNamesState('error');
        setNamesError(errorText(cause));
      }
    );
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setLatestState('pending');
    setLatestError('');
    fetchLatest(from, symbolsKey === '' ? [] : symbolsKey.split(','), controller.signal).then(
      (value) => {
        if (controller.signal.aborted) return;
        setLatest({ key: latestKey, data: value });
        setLatestState('ok');
      },
      (cause: unknown) => {
        if (controller.signal.aborted) return;
        setLatest(null);
        setLatestState('error');
        setLatestError(errorText(cause));
      }
    );
    return () => controller.abort();
  }, [from, symbolsKey, latestKey]);

  useEffect(() => {
    const controller = new AbortController();
    setHistoryState('pending');
    setHistoryError('');
    fetchHistory(from, to, rangeStart(days), controller.signal).then(
      (value) => {
        if (controller.signal.aborted) return;
        setHistory({ key: historyKey, points: value });
        setHistoryState('ok');
      },
      (cause: unknown) => {
        if (controller.signal.aborted) return;
        setHistory(null);
        setHistoryState('error');
        setHistoryError(errorText(cause));
      }
    );
    return () => controller.abort();
  }, [from, to, days, historyKey]);

  async function copy(key: string, value: string) {
    let ok = true;
    try {
      await copyText(value);
    } catch {
      ok = false;
    }
    setCopyState({ key, ok });
    window.setTimeout(() => {
      setCopyState((current) => (current?.key === key ? null : current));
    }, 1500);
  }

  function swap() {
    setFrom(to);
    setTo(from);
  }

  const amount = parseAmount(amountText);
  // 切换币种后的等待期间不沿用上一组汇率，避免结果和币种对不上
  const current = latest !== null && latest.key === latestKey ? latest.data : null;
  const latestPending = latestState === 'pending' || (latestState === 'ok' && current === null);
  const rates = current ? current.rates : {};
  const rate = current ? rateBetween(from, to, rates) : null;
  const result = amount.ok && rate !== null ? convert(amount.value, rate) : null;
  const date = current ? current.date : '';

  const points = history !== null && history.key === historyKey ? history.points : null;
  const historyPending = historyState === 'pending' || (historyState === 'ok' && points === null);
  const chart = useMemo(() => buildChart(points ?? []), [points]);
  const summary = useMemo(() => summarizeHistory(points ?? []), [points]);
  const sameExtreme = chart !== null && chart.max.date === chart.min.date;

  let status = { text: '', kind: '' as '' | 'ok' | 'error' };
  if (latestPending) status.text = '正在获取最新汇率…';
  else if (latestState === 'error') status = { text: `获取最新汇率失败：${latestError}`, kind: 'error' };
  else if (rate === null) status = { text: `接口没有返回 ${from} 兑 ${to} 的汇率。`, kind: 'error' };
  else status = { text: `汇率数据日期 ${date || '未知'}。`, kind: 'ok' };

  return (
    <Layout>
      <h1 className="page-title">汇率换算</h1>
      <p className="lead">
        输入金额，选好源币种和目标币种，按欧洲央行参考汇率换算；同时把金额换算成多种常用币种，并查看最近
        30 / 90 / 365 天的汇率走势。数据来自 frankfurter.dev，仅供参考，不含手续费；周末和节假日没有数据。
        请求由浏览器直接发往该接口，本页面不保存任何数据。
      </p>

      <section className="time-card">
        <h2 className="time-title">金额换算</h2>

        <div className="form-grid">
          <label className="field-block field-wide">
            金额
            <input
              value={amountText}
              onChange={(event) => setAmountText(event.target.value)}
              placeholder="例如 100"
              inputMode="decimal"
              spellCheck={false}
            />
            {!amount.ok && <span className="field-error">{amount.message}</span>}
          </label>

          <label className="field-block">
            源币种
            <select value={from} onChange={(event) => setFrom(event.target.value)}>
              {options.map((option) => (
                <option key={option.code} value={option.code}>
                  {option.code} {option.name}
                </option>
              ))}
            </select>
          </label>

          <label className="field-block">
            目标币种
            <select value={to} onChange={(event) => setTo(event.target.value)}>
              {options.map((option) => (
                <option key={option.code} value={option.code}>
                  {option.code} {option.name}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="toolbar">
          <button type="button" className="btn" onClick={swap}>
            互换币种
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => void copy('result', result === null ? '' : `${formatAmount(result)} ${to}`)}
            disabled={result === null}
          >
            {copyState?.key === 'result' ? (copyState.ok ? '已复制' : '复制失败') : '复制结果'}
          </button>
        </div>

        {namesState === 'error' && (
          <p className="status error">
            获取币种列表失败：{namesError}。下拉框里暂时只有常用币种。
          </p>
        )}
        <p className={status.kind ? `status ${status.kind}` : 'status'} role="status" aria-live="polite">
          {status.text}
        </p>

        {amount.ok && result !== null && rate !== null && (
          <div className={styles.result}>
            <p className={styles.resultLine}>
              <span className={styles.resultAmount}>
                {formatAmount(amount.value)} {from}
              </span>
              <span className={styles.resultArrow}>=</span>
              <span className={styles.resultValue}>
                {formatAmount(result)} {to}
              </span>
            </p>
            <p className={styles.resultMeta}>
              汇率：1 {from} = {formatRate(rate)} {to}；1 {to} = {formatRate(1 / rate)} {from}
            </p>
            <p className={styles.resultMeta}>数据日期：{date || '未知'}（欧洲央行参考汇率）</p>
          </div>
        )}
      </section>

      <section className="time-card">
        <h2 className="time-title">常见币种一览</h2>
        {!amount.ok && <p className="status">输入有效金额后显示各币种的换算结果。</p>}
        {amount.ok && latestPending && <p className="status">正在获取最新汇率…</p>}
        {amount.ok && latestState === 'error' && (
          <p className="status error">获取最新汇率失败：{latestError}</p>
        )}
        {amount.ok && current !== null && (
          <ul className={styles.overview}>
            {overviewCodes.map((code) => {
              const itemRate = rateBetween(from, code, rates);
              const name = isPopular(code)
                ? (POPULAR_CURRENCIES.find((item) => item.code === code)?.name ?? code)
                : (names[code] ?? code);
              const value = itemRate === null ? null : convert(amount.value, itemRate);
              const key = `row-${code}`;
              return (
                <li className={styles.row} key={code}>
                  <span className={styles.rowName}>
                    {name}
                    <span className={styles.rowCode}>{code}</span>
                  </span>
                  <span className={styles.rowValue}>
                    {value === null ? '—' : `${formatAmount(value)} ${code}`}
                    <span className={styles.rowRate}>
                      {itemRate === null ? '没有汇率' : `1 ${from} = ${formatRate(itemRate)} ${code}`}
                    </span>
                  </span>
                  <button
                    type="button"
                    className={`btn btn-small ${styles.rowBtn}`}
                    onClick={() => void copy(key, value === null ? '' : `${formatAmount(value)} ${code}`)}
                    disabled={value === null}
                  >
                    {copyState?.key === key ? (copyState.ok ? '已复制' : '复制失败') : '复制'}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        <p className="ip-note">一览里的币种按常用程度排列，源币种自身按汇率 1 计入。</p>
      </section>

      <section className="time-card">
        <h2 className="time-title">
          走势：{from} 兑 {to}
        </h2>
        <div className="toolbar">
          {RANGE_DAYS.map((item) => (
            <button
              type="button"
              key={item}
              className={item === days ? 'btn btn-small is-on' : 'btn btn-small'}
              onClick={() => setDays(item)}
            >
              最近 {item} 天
            </button>
          ))}
        </div>

        {from === to && <p className="status">源币种和目标币种相同，没有走势可画。</p>}
        {from !== to && historyPending && <p className="status">正在获取历史汇率…</p>}
        {from !== to && historyState === 'error' && (
          <p className="status error">获取历史汇率失败：{historyError}</p>
        )}
        {from !== to && points !== null && points.length === 0 && (
          <p className="status">这段时间没有汇率数据。</p>
        )}
        {from !== to && points !== null && points.length === 1 && (
          <p className="status">这段时间只有 1 天有数据（{points[0].date}），画不出折线。</p>
        )}

        {from !== to && points !== null && chart && summary && points.length > 1 && (
          <>
            <svg
              className={styles.chart}
              viewBox={`0 0 ${chart.width} ${chart.height}`}
              role="img"
              aria-label={`${from} 兑 ${to} 最近 ${days} 天汇率走势，共 ${chart.points.length} 个数据点，最高 ${formatRate(
                summary.max.rate
              )}，最低 ${formatRate(summary.min.rate)}`}
            >
              <line
                className={styles.axis}
                x1={chart.plot.left}
                y1={chart.plot.bottom}
                x2={chart.plot.right}
                y2={chart.plot.bottom}
              />
              <polyline className={styles.line} points={chart.polyline} />
              <circle className={styles.dot} cx={chart.max.x} cy={chart.max.y} r={4} />
              <text
                className={styles.label}
                x={chart.max.x}
                y={chart.max.y - 10}
                textAnchor={anchorOf(chart.max.x, chart.plot)}
              >
                {sameExtreme ? '最高 / 最低' : '最高'} {formatRate(chart.max.rate)}
              </text>
              {!sameExtreme && (
                <>
                  <circle className={styles.dot} cx={chart.min.x} cy={chart.min.y} r={4} />
                  <text
                    className={styles.label}
                    x={chart.min.x}
                    y={chart.min.y + 18}
                    textAnchor={anchorOf(chart.min.x, chart.plot)}
                  >
                    最低 {formatRate(chart.min.rate)}
                  </text>
                </>
              )}
              <text
                className={styles.dateLabel}
                x={chart.plot.left}
                y={chart.height - 10}
                textAnchor="start"
              >
                {chart.first.date}
              </text>
              <text
                className={styles.dateLabel}
                x={chart.plot.right}
                y={chart.height - 10}
                textAnchor="end"
              >
                {chart.last.date}
              </text>
            </svg>

            <div className="time-row">
              <span className="time-label">起始</span>
              <code className="time-value">
                {summary.first.date} · {formatRate(summary.first.rate)}
              </code>
            </div>
            <div className="time-row">
              <span className="time-label">结束</span>
              <code className="time-value">
                {summary.last.date} · {formatRate(summary.last.rate)}
              </code>
            </div>
            <div className="time-row">
              <span className="time-label">最高</span>
              <code className="time-value">
                {summary.max.date} · {formatRate(summary.max.rate)}
              </code>
            </div>
            <div className="time-row">
              <span className="time-label">最低</span>
              <code className="time-value">
                {summary.min.date} · {formatRate(summary.min.rate)}
              </code>
            </div>
            <div className="time-row">
              <span className="time-label">涨跌</span>
              <code className="time-value">
                {formatSigned(summary.change)}
                {summary.changePercent === null ? '' : `（${formatPercent(summary.changePercent)}）`}
              </code>
            </div>
          </>
        )}

        <p className="ip-note">
          折线按有数据的日期等距排列，周末和节假日没有数据，直接跳过。横轴两端的日期是这段区间的第一个和最后一个有数据的日期。
        </p>
      </section>

      <p className="ip-note">
        数据来自 frankfurter.dev（欧洲央行参考汇率），仅供参考，不含手续费；实际成交价以银行或支付机构为准。周末和节假日没有数据。
      </p>
    </Layout>
  );
}
