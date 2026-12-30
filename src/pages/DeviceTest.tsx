import { useCallback, useEffect, useRef, useState } from 'react';
import Layout from '../components/Layout';
import { usePageTitle } from '../hooks/usePageTitle';
import styles from './DeviceTest.module.css';

type Tab = 'screen' | 'keyboard' | 'gamepad' | 'sound';

const TABS: { id: Tab; label: string }[] = [
  { id: 'screen', label: '屏幕与显示器' },
  { id: 'keyboard', label: '键盘' },
  { id: 'gamepad', label: '手柄' },
  { id: 'sound', label: '声音' }
];

const TEST_COLORS = [
  { name: '纯黑', value: '#000000', text: '#ffffff' },
  { name: '纯白', value: '#ffffff', text: '#111111' },
  { name: '红色', value: '#ff0000', text: '#ffffff' },
  { name: '绿色', value: '#00ff00', text: '#111111' },
  { name: '蓝色', value: '#0000ff', text: '#ffffff' },
  { name: '灰色', value: '#808080', text: '#ffffff' }
];

/* ---------- 屏幕与显示器 ---------- */

function ScreenPanel() {
  const [colorIndex, setColorIndex] = useState<number | null>(null);
  const [viewport, setViewport] = useState(() => ({
    width: window.innerWidth,
    height: window.innerHeight
  }));
  const [refresh, setRefresh] = useState<
    | { state: 'idle' }
    | { state: 'running' }
    | { state: 'done'; hz: number; frames: number; seconds: number }
    | { state: 'error' }
  >({ state: 'idle' });
  const overlayRef = useRef<HTMLDivElement>(null);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    const onResize = () => setViewport({ width: window.innerWidth, height: window.innerHeight });
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    if (colorIndex === null) return;
    const element = overlayRef.current;
    if (element && document.fullscreenEnabled && document.fullscreenElement === null) {
      void element.requestFullscreen?.().catch(() => {});
    }
    function onFullscreenChange() {
      if (document.fullscreenElement === null) setColorIndex(null);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        if (document.fullscreenElement !== null) void document.exitFullscreen().catch(() => {});
        setColorIndex(null);
      } else if (event.key === ' ' || event.key === 'ArrowRight') {
        event.preventDefault();
        setColorIndex((current) => (current === null ? null : (current + 1) % TEST_COLORS.length));
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        setColorIndex((current) =>
          current === null ? null : (current - 1 + TEST_COLORS.length) % TEST_COLORS.length
        );
      }
    }
    document.addEventListener('fullscreenchange', onFullscreenChange);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [colorIndex === null]);

  useEffect(
    () => () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    },
    []
  );

  function startRefreshTest() {
    if (refresh.state === 'running') return;
    setRefresh({ state: 'running' });
    const stamps: number[] = [];
    const started = performance.now();
    const tick = (now: number) => {
      stamps.push(now);
      if (now - started < 5000) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        rafRef.current = null;
        const frames = stamps.length;
        const seconds = frames > 1 ? (stamps[frames - 1] - stamps[0]) / 1000 : 0;
        if (frames < 2 || seconds <= 0) {
          setRefresh({ state: 'error' });
          return;
        }
        setRefresh({ state: 'done', hz: (frames - 1) / seconds, frames, seconds });
      }
    };
    rafRef.current = requestAnimationFrame(tick);
  }

  function closeOverlay() {
    if (document.fullscreenElement !== null) void document.exitFullscreen().catch(() => {});
    setColorIndex(null);
  }

  const dark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  const finePointer = window.matchMedia('(pointer: fine)').matches;

  const infoRows = [
    ['屏幕分辨率', `${screen.width} × ${screen.height}`],
    ['屏幕可用区域', `${screen.availWidth} × ${screen.availHeight}`],
    ['设备像素比', String(window.devicePixelRatio || 1)],
    ['当前视口', `${viewport.width} × ${viewport.height}`],
    ['颜色深度', `${screen.colorDepth} 位`],
    ['触控点', `${navigator.maxTouchPoints || 0} 个`],
    ['主指针', finePointer ? '精确指针（鼠标 / 触控板）' : '粗略指针（触摸）'],
    ['系统主题', dark ? '深色' : '浅色'],
    ['全屏 API', document.fullscreenEnabled ? '支持' : '不支持']
  ];

  const current = colorIndex === null ? null : TEST_COLORS[colorIndex];

  return (
    <>
      <section className="time-card">
        <h2 className="time-title">屏幕信息</h2>
        <ul className={styles.rows}>
          {infoRows.map(([label, value]) => (
            <li key={label}>
              <span className={styles.rowLabel}>{label}</span>
              <code className={styles.rowValue}>{value}</code>
            </li>
          ))}
        </ul>
      </section>

      <section className="time-card">
        <h2 className="time-title">纯色检测（坏点 / 漏光 / 烧屏）</h2>
        <p className="status">
          进入全屏后依次显示黑、白、红、绿、蓝、灰六种纯色，仔细检查屏幕是否有亮点、暗点、色斑或残影。点击画面或按空格 / 右方向键切换下一个颜色，按 Esc 退出。
        </p>
        <div className="toolbar">
          <button type="button" className="btn btn-primary" onClick={() => setColorIndex(0)}>
            开始全屏检测
          </button>
          {current && (
            <button type="button" className="btn" onClick={closeOverlay}>
              退出检测
            </button>
          )}
        </div>
      </section>

      <section className="time-card">
        <h2 className="time-title">刷新率与动画流畅度</h2>
        <p className="status">
          用 requestAnimationFrame 统计约 5 秒内的画面帧数，估算显示器当前刷新率。浏览器省电模式、后台标签页或系统显示设置可能会限制帧率。
        </p>
        <div className="toolbar">
          <button
            type="button"
            className="btn"
            onClick={startRefreshTest}
            disabled={refresh.state === 'running'}
          >
            {refresh.state === 'running' ? '测量中…' : '开始测量刷新率'}
          </button>
        </div>
        {refresh.state === 'running' && (
          <div className={styles.motion}>
            <span className={styles.motionDot} />
          </div>
        )}
        {refresh.state === 'done' && (
          <p className="status ok" role="status">
            约 {refresh.hz.toFixed(1)} Hz，共 {refresh.frames} 帧，用时 {refresh.seconds.toFixed(2)} 秒。
          </p>
        )}
        {refresh.state === 'error' && (
          <p className="status error" role="status">
            没有采集到足够的帧，请保持页面在前台（不要切到其他标签页）后重试。
          </p>
        )}
      </section>

      {current && (
        <div
          ref={overlayRef}
          className={styles.overlay}
          style={{ background: current.value, color: current.text }}
          role="button"
          tabIndex={-1}
          aria-label={`纯色检测：${current.name}，点击切换下一个颜色`}
          onClick={() =>
            setColorIndex((index) => (index === null ? null : (index + 1) % TEST_COLORS.length))
          }
        >
          <span className={styles.overlayHint}>
            {current.name} · 点击 / 空格切换下一个 · Esc 退出
          </span>
        </div>
      )}
    </>
  );
}

/* ---------- 键盘 ---------- */

type KeyDef = { code: string; label: string; wide?: boolean };

const KEY_ROWS: KeyDef[][] = [
  [
    { code: 'Escape', label: 'Esc' },
    { code: 'F1', label: 'F1' },
    { code: 'F2', label: 'F2' },
    { code: 'F3', label: 'F3' },
    { code: 'F4', label: 'F4' },
    { code: 'F5', label: 'F5' },
    { code: 'F6', label: 'F6' },
    { code: 'F7', label: 'F7' },
    { code: 'F8', label: 'F8' },
    { code: 'F9', label: 'F9' },
    { code: 'F10', label: 'F10' },
    { code: 'F11', label: 'F11' },
    { code: 'F12', label: 'F12' }
  ],
  [
    { code: 'Backquote', label: '`' },
    { code: 'Digit1', label: '1' },
    { code: 'Digit2', label: '2' },
    { code: 'Digit3', label: '3' },
    { code: 'Digit4', label: '4' },
    { code: 'Digit5', label: '5' },
    { code: 'Digit6', label: '6' },
    { code: 'Digit7', label: '7' },
    { code: 'Digit8', label: '8' },
    { code: 'Digit9', label: '9' },
    { code: 'Digit0', label: '0' },
    { code: 'Minus', label: '-' },
    { code: 'Equal', label: '=' },
    { code: 'Backspace', label: '退格', wide: true }
  ],
  [
    { code: 'Tab', label: 'Tab', wide: true },
    { code: 'KeyQ', label: 'Q' },
    { code: 'KeyW', label: 'W' },
    { code: 'KeyE', label: 'E' },
    { code: 'KeyR', label: 'R' },
    { code: 'KeyT', label: 'T' },
    { code: 'KeyY', label: 'Y' },
    { code: 'KeyU', label: 'U' },
    { code: 'KeyI', label: 'I' },
    { code: 'KeyO', label: 'O' },
    { code: 'KeyP', label: 'P' },
    { code: 'BracketLeft', label: '[' },
    { code: 'BracketRight', label: ']' },
    { code: 'Backslash', label: '\\' }
  ],
  [
    { code: 'CapsLock', label: 'Caps', wide: true },
    { code: 'KeyA', label: 'A' },
    { code: 'KeyS', label: 'S' },
    { code: 'KeyD', label: 'D' },
    { code: 'KeyF', label: 'F' },
    { code: 'KeyG', label: 'G' },
    { code: 'KeyH', label: 'H' },
    { code: 'KeyJ', label: 'J' },
    { code: 'KeyK', label: 'K' },
    { code: 'KeyL', label: 'L' },
    { code: 'Semicolon', label: ';' },
    { code: 'Quote', label: "'" },
    { code: 'Enter', label: '回车', wide: true }
  ],
  [
    { code: 'ShiftLeft', label: 'Shift', wide: true },
    { code: 'KeyZ', label: 'Z' },
    { code: 'KeyX', label: 'X' },
    { code: 'KeyC', label: 'C' },
    { code: 'KeyV', label: 'V' },
    { code: 'KeyB', label: 'B' },
    { code: 'KeyN', label: 'N' },
    { code: 'KeyM', label: 'M' },
    { code: 'Comma', label: ',' },
    { code: 'Period', label: '.' },
    { code: 'Slash', label: '/' },
    { code: 'ShiftRight', label: 'Shift', wide: true }
  ],
  [
    { code: 'ControlLeft', label: 'Ctrl', wide: true },
    { code: 'MetaLeft', label: 'Win', wide: true },
    { code: 'AltLeft', label: 'Alt', wide: true },
    { code: 'Space', label: '空格', wide: true },
    { code: 'AltRight', label: 'Alt', wide: true },
    { code: 'MetaRight', label: 'Win', wide: true },
    { code: 'ContextMenu', label: '菜单' },
    { code: 'ControlRight', label: 'Ctrl', wide: true }
  ],
  [
    { code: 'Insert', label: 'Ins' },
    { code: 'Home', label: 'Home' },
    { code: 'PageUp', label: 'PgUp' },
    { code: 'Delete', label: 'Del' },
    { code: 'End', label: 'End' },
    { code: 'PageDown', label: 'PgDn' },
    { code: 'ArrowUp', label: '↑' },
    { code: 'ArrowDown', label: '↓' },
    { code: 'ArrowLeft', label: '←' },
    { code: 'ArrowRight', label: '→' }
  ]
];

const LOCATION_NAMES: Record<number, string> = {
  0: '标准键',
  1: '左侧修饰键',
  2: '右侧修饰键',
  3: '小键盘'
};

function KeyboardPanel({ active }: { active: boolean }) {
  const [pressed, setPressed] = useState<Set<string>>(() => new Set());
  const [last, setLast] = useState<{
    key: string;
    code: string;
    keyCode: number;
    location: number;
    repeat: boolean;
    ctrl: boolean;
    shift: boolean;
    alt: boolean;
    meta: boolean;
  } | null>(null);
  const [pressCount, setPressCount] = useState(0);
  const [maxHeld, setMaxHeld] = useState(0);

  useEffect(() => {
    if (!active) {
      setPressed(new Set());
      return;
    }
    function onKeyDown(event: KeyboardEvent) {
      if (!event.ctrlKey && !event.metaKey) event.preventDefault();
      setPressed((current) => {
        if (current.has(event.code)) return current;
        const next = new Set(current);
        next.add(event.code);
        setMaxHeld((value) => Math.max(value, next.size));
        return next;
      });
      setPressCount((value) => value + 1);
      setLast({
        key: event.key,
        code: event.code,
        keyCode: event.keyCode,
        location: event.location,
        repeat: event.repeat,
        ctrl: event.ctrlKey,
        shift: event.shiftKey,
        alt: event.altKey,
        meta: event.metaKey
      });
    }
    function onKeyUp(event: KeyboardEvent) {
      if (!event.ctrlKey && !event.metaKey) event.preventDefault();
      setPressed((current) => {
        if (!current.has(event.code)) return current;
        const next = new Set(current);
        next.delete(event.code);
        return next;
      });
    }
    function onBlur() {
      setPressed(new Set());
    }
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
      window.removeEventListener('blur', onBlur);
    };
  }, [active]);

  function reset() {
    setPressed(new Set());
    setLast(null);
    setPressCount(0);
    setMaxHeld(0);
  }

  return (
    <section className="time-card">
      <h2 className="time-title">键盘测试</h2>
      <p className="status">
        在页面任意位置按键，下方对应的按键会高亮；同时按下多个键可以检查键盘的按键冲突（N-key rollover）。按 Ctrl / Cmd 组合键不会被拦截，仍可执行浏览器快捷键。
      </p>

      <div className={styles.keyboard} role="img" aria-label="虚拟键盘按键状态">
        {KEY_ROWS.map((row, rowIndex) => (
          <div className={styles.keyRow} key={rowIndex}>
            {row.map((key) => (
              <span
                key={key.code}
                className={
                  pressed.has(key.code)
                    ? `${styles.key} ${key.wide ? styles.keyWide : ''} ${styles.keyOn}`
                    : `${styles.key} ${key.wide ? styles.keyWide : ''}`
                }
                data-code={key.code}
              >
                {key.label}
              </span>
            ))}
          </div>
        ))}
      </div>

      <div className="toolbar">
        <button type="button" className="btn" onClick={reset}>
          清空记录
        </button>
      </div>

      <ul className={styles.rows}>
        <li>
          <span className={styles.rowLabel}>按下的键</span>
          <code className={styles.rowValue}>{pressed.size === 0 ? '无' : [...pressed].join(' + ')}</code>
        </li>
        <li>
          <span className={styles.rowLabel}>最近按键</span>
          <code className={styles.rowValue}>
            {last === null
              ? '尚未按键'
              : `${JSON.stringify(last.key)} · code=${last.code} · keyCode=${last.keyCode} · location=${
                  last.location
                }（${LOCATION_NAMES[last.location] ?? '未知'}）${last.repeat ? ' · 自动重复' : ''}`}
          </code>
        </li>
        <li>
          <span className={styles.rowLabel}>修饰键</span>
          <code className={styles.rowValue}>
            {last === null
              ? '—'
              : `Ctrl ${last.ctrl ? '✓' : '×'} · Shift ${last.shift ? '✓' : '×'} · Alt ${
                  last.alt ? '✓' : '×'
                } · Meta ${last.meta ? '✓' : '×'}`}
          </code>
        </li>
        <li>
          <span className={styles.rowLabel}>按键次数</span>
          <code className={styles.rowValue}>
            累计 {pressCount} 次，最多同时按下 {maxHeld} 个键
          </code>
        </li>
      </ul>
      <p className="ip-note">
        按键只在本页内存中统计，不上传、不保存；Mac 键盘的 Command 键通常显示为 Meta，Option 键显示为 Alt。
      </p>
    </section>
  );
}

/* ---------- 手柄 ---------- */

type GamepadSnapshot = {
  index: number;
  id: string;
  mapping: string;
  connected: boolean;
  axes: number[];
  buttons: Array<{ pressed: boolean; value: number }>;
};

type VibrationCapable = Gamepad & {
  vibrationActuator?: {
    playEffect?: (type: string, params: Record<string, number>) => Promise<unknown>;
  };
};

function GamepadPanel({ active }: { active: boolean }) {
  const [gamepads, setGamepads] = useState<GamepadSnapshot[]>([]);
  const [rumbleMessage, setRumbleMessage] = useState('');

  useEffect(() => {
    if (!active) return;
    function read() {
      const list = navigator.getGamepads ? navigator.getGamepads() : [];
      const next: GamepadSnapshot[] = [];
      for (const pad of list) {
        if (!pad) continue;
        next.push({
          index: pad.index,
          id: pad.id,
          mapping: pad.mapping,
          connected: pad.connected,
          axes: Array.from(pad.axes),
          buttons: pad.buttons.map((button) => ({ pressed: button.pressed, value: button.value }))
        });
      }
      setGamepads(next);
    }
    read();
    const timer = window.setInterval(read, 100);
    window.addEventListener('gamepadconnected', read);
    window.addEventListener('gamepaddisconnected', read);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('gamepadconnected', read);
      window.removeEventListener('gamepaddisconnected', read);
    };
  }, [active]);

  async function vibrate(index: number) {
    const pad = navigator.getGamepads?.().find((item) => item && item.index === index) as
      | VibrationCapable
      | undefined;
    const actuator = pad?.vibrationActuator;
    if (!actuator?.playEffect) {
      setRumbleMessage('当前手柄或浏览器不支持震动测试。');
      return;
    }
    try {
      await actuator.playEffect('dual-rumble', {
        duration: 600,
        strongMagnitude: 1,
        weakMagnitude: 1
      });
      setRumbleMessage('已发送 0.6 秒震动。');
    } catch {
      setRumbleMessage('震动调用失败，可能被浏览器或系统拦截。');
    }
  }

  return (
    <section className="time-card">
      <h2 className="time-title">手柄测试（Gamepad API）</h2>
      <p className="status">
        连接手柄后按一下任意按键，浏览器才会识别设备。下方实时显示摇杆轴与按键状态，支持震动测试（取决于手柄和浏览器）。
      </p>

      {gamepads.length === 0 ? (
        <p className="status" role="status">
          暂未检测到手柄。
        </p>
      ) : (
        gamepads.map((pad) => (
          <div className={styles.pad} key={pad.index}>
            <div className={styles.padHead}>
              <div>
                <p className={styles.padName}>
                  #{pad.index} · {pad.id || '未知手柄'}
                </p>
                <p className={styles.padMeta}>
                  mapping：{pad.mapping || '未提供'} · {pad.axes.length} 个轴 · {pad.buttons.length} 个按键
                </p>
              </div>
              <button type="button" className="btn btn-small" onClick={() => void vibrate(pad.index)}>
                震动测试
              </button>
            </div>

            <h3 className="group-title">摇杆轴</h3>
            <ul className={styles.axes}>
              {pad.axes.map((value, axisIndex) => (
                <li key={axisIndex}>
                  <span className={styles.axisLabel}>轴 {axisIndex}</span>
                  <span className={styles.axisTrack}>
                    <span
                      className={styles.axisFill}
                      style={{
                        left: value >= 0 ? '50%' : `${50 + value * 50}%`,
                        width: `${Math.abs(value) * 50}%`
                      }}
                    />
                  </span>
                  <code className={styles.axisValue}>{value.toFixed(2)}</code>
                </li>
              ))}
            </ul>

            <h3 className="group-title">按键</h3>
            <div className={styles.buttons}>
              {pad.buttons.map((button, buttonIndex) => (
                <span
                  key={buttonIndex}
                  className={button.pressed ? `${styles.padButton} ${styles.padButtonOn}` : styles.padButton}
                >
                  <b>{buttonIndex}</b>
                  <span>{button.value.toFixed(2)}</span>
                </span>
              ))}
            </div>
          </div>
        ))
      )}
      {rumbleMessage !== '' && (
        <p className="status" role="status">
          {rumbleMessage}
        </p>
      )}
      <p className="ip-note">
        手柄数据只在本页内存中读取，不会上传。iOS / Android 浏览器对手柄支持不一，部分浏览器需要先连接蓝牙或数据线。
      </p>
    </section>
  );
}

/* ---------- 声音 ---------- */

type SoundChannel = 'left' | 'right' | 'both';

function SoundPanel({ active }: { active: boolean }) {
  const [playing, setPlaying] = useState<SoundChannel | null>(null);
  const [toneMessage, setToneMessage] = useState('');
  const [micOn, setMicOn] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [micError, setMicError] = useState('');
  const ctxRef = useRef<AudioContext | null>(null);
  const stopTimer = useRef<number | null>(null);
  const stopToneRef = useRef<(() => void) | null>(null);
  const micStream = useRef<MediaStream | null>(null);
  const micCtx = useRef<AudioContext | null>(null);
  const micRaf = useRef<number | null>(null);

  const getCtx = useCallback(() => {
    if (ctxRef.current === null) {
      ctxRef.current = new AudioContext();
    }
    return ctxRef.current;
  }, []);

  useEffect(
    () => () => {
      stopToneRef.current?.();
      micStream.current?.getTracks().forEach((track) => track.stop());
      if (micRaf.current !== null) cancelAnimationFrame(micRaf.current);
      void micCtx.current?.close().catch(() => {});
      void ctxRef.current?.close().catch(() => {});
    },
    []
  );

  useEffect(() => {
    if (!active) {
      stopToneRef.current?.();
      stopMic();
    }
  }, [active]);

  async function playTone(channel: SoundChannel) {
    try {
      stopToneRef.current?.();
      const context = getCtx();
      if (context.state === 'suspended') await context.resume();
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      const panner = context.createStereoPanner();
      oscillator.type = 'sine';
      oscillator.frequency.value = 440;
      gain.gain.value = 0.18;
      panner.pan.value = channel === 'left' ? -1 : channel === 'right' ? 1 : 0;
      oscillator.connect(gain);
      gain.connect(panner);
      panner.connect(context.destination);
      oscillator.start();
      const stop = () => {
        try {
          oscillator.stop();
        } catch {
          // 已经停止时忽略
        }
        oscillator.disconnect();
        gain.disconnect();
        panner.disconnect();
        if (stopTimer.current !== null) {
          window.clearTimeout(stopTimer.current);
          stopTimer.current = null;
        }
        stopToneRef.current = null;
        setPlaying(null);
      };
      stopToneRef.current = stop;
      setPlaying(channel);
      setToneMessage('');
      stopTimer.current = window.setTimeout(stop, 1500);
    } catch {
      setToneMessage('无法播放测试音：当前浏览器不支持 Web Audio 或播放被拦截。');
    }
  }

  function stopTone() {
    stopToneRef.current?.();
    setPlaying(null);
  }

  async function startMic() {
    setMicError('');
    if (!navigator.mediaDevices?.getUserMedia) {
      setMicError('当前浏览器不支持麦克风采集（需要 HTTPS 或 localhost）。');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      micStream.current = stream;
      const context = new AudioContext();
      micCtx.current = context;
      const source = context.createMediaStreamSource(stream);
      const analyser = context.createAnalyser();
      analyser.fftSize = 2048;
      source.connect(analyser);
      const buffer = new Float32Array(analyser.fftSize);
      setMicOn(true);

      const tick = () => {
        analyser.getFloatTimeDomainData(buffer);
        let sum = 0;
        for (const value of buffer) sum += value * value;
        const rms = Math.sqrt(sum / buffer.length);
        // 把 -60 dB 到 0 dB 映射到 0–100
        const db = rms > 0 ? 20 * Math.log10(rms) : -60;
        const level = Math.max(0, Math.min(100, ((db + 60) / 60) * 100));
        setMicLevel(level);
        micRaf.current = requestAnimationFrame(tick);
      };
      micRaf.current = requestAnimationFrame(tick);
    } catch (cause) {
      setMicError(
        cause instanceof Error ? `无法打开麦克风：${cause.message}` : '无法打开麦克风，请检查权限。'
      );
      stopMic();
    }
  }

  function stopMic() {
    if (micRaf.current !== null) {
      cancelAnimationFrame(micRaf.current);
      micRaf.current = null;
    }
    micStream.current?.getTracks().forEach((track) => track.stop());
    micStream.current = null;
    void micCtx.current?.close().catch(() => {});
    micCtx.current = null;
    setMicOn(false);
    setMicLevel(0);
  }

  return (
    <>
      <section className="time-card">
        <h2 className="time-title">左右声道测试</h2>
        <p className="status">
          戴上有左右声道的耳机或音箱，点击下面的按钮会播放 1.5 秒 440 Hz 测试音，确认左右声道是否接反或有声音大小差异。
        </p>
        <div className="toolbar">
          <button
            type="button"
            className={playing === 'left' ? 'btn is-on' : 'btn'}
            onClick={() => void playTone('left')}
          >
            左声道
          </button>
          <button
            type="button"
            className={playing === 'both' ? 'btn is-on' : 'btn'}
            onClick={() => void playTone('both')}
          >
            双声道
          </button>
          <button
            type="button"
            className={playing === 'right' ? 'btn is-on' : 'btn'}
            onClick={() => void playTone('right')}
          >
            右声道
          </button>
          <button type="button" className="btn" onClick={stopTone}>
            停止
          </button>
        </div>
        {playing !== null && (
          <p className="status ok" role="status">
            正在播放：{playing === 'left' ? '左声道' : playing === 'right' ? '右声道' : '双声道'}…
          </p>
        )}
        {toneMessage !== '' && (
          <p className="status error" role="status">
            {toneMessage}
          </p>
        )}
      </section>

      <section className="time-card">
        <h2 className="time-title">麦克风电平</h2>
        <p className="status">
          打开麦克风后对着说话或吹气，下面的电平条会随音量变化，用来确认麦克风是否工作以及输入大小。声音只在本机实时分析，不录音、不上传。
        </p>
        <div className="toolbar">
          {!micOn ? (
            <button type="button" className="btn btn-primary" onClick={() => void startMic()}>
              打开麦克风
            </button>
          ) : (
            <button type="button" className="btn" onClick={stopMic}>
              停止监听
            </button>
          )}
        </div>
        {micError !== '' && (
          <p className="status error" role="status">
            {micError}
          </p>
        )}
        {micOn && (
          <div className={styles.mic}>
            <div className={styles.micBar}>
              <span className={styles.micFill} style={{ width: `${micLevel}%` }} />
            </div>
            <span className={styles.micValue}>{Math.round(micLevel)}%</span>
          </div>
        )}
      </section>
    </>
  );
}

export default function DeviceTest() {
  usePageTitle('设备与显示器测试');

  const [tab, setTab] = useState<Tab>('screen');

  return (
    <Layout>
      <h1 className="page-title">设备与显示器测试</h1>
      <p className="lead">
        检查屏幕坏点与刷新率、键盘按键、手柄摇杆与按键、左右声道和麦克风电平。所有检测都在浏览器本地完成，不会上传数据。
      </p>

      <div className="toolbar">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            className={tab === item.id ? 'btn is-on' : 'btn'}
            aria-pressed={tab === item.id}
            onClick={() => setTab(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* 各面板保持挂载，切换标签时不丢失已填写的内容；键盘 / 手柄 / 声音只在对应标签监听 */}
      <div hidden={tab !== 'screen'}>
        <ScreenPanel />
      </div>
      <div hidden={tab !== 'keyboard'}>
        <KeyboardPanel active={tab === 'keyboard'} />
      </div>
      <div hidden={tab !== 'gamepad'}>
        <GamepadPanel active={tab === 'gamepad'} />
      </div>
      <div hidden={tab !== 'sound'}>
        <SoundPanel active={tab === 'sound'} />
      </div>
    </Layout>
  );
}
