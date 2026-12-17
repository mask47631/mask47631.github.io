// User-Agent 与环境解析：规则自写，不依赖第三方库。

export type UaPart = {
  name: string;
  version: string;
};

export type UaInfo = {
  raw: string;
  browser: UaPart;
  system: UaPart;
  engine: UaPart;
  /** 解析时需要提醒的地方 */
  notes: string[];
};

export type ClientHints = {
  supported: boolean;
  brands: UaPart[];
  mobile: boolean | null;
  platform: string;
  /** 高熵字段 */
  high: { label: string; value: string }[];
  error: string;
};

type NavigatorUABrand = { brand: string; version: string };

type NavigatorUADataLike = {
  brands?: NavigatorUABrand[];
  mobile?: boolean;
  platform?: string;
  getHighEntropyValues?: (hints: string[]) => Promise<Record<string, unknown>>;
};

// 顺序很重要：带 Chrome 标记的壳浏览器必须排在 Chrome 前面
const BROWSER_RULES: [string, RegExp][] = [
  ['Edge', /Edg(?:e|A|iOS)?\/(\d[\d.]*)/],
  ['Opera', /(?:OPR|Opera)\/(\d[\d.]*)/],
  ['Samsung Internet', /SamsungBrowser\/(\d[\d.]*)/],
  ['Vivaldi', /Vivaldi\/(\d[\d.]*)/],
  ['Yandex 浏览器', /YaBrowser\/(\d[\d.]*)/],
  ['UC 浏览器', /UCBrowser\/(\d[\d.]*)/],
  ['QQ 浏览器', /QQBrowser\/(\d[\d.]*)/],
  ['微信内置浏览器', /MicroMessenger\/(\d[\d.]*)/],
  ['Chrome', /(?:Chrome|CriOS)\/(\d[\d.]*)/],
  ['Firefox', /(?:Firefox|FxiOS)\/(\d[\d.]*)/],
  ['Safari', /Version\/(\d[\d.]*)[^\n]*Safari\//],
  ['Internet Explorer', /(?:MSIE |rv:)(\d[\d.]*)/]
];

const BLINK_BROWSERS = new Set([
  'Edge',
  'Opera',
  'Samsung Internet',
  'Vivaldi',
  'Yandex 浏览器',
  'UC 浏览器',
  'QQ 浏览器',
  '微信内置浏览器',
  'Chrome'
]);

const WINDOWS_NAMES: Record<string, string> = {
  '10.0': '10 / 11',
  '6.3': '8.1',
  '6.2': '8',
  '6.1': '7',
  '6.0': 'Vista',
  '5.2': 'XP',
  '5.1': 'XP'
};

const HIGH_ENTROPY_HINTS = [
  'architecture',
  'bitness',
  'model',
  'platformVersion',
  'uaFullVersion',
  'fullVersionList'
];

const HIGH_ENTROPY_LABELS: Record<string, string> = {
  architecture: 'architecture（架构）',
  bitness: 'bitness（位数）',
  model: 'model（机型）',
  platformVersion: 'platformVersion（系统版本）',
  uaFullVersion: 'uaFullVersion（完整版本）',
  fullVersionList: 'fullVersionList（完整品牌列表）'
};

function pick(ua: string, pattern: RegExp): string {
  const match = pattern.exec(ua);
  return match && match[1] ? match[1] : '';
}

function dotted(value: string): string {
  return value.replace(/_/g, '.');
}

function parseBrowser(ua: string): UaPart {
  for (const [name, pattern] of BROWSER_RULES) {
    const version = pick(ua, pattern);
    if (version) return { name, version };
  }
  if (/Safari\//.test(ua)) return { name: 'Safari', version: '未知版本' };
  return { name: '未识别', version: '' };
}

function parseEngine(ua: string, browser: string): UaPart {
  const webkit = pick(ua, /AppleWebKit\/(\d[\d.]*)/);
  const chrome = pick(ua, /Chrome\/(\d[\d.]*)/);
  if (BLINK_BROWSERS.has(browser)) {
    return { name: 'Blink', version: chrome || webkit };
  }
  if (browser === 'Firefox') {
    return { name: 'Gecko', version: pick(ua, /Gecko\/(\d{8})/) };
  }
  if (browser === 'Safari') return { name: 'WebKit', version: webkit };
  if (browser === 'Internet Explorer') return { name: 'Trident', version: pick(ua, /Trident\/(\d[\d.]*)/) };
  if (/Gecko\//.test(ua)) return { name: 'Gecko', version: pick(ua, /Gecko\/(\d{8})/) };
  if (webkit) return { name: 'WebKit', version: webkit };
  return { name: '未识别', version: '' };
}

function parseSystem(ua: string): UaPart {
  const windows = /Windows NT ([\d.]+)/.exec(ua);
  if (windows && windows[1]) {
    const version = windows[1];
    return { name: 'Windows', version: WINDOWS_NAMES[version] ?? version };
  }

  const iphone = /iPhone OS ([\d_]+)/.exec(ua);
  if (iphone && iphone[1]) return { name: 'iOS', version: dotted(iphone[1]) };

  const ipad = /CPU OS ([\d_]+)/.exec(ua);
  if (ipad && ipad[1]) return { name: /iPad/.test(ua) ? 'iPadOS' : 'iOS', version: dotted(ipad[1]) };

  const android = /Android ([\d.]+)/.exec(ua);
  if (android && android[1]) {
    return { name: /Mobile/.test(ua) ? 'Android（手机）' : 'Android', version: android[1] };
  }

  const cros = /CrOS (\S+) ([\d.]+)/.exec(ua);
  if (cros && cros[2]) return { name: 'Chrome OS', version: cros[2] };

  const mac = /Mac OS X ([\d_.]+)/.exec(ua);
  if (mac && mac[1]) return { name: 'macOS', version: dotted(mac[1]) };

  if (/FreeBSD/.test(ua)) return { name: 'FreeBSD', version: '' };
  if (/OpenBSD/.test(ua)) return { name: 'OpenBSD', version: '' };
  if (/Linux|X11/.test(ua)) return { name: 'Linux', version: '' };
  return { name: '未识别', version: '' };
}

/** 按自写规则解析 UA 字符串 */
export function parseUserAgent(ua: string): UaInfo {
  const raw = ua.trim();
  const browser = parseBrowser(raw);
  const engine = parseEngine(raw, browser.name);
  const system = parseSystem(raw);
  const notes: string[] = [];

  if (/Windows NT 10\.0/.test(raw)) {
    notes.push('Windows 10 与 Windows 11 的 UA 都是 NT 10.0，仅凭 UA 无法区分。');
  }
  if (/HeadlessChrome/.test(raw)) notes.push('UA 里声明了无头浏览器（HeadlessChrome）。');
  if (/(bot|crawler|spider|slurp)/i.test(raw)) notes.push('UA 里有爬虫标识。');
  if (browser.name === '未识别') notes.push('没有匹配到常见浏览器，可能是小众浏览器或 UA 被改写。');
  if (engine.name === 'Gecko' && engine.version) {
    notes.push('Gecko 的版本号是构建日期，不是浏览器版本。');
  }

  return { raw, browser, system, engine, notes };
}

function hintText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (Array.isArray(value)) {
    const parts = value.map((item) => {
      if (item && typeof item === 'object') {
        const row = item as Record<string, unknown>;
        const brand = typeof row.brand === 'string' ? row.brand : '';
        const version = typeof row.version === 'string' ? row.version : '';
        return [brand, version].filter(Boolean).join(' ');
      }
      return hintText(item);
    });
    return parts.filter(Boolean).join('、');
  }
  return '';
}

/** 读取 navigator.userAgentData；只有 Chromium 内核提供 */
export async function readClientHints(): Promise<ClientHints> {
  const data = (navigator as Navigator & { userAgentData?: NavigatorUADataLike }).userAgentData;
  if (!data) {
    return {
      supported: false,
      brands: [],
      mobile: null,
      platform: '',
      high: [],
      error: '当前浏览器不提供 navigator.userAgentData（只有 Chromium 内核支持）'
    };
  }

  const brands = (data.brands ?? []).map((item) => ({
    name: item.brand,
    version: item.version
  }));
  const base: ClientHints = {
    supported: true,
    brands,
    mobile: typeof data.mobile === 'boolean' ? data.mobile : null,
    platform: data.platform ?? '',
    high: [],
    error: ''
  };

  if (typeof data.getHighEntropyValues !== 'function') return base;

  try {
    const values = await data.getHighEntropyValues(HIGH_ENTROPY_HINTS);
    const high: { label: string; value: string }[] = [];
    for (const key of HIGH_ENTROPY_HINTS) {
      const text = hintText(values[key]);
      if (text) high.push({ label: HIGH_ENTROPY_LABELS[key] ?? key, value: text });
    }
    return { ...base, high };
  } catch (cause) {
    return {
      ...base,
      error: cause instanceof Error ? `读取高熵字段失败：${cause.message}` : '读取高熵字段失败'
    };
  }
}
