import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import Layout from '../components/Layout';
import { usePageTitle } from '../hooks/usePageTitle';
import { copyText } from '../lib/clipboard';
import {
  COMMON_ZONES,
  dayShiftText,
  describeZone,
  diffDateTimes,
  durationFromParts,
  formatCountdown,
  formatDiff,
  formatStopwatch,
  isValidTimeZone,
  listTimeZones,
  localTimeZone,
  localWallToMs,
  matchZone,
  notificationState,
  parseWallClock,
  playChime,
  primeAudio,
  requestNotificationPermission,
  sendNotification,
  toWallValue,
  zoneLabel,
  zonedWallToMs,
  type NoticeState
} from '../lib/clock';
import styles from './Clock.module.css';

const TABS = [
  { id: 'world', label: '世界时钟' },
  { id: 'convert', label: '时区换算' },
  { id: 'diff', label: '日期差' },
  { id: 'timer', label: '计时' }
] as const;

type TabId = (typeof TABS)[number]['id'];

type Status = { text: string; kind: '' | 'ok' | 'error' };
type CopyState = { id: string; ok: boolean } | null;
type PanelProps = { hour12: boolean; onHour12: (value: boolean) => void };

const STORE_ZONES = 'clock:zones';
const STORE_TARGETS = 'clock:targets';
const EMPTY_STATUS: Status = { text: '', kind: '' };
const PRESET_MINUTES = [1, 5, 10, 15, 25, 45];

/* ---------- 本地存储：只存时区列表，出错时静默忽略 ---------- */

function readStored(key: string, fallback: string[]): string[] {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return fallback;
    const zones = parsed.filter(
      (item): item is string => typeof item === 'string' && isValidTimeZone(item)
    );
    return Array.from(new Set(zones));
  } catch {
    return fallback;
  }
}

function writeStored(key: string, value: string[]): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // 隐私模式或存储已满时忽略，不影响使用
  }
}

function defaultZones(): string[] {
  const candidates = [localTimeZone(), 'UTC', 'America/New_York', 'Europe/London', 'Asia/Tokyo'];
  return Array.from(new Set(candidates)).filter(isValidTimeZone);
}

function defaultTargets(source: string): string[] {
  const candidates = ['UTC', 'America/New_York', 'Europe/London', 'Asia/Tokyo'];
  return candidates.filter((zone) => zone !== source && isValidTimeZone(zone));
}

function parseField(text: string): number {
  const trimmed = text.trim();
  return trimmed === '' ? Number.NaN : Number(trimmed);
}

function statusClass(status: Status): string {
  return status.kind ? `status ${status.kind}` : 'status';
}

function StatusLine({ status }: { status: Status }) {
  return (
    <p className={statusClass(status)} role="status" aria-live="polite">
      {status.text}
    </p>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="time-row">
      <span className="time-label">{label}</span>
      <span className="time-value">{value}</span>
    </div>
  );
}

function HourToggle({ hour12, onChange }: { hour12: boolean; onChange: (value: boolean) => void }) {
  return (
    <div className={styles.segmented} role="group" aria-label="时间制式">
      <button
        type="button"
        className={hour12 ? 'btn btn-small' : 'btn btn-small is-on'}
        aria-pressed={!hour12}
        onClick={() => onChange(false)}
      >
        24 小时制
      </button>
      <button
        type="button"
        className={hour12 ? 'btn btn-small is-on' : 'btn btn-small'}
        aria-pressed={hour12}
        onClick={() => onChange(true)}
      >
        12 小时制
      </button>
    </div>
  );
}

type ZoneSelectProps = {
  label: string;
  zones: string[];
  value: string;
  onChange: (zone: string) => void;
  /** 已经添加过的时区，在下拉里禁用 */
  taken?: string[];
};

/** 带搜索框的时区下拉 */
function ZoneSelect({ label, zones, value, onChange, taken = [] }: ZoneSelectProps) {
  const [keyword, setKeyword] = useState('');
  const options = useMemo(() => {
    const matched = zones.filter((zone) => matchZone(zone, keyword));
    // 关键词把当前值筛掉时把它补回来，避免下拉显示成空白
    return value !== '' && !matched.includes(value) ? [value, ...matched] : matched;
  }, [zones, keyword, value]);

  return (
    <div className={styles.zoneField}>
      <label className="field-block">
        搜索
        <input
          value={keyword}
          onChange={(event) => setKeyword(event.target.value)}
          placeholder="城市或时区名，例如 东京、Europe"
          spellCheck={false}
        />
      </label>
      <label className="field-block">
        {label}
        <select value={value} onChange={(event) => onChange(event.target.value)}>
          <option value="">请选择时区…</option>
          {options.map((zone) => (
            <option key={zone} value={zone} disabled={taken.includes(zone)}>
              {zoneLabel(zone) ? `${zoneLabel(zone)} · ${zone}` : zone}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

/* ---------- 世界时钟 ---------- */

function WorldClock({ hour12, onHour12 }: PanelProps) {
  const local = useMemo(() => localTimeZone(), []);
  const allZones = useMemo(() => listTimeZones(), []);
  const [zones, setZones] = useState<string[]>(() => readStored(STORE_ZONES, defaultZones()));
  const [choice, setChoice] = useState('');
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    writeStored(STORE_ZONES, zones);
  }, [zones]);

  function add(zone: string) {
    if (!isValidTimeZone(zone)) return;
    setZones((current) => (current.includes(zone) ? current : [...current, zone]));
  }

  function remove(zone: string) {
    setZones((current) => current.filter((item) => item !== zone));
  }

  const quick = COMMON_ZONES.filter((zone) => !zones.includes(zone));

  return (
    <>
      <section className="time-card">
        <div className={styles.head}>
          <h2 className={`time-title ${styles.headTitle}`}>世界时钟</h2>
          <HourToggle hour12={hour12} onChange={onHour12} />
        </div>
        <ZoneSelect label="添加时区" zones={allZones} value={choice} onChange={setChoice} taken={zones} />
        <div className="toolbar">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              add(choice);
              setChoice('');
            }}
            disabled={choice === '' || zones.includes(choice)}
          >
            添加
          </button>
        </div>
        {quick.length > 0 && (
          <div className={styles.quick}>
            {quick.map((zone) => (
              <button
                key={zone}
                type="button"
                className="btn btn-small"
                onClick={() => add(zone)}
              >
                + {zoneLabel(zone) || zone}
              </button>
            ))}
          </div>
        )}
        <p className="field-hint">
          本地时区是 {local}。夏令时按浏览器 Intl 的时区缩写判断，个别地区可能显示为「非夏令时」。
        </p>
      </section>

      <section className="time-card">
        <h2 className="time-title">已添加的时区</h2>
        {zones.length === 0 ? (
          <p className="status">还没有添加时区，从上面选择，或点常用时区添加。</p>
        ) : (
          <ul className={styles.zoneGrid}>
            {zones.map((zone) => {
              const info = describeZone(now, zone, hour12, local);
              const shift = dayShiftText(info.dayShift);
              return (
                <li className={styles.zone} key={zone}>
                  <div className={styles.zoneHead}>
                    <div>
                      <span className={styles.zoneName}>{info.label || zone}</span>
                      {info.label && <span className={styles.zoneId}>{zone}</span>}
                    </div>
                    <button
                      type="button"
                      className="btn btn-small btn-danger"
                      onClick={() => remove(zone)}
                    >
                      移除
                    </button>
                  </div>
                  <code className={styles.zoneTime}>{info.time}</code>
                  <div className={styles.zoneMeta}>
                    {info.date} {info.weekday}
                    {shift && ` · ${shift}`}
                  </div>
                  <ul className={`ip-tags ${styles.tags}`}>
                    {zone === local && <li className="ip-tag is-on">本地</li>}
                    <li className="ip-tag">{info.offsetLabel}</li>
                    <li className="ip-tag">{info.diffText}</li>
                    <li className={info.isDst ? 'ip-tag is-on' : 'ip-tag'}>
                      {info.isDst ? '夏令时' : '非夏令时'}
                    </li>
                    {info.shortName && <li className="ip-tag">{info.shortName}</li>}
                  </ul>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </>
  );
}

/* ---------- 时区换算 ---------- */

function ZoneConverter({ hour12, onHour12 }: PanelProps) {
  const local = useMemo(() => localTimeZone(), []);
  const allZones = useMemo(() => listTimeZones(), []);
  const [source, setSource] = useState(local);
  const [value, setValue] = useState(() => toWallValue(Date.now(), local));
  const [targets, setTargets] = useState<string[]>(() =>
    readStored(STORE_TARGETS, defaultTargets(local))
  );
  const [choice, setChoice] = useState('');
  const [copyState, setCopyState] = useState<CopyState>(null);

  useEffect(() => {
    writeStored(STORE_TARGETS, targets);
  }, [targets]);

  function add(zone: string) {
    if (!isValidTimeZone(zone)) return;
    setTargets((current) => (current.includes(zone) ? current : [...current, zone]));
  }

  function remove(zone: string) {
    setTargets((current) => current.filter((item) => item !== zone));
  }

  async function copy(id: string, text: string) {
    let ok = true;
    try {
      await copyText(text);
    } catch {
      ok = false;
    }
    setCopyState({ id, ok });
    window.setTimeout(() => {
      setCopyState((current) => (current?.id === id ? null : current));
    }, 1500);
  }

  const filled = value.trim() !== '';
  const ms = filled ? zonedWallToMs(value, source) : null;
  const quick = COMMON_ZONES.filter((zone) => !targets.includes(zone));

  let status: Status = EMPTY_STATUS;
  if (!filled) status = { text: '请选择要换算的日期时间。', kind: '' };
  else if (parseWallClock(value) === null) {
    status = { text: '日期时间格式不正确或不存在，请重新选择。', kind: 'error' };
  } else if (ms === null) {
    status = {
      text: '该时刻在所选时区不存在（夏令时跳变），请换一个时间。',
      kind: 'error'
    };
  }

  const sourceInfo = ms === null ? null : describeZone(ms, source, hour12, source);

  return (
    <>
      <section className="time-card">
        <div className={styles.head}>
          <h2 className={`time-title ${styles.headTitle}`}>时区换算</h2>
          <HourToggle hour12={hour12} onChange={onHour12} />
        </div>
        <div className="form-grid">
          <label className="field-block">
            日期时间（按源时区）
            <input
              type="datetime-local"
              step={1}
              value={value}
              onChange={(event) => setValue(event.target.value)}
            />
          </label>
        </div>
        <ZoneSelect label="源时区" zones={allZones} value={source} onChange={setSource} />
        <div className="toolbar">
          <button
            type="button"
            className="btn"
            onClick={() => setValue(toWallValue(Date.now(), source))}
          >
            设为现在
          </button>
          <button type="button" className="btn" onClick={() => setSource(local)} disabled={source === local}>
            源时区设为本地
          </button>
        </div>
        <StatusLine status={status} />
        {sourceInfo && (
          <p className="status ok">
            源时区 {source}：{sourceInfo.date} {sourceInfo.time}（{sourceInfo.weekday}，
            {sourceInfo.offsetLabel}
            {sourceInfo.isDst ? '，夏令时' : ''}）
          </p>
        )}
      </section>

      <section className="time-card">
        <h2 className="time-title">目标时区</h2>
        <ZoneSelect
          label="添加目标时区"
          zones={allZones}
          value={choice}
          onChange={setChoice}
          taken={targets}
        />
        <div className="toolbar">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              add(choice);
              setChoice('');
            }}
            disabled={choice === '' || targets.includes(choice)}
          >
            添加
          </button>
        </div>
        {quick.length > 0 && (
          <div className={styles.quick}>
            {quick.map((zone) => (
              <button key={zone} type="button" className="btn btn-small" onClick={() => add(zone)}>
                + {zoneLabel(zone) || zone}
              </button>
            ))}
          </div>
        )}

        {targets.length === 0 && <p className="status">还没有目标时区，先添加一个。</p>}
        {targets.length > 0 && !filled && <p className="status">选好日期时间后显示换算结果。</p>}
        {ms !== null && targets.length > 0 && (
          <ul className={styles.convList}>
            {targets.map((zone) => {
              const info = describeZone(ms, zone, hour12, source);
              const shift = dayShiftText(info.dayShift);
              const text = `${info.date} ${info.time}`;
              const copied = copyState?.id === zone;
              return (
                <li className={styles.convRow} key={zone}>
                  <div>
                    <span className={styles.convName}>{info.label || zone}</span>
                    {info.label && <span className={styles.zoneId}>{zone}</span>}
                    <span className={styles.convMeta}>
                      {info.weekday} · {info.offsetLabel} · 相对源时区 {formatDiff(info.diffMinutes)}
                      {info.isDst ? ' · 夏令时' : ''}
                    </span>
                  </div>
                  <div>
                    <code className={styles.convTime}>{text}</code>
                    {shift && <span className={styles.convMeta}>{shift}</span>}
                  </div>
                  <div className={styles.convAction}>
                    <button
                      type="button"
                      className="btn btn-small"
                      onClick={() => void copy(zone, text)}
                    >
                      {copied ? (copyState?.ok ? '已复制' : '复制失败') : '复制'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-small btn-danger"
                      onClick={() => remove(zone)}
                    >
                      移除
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </>
  );
}

/* ---------- 日期差 ---------- */

function DateDiffPanel() {
  const [start, setStart] = useState(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return toWallValue(today.getTime(), localTimeZone());
  });
  const [end, setEnd] = useState(() => toWallValue(Date.now(), localTimeZone()));
  const [includeEnds, setIncludeEnds] = useState(false);

  const startFilled = start.trim() !== '';
  const endFilled = end.trim() !== '';
  const startMs = startFilled ? localWallToMs(start) : null;
  const endMs = endFilled ? localWallToMs(end) : null;
  const diff = startMs !== null && endMs !== null ? diffDateTimes(startMs, endMs, includeEnds) : null;

  let status: Status = EMPTY_STATUS;
  if (!startFilled || !endFilled) status = { text: '请选择开始与结束日期时间。', kind: '' };
  else if (startMs === null || endMs === null) {
    status = { text: '日期时间格式不正确或不存在，请重新选择。', kind: 'error' };
  } else if (diff && diff.totalMs === 0) {
    status = { text: '两个日期时间相同。', kind: '' };
  } else if (diff && diff.direction < 0) {
    status = { text: '结束早于开始，已按时间差取绝对值计算。', kind: '' };
  }

  const number = (value: number) => value.toLocaleString('zh-CN', { maximumFractionDigits: 2 });

  return (
    <section className="time-card">
      <h2 className="time-title">日期差</h2>
      <div className="form-grid">
        <label className="field-block">
          开始
          <input
            type="datetime-local"
            step={1}
            value={start}
            onChange={(event) => setStart(event.target.value)}
          />
        </label>
        <label className="field-block">
          结束
          <input
            type="datetime-local"
            step={1}
            value={end}
            onChange={(event) => setEnd(event.target.value)}
          />
        </label>
      </div>
      <div className="toolbar">
        <button
          type="button"
          className="btn"
          onClick={() => {
            setStart(end);
            setEnd(start);
          }}
        >
          交换
        </button>
        <label className="field">
          <input
            type="checkbox"
            checked={includeEnds}
            onChange={(event) => setIncludeEnds(event.target.checked)}
          />
          包含首尾日
        </label>
      </div>
      <StatusLine status={status} />

      {diff && (
        <>
          <InfoRow
            label="年月日时分秒"
            value={`${diff.years} 年 ${diff.months} 个月 ${diff.days} 天 ${diff.hours} 小时 ${diff.minutes} 分 ${diff.seconds} 秒`}
          />
          <InfoRow
            label="精确时长"
            value={`${diff.spanDays} 天 ${diff.spanHours} 小时 ${diff.spanMinutes} 分 ${diff.spanSeconds} 秒`}
          />
          <InfoRow
            label="合计"
            value={`${number(diff.totalHours)} 小时 · ${number(diff.totalMinutes)} 分钟 · ${number(diff.totalSeconds)} 秒`}
          />
          <InfoRow
            label="按日统计"
            value={`${diff.countedDays} 天（${diff.weeks} 周 ${diff.weekRemainderDays} 天）`}
          />
          <InfoRow label="工作日" value={`${diff.workdays} 天（周一至周五）`} />
          <InfoRow label="周末" value={`${diff.weekendDays} 天（周六、周日）`} />
          <p className="field-hint">
            年月日时分秒按日历逐级借位计算；精确时长按实际时间差、每天 24 小时拆分。按日统计默认不含首尾日，勾选「包含首尾日」后两端都算，工作日与周末按这段日期统计。
          </p>
        </>
      )}
    </section>
  );
}

/* ---------- 计时 ---------- */

function Stopwatch() {
  const [running, setRunning] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [laps, setLaps] = useState<number[]>([]);
  const accumulated = useRef(0);
  const startedAt = useRef(0);

  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => {
      setElapsed(accumulated.current + performance.now() - startedAt.current);
    }, 37);
    return () => window.clearInterval(timer);
  }, [running]);

  function current(): number {
    return running ? accumulated.current + performance.now() - startedAt.current : elapsed;
  }

  function start() {
    startedAt.current = performance.now();
    setRunning(true);
  }

  function pause() {
    accumulated.current += performance.now() - startedAt.current;
    setElapsed(accumulated.current);
    setRunning(false);
  }

  function reset() {
    accumulated.current = 0;
    setElapsed(0);
    setLaps([]);
    setRunning(false);
  }

  function lap() {
    if (!running) return;
    setLaps((previous) => [...previous, current()]);
  }

  const idle = !running && elapsed === 0 && laps.length === 0;
  const rows = laps
    .map((total, index) => ({
      index,
      total,
      split: total - (index > 0 ? laps[index - 1] : 0)
    }))
    .reverse();

  return (
    <section className="time-card">
      <h2 className="time-title">秒表</h2>
      <code className={styles.bigTime}>{formatStopwatch(elapsed)}</code>
      <div className="toolbar">
        {running ? (
          <button type="button" className="btn btn-primary" onClick={pause}>
            暂停
          </button>
        ) : (
          <button type="button" className="btn btn-primary" onClick={start}>
            {elapsed > 0 ? '继续' : '开始'}
          </button>
        )}
        <button type="button" className="btn" onClick={lap} disabled={!running}>
          计次
        </button>
        <button type="button" className="btn btn-danger" onClick={reset} disabled={idle}>
          复位
        </button>
      </div>
      {rows.length > 0 && (
        <>
          <p className="group-title">计次（新的在上）</p>
          {rows.map((row) => (
            <div className="time-row" key={row.index}>
              <span className="time-label">第 {row.index + 1} 次</span>
              <code className="time-value">{formatStopwatch(row.split)}</code>
              <code className="time-value">合计 {formatStopwatch(row.total)}</code>
            </div>
          ))}
        </>
      )}
    </section>
  );
}

type TimerMode = 'countdown' | 'pomodoro';
type Phase = 'work' | 'break';

function CountdownTimer() {
  const [mode, setMode] = useState<TimerMode>('countdown');
  const [hours, setHours] = useState('0');
  const [minutes, setMinutes] = useState('5');
  const [seconds, setSeconds] = useState('0');
  const [workMinutes, setWorkMinutes] = useState('25');
  const [breakMinutes, setBreakMinutes] = useState('5');
  const [phase, setPhase] = useState<Phase>('work');
  const [done, setDone] = useState(0);
  const [autoNext, setAutoNext] = useState(true);
  const [soundOn, setSoundOn] = useState(true);
  const [noticeOn, setNoticeOn] = useState(false);
  const [notice, setNotice] = useState<NoticeState>(() => notificationState());
  const [running, setRunning] = useState(false);
  const [remaining, setRemaining] = useState(0);
  const [total, setTotal] = useState(0);
  const [status, setStatus] = useState<Status>(EMPTY_STATUS);
  const endAt = useRef(0);
  const finished = useRef(false);

  const begin = useCallback((ms: number) => {
    finished.current = false;
    endAt.current = Date.now() + ms;
    setTotal(ms);
    setRemaining(ms);
    setRunning(true);
  }, []);

  const finish = useCallback(() => {
    finished.current = true;
    setRunning(false);
    setRemaining(0);
    let text = '倒计时结束。';
    if (mode === 'pomodoro') text = phase === 'work' ? '工作时段结束，休息一下。' : '休息结束，开始下一段工作。';
    const chime = mode === 'pomodoro' ? phase : 'end';
    if (soundOn) playChime(chime);
    const notified = noticeOn && sendNotification('时区与计时', text);
    setStatus({ text: notified ? `${text}已发送桌面通知。` : text, kind: 'ok' });
    if (mode !== 'pomodoro') return;
    const next: Phase = phase === 'work' ? 'break' : 'work';
    if (phase === 'work') setDone((count) => count + 1);
    setPhase(next);
    if (!autoNext) return;
    const minutes = parseField(next === 'work' ? workMinutes : breakMinutes);
    const ms = durationFromParts(0, minutes, 0);
    if (ms !== null) begin(ms);
  }, [mode, phase, soundOn, noticeOn, autoNext, workMinutes, breakMinutes, begin]);

  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => {
      if (finished.current) return;
      const left = endAt.current - Date.now();
      if (left <= 0) finish();
      else setRemaining(left);
    }, 200);
    return () => window.clearInterval(timer);
  }, [running, finish]);

  function pause() {
    const left = Math.max(0, endAt.current - Date.now());
    endAt.current = 0;
    setRemaining(left);
    setRunning(false);
  }

  function resume() {
    finished.current = false;
    endAt.current = Date.now() + remaining;
    setRunning(true);
  }

  function reset() {
    finished.current = false;
    endAt.current = 0;
    setRunning(false);
    setRemaining(0);
    setTotal(0);
    setStatus(EMPTY_STATUS);
    if (mode === 'pomodoro') {
      setPhase('work');
      setDone(0);
    }
  }

  function start() {
    if (running) {
      pause();
      return;
    }
    if (remaining > 0) {
      resume();
      return;
    }
    let ms: number | null = null;
    if (mode === 'countdown') {
      ms = durationFromParts(parseField(hours), parseField(minutes), parseField(seconds));
      if (ms === null) {
        setStatus({ text: '请输入大于 0 的倒计时时长，时、分、秒不能为负数。', kind: 'error' });
        return;
      }
    } else {
      ms = durationFromParts(0, parseField(phase === 'work' ? workMinutes : breakMinutes), 0);
      if (ms === null) {
        setStatus({ text: '请输入 1 到 5999 之间的分钟数。', kind: 'error' });
        return;
      }
    }
    if (soundOn) primeAudio();
    setStatus(EMPTY_STATUS);
    begin(ms);
  }

  async function toggleNotice(next: boolean) {
    if (!next) {
      setNoticeOn(false);
      return;
    }
    const state = await requestNotificationPermission();
    setNotice(state);
    if (state === 'granted') {
      setNoticeOn(true);
      setStatus({ text: '已开启桌面通知。', kind: 'ok' });
      return;
    }
    setNoticeOn(false);
    setStatus({
      text:
        state === 'unsupported'
          ? '当前浏览器不支持桌面通知，到点只在页面内提示。'
          : '没有获得通知权限，到点只在页面内提示。',
      kind: ''
    });
  }

  const locked = running || remaining > 0;
  const canReset = locked || done > 0 || phase !== 'work' || status.text !== '';
  const percent = total > 0 ? Math.min(100, Math.max(0, ((total - remaining) / total) * 100)) : 0;

  return (
    <section className="time-card">
      <div className={styles.head}>
        <h2 className={`time-title ${styles.headTitle}`}>倒计时 / 番茄钟</h2>
        <div className={styles.segmented} role="group" aria-label="计时模式">
          <button
            type="button"
            className={mode === 'countdown' ? 'btn btn-small is-on' : 'btn btn-small'}
            aria-pressed={mode === 'countdown'}
            disabled={locked}
            onClick={() => setMode('countdown')}
          >
            倒计时
          </button>
          <button
            type="button"
            className={mode === 'pomodoro' ? 'btn btn-small is-on' : 'btn btn-small'}
            aria-pressed={mode === 'pomodoro'}
            disabled={locked}
            onClick={() => setMode('pomodoro')}
          >
            番茄钟
          </button>
        </div>
      </div>

      {mode === 'countdown' ? (
        <>
          <div className={styles.inputs}>
            <label className="field-block">
              时
              <input
                type="number"
                min={0}
                max={99}
                step={1}
                value={hours}
                disabled={locked}
                onChange={(event) => setHours(event.target.value)}
              />
            </label>
            <label className="field-block">
              分
              <input
                type="number"
                min={0}
                max={59}
                step={1}
                value={minutes}
                disabled={locked}
                onChange={(event) => setMinutes(event.target.value)}
              />
            </label>
            <label className="field-block">
              秒
              <input
                type="number"
                min={0}
                max={59}
                step={1}
                value={seconds}
                disabled={locked}
                onChange={(event) => setSeconds(event.target.value)}
              />
            </label>
          </div>
          <div className={styles.quick}>
            {PRESET_MINUTES.map((preset) => (
              <button
                key={preset}
                type="button"
                className="btn btn-small"
                disabled={locked}
                onClick={() => {
                  setHours('0');
                  setMinutes(String(preset));
                  setSeconds('0');
                }}
              >
                {preset} 分钟
              </button>
            ))}
          </div>
        </>
      ) : (
        <>
          <div className="form-grid">
            <label className="field-block">
              工作时长（分钟）
              <input
                type="number"
                min={1}
                max={5999}
                step={1}
                value={workMinutes}
                disabled={locked}
                onChange={(event) => setWorkMinutes(event.target.value)}
              />
            </label>
            <label className="field-block">
              休息时长（分钟）
              <input
                type="number"
                min={1}
                max={5999}
                step={1}
                value={breakMinutes}
                disabled={locked}
                onChange={(event) => setBreakMinutes(event.target.value)}
              />
            </label>
          </div>
          <p className="status">
            当前：{phase === 'work' ? '工作' : '休息'} · 已完成 {done} 个工作时段
          </p>
        </>
      )}

      <code className={styles.bigTime}>{formatCountdown(remaining)}</code>
      <div
        className={styles.progress}
        role="progressbar"
        aria-label="计时进度"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(percent)}
      >
        <div className={styles.progressBar} style={{ width: `${percent}%` }} />
      </div>

      <div className="toolbar">
        <button type="button" className="btn btn-primary" onClick={start}>
          {running ? '暂停' : remaining > 0 ? '继续' : '开始'}
        </button>
        <button type="button" className="btn btn-danger" onClick={reset} disabled={!canReset}>
          复位
        </button>
        {mode === 'pomodoro' && (
          <label className="field">
            <input
              type="checkbox"
              checked={autoNext}
              onChange={(event) => setAutoNext(event.target.checked)}
            />
            到点后自动开始下一段
          </label>
        )}
        <label className="field">
          <input
            type="checkbox"
            checked={soundOn}
            onChange={(event) => {
              setSoundOn(event.target.checked);
              if (event.target.checked) primeAudio();
            }}
          />
          到点提示音
        </label>
        <label className="field">
          <input
            type="checkbox"
            checked={noticeOn}
            onChange={(event) => void toggleNotice(event.target.checked)}
          />
          桌面通知
        </label>
      </div>
      <p className="field-hint">
        提示音由浏览器现场合成，不加载音频文件。
        {notice === 'granted'
          ? '桌面通知已授权。'
          : notice === 'denied'
            ? '浏览器已拒绝通知权限，到点只在页面内提示。'
            : notice === 'unsupported'
              ? '当前浏览器不支持桌面通知，到点只在页面内提示。'
              : '桌面通知需要先授权，未授权时只在页面内提示。'}
      </p>
      <StatusLine status={status} />
    </section>
  );
}

export default function Clock() {
  usePageTitle('时区与计时');

  const [tab, setTab] = useState<TabId>('world');
  const [hour12, setHour12] = useState(false);

  // 四个面板都保持挂载，切换功能时计时不会中断
  const panels: Array<{ id: TabId; node: ReactNode }> = [
    { id: 'world', node: <WorldClock hour12={hour12} onHour12={setHour12} /> },
    { id: 'convert', node: <ZoneConverter hour12={hour12} onHour12={setHour12} /> },
    { id: 'diff', node: <DateDiffPanel /> },
    {
      id: 'timer',
      node: (
        <>
          <Stopwatch />
          <CountdownTimer />
        </>
      )
    }
  ];

  return (
    <Layout wide>
      <h1 className="page-title">时区与计时</h1>
      <p className="lead">
        世界时钟、时区换算、日期差，以及秒表、倒计时和番茄钟。时间按浏览器所在时区显示，所有数据只在本地处理，不会上传。
      </p>

      <div className="toolbar" role="tablist" aria-label="功能切换">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            id={`clock-tab-${item.id}`}
            aria-controls={`clock-panel-${item.id}`}
            aria-selected={tab === item.id}
            className={tab === item.id ? 'btn is-on' : 'btn'}
            onClick={() => setTab(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>

      {panels.map((panel) => (
        <div
          key={panel.id}
          role="tabpanel"
          id={`clock-panel-${panel.id}`}
          aria-labelledby={`clock-tab-${panel.id}`}
          hidden={tab !== panel.id}
        >
          {panel.node}
        </div>
      ))}
    </Layout>
  );
}
