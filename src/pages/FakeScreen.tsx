import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import Layout from '../components/Layout';
import { usePageTitle } from '../hooks/usePageTitle';
import {
  clampNumber,
  COLOR_PRESETS,
  DEFAULT_CONFIG,
  describeFullscreenError,
  nextPercent,
  percentLabel,
  percentNumber,
  QR_SIZE_MAX,
  QR_SIZE_MIN,
  SCALE_MAX,
  SCALE_MIN,
  SPEED_MAX,
  SPEED_MIN,
  splitLines,
  switchMode,
  type ColorPreset,
  type FakeScreenConfig,
  type ScreenMode
} from '../lib/fakescreen';
import { generateQr, qrErrorText, validateQrOptions, type QrOptions } from '../lib/qr';
import styles from './FakeScreen.module.css';

type Stage = 'preview' | 'fullscreen' | 'overlay';
type Message = { text: string; kind: '' | 'ok' | 'error' };

const EMPTY: Message = { text: '', kind: '' };

const MODES: Array<{ id: ScreenMode; label: string }> = [
  { id: 'update', label: '系统更新' },
  { id: 'bsod', label: '蓝屏' }
];

/** 转圈的圆点数量，与 Windows 10 更新画面一致 */
const CIRCLES = 5;
/** 二维码按固定尺寸渲染，显示大小由页面按屏幕短边缩放 */
const QR_RENDER_SIZE = 512;

function ColorField({
  label,
  value,
  onChange
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="field-block">
      {label}
      <span className="color-row">
        <input type="color" value={value} onChange={(event) => onChange(event.target.value)} />
        <code>{value}</code>
      </span>
    </label>
  );
}

function UpdateScreen({ config, percent }: { config: FakeScreenConfig; percent: number }) {
  const suffix = config.percentSuffix.trim();
  return (
    <div className={styles.update}>
      <div className={styles.updateBox}>
        <div className={styles.loader} style={{ color: config.accent }} aria-hidden="true">
          {Array.from({ length: CIRCLES }, (_, index) => (
            <span className={styles.circle} key={index} style={{ animationDelay: `${index * 240}ms` }} />
          ))}
        </div>
        <p className={styles.updateLine}>
          <span>{config.updateTitle}</span>
          <span className={styles.percent} style={{ color: config.accent }}>
            {percentNumber(percent)}%
          </span>
          {suffix !== '' && <span>{suffix}</span>}
        </p>
        <p className={styles.updateLine}>{config.updateFooter}</p>
      </div>
      <p className={styles.updateBottom}>{config.updateSubtitle}</p>
    </div>
  );
}

function BsodScreen({
  config,
  percent,
  qr
}: {
  config: FakeScreenConfig;
  percent: number;
  qr: string;
}) {
  const caption = config.qrCaption.trim();
  return (
    <div className={styles.bsod}>
      <p className={styles.face}>{config.bsodFace}</p>
      {splitLines(config.bsodBody).map((line, index) => (
        <p className={styles.title} key={index}>
          {line}
        </p>
      ))}
      <p className={styles.progress} style={{ color: config.accent }}>
        {percentLabel(percent, config.percentSuffix)}
      </p>
      <div className={styles.bottom}>
        {config.showQr && qr !== '' && (
          <img
            className={styles.qr}
            src={qr}
            alt="二维码"
            style={{ width: `${config.qrSize}cqmin` }}
          />
        )}
        <div className={styles.info}>
          <p>{config.bsodInfo}</p>
          <p>{config.bsodSupport}</p>
          <p>{`${config.bsodStopLabel}: ${config.bsodStopCode}`}</p>
          {caption !== '' && <p>{caption}</p>}
        </div>
      </div>
    </div>
  );
}

export default function FakeScreen() {
  usePageTitle('假装更新 / 蓝屏');

  const [config, setConfig] = useState<FakeScreenConfig>(DEFAULT_CONFIG);
  const [percent, setPercent] = useState(0);
  const [stage, setStage] = useState<Stage>('preview');
  const [qr, setQr] = useState('');
  const [qrError, setQrError] = useState('');
  const [message, setMessage] = useState<Message>(EMPTY);
  const screenRef = useRef<HTMLDivElement>(null);

  const active = stage !== 'preview';

  function set<K extends keyof FakeScreenConfig>(key: K, value: FakeScreenConfig[K]): void {
    setConfig((current) => ({ ...current, [key]: value }));
  }

  function applyPreset(preset: ColorPreset): void {
    setConfig((current) => ({
      ...current,
      mode: preset.mode,
      background: preset.background,
      text: preset.text,
      accent: preset.accent,
      qrDark: preset.qrDark,
      qrLight: preset.qrLight,
      percentSuffix: preset.percentSuffix
    }));
  }

  // 自动进度
  useEffect(() => {
    if (!config.auto) return;
    const timer = window.setInterval(
      () => setPercent((value) => nextPercent(value, config.speed, config.loop)),
      1000
    );
    return () => window.clearInterval(timer);
  }, [config.auto, config.speed, config.loop]);

  // 二维码：内容或颜色一变就重新生成，参数非法时不生成
  useEffect(() => {
    if (!config.showQr) {
      setQr('');
      setQrError('');
      return;
    }
    const options: QrOptions = {
      text: config.qrText,
      level: 'M',
      margin: 1,
      size: QR_RENDER_SIZE,
      dark: config.qrDark,
      light: config.qrLight
    };
    const problem = validateQrOptions(options);
    if (problem !== null) {
      setQr('');
      setQrError(problem);
      return;
    }
    let canceled = false;
    generateQr(options).then(
      (result) => {
        if (canceled) return;
        setQr(result.png);
        setQrError('');
      },
      (cause: unknown) => {
        if (canceled) return;
        setQr('');
        setQrError(qrErrorText(cause));
      }
    );
    return () => {
      canceled = true;
    };
  }, [config.showQr, config.qrText, config.qrDark, config.qrLight]);

  // 浏览器自己的全屏状态变了（多半是用户按了 Esc）就同步回来
  useEffect(() => {
    function onChange(): void {
      setStage((current) => {
        if (document.fullscreenElement === screenRef.current) return 'fullscreen';
        return current === 'fullscreen' ? 'preview' : current;
      });
    }
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  const exit = useCallback((): void => {
    if (document.fullscreenElement !== null && typeof document.exitFullscreen === 'function') {
      void document.exitFullscreen().catch(() => undefined);
    }
    setStage('preview');
  }, []);

  // 全屏时由浏览器处理 Esc；覆盖窗口模式没有全屏，只能自己处理
  useEffect(() => {
    if (!active) return;
    function onKey(event: KeyboardEvent): void {
      if (event.key === 'Escape' || config.exitOnAnyKey) exit();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active, config.exitOnAnyKey, exit]);

  // 覆盖窗口时锁住页面滚动
  useEffect(() => {
    if (stage !== 'overlay') return;
    const root = document.documentElement;
    const previous = root.style.overflow;
    root.style.overflow = 'hidden';
    return () => {
      root.style.overflow = previous;
    };
  }, [stage]);

  async function enter(): Promise<void> {
    const element = screenRef.current;
    if (!element) return;
    setMessage(EMPTY);
    if (typeof element.requestFullscreen !== 'function') {
      setStage('overlay');
      setMessage({ text: '当前浏览器不支持全屏，已改为覆盖整个窗口显示，按 Esc 退出。', kind: '' });
      return;
    }
    try {
      await element.requestFullscreen();
    } catch (cause: unknown) {
      setStage('overlay');
      setMessage({ text: describeFullscreenError(cause), kind: '' });
    }
  }

  const screenStyle = {
    background: config.background,
    color: config.text,
    '--scale': config.scale
  } as CSSProperties;

  const screenClass = [
    styles.screen,
    active ? styles.isActive : '',
    active && config.hideCursor ? styles.isNoCursor : ''
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <Layout wide>
      <h1 className="page-title">假装更新 / 蓝屏</h1>
      <p className="lead">
        全屏显示一张「系统更新」或「蓝屏」画面，用来开玩笑或做演示。文字、二维码和颜色都可以改；画面只在浏览器本地渲染，不联网、不保存。
      </p>

      <div className="toolbar">
        {MODES.map((mode) => (
          <button
            type="button"
            className={config.mode === mode.id ? 'btn is-on' : 'btn'}
            key={mode.id}
            onClick={() => setConfig((current) => switchMode(current, mode.id))}
          >
            {mode.label}
          </button>
        ))}
        <button type="button" className="btn btn-primary" onClick={() => void enter()}>
          进入全屏
        </button>
        <button type="button" className="btn" onClick={() => setPercent(0)}>
          进度从头开始
        </button>
      </div>

      <p
        className={message.kind ? `status ${message.kind}` : 'status'}
        role="status"
        aria-live="polite"
      >
        {message.text}
      </p>

      <div className={styles.work}>
        <div className={styles.preview}>
          <div className={styles.stage}>
            <div
              ref={screenRef}
              className={screenClass}
              style={screenStyle}
              onDoubleClick={() => {
                if (active && config.exitOnDoubleClick) exit();
              }}
              onContextMenu={(event) => {
                if (active && config.lockMenu) event.preventDefault();
              }}
            >
              {config.mode === 'update' ? (
                <UpdateScreen config={config} percent={percent} />
              ) : (
                <BsodScreen config={config} percent={percent} qr={qr} />
              )}
            </div>
          </div>
          <p className={styles.note}>
            上方是预览。全屏后画面会铺满整个屏幕，按 Esc 退出；进度默认每秒自动增加。
          </p>
        </div>

        <div className={styles.controls}>
          <section className="ip-card">
            <h2 className="ip-title">配色预设</h2>
            <div className={styles.presets}>
              {COLOR_PRESETS.map((preset) => (
                <button type="button" className="btn btn-small" key={preset.id} onClick={() => applyPreset(preset)}>
                  {preset.label}
                </button>
              ))}
            </div>
            <p className={styles.note}>套用预设会同时切换模式、背景色、文字色、强调色和二维码颜色。</p>
          </section>

          <section className="ip-card">
            <h2 className="ip-title">文字</h2>
            {config.mode === 'update' ? (
              <div className="form-grid">
                <label className="field-block field-wide">
                  标题（和百分比排在同一行）
                  <input value={config.updateTitle} onChange={(event) => set('updateTitle', event.target.value)} />
                </label>
                <label className="field-block field-wide">
                  第二行提示
                  <input value={config.updateFooter} onChange={(event) => set('updateFooter', event.target.value)} />
                </label>
                <label className="field-block field-wide">
                  底部文字
                  <input value={config.updateSubtitle} onChange={(event) => set('updateSubtitle', event.target.value)} />
                </label>
              </div>
            ) : (
              <div className="form-grid">
                <label className="field-block">
                  表情
                  <input value={config.bsodFace} onChange={(event) => set('bsodFace', event.target.value)} />
                </label>
                <label className="field-block">
                  错误代码
                  <input value={config.bsodStopCode} onChange={(event) => set('bsodStopCode', event.target.value)} />
                </label>
                <label className="field-block field-wide">
                  正文（每行一段）
                  <textarea value={config.bsodBody} onChange={(event) => set('bsodBody', event.target.value)} />
                </label>
                <label className="field-block field-wide">
                  提示第一行
                  <input value={config.bsodInfo} onChange={(event) => set('bsodInfo', event.target.value)} />
                </label>
                <label className="field-block field-wide">
                  提示第二行
                  <input value={config.bsodSupport} onChange={(event) => set('bsodSupport', event.target.value)} />
                </label>
                <label className="field-block field-wide">
                  停止代码标签
                  <input value={config.bsodStopLabel} onChange={(event) => set('bsodStopLabel', event.target.value)} />
                </label>
              </div>
            )}
            <label className="field-block">
              百分比后缀
              <input
                value={config.percentSuffix}
                onChange={(event) => set('percentSuffix', event.target.value)}
                placeholder="留空只显示数字，例如 37%"
              />
              <span className="field-hint">系统更新一般填「完成。」，蓝屏一般填「完成」。</span>
            </label>
          </section>

          <section className="ip-card">
            <h2 className="ip-title">进度</h2>
            <div className={styles.checks}>
              <label className={styles.check}>
                <input type="checkbox" checked={config.auto} onChange={(event) => set('auto', event.target.checked)} />
                自动增长
              </label>
              <label className={styles.check}>
                <input type="checkbox" checked={config.loop} onChange={(event) => set('loop', event.target.checked)} />
                到 100% 后回到 0 重新开始
              </label>
            </div>
            <label className="field-block">
              每秒增加（%）
              <input
                type="number"
                min={SPEED_MIN}
                max={SPEED_MAX}
                step={0.1}
                value={config.speed}
                onChange={(event) =>
                  set('speed', clampNumber(event.target.value, SPEED_MIN, SPEED_MAX, config.speed))
                }
              />
            </label>
            <label className="field-block">
              当前进度 {percentNumber(percent)}%
              <input
                className={styles.range}
                type="range"
                min={0}
                max={100}
                step={1}
                value={percentNumber(percent)}
                onChange={(event) => setPercent(Number(event.target.value))}
              />
            </label>
          </section>

          <section className="ip-card">
            <h2 className="ip-title">二维码</h2>
            <div className={styles.checks}>
              <label className={styles.check}>
                <input type="checkbox" checked={config.showQr} onChange={(event) => set('showQr', event.target.checked)} />
                显示二维码（只在蓝屏画面里出现）
              </label>
            </div>
            <label className="field-block">
              内容
              <textarea
                value={config.qrText}
                onChange={(event) => set('qrText', event.target.value)}
                spellCheck={false}
                placeholder="网址或任意文字"
              />
            </label>
            <label className="field-block">
              说明文字
              <input
                value={config.qrCaption}
                onChange={(event) => set('qrCaption', event.target.value)}
                placeholder="留空则不显示"
              />
            </label>
            <label className="field-block">
              大小 {config.qrSize}%
              <input
                className={styles.range}
                type="range"
                min={QR_SIZE_MIN}
                max={QR_SIZE_MAX}
                step={0.5}
                value={config.qrSize}
                onChange={(event) => set('qrSize', Number(event.target.value))}
              />
            </label>
            <div className="form-grid">
              <ColorField label="二维码前景色" value={config.qrDark} onChange={(value) => set('qrDark', value)} />
              <ColorField label="二维码背景色" value={config.qrLight} onChange={(value) => set('qrLight', value)} />
            </div>
            {qrError !== '' && <p className="status error">{qrError}</p>}
          </section>

          <section className="ip-card">
            <h2 className="ip-title">颜色与字号</h2>
            <div className="form-grid">
              <ColorField label="背景色" value={config.background} onChange={(value) => set('background', value)} />
              <ColorField label="文字色" value={config.text} onChange={(value) => set('text', value)} />
              <ColorField label="强调色（百分比与转圈）" value={config.accent} onChange={(value) => set('accent', value)} />
            </div>
            <label className="field-block">
              字号 {config.scale.toFixed(1)} 倍
              <input
                className={styles.range}
                type="range"
                min={SCALE_MIN}
                max={SCALE_MAX}
                step={0.1}
                value={config.scale}
                onChange={(event) => set('scale', Number(event.target.value))}
              />
            </label>
          </section>

          <section className="ip-card">
            <h2 className="ip-title">全屏与退出</h2>
            <div className={styles.checks}>
              <label className={styles.check}>
                <input type="checkbox" checked={config.hideCursor} onChange={(event) => set('hideCursor', event.target.checked)} />
                全屏时隐藏鼠标指针
              </label>
              <label className={styles.check}>
                <input type="checkbox" checked={config.lockMenu} onChange={(event) => set('lockMenu', event.target.checked)} />
                全屏时禁用右键菜单
              </label>
              <label className={styles.check}>
                <input type="checkbox" checked={config.exitOnDoubleClick} onChange={(event) => set('exitOnDoubleClick', event.target.checked)} />
                双击画面退出
              </label>
              <label className={styles.check}>
                <input type="checkbox" checked={config.exitOnAnyKey} onChange={(event) => set('exitOnAnyKey', event.target.checked)} />
                按任意键退出
              </label>
            </div>
            <p className={styles.note}>
              Esc 始终可以退出全屏，这是浏览器自带的行为，关不掉。关掉上面两个退出方式后，画面更像真的，但也只能靠 Esc 退出。
            </p>
          </section>
        </div>
      </div>
    </Layout>
  );
}
