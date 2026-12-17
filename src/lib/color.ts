/**
 * 颜色计算：各颜色空间互转、对比度、调色板、渐变、量化与色盲模拟。
 * 纯逻辑，不依赖 React；只有解析 CSS 颜色名等写法时会用到浏览器的 Canvas。
 */

export type Rgb = { r: number; g: number; b: number };
export type Hsl = { h: number; s: number; l: number };
export type Hsv = { h: number; s: number; v: number };
export type Hwb = { h: number; w: number; b: number };
export type Lab = { l: number; a: number; b: number };
export type Lch = { l: number; c: number; h: number };
export type Oklab = { l: number; a: number; b: number };
export type Oklch = { l: number; c: number; h: number };

/** 解析结果：sRGB 颜色与不透明度（0–1） */
export type ParsedColor = { rgb: Rgb; alpha: number };

type LinearRgb = { r: number; g: number; b: number };
type Xyz = { x: number; y: number; z: number };

// D65 白点（sRGB 与 CSS Color 4 的默认白点）
const WHITE: Xyz = { x: 0.9504559270516716, y: 1, z: 1.0890577507598784 };

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** 把色相折回 0–360 */
export function wrapHue(hue: number): number {
  const value = (((hue % 360) + 360) % 360);
  return value === 0 ? 0 : value;
}

/** 保留若干位小数，去掉多余的 0 */
function trim(value: number, digits = 2): string {
  return String(Number(value.toFixed(digits)));
}

/* ---------- HEX ---------- */

export function rgbToHex(rgb: Rgb): string {
  const channel = (value: number) =>
    clamp(Math.round(value), 0, 255)
      .toString(16)
      .padStart(2, '0');
  return `#${channel(rgb.r)}${channel(rgb.g)}${channel(rgb.b)}`;
}

export function parseHex(text: string): ParsedColor | null {
  const match = /^#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(text.trim());
  if (!match) return null;
  const hex = match[1];
  const short = hex.length <= 4;
  const pair = (index: number) =>
    parseInt(short ? hex[index] + hex[index] : hex.slice(index * 2, index * 2 + 2), 16);
  const alpha = hex.length === 4 || hex.length === 8 ? pair(3) / 255 : 1;
  return { rgb: { r: pair(0), g: pair(1), b: pair(2) }, alpha };
}

/* ---------- 函数写法的解析 ---------- */

function parseNumber(token: string): number | null {
  if (!/^[+-]?(\d+\.?\d*|\.\d+)$/.test(token)) return null;
  const value = Number(token);
  return Number.isFinite(value) ? value : null;
}

function parsePercent(token: string): number | null {
  return parseNumber(token.endsWith('%') ? token.slice(0, -1) : token);
}

function parseAlpha(token: string): number | null {
  if (token.endsWith('%')) {
    const value = parseNumber(token.slice(0, -1));
    return value === null ? null : clamp(value / 100, 0, 1);
  }
  const value = parseNumber(token);
  return value === null ? null : clamp(value, 0, 1);
}

function parseHue(token: string): number | null {
  const match = /^([+-]?(?:\d+\.?\d*|\.\d+))(deg|grad|rad|turn)?$/i.exec(token);
  if (!match) return null;
  const value = Number(match[1]);
  switch ((match[2] || 'deg').toLowerCase()) {
    case 'grad':
      return wrapHue(value * 0.9);
    case 'rad':
      return wrapHue((value * 180) / Math.PI);
    case 'turn':
      return wrapHue(value * 360);
    default:
      return wrapHue(value);
  }
}

/** 取出 name(...) 里的参数；斜杠按空格处理，逗号和空白都算分隔符 */
function functionArgs(text: string, name: string): string[] | null {
  const match = new RegExp(`^${name}a?\\(([^)]*)\\)$`, 'i').exec(text.trim());
  if (!match) return null;
  return match[1]
    .replace(/\//g, ' ')
    .split(/[\s,]+/)
    .filter((part) => part !== '');
}

function parseRgbChannel(token: string): number | null {
  if (token.endsWith('%')) {
    const value = parseNumber(token.slice(0, -1));
    return value === null ? null : clamp((value / 100) * 255, 0, 255);
  }
  const value = parseNumber(token);
  return value === null ? null : clamp(value, 0, 255);
}

export function parseRgbFunc(text: string): ParsedColor | null {
  const args = functionArgs(text, 'rgb');
  if (!args || args.length < 3 || args.length > 4) return null;
  const r = parseRgbChannel(args[0]);
  const g = parseRgbChannel(args[1]);
  const b = parseRgbChannel(args[2]);
  if (r === null || g === null || b === null) return null;
  const alpha = args.length === 4 ? parseAlpha(args[3]) : 1;
  if (alpha === null) return null;
  return { rgb: { r, g, b }, alpha };
}

export function parseHslFunc(text: string): ParsedColor | null {
  const args = functionArgs(text, 'hsl');
  if (!args || args.length < 3 || args.length > 4) return null;
  const h = parseHue(args[0]);
  const s = parsePercent(args[1]);
  const l = parsePercent(args[2]);
  if (h === null || s === null || l === null) return null;
  const alpha = args.length === 4 ? parseAlpha(args[3]) : 1;
  if (alpha === null) return null;
  return { rgb: hslToRgb({ h, s: clamp(s, 0, 100), l: clamp(l, 0, 100) }), alpha };
}

/** hsv() 不是 CSS 写法，这里只为了界面上能直接改 HSV 数值 */
export function parseHsvFunc(text: string): ParsedColor | null {
  const args = functionArgs(text, 'hsv');
  if (!args || args.length < 3 || args.length > 4) return null;
  const h = parseHue(args[0]);
  const s = parsePercent(args[1]);
  const v = parsePercent(args[2]);
  if (h === null || s === null || v === null) return null;
  const alpha = args.length === 4 ? parseAlpha(args[3]) : 1;
  if (alpha === null) return null;
  return { rgb: hsvToRgb({ h, s: clamp(s, 0, 100), v: clamp(v, 0, 100) }), alpha };
}

export function parseHwbFunc(text: string): ParsedColor | null {
  const args = functionArgs(text, 'hwb');
  if (!args || args.length < 3 || args.length > 4) return null;
  const h = parseHue(args[0]);
  const w = parsePercent(args[1]);
  const b = parsePercent(args[2]);
  if (h === null || w === null || b === null) return null;
  const alpha = args.length === 4 ? parseAlpha(args[3]) : 1;
  if (alpha === null) return null;
  return { rgb: hwbToRgb({ h, w: clamp(w, 0, 100), b: clamp(b, 0, 100) }), alpha };
}

export function parseLabFunc(text: string): ParsedColor | null {
  const args = functionArgs(text, 'lab');
  if (!args || args.length < 3 || args.length > 4) return null;
  const l = parsePercent(args[0]);
  // lab() 的 a、b 轴 100% 对应 125
  const axis = (token: string): number | null => {
    if (token.endsWith('%')) {
      const value = parseNumber(token.slice(0, -1));
      return value === null ? null : (value / 100) * 125;
    }
    return parseNumber(token);
  };
  const a = axis(args[1]);
  const b = axis(args[2]);
  if (l === null || a === null || b === null) return null;
  const alpha = args.length === 4 ? parseAlpha(args[3]) : 1;
  if (alpha === null) return null;
  return { rgb: labToRgb({ l: clamp(l, 0, 100), a, b }), alpha };
}

export function parseLchFunc(text: string): ParsedColor | null {
  const args = functionArgs(text, 'lch');
  if (!args || args.length < 3 || args.length > 4) return null;
  const l = parsePercent(args[0]);
  // lch() 的色度 100% 对应 150
  const chroma = (token: string): number | null => {
    if (token.endsWith('%')) {
      const value = parseNumber(token.slice(0, -1));
      return value === null ? null : (value / 100) * 150;
    }
    return parseNumber(token);
  };
  const c = chroma(args[1]);
  const h = parseHue(args[2]);
  if (l === null || c === null || h === null) return null;
  const alpha = args.length === 4 ? parseAlpha(args[3]) : 1;
  if (alpha === null) return null;
  return { rgb: lchToRgb({ l: clamp(l, 0, 100), c: Math.max(0, c), h }), alpha };
}

export function parseOklchFunc(text: string): ParsedColor | null {
  const args = functionArgs(text, 'oklch');
  if (!args || args.length < 3 || args.length > 4) return null;
  // oklch() 的亮度 100% 对应 1，色度 100% 对应 0.4
  const lightness = (token: string): number | null => {
    if (token.endsWith('%')) {
      const value = parseNumber(token.slice(0, -1));
      return value === null ? null : clamp(value / 100, 0, 1);
    }
    const value = parseNumber(token);
    return value === null ? null : clamp(value, 0, 1);
  };
  const chroma = (token: string): number | null => {
    if (token.endsWith('%')) {
      const value = parseNumber(token.slice(0, -1));
      return value === null ? null : (value / 100) * 0.4;
    }
    return parseNumber(token);
  };
  const l = lightness(args[0]);
  const c = chroma(args[1]);
  const h = parseHue(args[2]);
  if (l === null || c === null || h === null) return null;
  const alpha = args.length === 4 ? parseAlpha(args[3]) : 1;
  if (alpha === null) return null;
  return { rgb: oklchToRgb({ l, c: Math.max(0, c), h }), alpha };
}

/** 把一段文字拆成多个颜色：每行一个，带括号的写法原样保留，其余按逗号或空白拆开 */
export function splitColorList(text: string): string[] {
  const tokens: string[] = [];
  for (const line of text.split(/[\n;；]+/)) {
    const trimmed = line.trim();
    if (trimmed === '') continue;
    if (trimmed.includes('(')) {
      tokens.push(trimmed);
      continue;
    }
    for (const part of trimmed.split(/[,，\s]+/)) {
      if (part !== '') tokens.push(part);
    }
  }
  return tokens;
}

/* ---------- 任意 CSS 颜色 ---------- */

// 合法但不代表具体颜色的关键字，解析时直接拒绝
const NOT_A_COLOR = new Set([
  'currentcolor',
  'inherit',
  'initial',
  'unset',
  'revert',
  'revert-layer'
]);

let probeContext: CanvasRenderingContext2D | null = null;

/** 用浏览器把颜色名、color-mix() 等写法换算成 sRGB */
function resolveCssColor(text: string): ParsedColor | null {
  if (typeof document === 'undefined') return null;
  try {
    if (typeof CSS !== 'undefined' && typeof CSS.supports === 'function') {
      if (!CSS.supports('color', text)) return null;
    }
    if (!probeContext) {
      const canvas = document.createElement('canvas');
      canvas.width = 1;
      canvas.height = 1;
      probeContext = canvas.getContext('2d', { willReadFrequently: true });
    }
    if (!probeContext) return null;
    probeContext.clearRect(0, 0, 1, 1);
    probeContext.fillStyle = '#000000';
    probeContext.fillStyle = text;
    probeContext.fillRect(0, 0, 1, 1);
    const pixel = probeContext.getImageData(0, 0, 1, 1).data;
    return { rgb: { r: pixel[0], g: pixel[1], b: pixel[2] }, alpha: pixel[3] / 255 };
  } catch {
    return null;
  }
}

/**
 * 解析任意颜色写法：HEX、rgb()、hsl()、hwb()、lab()、lch()、oklch() 以及 CSS 颜色名等。
 * 解析不了时返回 null，不抛异常。
 */
export function parseColor(input: string): ParsedColor | null {
  const text = input.trim();
  if (text === '' || text.length > 120) return null;
  if (NOT_A_COLOR.has(text.toLowerCase())) return null;
  const structured =
    parseHex(text) ??
    parseRgbFunc(text) ??
    parseHslFunc(text) ??
    parseHwbFunc(text) ??
    parseLabFunc(text) ??
    parseLchFunc(text) ??
    parseOklchFunc(text);
  if (structured) return structured;
  return resolveCssColor(text);
}

/* ---------- sRGB 与线性光 ---------- */

function toLinear(channel: number): number {
  const value = clamp(channel, 0, 255) / 255;
  return value <= 0.04045 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4);
}

function fromLinear(value: number): number {
  // 负值按线性段处理，避免对负数开方得到 NaN
  const channel = value <= 0.0031308 ? 12.92 * value : 1.055 * Math.pow(value, 1 / 2.4) - 0.055;
  return clamp(channel * 255, 0, 255);
}

function toLinearRgb(rgb: Rgb): LinearRgb {
  return { r: toLinear(rgb.r), g: toLinear(rgb.g), b: toLinear(rgb.b) };
}

function fromLinearRgb(linear: LinearRgb): Rgb {
  return { r: fromLinear(linear.r), g: fromLinear(linear.g), b: fromLinear(linear.b) };
}

/* ---------- HSL / HSV / HWB ---------- */

function hueFromChannels(r: number, g: number, b: number, max: number, delta: number): number {
  if (delta === 0) return 0;
  if (max === r) return wrapHue((((g - b) / delta) % 6) * 60);
  if (max === g) return wrapHue(((b - r) / delta + 2) * 60);
  return wrapHue(((r - g) / delta + 4) * 60);
}

export function rgbToHsl(rgb: Rgb): Hsl {
  const r = clamp(rgb.r, 0, 255) / 255;
  const g = clamp(rgb.g, 0, 255) / 255;
  const b = clamp(rgb.b, 0, 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  const lightness = (max + min) / 2;
  const saturation = delta === 0 ? 0 : delta / (1 - Math.abs(2 * lightness - 1));
  return { h: hueFromChannels(r, g, b, max, delta), s: saturation * 100, l: lightness * 100 };
}

export function hslToRgb(hsl: Hsl): Rgb {
  const h = wrapHue(hsl.h) / 360;
  const s = clamp(hsl.s, 0, 100) / 100;
  const l = clamp(hsl.l, 0, 100) / 100;
  if (s === 0) {
    const gray = l * 255;
    return { r: gray, g: gray, b: gray };
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const channel = (offset: number): number => {
    let value = h + offset;
    while (value < 0) value += 1;
    while (value > 1) value -= 1;
    if (value < 1 / 6) return p + (q - p) * 6 * value;
    if (value < 1 / 2) return q;
    if (value < 2 / 3) return p + (q - p) * (2 / 3 - value) * 6;
    return p;
  };
  return { r: channel(1 / 3) * 255, g: channel(0) * 255, b: channel(-1 / 3) * 255 };
}

export function rgbToHsv(rgb: Rgb): Hsv {
  const r = clamp(rgb.r, 0, 255) / 255;
  const g = clamp(rgb.g, 0, 255) / 255;
  const b = clamp(rgb.b, 0, 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  const saturation = max === 0 ? 0 : delta / max;
  return { h: hueFromChannels(r, g, b, max, delta), s: saturation * 100, v: max * 100 };
}

export function hsvToRgb(hsv: Hsv): Rgb {
  const h = wrapHue(hsv.h) / 60;
  const s = clamp(hsv.s, 0, 100) / 100;
  const v = clamp(hsv.v, 0, 100) / 100;
  const c = v * s;
  const x = c * (1 - Math.abs((h % 2) - 1));
  const m = v - c;
  let r = 0;
  let g = 0;
  let b = 0;
  if (h < 1) {
    r = c;
    g = x;
  } else if (h < 2) {
    r = x;
    g = c;
  } else if (h < 3) {
    g = c;
    b = x;
  } else if (h < 4) {
    g = x;
    b = c;
  } else if (h < 5) {
    r = x;
    b = c;
  } else {
    r = c;
    b = x;
  }
  return { r: (r + m) * 255, g: (g + m) * 255, b: (b + m) * 255 };
}

export function hsvToHwb(hsv: Hsv): Hwb {
  const v = clamp(hsv.v, 0, 100) / 100;
  const s = clamp(hsv.s, 0, 100) / 100;
  return { h: wrapHue(hsv.h), w: v * (1 - s) * 100, b: (1 - v) * 100 };
}

export function hwbToHsv(hwb: Hwb): Hsv {
  const w = clamp(hwb.w, 0, 100) / 100;
  const b = clamp(hwb.b, 0, 100) / 100;
  if (w + b >= 1) {
    const gray = (w / (w + b)) * 100;
    return { h: wrapHue(hwb.h), s: 0, v: gray };
  }
  const v = 1 - b;
  const s = v === 0 ? 0 : 1 - w / v;
  return { h: wrapHue(hwb.h), s: s * 100, v: v * 100 };
}

export function rgbToHwb(rgb: Rgb): Hwb {
  return hsvToHwb(rgbToHsv(rgb));
}

export function hwbToRgb(hwb: Hwb): Rgb {
  return hsvToRgb(hwbToHsv(hwb));
}

/* ---------- XYZ / LAB / LCH（白点 D65） ---------- */

function linearToXyz(linear: LinearRgb): Xyz {
  return {
    x: 0.4123907992659595 * linear.r + 0.357584339383878 * linear.g + 0.1804807884018343 * linear.b,
    y: 0.21263900587151036 * linear.r + 0.7151686787677559 * linear.g + 0.07219231536073371 * linear.b,
    z: 0.01933081871559185 * linear.r + 0.11919477979462599 * linear.g + 0.9505321522496606 * linear.b
  };
}

function xyzToLinear(xyz: Xyz): LinearRgb {
  return {
    r: 3.2409699419045213 * xyz.x - 1.5373831775700935 * xyz.y - 0.4986107602930033 * xyz.z,
    g: -0.9692436362808798 * xyz.x + 1.8759675015077206 * xyz.y + 0.04155505740717561 * xyz.z,
    b: 0.05563007969699361 * xyz.x - 0.20397695888897657 * xyz.y + 1.0569715142428786 * xyz.z
  };
}

const LAB_EPSILON = 216 / 24389;
const LAB_KAPPA = 24389 / 27;

function xyzToLab(xyz: Xyz): Lab {
  const f = (value: number) =>
    value > LAB_EPSILON ? Math.cbrt(value) : (LAB_KAPPA * value + 16) / 116;
  const fx = f(xyz.x / WHITE.x);
  const fy = f(xyz.y / WHITE.y);
  const fz = f(xyz.z / WHITE.z);
  return { l: 116 * fy - 16, a: 500 * (fx - fy), b: 200 * (fy - fz) };
}

function labToXyz(lab: Lab): Xyz {
  const fy = (lab.l + 16) / 116;
  const fx = fy + lab.a / 500;
  const fz = fy - lab.b / 200;
  const inverse = (value: number) => {
    const cube = value * value * value;
    return cube > LAB_EPSILON ? cube : (116 * value - 16) / LAB_KAPPA;
  };
  return { x: inverse(fx) * WHITE.x, y: inverse(fy) * WHITE.y, z: inverse(fz) * WHITE.z };
}

export function rgbToLab(rgb: Rgb): Lab {
  return xyzToLab(linearToXyz(toLinearRgb(rgb)));
}

export function labToRgb(lab: Lab): Rgb {
  return fromLinearRgb(xyzToLinear(labToXyz(lab)));
}

export function labToLch(lab: Lab): Lch {
  const c = Math.hypot(lab.a, lab.b);
  return { l: lab.l, c, h: c < 1e-6 ? 0 : wrapHue((Math.atan2(lab.b, lab.a) * 180) / Math.PI) };
}

export function lchToLab(lch: Lch): Lab {
  const radian = (lch.h * Math.PI) / 180;
  return { l: lch.l, a: lch.c * Math.cos(radian), b: lch.c * Math.sin(radian) };
}

export function rgbToLch(rgb: Rgb): Lch {
  return labToLch(rgbToLab(rgb));
}

export function lchToRgb(lch: Lch): Rgb {
  return labToRgb(lchToLab(lch));
}

/* ---------- OKLab / OKLCH ---------- */

function linearToOklab(linear: LinearRgb): Oklab {
  const l = Math.cbrt(0.4122214708 * linear.r + 0.5363325363 * linear.g + 0.0514459929 * linear.b);
  const m = Math.cbrt(0.2119034982 * linear.r + 0.6806995451 * linear.g + 0.1073969566 * linear.b);
  const s = Math.cbrt(0.0883024619 * linear.r + 0.2817188376 * linear.g + 0.6299787005 * linear.b);
  return {
    l: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    a: 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    b: 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  };
}

function oklabToLinear(lab: Oklab): LinearRgb {
  const l = Math.pow(lab.l + 0.3963377774 * lab.a + 0.2158037573 * lab.b, 3);
  const m = Math.pow(lab.l - 0.1055613458 * lab.a - 0.0638541728 * lab.b, 3);
  const s = Math.pow(lab.l - 0.0894841775 * lab.a - 1.291485548 * lab.b, 3);
  return {
    r: 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    g: -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    b: -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s
  };
}

export function rgbToOklab(rgb: Rgb): Oklab {
  return linearToOklab(toLinearRgb(rgb));
}

export function oklabToRgb(lab: Oklab): Rgb {
  return fromLinearRgb(oklabToLinear(lab));
}

export function oklabToOklch(lab: Oklab): Oklch {
  const c = Math.hypot(lab.a, lab.b);
  return { l: lab.l, c, h: c < 1e-6 ? 0 : wrapHue((Math.atan2(lab.b, lab.a) * 180) / Math.PI) };
}

export function oklchToOklab(lch: Oklch): Oklab {
  const radian = (lch.h * Math.PI) / 180;
  return { l: lch.l, a: lch.c * Math.cos(radian), b: lch.c * Math.sin(radian) };
}

export function rgbToOklch(rgb: Rgb): Oklch {
  return oklabToOklch(rgbToOklab(rgb));
}

export function oklchToRgb(lch: Oklch): Rgb {
  return oklabToRgb(oklchToOklab(lch));
}

function linearInGamut(linear: LinearRgb): boolean {
  const tolerance = 1e-4;
  return (
    linear.r >= -tolerance &&
    linear.r <= 1 + tolerance &&
    linear.g >= -tolerance &&
    linear.g <= 1 + tolerance &&
    linear.b >= -tolerance &&
    linear.b <= 1 + tolerance
  );
}

/** 把超出色域的 OKLCH 颜色拉回 sRGB：保持亮度和色相，逐步降低色度 */
export function fitOklch(lch: Oklch): Oklch {
  const l = clamp(lch.l, 0, 1);
  const fits = (c: number) => linearInGamut(oklabToLinear(oklchToOklab({ l, c, h: lch.h })));
  if (fits(Math.max(0, lch.c))) return { l, c: Math.max(0, lch.c), h: lch.h };
  let low = 0;
  let high = Math.max(0, lch.c);
  for (let step = 0; step < 24; step++) {
    const middle = (low + high) / 2;
    if (fits(middle)) low = middle;
    else high = middle;
  }
  return { l, c: low, h: lch.h };
}

/* ---------- 各格式的写法 ---------- */

export function formatRgb(rgb: Rgb, alpha = 1): string {
  const r = Math.round(clamp(rgb.r, 0, 255));
  const g = Math.round(clamp(rgb.g, 0, 255));
  const b = Math.round(clamp(rgb.b, 0, 255));
  return alpha < 1 ? `rgba(${r}, ${g}, ${b}, ${trim(alpha, 3)})` : `rgb(${r}, ${g}, ${b})`;
}

export function formatHsl(hsl: Hsl, alpha = 1): string {
  const h = trim(wrapHue(hsl.h), 1);
  const s = trim(clamp(hsl.s, 0, 100), 1);
  const l = trim(clamp(hsl.l, 0, 100), 1);
  return alpha < 1 ? `hsla(${h}, ${s}%, ${l}%, ${trim(alpha, 3)})` : `hsl(${h}, ${s}%, ${l}%)`;
}

export function formatHsv(hsv: Hsv): string {
  const h = trim(wrapHue(hsv.h), 1);
  const s = trim(clamp(hsv.s, 0, 100), 1);
  const v = trim(clamp(hsv.v, 0, 100), 1);
  return `hsv(${h}, ${s}%, ${v}%)`;
}

export function formatHwb(hwb: Hwb, alpha = 1): string {
  const base = `hwb(${trim(wrapHue(hwb.h), 1)} ${trim(clamp(hwb.w, 0, 100), 1)}% ${trim(
    clamp(hwb.b, 0, 100),
    1
  )}%`;
  return alpha < 1 ? `${base} / ${trim(alpha, 3)})` : `${base})`;
}

export function formatLab(lab: Lab): string {
  return `lab(${trim(clamp(lab.l, 0, 100), 2)}% ${trim(lab.a, 2)} ${trim(lab.b, 2)})`;
}

export function formatLch(lch: Lch): string {
  return `lch(${trim(clamp(lch.l, 0, 100), 2)}% ${trim(Math.max(0, lch.c), 2)} ${trim(wrapHue(lch.h), 1)})`;
}

export function formatOklch(lch: Oklch): string {
  return `oklch(${trim(clamp(lch.l, 0, 1) * 100, 2)}% ${trim(Math.max(0, lch.c), 4)} ${trim(
    wrapHue(lch.h),
    1
  )})`;
}

export function formatCssVariables(rgb: Rgb, name = 'color'): string {
  const r = Math.round(clamp(rgb.r, 0, 255));
  const g = Math.round(clamp(rgb.g, 0, 255));
  const b = Math.round(clamp(rgb.b, 0, 255));
  return `--${name}: ${rgbToHex(rgb)};\n--${name}-rgb: ${r}, ${g}, ${b};`;
}

/**
 * 各颜色空间来回换算一遍，返回与原色相差最大的通道（RGB 0–255）。
 * 用来确认互转的精度。
 */
export function roundTripError(rgb: Rgb): number {
  const trips = [
    hslToRgb(rgbToHsl(rgb)),
    hsvToRgb(rgbToHsv(rgb)),
    hwbToRgb(rgbToHwb(rgb)),
    labToRgb(rgbToLab(rgb)),
    lchToRgb(rgbToLch(rgb)),
    oklchToRgb(rgbToOklch(rgb))
  ];
  let worst = 0;
  for (const item of trips) {
    worst = Math.max(
      worst,
      Math.abs(item.r - rgb.r),
      Math.abs(item.g - rgb.g),
      Math.abs(item.b - rgb.b)
    );
  }
  return worst;
}

/* ---------- 对比度 ---------- */

export function relativeLuminance(rgb: Rgb): number {
  const linear = toLinearRgb(rgb);
  return 0.2126 * linear.r + 0.7152 * linear.g + 0.0722 * linear.b;
}

/** 叠在某个底色上时用黑字还是白字 */
export function readableTextColor(rgb: Rgb): string {
  return relativeLuminance(rgb) > 0.179 ? '#000000' : '#ffffff';
}

/** WCAG 2.1 对比度，范围 1–21 */
export function contrastRatio(a: Rgb, b: Rgb): number {
  const first = relativeLuminance(a);
  const second = relativeLuminance(b);
  const light = Math.max(first, second);
  const dark = Math.min(first, second);
  return (light + 0.05) / (dark + 0.05);
}

function apcaLuminance(rgb: Rgb): number {
  const y =
    0.2126729 * Math.pow(clamp(rgb.r, 0, 255) / 255, 2.4) +
    0.7151522 * Math.pow(clamp(rgb.g, 0, 255) / 255, 2.4) +
    0.072175 * Math.pow(clamp(rgb.b, 0, 255) / 255, 2.4);
  // 极暗的颜色做软钳制，避免深色之间的差值被放大
  return y > 0.022 ? y : y + Math.pow(0.022 - y, 1.414);
}

/**
 * APCA（APCA-W3 0.0.98G-4g）对比度，返回 Lc 值。
 * 正值表示深色字配浅色底，负值表示浅色字配深色底；仅供参考。
 */
export function apcaContrast(text: Rgb, background: Rgb): number {
  const yText = apcaLuminance(text);
  const yBackground = apcaLuminance(background);
  if (Math.abs(yBackground - yText) < 0.0005) return 0;
  if (yBackground > yText) {
    const sapc = (Math.pow(yBackground, 0.56) - Math.pow(yText, 0.57)) * 1.14;
    return sapc < 0.1 ? 0 : (sapc - 0.027) * 100;
  }
  const sapc = (Math.pow(yBackground, 0.65) - Math.pow(yText, 0.62)) * 1.14;
  return sapc > -0.1 ? 0 : (sapc + 0.027) * 100;
}

export type ContrastResult = {
  ratio: number;
  /** AA 正文：至少 4.5:1 */
  aaNormal: boolean;
  /** AA 大字：至少 3:1 */
  aaLarge: boolean;
  /** AAA 正文：至少 7:1 */
  aaaNormal: boolean;
  /** AAA 大字：至少 4.5:1 */
  aaaLarge: boolean;
  /** APCA 的 Lc 值 */
  apca: number;
};

export function evaluateContrast(foreground: Rgb, background: Rgb): ContrastResult {
  const ratio = contrastRatio(foreground, background);
  return {
    ratio,
    aaNormal: ratio >= 4.5,
    aaLarge: ratio >= 3,
    aaaNormal: ratio >= 7,
    aaaLarge: ratio >= 4.5,
    apca: apcaContrast(foreground, background)
  };
}

/* ---------- 调色板 ---------- */

export type HarmonyKind =
  | 'complementary'
  | 'adjacent'
  | 'triadic'
  | 'tetradic'
  | 'monochromatic'
  | 'analogous';

/** 按色相关系生成配色方案 */
export function harmonyColors(base: Rgb, kind: HarmonyKind): Rgb[] {
  const hsl = rgbToHsl(base);
  const at = (offset: number, lightness = hsl.l) =>
    hslToRgb({ h: hsl.h + offset, s: hsl.s, l: lightness });
  switch (kind) {
    case 'complementary':
      return [base, at(180)];
    case 'adjacent':
      return [at(-30), base, at(30)];
    case 'triadic':
      return [base, at(120), at(240)];
    case 'tetradic':
      return [base, at(90), at(180), at(270)];
    case 'monochromatic':
      return [92, 74, 56, 38, 20].map((lightness) => at(0, lightness));
    case 'analogous':
      return [at(-60), at(-30), base, at(30), at(60)];
  }
}

/** 明度梯度：保持色相和饱和度，亮度从高到低均匀铺开 */
export function lightnessRamp(base: Rgb, steps = 5): Rgb[] {
  const hsl = rgbToHsl(base);
  const colors: Rgb[] = [];
  for (let index = 0; index < steps; index++) {
    const lightness = 92 - (80 * index) / Math.max(1, steps - 1);
    colors.push(hslToRgb({ h: hsl.h, s: hsl.s, l: lightness }));
  }
  return colors;
}

/** 饱和度梯度：保持色相和亮度，饱和度从 0 到 100 均匀铺开 */
export function saturationRamp(base: Rgb, steps = 5): Rgb[] {
  const hsl = rgbToHsl(base);
  const colors: Rgb[] = [];
  for (let index = 0; index < steps; index++) {
    const saturation = (100 * index) / Math.max(1, steps - 1);
    colors.push(hslToRgb({ h: hsl.h, s: saturation, l: hsl.l }));
  }
  return colors;
}

/** Tailwind 风格色阶：每档的目标亮度（OKLCH） */
export const TAILWIND_SCALE: Array<{ step: number; lightness: number }> = [
  { step: 50, lightness: 0.971 },
  { step: 100, lightness: 0.936 },
  { step: 200, lightness: 0.885 },
  { step: 300, lightness: 0.808 },
  { step: 400, lightness: 0.704 },
  { step: 500, lightness: 0.637 },
  { step: 600, lightness: 0.577 },
  { step: 700, lightness: 0.505 },
  { step: 800, lightness: 0.444 },
  { step: 900, lightness: 0.396 },
  { step: 950, lightness: 0.262 }
];

/** 生成 50–950 的色阶：保留基色的色相，亮度按档位取值并收进 sRGB 色域 */
export function tailwindScale(base: Rgb): Array<{ step: number; rgb: Rgb }> {
  const lch = rgbToOklch(base);
  return TAILWIND_SCALE.map(({ step, lightness }) => {
    // 靠近两端时降低彩度，避免颜色发脏
    const taper = clamp(1 - Math.abs(lightness - 0.6) * 0.7, 0.4, 1);
    const fitted = fitOklch({ l: lightness, c: lch.c * taper, h: lch.h });
    return { step, rgb: oklchToRgb(fitted) };
  });
}

function variableName(name: string): string {
  const cleaned = name.trim().replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');
  return cleaned === '' ? 'color' : cleaned;
}

/** 生成 :root { --name: #hex; } 形式的 CSS 变量 */
export function cssVariableBlock(entries: Array<{ name: string; rgb: Rgb }>): string {
  const lines = entries.map(
    (entry) => `  --${variableName(entry.name)}: ${rgbToHex(entry.rgb)};`
  );
  return `:root {\n${lines.join('\n')}\n}`;
}

/** 生成 Tailwind 配置里的 colors 片段 */
export function tailwindConfig(
  name: string,
  scale: Array<{ step: number; rgb: Rgb }>
): string {
  const lines = scale.map((item) => `        ${item.step}: '${rgbToHex(item.rgb)}',`);
  return `colors: {\n  ${variableName(name)}: {\n${lines.join('\n')}\n  }\n}`;
}

/* ---------- 渐变 ---------- */

export type GradientStopInput = { rgb: Rgb; position: number };

/** 生成渐变的 CSS 值；色标少于两个时返回 null */
export function gradientCss(
  type: 'linear' | 'radial',
  angle: number,
  shape: 'circle' | 'ellipse',
  stops: GradientStopInput[]
): string | null {
  if (stops.length < 2) return null;
  const parts = stops.map(
    (stop) => `${rgbToHex(stop.rgb)} ${trim(clamp(stop.position, 0, 100), 1)}%`
  );
  if (type === 'linear') {
    const degrees = Number.isFinite(angle) ? clamp(angle, 0, 360) : 180;
    return `linear-gradient(${trim(degrees, 1)}deg, ${parts.join(', ')})`;
  }
  return `radial-gradient(${shape} at center, ${parts.join(', ')})`;
}

/* ---------- 图片取色 ---------- */

export type DominantColor = { rgb: Rgb; count: number; ratio: number };

// 参与量化的像素上限：再多也只是拖慢计算
const MAX_SAMPLES = 48000;
// 透明度低于这个值的像素不参与统计
const MIN_ALPHA = 128;
// 量化后相距小于这个值的颜色合并成一项
const MERGE_DISTANCE = 12;

type Box = { from: number; to: number };

function widestChannel(
  samples: number[],
  indices: number[],
  box: Box
): { channel: number; range: number } {
  const min = [255, 255, 255];
  const max = [0, 0, 0];
  for (let position = box.from; position < box.to; position++) {
    const base = indices[position] * 3;
    for (let channel = 0; channel < 3; channel++) {
      const value = samples[base + channel];
      if (value < min[channel]) min[channel] = value;
      if (value > max[channel]) max[channel] = value;
    }
  }
  let channel = 0;
  let range = max[0] - min[0];
  for (let candidate = 1; candidate < 3; candidate++) {
    const current = max[candidate] - min[candidate];
    if (current > range) {
      range = current;
      channel = candidate;
    }
  }
  return { channel, range };
}

function averageColor(samples: number[], indices: number[], box: Box): Rgb {
  let r = 0;
  let g = 0;
  let b = 0;
  const total = box.to - box.from;
  for (let position = box.from; position < box.to; position++) {
    const base = indices[position] * 3;
    r += samples[base];
    g += samples[base + 1];
    b += samples[base + 2];
  }
  return { r: r / total, g: g / total, b: b / total };
}

function nearestCenter(samples: number[], offset: number, centers: Rgb[]): number {
  const r = samples[offset];
  const g = samples[offset + 1];
  const b = samples[offset + 2];
  let best = 0;
  let bestDistance = Infinity;
  for (let index = 0; index < centers.length; index++) {
    const center = centers[index];
    const dr = r - center.r;
    const dg = g - center.g;
    const db = b - center.b;
    const distance = dr * dr + dg * dg + db * db;
    if (distance < bestDistance) {
      bestDistance = distance;
      best = index;
    }
  }
  return best;
}

/** k-means：用中位切分的结果做初始中心，再迭代几轮 */
function refineCenters(
  samples: number[],
  sampleCount: number,
  centers: Rgb[],
  rounds: number
): Rgb[] {
  let current = centers;
  for (let round = 0; round < rounds; round++) {
    const sums = new Array<number>(current.length * 3).fill(0);
    const totals = new Array<number>(current.length).fill(0);
    for (let index = 0; index < sampleCount; index++) {
      const offset = index * 3;
      const target = nearestCenter(samples, offset, current) * 3;
      sums[target] += samples[offset];
      sums[target + 1] += samples[offset + 1];
      sums[target + 2] += samples[offset + 2];
      totals[target / 3] += 1;
    }
    current = current.map((center, index) => {
      const total = totals[index];
      if (total === 0) return center;
      return {
        r: sums[index * 3] / total,
        g: sums[index * 3 + 1] / total,
        b: sums[index * 3 + 2] / total
      };
    });
  }
  return current;
}

function summarize(samples: number[], sampleCount: number, centers: Rgb[]): DominantColor[] {
  const counts = new Array<number>(centers.length).fill(0);
  for (let index = 0; index < sampleCount; index++) {
    counts[nearestCenter(samples, index * 3, centers)] += 1;
  }
  const items = centers
    .map((rgb, index) => ({ rgb, count: counts[index] }))
    .filter((item) => item.count > 0)
    .sort((a, b) => b.count - a.count);
  // 太接近的颜色合并，保留占比大的那个
  const merged: Array<{ rgb: Rgb; count: number }> = [];
  for (const item of items) {
    const near = merged.find(
      (other) =>
        Math.hypot(other.rgb.r - item.rgb.r, other.rgb.g - item.rgb.g, other.rgb.b - item.rgb.b) <
        MERGE_DISTANCE
    );
    if (near) near.count += item.count;
    else merged.push({ rgb: item.rgb, count: item.count });
  }
  const total = merged.reduce((sum, item) => sum + item.count, 0) || 1;
  return merged.map((item) => ({
    rgb: {
      r: Math.round(clamp(item.rgb.r, 0, 255)),
      g: Math.round(clamp(item.rgb.g, 0, 255)),
      b: Math.round(clamp(item.rgb.b, 0, 255))
    },
    count: item.count,
    ratio: item.count / total
  }));
}

/**
 * 提取图片主色：先中位切分，再做几轮 k-means。
 * data 是 RGBA 像素（按行排列），返回按占比从高到低的颜色。
 */
export function quantize(data: Uint8ClampedArray, colorCount: number): DominantColor[] {
  const total = Math.floor(data.length / 4);
  if (total === 0) return [];
  const step = Math.max(1, Math.floor(total / MAX_SAMPLES));
  const samples: number[] = [];
  for (let pixel = 0; pixel < total; pixel += step) {
    const offset = pixel * 4;
    if (data[offset + 3] < MIN_ALPHA) continue;
    samples.push(data[offset], data[offset + 1], data[offset + 2]);
  }
  const sampleCount = samples.length / 3;
  if (sampleCount === 0) return [];
  const target = clamp(Math.round(colorCount) || 1, 1, 32);

  const indices: number[] = [];
  for (let index = 0; index < sampleCount; index++) indices.push(index);
  const boxes: Box[] = [{ from: 0, to: sampleCount }];
  while (boxes.length < target) {
    let bestIndex = -1;
    let bestRange = 0;
    let bestChannel = 0;
    for (let index = 0; index < boxes.length; index++) {
      const box = boxes[index];
      if (box.to - box.from < 2) continue;
      const { channel, range } = widestChannel(samples, indices, box);
      if (range > bestRange) {
        bestRange = range;
        bestIndex = index;
        bestChannel = channel;
      }
    }
    if (bestIndex < 0 || bestRange <= 0) break;
    const box = boxes[bestIndex];
    const slice = indices.slice(box.from, box.to);
    slice.sort((a, b) => samples[a * 3 + bestChannel] - samples[b * 3 + bestChannel]);
    for (let position = 0; position < slice.length; position++) {
      indices[box.from + position] = slice[position];
    }
    const middle = box.from + Math.floor(slice.length / 2);
    boxes.splice(bestIndex, 1, { from: box.from, to: middle }, { from: middle, to: box.to });
  }

  const centers = refineCenters(
    samples,
    sampleCount,
    boxes.map((box) => averageColor(samples, indices, box)),
    6
  );
  return summarize(samples, sampleCount, centers);
}

/** 取某个坐标的像素颜色；越界或完全透明时返回 null */
export function pixelAt(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  x: number,
  y: number
): Rgb | null {
  if (!Number.isInteger(x) || !Number.isInteger(y)) return null;
  if (x < 0 || y < 0 || x >= width || y >= height) return null;
  const offset = (y * width + x) * 4;
  if (offset + 3 >= data.length || data[offset + 3] === 0) return null;
  return { r: data[offset], g: data[offset + 1], b: data[offset + 2] };
}

/* ---------- 色盲模拟 ---------- */

export type VisionKind = 'protanopia' | 'deuteranopia' | 'tritanopia';

// Machado 等人 2009 年给出的转换矩阵（完全色盲），在线性光下计算
const VISION_MATRICES: Record<VisionKind, number[][]> = {
  protanopia: [
    [0.152286, 1.052583, -0.204868],
    [0.114503, 0.786281, 0.099216],
    [-0.003882, -0.048116, 1.051998]
  ],
  deuteranopia: [
    [0.367322, 0.860646, -0.227968],
    [0.280085, 0.672501, 0.047413],
    [-0.01182, 0.04294, 0.968881]
  ],
  tritanopia: [
    [1.255528, -0.076749, -0.178779],
    [-0.078411, 0.930809, 0.147602],
    [0.004733, 0.691367, 0.3039]
  ]
};

/** 模拟某种色盲下看到的颜色；只是近似预览 */
export function simulateVision(rgb: Rgb, kind: VisionKind): Rgb {
  const linear = toLinearRgb(rgb);
  const matrix = VISION_MATRICES[kind];
  return fromLinearRgb({
    r: matrix[0][0] * linear.r + matrix[0][1] * linear.g + matrix[0][2] * linear.b,
    g: matrix[1][0] * linear.r + matrix[1][1] * linear.g + matrix[1][2] * linear.b,
    b: matrix[2][0] * linear.r + matrix[2][1] * linear.g + matrix[2][2] * linear.b
  });
}
