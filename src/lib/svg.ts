import { loadImage } from './pixel';

export class SvgParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SvgParseError';
  }
}

export type SvgColor = {
  /** 归一化后的颜色，如 #ff0000、rgba(0, 0, 0, 0.5) */
  value: string;
  /** 在文件里出现的次数 */
  count: number;
};

export type SvgSize = {
  /** 画布宽高，先取 viewBox，再取 width / height 属性；无法确定时为 0 */
  width: number;
  height: number;
};

export type SvgOptions = {
  /** 归一化后的原颜色 → 新颜色 */
  colors?: Record<string, string>;
  /** 输出尺寸；不给时保持原样 */
  size?: SvgSize | null;
};

/** 导出 PNG 时单边最多多少像素 */
export const MAX_PNG_SIDE = 8192;

const SVG_NS = 'http://www.w3.org/2000/svg';
const PARSER_ERROR = 'parsererror';
// 直接写颜色值的属性
const COLOR_ATTRS = [
  'fill',
  'stroke',
  'stop-color',
  'flood-color',
  'lighting-color',
  'solid-color',
  'color'
];
const COLOR_PROPS = new Set(COLOR_ATTRS);
// 合法但不是具体颜色的取值
const KEYWORDS = new Set([
  'none',
  'inherit',
  'initial',
  'unset',
  'revert',
  'currentcolor',
  'context-fill',
  'context-stroke'
]);
// 样式里的一条声明：属性名、冒号、取值
const DECLARATION = /([-\w]+)(\s*:\s*)([^;{}]*)/g;

let probe: CanvasRenderingContext2D | null = null;

/**
 * 把各种颜色写法归一成 #rrggbb 或 rgba(r, g, b, a)，
 * 方便同一种颜色合并统计和替换；不是颜色时返回 null。
 */
export function normalizeColor(value: string): string | null {
  const text = value.trim();
  if (!text || text.length > 80) return null;
  const lower = text.toLowerCase();
  if (KEYWORDS.has(lower) || lower.startsWith('url(')) return null;
  if (!probe) {
    probe = document.createElement('canvas').getContext('2d');
    if (!probe) return null;
  }
  // 画布遇到不认识的写法会保持上次的值，所以用两个不同的底色各试一次
  probe.fillStyle = '#010203';
  probe.fillStyle = text;
  const first = probe.fillStyle;
  probe.fillStyle = '#040506';
  probe.fillStyle = text;
  const second = probe.fillStyle;
  if (first === '#010203' && second === '#040506') return null;
  return first === '#010203' ? second : first;
}

/** 归一化后的颜色换成取色器用的 #rrggbb；不是这种写法时返回 null */
export function toHex(color: string): string | null {
  if (/^#[0-9a-f]{6}$/.test(color)) return color;
  const match = /^rgba\((\d+), (\d+), (\d+)(?:, [\d.]+)?\)$/.exec(color);
  if (!match) return null;
  return (
    '#' +
    [match[1], match[2], match[3]]
      .map((part) => Number(part).toString(16).padStart(2, '0'))
      .join('')
  );
}

/**
 * 给取色器选出的 #rrggbb 套上原颜色的透明度；
 * 原颜色是半透明时保留透明度，完全透明时直接用新颜色。
 */
export function keepAlpha(hex: string, original: string): string {
  const match = /^rgba\(\d+, \d+, \d+, ([\d.]+)\)$/.exec(original);
  if (!match) return hex;
  const alpha = Number(match[1]);
  if (!Number.isFinite(alpha) || alpha <= 0 || alpha >= 1) return hex;
  const channels = [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16));
  return `rgba(${channels[0]}, ${channels[1]}, ${channels[2]}, ${match[1]})`;
}

function findParserError(doc: Document): Element | null {
  const nodes = doc.getElementsByTagNameNS('*', PARSER_ERROR);
  for (let k = 0; k < nodes.length; k++) {
    if (nodes[k].namespaceURI) return nodes[k];
  }
  return null;
}

function describeParserError(node: Element): string {
  const text = (node.textContent || '').replace(/\s+/g, ' ').trim();
  const match = /error on line (\d+) at column (\d+):\s*(.*?)(?: Below is a rendering|$)/i.exec(text);
  if (match) return `第 ${match[1]} 行第 ${match[2]} 列，${match[3]}`;
  return text.slice(0, 120) || '格式有误';
}

/** 解析 SVG，出错时抛出 SvgParseError */
export function parseSvg(source: string): Document {
  if (!source.trim()) throw new SvgParseError('请粘贴 SVG 代码或上传 SVG 文件。');
  const doc = new DOMParser().parseFromString(source, 'image/svg+xml');
  const error = findParserError(doc);
  if (error) throw new SvgParseError(`SVG 格式有误：${describeParserError(error)}`);
  const root = doc.documentElement;
  if (!root || root.localName !== 'svg') {
    throw new SvgParseError('根元素不是 <svg>，这不是 SVG 文件。');
  }
  return doc;
}

/** 改写样式文本里颜色属性的取值，其余部分保持原样 */
function mapDeclarations(css: string, visit: (value: string) => string | null): string {
  return css.replace(DECLARATION, (whole, prop: string, colon: string, value: string) => {
    const name = prop.toLowerCase();
    // 自定义属性（--x）只有取值确实是颜色时才处理
    if (!COLOR_PROPS.has(name) && !name.startsWith('--')) return whole;
    const trimmed = value.trim();
    const next = visit(trimmed);
    if (next === null || next === trimmed) return whole;
    return prop + colon + value.replace(trimmed, () => next);
  });
}

function setIfChanged(element: Element, name: string, value: string, next: string | null): void {
  if (next !== null && next !== value) element.setAttribute(name, next);
}

/**
 * 遍历文件里所有颜色取值：颜色属性、style 属性、<style> 样式表和颜色动画。
 * visit 返回新颜色（没有变化时返回原值），不是颜色时返回 null。
 */
function mapColors(doc: Document, visit: (value: string) => string | null): void {
  for (const element of Array.from(doc.querySelectorAll('*'))) {
    for (const name of COLOR_ATTRS) {
      const value = element.getAttribute(name);
      if (value !== null) setIfChanged(element, name, value, visit(value));
    }

    const style = element.getAttribute('style');
    if (style !== null) setIfChanged(element, 'style', style, mapDeclarations(style, visit));

    if (element.localName === 'style') {
      const text = element.textContent ?? '';
      const next = mapDeclarations(text, visit);
      if (next !== text) element.textContent = next;
    }

    // 颜色动画：animateColor，或 attributeName 是颜色属性的 animate / set
    const target = (element.getAttribute('attributeName') ?? '').toLowerCase();
    const animated =
      element.localName === 'animateColor' ||
      ((element.localName === 'animate' || element.localName === 'set') &&
        COLOR_PROPS.has(target));
    if (!animated) continue;
    for (const name of ['from', 'to']) {
      const value = element.getAttribute(name);
      if (value !== null) setIfChanged(element, name, value, visit(value));
    }
    const values = element.getAttribute('values');
    if (values !== null) {
      const next = values
        .split(';')
        .map((item) => visit(item) ?? item)
        .join(';');
      setIfChanged(element, 'values', values, next);
    }
  }
}

/** 文件里用到的颜色及各自出现的次数，出现多的排在前面 */
export function listColors(doc: Document): SvgColor[] {
  const counts = new Map<string, number>();
  mapColors(doc, (value) => {
    const key = normalizeColor(value);
    if (key !== null) counts.set(key, (counts.get(key) ?? 0) + 1);
    return null;
  });
  return Array.from(counts, ([value, count]) => ({ value, count })).sort(
    (a, b) => b.count - a.count || a.value.localeCompare(b.value)
  );
}

function lengthOf(value: string | null): number {
  if (value === null) return 0;
  const match = /^([\d.]+)\s*(?:px)?$/i.exec(value.trim());
  const number = match ? Number(match[1]) : NaN;
  return Number.isFinite(number) && number > 0 ? number : 0;
}

function viewBoxSize(root: Element): SvgSize | null {
  const parts = (root.getAttribute('viewBox') ?? '').trim().split(/[\s,]+/).map(Number);
  if (parts.length !== 4 || !parts.every(Number.isFinite) || !(parts[2] > 0) || !(parts[3] > 0)) {
    return null;
  }
  return { width: parts[2], height: parts[3] };
}

/** 文件的显示尺寸：先取 width / height 属性，再取 viewBox；都没有时为 0 */
export function readSize(doc: Document): SvgSize {
  const root = doc.documentElement;
  const width = lengthOf(root.getAttribute('width'));
  const height = lengthOf(root.getAttribute('height'));
  if (width > 0 && height > 0) return { width, height };
  return viewBoxSize(root) ?? { width, height };
}

function formatNumber(value: number): string {
  return String(Math.round(value * 100) / 100);
}

/** 按 options 改色、改尺寸，返回新的 SVG 代码；原代码不变 */
export function buildSvg(source: string, options: SvgOptions = {}): string {
  const doc = parseSvg(source);
  const root = doc.documentElement;
  // 没有 xmlns 的 SVG 单独打开时不会显示，这里补上
  if (!root.getAttribute('xmlns')) root.setAttribute('xmlns', SVG_NS);

  const { colors = {}, size } = options;
  if (Object.keys(colors).length > 0) {
    mapColors(doc, (value) => {
      const key = normalizeColor(value);
      if (key === null) return null;
      const next = colors[key];
      return next === undefined || next === value ? null : next;
    });
  }

  if (size && size.width > 0 && size.height > 0) {
    // 没有 viewBox 时按原宽高补一个，这样改尺寸才会等比缩放
    const current = readSize(doc);
    if (!viewBoxSize(root) && current.width > 0 && current.height > 0) {
      root.setAttribute('viewBox', `0 0 ${current.width} ${current.height}`);
    }
    root.setAttribute('width', formatNumber(size.width));
    root.setAttribute('height', formatNumber(size.height));
  }

  return new XMLSerializer().serializeToString(doc);
}

/** 把 SVG 画成 PNG，尺寸是画布宽高乘以 scale，透明处保持透明 */
export async function renderPng(svg: string, size: SvgSize, scale: number): Promise<Blob> {
  if (!(size.width > 0) || !(size.height > 0)) {
    throw new Error('无法确定 SVG 的尺寸，请先填写宽高。');
  }
  const width = Math.round(size.width * scale);
  const height = Math.round(size.height * scale);
  if (width > MAX_PNG_SIDE || height > MAX_PNG_SIDE) {
    throw new Error(`导出尺寸 ${width}×${height} 超过 ${MAX_PNG_SIDE} 像素，请调小倍数。`);
  }
  // 用 <img> 加载，SVG 里的脚本不会执行
  const image = await loadImage(new Blob([svg], { type: 'image/svg+xml' }));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('浏览器不支持 Canvas');
  context.drawImage(image, 0, 0, width, height);
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('生成图片失败'));
    }, 'image/png');
  });
}
