// 浏览器指纹与隐私检测：全部在本机完成，不上传、不保存任何数据。
// 存储可用性只做访问检查，不写入任何键值。

export type PartState = 'ok' | 'error' | 'unsupported';

export type InfoItem = {
  label: string;
  value: string;
};

export type CanvasPart = {
  state: PartState;
  hash: string;
  algorithm: string;
  error: string;
};

export type WebglPart = {
  state: PartState;
  vendor: string;
  renderer: string;
  version: string;
  /** 关键参数摘要 */
  summary: string;
  hash: string;
  error: string;
};

export type AudioPart = {
  state: PartState;
  hash: string;
  error: string;
};

export type FontPart = {
  state: PartState;
  installed: string[];
  missing: string[];
  hash: string;
  error: string;
};

export type StorageItem = {
  label: string;
  state: 'ok' | 'blocked' | 'unsupported';
  text: string;
};

export type Fingerprint = {
  canvas: CanvasPart;
  webgl: WebglPart;
  audio: AudioPart;
  fonts: FontPart;
  navigator: InfoItem[];
  timezone: InfoItem[];
  screen: InfoItem[];
  storage: StorageItem[];
  composite: {
    hash: string;
    algorithm: string;
    /** 参与合成的分量数 */
    parts: number;
  };
};

type Digest = { hash: string; algorithm: string };

type DebugRendererInfo = {
  UNMASKED_VENDOR_WEBGL: number;
  UNMASKED_RENDERER_WEBGL: number;
};

type NavigatorExtras = {
  deviceMemory?: number;
};

const FONT_CANDIDATES = [
  'Arial',
  'Arial Black',
  'Avenir',
  'Calibri',
  'Cambria',
  'Century Gothic',
  'Comic Sans MS',
  'Consolas',
  'Courier New',
  'DejaVu Sans',
  'Georgia',
  'Helvetica',
  'Impact',
  'Lucida Console',
  'Menlo',
  'Microsoft YaHei',
  'Monaco',
  'Noto Sans CJK SC',
  'PingFang SC',
  'Roboto',
  'Segoe UI',
  'SimSun',
  'Tahoma',
  'Times New Roman',
  'Trebuchet MS',
  'Ubuntu',
  'Verdana',
  'WenQuanYi Micro Hei'
];

const FONT_BASES = ['monospace', 'sans-serif', 'serif'];
const FONT_SAMPLE = 'mmmmmmmmmmlli字Wg@';

function message(cause: unknown): string {
  return cause instanceof Error ? cause.message : '采集失败';
}

function toHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) out += bytes[i].toString(16).padStart(2, '0');
  return out;
}

/** 非安全上下文没有 crypto.subtle，退回到 FNV-1a，只用于展示 */
function fnv1a(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ code, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (code + i), 0x85ebca6b) >>> 0;
  }
  return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
}

export async function digest(input: string): Promise<Digest> {
  const subtle = typeof crypto !== 'undefined' ? crypto.subtle : undefined;
  if (subtle) {
    try {
      const buffer = await subtle.digest('SHA-256', new TextEncoder().encode(input));
      return { hash: toHex(new Uint8Array(buffer)), algorithm: 'SHA-256' };
    } catch {
      // 摘要失败时退回下面的简易算法
    }
  }
  return { hash: fnv1a(input), algorithm: 'FNV-1a（当前环境没有 SHA-256）' };
}

// ---------- Canvas ----------

function drawCanvas(): string {
  const canvas = document.createElement('canvas');
  canvas.width = 300;
  canvas.height = 80;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('无法创建 2D 画布');

  context.textBaseline = 'alphabetic';
  context.fillStyle = '#f2f2f2';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = '#111111';
  context.font = '16px Arial';
  context.fillText('Mask47631 IP 检测 Canvas 指纹', 8, 24);
  context.font = '600 18px "Times New Roman"';
  context.fillText('Cwm fjord bank glyphs vext quiz', 8, 50);
  context.strokeStyle = '#666666';
  context.beginPath();
  context.arc(256, 40, 22, 0, Math.PI * 2);
  context.stroke();
  const gradient = context.createLinearGradient(0, 0, canvas.width, 0);
  gradient.addColorStop(0, 'rgba(0,0,0,0)');
  gradient.addColorStop(1, 'rgba(0,0,0,0.6)');
  context.fillStyle = gradient;
  context.fillRect(0, 62, canvas.width, 12);
  return canvas.toDataURL();
}

async function readCanvas(): Promise<CanvasPart> {
  try {
    const { hash, algorithm } = await digest(drawCanvas());
    return { state: 'ok', hash, algorithm, error: '' };
  } catch (cause) {
    return { state: 'error', hash: '', algorithm: '', error: message(cause) };
  }
}

// ---------- WebGL ----------

function webglContext(): WebGLRenderingContext | null {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('webgl') ?? canvas.getContext('experimental-webgl');
  if (!context) return null;
  const candidate = context as { getParameter?: unknown };
  return typeof candidate.getParameter === 'function' ? (context as WebGLRenderingContext) : null;
}

function glText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (Array.isArray(value)) return value.map((item) => glText(item)).join(',');
  if (ArrayBuffer.isView(value)) {
    const view = value as unknown as ArrayLike<number>;
    const numbers: string[] = [];
    for (let i = 0; i < view.length; i++) numbers.push(String(view[i]));
    return numbers.join(',');
  }
  return '';
}

async function readWebgl(): Promise<WebglPart> {
  const context = webglContext();
  if (!context) {
    return {
      state: 'unsupported',
      vendor: '',
      renderer: '',
      version: '',
      summary: '',
      hash: '',
      error: '当前浏览器或设备不支持 WebGL'
    };
  }

  try {
    const read = (key: number): string => {
      const value: unknown = context.getParameter(key);
      return glText(value);
    };

    const rawDebug = context.getExtension('WEBGL_debug_renderer_info');
    const debug =
      rawDebug && 'UNMASKED_RENDERER_WEBGL' in rawDebug
        ? (rawDebug as unknown as DebugRendererInfo)
        : null;

    const vendor = (debug ? read(debug.UNMASKED_VENDOR_WEBGL) : read(context.VENDOR)) || '未知';
    const renderer = (debug ? read(debug.UNMASKED_RENDERER_WEBGL) : read(context.RENDERER)) || '未知';
    const version = read(context.VERSION) || '未知';

    const params: [string, string][] = [
      ['MAX_TEXTURE_SIZE', read(context.MAX_TEXTURE_SIZE)],
      ['MAX_VIEWPORT_DIMS', read(context.MAX_VIEWPORT_DIMS)],
      ['MAX_RENDERBUFFER_SIZE', read(context.MAX_RENDERBUFFER_SIZE)],
      ['MAX_TEXTURE_IMAGE_UNITS', read(context.MAX_TEXTURE_IMAGE_UNITS)],
      ['MAX_COMBINED_TEXTURE_IMAGE_UNITS', read(context.MAX_COMBINED_TEXTURE_IMAGE_UNITS)],
      ['MAX_VERTEX_UNIFORM_VECTORS', read(context.MAX_VERTEX_UNIFORM_VECTORS)],
      ['MAX_FRAGMENT_UNIFORM_VECTORS', read(context.MAX_FRAGMENT_UNIFORM_VECTORS)],
      ['MAX_VARYING_VECTORS', read(context.MAX_VARYING_VECTORS)],
      ['MAX_VERTEX_ATTRIBS', read(context.MAX_VERTEX_ATTRIBS)],
      ['ALIASED_LINE_WIDTH_RANGE', read(context.ALIASED_LINE_WIDTH_RANGE)],
      ['ALIASED_POINT_SIZE_RANGE', read(context.ALIASED_POINT_SIZE_RANGE)],
      ['SHADING_LANGUAGE_VERSION', read(context.SHADING_LANGUAGE_VERSION)]
    ];
    const extensions = (context.getSupportedExtensions() ?? []).slice().sort();
    const summary = [
      ...params.map(([label, value]) => `${label}=${value || '未知'}`),
      `扩展=${extensions.length} 个`
    ].join('；');

    const { hash } = await digest([vendor, renderer, version, summary, extensions.join(',')].join('|'));
    return { state: 'ok', vendor, renderer, version, summary, hash, error: '' };
  } catch (cause) {
    return {
      state: 'error',
      vendor: '',
      renderer: '',
      version: '',
      summary: '',
      hash: '',
      error: message(cause)
    };
  }
}

// ---------- Audio ----------

type OfflineContextConstructor = new (
  channels: number,
  length: number,
  sampleRate: number
) => OfflineAudioContext;

async function readAudio(): Promise<AudioPart> {
  const legacy = (window as Window & { webkitOfflineAudioContext?: OfflineContextConstructor })
    .webkitOfflineAudioContext;
  const Ctor: OfflineContextConstructor | undefined = window.OfflineAudioContext ?? legacy;
  if (!Ctor) {
    return { state: 'unsupported', hash: '', error: '当前浏览器不支持 OfflineAudioContext' };
  }

  try {
    const context = new Ctor(1, 44100, 44100);
    const oscillator = context.createOscillator();
    oscillator.type = 'triangle';
    oscillator.frequency.value = 10000;
    const compressor = context.createDynamicsCompressor();
    compressor.threshold.value = -50;
    compressor.knee.value = 40;
    compressor.ratio.value = 12;
    compressor.attack.value = 0;
    compressor.release.value = 0.25;
    oscillator.connect(compressor);
    compressor.connect(context.destination);
    oscillator.start(0);

    const buffer = await context.startRendering();
    const data = buffer.getChannelData(0);
    const parts: string[] = [];
    let sum = 0;
    for (let i = 0; i < data.length; i++) {
      sum += Math.abs(data[i]);
      if (i < 4096 && i % 16 === 0) parts.push(data[i].toFixed(5));
    }
    const { hash } = await digest(`${parts.join(',')}|${sum.toFixed(3)}`);
    return { state: 'ok', hash, error: '' };
  } catch (cause) {
    return { state: 'error', hash: '', error: message(cause) };
  }
}

// ---------- 字体 ----------

function measureFonts(): { installed: string[]; missing: string[] } {
  const body = document.body;
  if (!body) throw new Error('页面尚未准备好');

  const probe = document.createElement('span');
  probe.textContent = FONT_SAMPLE;
  probe.setAttribute('aria-hidden', 'true');
  probe.style.position = 'fixed';
  probe.style.top = '-9999px';
  probe.style.left = '-9999px';
  probe.style.visibility = 'hidden';
  probe.style.whiteSpace = 'nowrap';
  probe.style.fontSize = '72px';
  probe.style.lineHeight = 'normal';
  body.appendChild(probe);

  const installed: string[] = [];
  const missing: string[] = [];
  try {
    const baseWidths = FONT_BASES.map((base) => {
      probe.style.fontFamily = base;
      return probe.offsetWidth;
    });
    for (const font of FONT_CANDIDATES) {
      let found = false;
      for (let i = 0; i < FONT_BASES.length && !found; i++) {
        probe.style.fontFamily = `"${font}", ${FONT_BASES[i]}`;
        if (probe.offsetWidth !== baseWidths[i]) found = true;
      }
      if (found) installed.push(font);
      else missing.push(font);
    }
  } finally {
    body.removeChild(probe);
  }
  return { installed, missing };
}

async function readFonts(): Promise<FontPart> {
  try {
    const { installed, missing } = measureFonts();
    const { hash } = await digest(installed.join(','));
    return { state: 'ok', installed, missing, hash, error: '' };
  } catch (cause) {
    return { state: 'error', installed: [], missing: [], hash: '', error: message(cause) };
  }
}

// ---------- navigator / 时区 / 屏幕 / 存储 ----------

function numberText(value: unknown): string {
  return typeof value === 'number' && Number.isFinite(value) ? String(value) : '未提供';
}

function doNotTrackText(value: string | null | undefined): string {
  if (value === '1') return '1（已开启）';
  if (value === '0') return '0（未开启）';
  if (value === null) return '未设置（默认不发送 DNT 头）';
  return '当前浏览器不支持';
}

function navigatorItems(): InfoItem[] {
  const nav = navigator as Navigator & NavigatorExtras;
  const languages = Array.isArray(nav.languages) && nav.languages.length > 0 ? nav.languages.join('、') : '';
  return [
    { label: 'userAgent', value: nav.userAgent || '未知' },
    { label: 'platform', value: nav.platform || '未知' },
    { label: 'languages', value: languages || nav.language || '未知' },
    { label: 'hardwareConcurrency', value: numberText(nav.hardwareConcurrency) },
    {
      label: 'deviceMemory',
      value: typeof nav.deviceMemory === 'number' ? `${nav.deviceMemory} GB` : '不支持或未提供'
    },
    { label: 'maxTouchPoints', value: numberText(nav.maxTouchPoints) },
    { label: 'cookieEnabled', value: nav.cookieEnabled ? 'true' : 'false' },
    { label: 'doNotTrack', value: doNotTrackText(nav.doNotTrack) },
    { label: 'webdriver', value: nav.webdriver ? 'true（浏览器受自动化控制）' : 'false' }
  ];
}

function offsetText(minutes: number): string {
  const total = -minutes;
  const sign = total >= 0 ? '+' : '-';
  const absolute = Math.abs(total);
  const hours = String(Math.floor(absolute / 60)).padStart(2, '0');
  const rest = String(absolute % 60).padStart(2, '0');
  return `UTC${sign}${hours}:${rest}`;
}

function timezoneItems(): InfoItem[] {
  let zone = '未知';
  let locale = '未知';
  try {
    const resolved = Intl.DateTimeFormat().resolvedOptions();
    zone = resolved.timeZone || '未知';
    locale = resolved.locale || '未知';
  } catch {
    // 极老的浏览器没有 Intl，保留"未知"
  }
  return [
    { label: '时区', value: zone },
    { label: 'UTC 偏移', value: offsetText(new Date().getTimezoneOffset()) },
    { label: '区域设置', value: locale }
  ];
}

function screenItems(): InfoItem[] {
  const orientation = (screen as Screen & { orientation?: { type?: string } }).orientation;
  return [
    { label: '分辨率', value: `${screen.width} × ${screen.height}` },
    { label: '可用区域', value: `${screen.availWidth} × ${screen.availHeight}` },
    { label: '设备像素比 DPR', value: numberText(window.devicePixelRatio) },
    { label: '色深', value: `${screen.colorDepth} 位` },
    { label: '像素深度', value: `${screen.pixelDepth} 位` },
    { label: '方向', value: orientation?.type || '未知' }
  ];
}

function probeStorage(read: () => unknown): StorageItem['state'] {
  try {
    return read() ? 'ok' : 'unsupported';
  } catch {
    return 'blocked';
  }
}

function storageItems(): StorageItem[] {
  const describe = (label: string, state: StorageItem['state']): StorageItem => ({
    label,
    state,
    text:
      state === 'ok'
        ? '可用（只检查了能否访问，没有写入任何数据）'
        : state === 'blocked'
          ? '不可用（浏览器或扩展阻止了访问）'
          : '当前浏览器不支持'
  });

  return [
    describe('localStorage', probeStorage(() => window.localStorage)),
    describe('sessionStorage', probeStorage(() => window.sessionStorage)),
    describe('indexedDB', probeStorage(() => window.indexedDB)),
    {
      label: 'cookie',
      state: navigator.cookieEnabled ? 'ok' : 'blocked',
      text: navigator.cookieEnabled ? '可用（只读取了 cookieEnabled，没有写入）' : '不可用或被禁用'
    }
  ];
}

// ---------- 汇总 ----------

/** 采集全部指纹分量；被中断时抛出"检测已取消" */
export async function collectFingerprint(signal: AbortSignal): Promise<Fingerprint> {
  const check = () => {
    if (signal.aborted) throw new Error('检测已取消');
  };

  check();
  const canvas = await readCanvas();
  check();
  const webgl = await readWebgl();
  check();
  const audio = await readAudio();
  check();
  const fonts = await readFonts();
  check();

  const nav = navigatorItems();
  const timezone = timezoneItems();
  const screenInfo = screenItems();
  const storage = storageItems();

  const material = [
    canvas.hash,
    webgl.hash,
    audio.hash,
    fonts.hash,
    nav.map((item) => `${item.label}=${item.value}`).join('|'),
    timezone.map((item) => `${item.label}=${item.value}`).join('|'),
    screenInfo.map((item) => `${item.label}=${item.value}`).join('|'),
    storage.map((item) => `${item.label}=${item.state}`).join('|')
  ].join('\n');
  const composite = await digest(material);

  return {
    canvas,
    webgl,
    audio,
    fonts,
    navigator: nav,
    timezone,
    screen: screenInfo,
    storage,
    composite: { hash: composite.hash, algorithm: composite.algorithm, parts: 8 }
  };
}
