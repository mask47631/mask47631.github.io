/**
 * 假装系统更新 / 蓝屏画面的配置与纯逻辑。
 * 画面全部在浏览器本地渲染，不联网、不保存。
 */

export type ScreenMode = 'update' | 'bsod';

export type FakeScreenConfig = {
  mode: ScreenMode;
  /** 背景色，#rrggbb */
  background: string;
  /** 文字色，#rrggbb */
  text: string;
  /** 强调色：百分比与转圈，#rrggbb */
  accent: string;

  // 系统更新画面：转圈下面两行文字，底部一行文字
  /** 标题，和百分比排在同一行 */
  updateTitle: string;
  /** 第二行提示 */
  updateFooter: string;
  /** 底部文字 */
  updateSubtitle: string;

  // 蓝屏画面：表情、正文、进度，底部左边二维码、右边三行提示
  bsodFace: string;
  /** 正文，每行一段 */
  bsodBody: string;
  /** 底部提示第一行 */
  bsodInfo: string;
  /** 底部提示第二行 */
  bsodSupport: string;
  /** 停止代码前面的标签 */
  bsodStopLabel: string;
  bsodStopCode: string;

  /** 百分比后面的文字，如「完成」 */
  percentSuffix: string;

  // 二维码
  showQr: boolean;
  qrText: string;
  qrCaption: string;
  /** 二维码边长，占屏幕短边的百分比 */
  qrSize: number;
  qrDark: string;
  qrLight: string;

  // 进度
  auto: boolean;
  /** 每秒增加的百分比 */
  speed: number;
  /** 到 100% 后回到 0 重新开始 */
  loop: boolean;

  // 外观与退出
  /** 字号缩放，1 为默认 */
  scale: number;
  hideCursor: boolean;
  /** 全屏时禁用右键菜单 */
  lockMenu: boolean;
  exitOnDoubleClick: boolean;
  exitOnAnyKey: boolean;
};

/** 蓝屏默认的百分比后缀 */
export const BSOD_SUFFIX = '完成';
/** 系统更新默认的百分比后缀 */
export const UPDATE_SUFFIX = '完成。';

export const DEFAULT_CONFIG: FakeScreenConfig = {
  mode: 'update',
  background: '#006dae',
  text: '#ffffff',
  accent: '#ffffff',
  updateTitle: '正在处理更新',
  updateSubtitle: '您的电脑将重启几次',
  updateFooter: '请不要关闭您的计算机',
  bsodFace: ':(',
  bsodBody: '你的电脑遇到问题，需要重新启动。我们正在收集一些错误信息，然后将为你重新启动。',
  bsodInfo: '有关此问题和可能的解决方法的更多信息，请访问',
  bsodSupport: '如果你致电支持人员，请向他们提供以下信息：',
  bsodStopLabel: '停止代码',
  bsodStopCode: 'CRITICAL_PROCESS_DIED',
  percentSuffix: UPDATE_SUFFIX,
  showQr: true,
  qrText: 'https://www.windows.com/stopcode',
  qrCaption: '',
  qrSize: 7.5,
  qrDark: '#ffffff',
  qrLight: '#006dae',
  auto: true,
  speed: 0.4,
  loop: false,
  scale: 1,
  hideCursor: true,
  lockMenu: true,
  exitOnDoubleClick: true,
  exitOnAnyKey: false
};

export type ColorPreset = {
  id: string;
  label: string;
  mode: ScreenMode;
  background: string;
  text: string;
  accent: string;
  qrDark: string;
  qrLight: string;
  percentSuffix: string;
};

/** 一键套用模式与配色 */
export const COLOR_PRESETS: ColorPreset[] = [
  {
    id: 'update-blue',
    label: '系统更新 · 蓝底',
    mode: 'update',
    background: '#006dae',
    text: '#ffffff',
    accent: '#ffffff',
    qrDark: '#ffffff',
    qrLight: '#006dae',
    percentSuffix: UPDATE_SUFFIX
  },
  {
    id: 'update-black',
    label: '系统更新 · 黑底',
    mode: 'update',
    background: '#000000',
    text: '#ffffff',
    accent: '#ffffff',
    qrDark: '#ffffff',
    qrLight: '#000000',
    percentSuffix: UPDATE_SUFFIX
  },
  {
    id: 'bsod-blue',
    label: '蓝屏 · 蓝底',
    mode: 'bsod',
    background: '#0078d7',
    text: '#ffffff',
    accent: '#ffffff',
    qrDark: '#ffffff',
    qrLight: '#0078d7',
    percentSuffix: BSOD_SUFFIX
  },
  {
    id: 'bsod-black',
    label: '蓝屏 · 黑底',
    mode: 'bsod',
    background: '#000000',
    text: '#ffffff',
    accent: '#ffffff',
    qrDark: '#ffffff',
    qrLight: '#000000',
    percentSuffix: BSOD_SUFFIX
  }
];

export const SPEED_MIN = 0.1;
export const SPEED_MAX = 20;
export const QR_SIZE_MIN = 4;
export const QR_SIZE_MAX = 40;
export const SCALE_MIN = 0.6;
export const SCALE_MAX = 1.6;

/**
 * 切换模式。百分比后缀和背景色只在还是默认值时跟着模式变：
 * 系统更新用「完成。」和 #006dae，蓝屏用「完成」和 #0078d7；
 * 用户自己改过的保持原样。
 */
export function switchMode(config: FakeScreenConfig, mode: ScreenMode): FakeScreenConfig {
  const updateBlue = '#006dae';
  const bsodBlue = '#0078d7';
  const suffix = config.percentSuffix.trim();
  const suffixUntouched = suffix === '' || suffix === BSOD_SUFFIX || suffix === UPDATE_SUFFIX;
  const background = mode === 'bsod' ? bsodBlue : updateBlue;
  const follow = (value: string): string =>
    value.toLowerCase() === updateBlue || value.toLowerCase() === bsodBlue ? background : value;
  return {
    ...config,
    mode,
    percentSuffix: suffixUntouched ? (mode === 'bsod' ? BSOD_SUFFIX : UPDATE_SUFFIX) : config.percentSuffix,
    background: follow(config.background),
    qrLight: follow(config.qrLight)
  };
}

/** 自动进度：每秒增加 speed，到 100% 后按 loop 决定停住还是回到 0 */
export function nextPercent(current: number, speed: number, loop: boolean): number {
  const next = current + speed;
  if (next < 100) return next;
  return loop ? 0 : 100;
}

/** 进度条显示用的整数，限制在 0 到 100 */
export function percentNumber(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(100, Math.max(0, Math.floor(value)));
}

/** 百分比文字：更新画面是「37%」，蓝屏带后缀时是「37% 完成」 */
export function percentLabel(value: number, suffix: string): string {
  const text = suffix.trim();
  return `${percentNumber(value)}%${text === '' ? '' : ` ${text}`}`;
}

/** 正文按行拆分，丢掉空行 */
export function splitLines(text: string): string[] {
  return text
    .split('\n')
    .map((line) => line.trimEnd())
    .filter((line) => line.trim() !== '');
}

/** 把输入框里的数字限制在范围内，非法时退回原值 */
export function clampNumber(value: string, min: number, max: number, fallback: number): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || value.trim() === '') return fallback;
  return Math.min(max, Math.max(min, parsed));
}

/** 全屏失败时改为覆盖窗口显示，这里给出原因说明 */
export function describeFullscreenError(cause: unknown): string {
  const name = cause instanceof DOMException ? cause.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return '浏览器没有允许进入全屏，已改为覆盖整个窗口显示，按 Esc 退出。';
  }
  if (name === 'TypeError' || name === 'NotSupportedError') {
    return '当前浏览器不支持全屏，已改为覆盖整个窗口显示，按 Esc 退出。';
  }
  return '进入全屏失败，已改为覆盖整个窗口显示，按 Esc 退出。';
}
