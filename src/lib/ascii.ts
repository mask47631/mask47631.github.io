/**
 * ASCII 字符画：把位图缩放成字符格，逐格取亮度后映射成字符。
 * 只依赖浏览器 Canvas，不依赖 React。
 */

import { rgbToHex } from './pixel';

/** 来源位图的边长上限，超过就先缩小 */
export const MAX_SOURCE_SIDE = 4096;
export const MIN_COLUMNS = 20;
export const MAX_COLUMNS = 200;
export const DEFAULT_COLUMNS = 100;
export const MIN_CONTRAST = 0.5;
export const MAX_CONTRAST = 2;
export const MIN_BRIGHTNESS = -100;
export const MAX_BRIGHTNESS = 100;
/** 字符格宽高比：格宽 ÷ 格高，等宽字体一般在 0.5 左右 */
export const MIN_RATIO = 0.4;
export const MAX_RATIO = 0.8;
export const DEFAULT_RATIO = 0.5;
/** 行数上限，超过说明图太窄长或列数太多 */
export const MAX_ROWS = 2000;
export const MIN_TEXT_SIZE = 12;
export const MAX_TEXT_SIZE = 512;
/** 预览和导出用的字号范围 */
export const MIN_FONT_SIZE = 8;
export const MAX_FONT_SIZE = 20;
/** 导出 PNG 时画布单边的上限 */
export const MAX_CANVAS_SIDE = 8192;

/** 预览和导出共用的等宽字体栈，与 global.css 的 --mono 保持一致 */
export const MONO_STACK =
  'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", "Courier New", monospace';

export type CharsetPreset = { id: string; label: string; chars: string };

/** 字符集预设，都按从暗到亮排列 */
export const CHARSET_PRESETS: ReadonlyArray<CharsetPreset> = [
  { id: 'standard', label: '标准', chars: '@%#*+=-:. ' },
  { id: 'simple', label: '简单', chars: '#. ' },
  { id: 'block', label: '块状', chars: '█▓▒░ ' },
  { id: 'alnum', label: '数字字母', chars: 'MW8B#0X*o+=-:. ' }
];

export type TextFont = { id: string; label: string; family: string };

/** 文字来源可选的字体 */
export const TEXT_FONTS: ReadonlyArray<TextFont> = [
  { id: 'sans', label: '无衬线', family: 'sans-serif' },
  { id: 'serif', label: '衬线', family: 'serif' },
  { id: 'mono', label: '等宽', family: 'monospace' },
  { id: 'kai', label: '楷体', family: '"KaiTi", "STKaiti", "Kaiti SC", serif' }
];

export type AsciiOptions = {
  /** 输出列数 */
  columns: number;
  /** 对比度 */
  contrast: number;
  /** 亮度偏移 */
  brightness: number;
  /** 字符格宽高比（格宽 ÷ 格高） */
  ratio: number;
  /** 反转明暗，适配深色背景 */
  invert: boolean;
  /** 字符集，从暗到亮 */
  charset: string;
};

/** 已经画到离屏 Canvas 上的来源位图 */
export type AsciiSource = {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
  /** 缩小前的宽高 */
  originalWidth: number;
  originalHeight: number;
  /** 边长超过上限、已经缩小过 */
  shrunk: boolean;
};

export type AsciiResult = {
  columns: number;
  rows: number;
  /** 每行一个字符串 */
  lines: string[];
  /** 逐格字符，按行排列 */
  cells: string[];
  /** 逐格颜色（#rrggbb），透明格为空字符串 */
  colors: string[];
  /** 整个字符画文本，行与行之间用换行连接 */
  text: string;
  /** 字符总数（含空格） */
  charCount: number;
  /** 非空格字符数 */
  inkCount: number;
};

/** 彩色预览用：一行里连续同色的格子合并成一段 */
export type AsciiRun = { text: string; color: string };

export type PngOptions = {
  fontSize: number;
  ratio: number;
  invert: boolean;
  color: boolean;
};

function createContext(
  width: number,
  height: number,
  readback = false
): CanvasRenderingContext2D {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', readback ? { willReadFrequently: true } : undefined);
  if (!context) throw new Error('浏览器不支持 Canvas');
  // 超出浏览器上限的尺寸会被悄悄改掉
  if (canvas.width !== width || canvas.height !== height) {
    throw new Error('画布尺寸过大，浏览器无法处理');
  }
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  return context;
}

/**
 * 把 source 缩到 targetWidth×targetHeight：先逐级减半再一次性缩放，
 * 避免一次缩小太多时只取到零星几个像素。
 */
function shrink(
  source: CanvasImageSource,
  width: number,
  height: number,
  targetWidth: number,
  targetHeight: number,
  readback = false
): CanvasRenderingContext2D {
  let current: CanvasImageSource = source;
  let currentWidth = width;
  let currentHeight = height;
  while (currentWidth > targetWidth * 2 || currentHeight > targetHeight * 2) {
    const nextWidth =
      currentWidth > targetWidth ? Math.max(targetWidth, Math.round(currentWidth / 2)) : currentWidth;
    const nextHeight =
      currentHeight > targetHeight
        ? Math.max(targetHeight, Math.round(currentHeight / 2))
        : currentHeight;
    if (nextWidth === currentWidth && nextHeight === currentHeight) break;
    const step = createContext(nextWidth, nextHeight);
    step.drawImage(current, 0, 0, nextWidth, nextHeight);
    current = step.canvas;
    currentWidth = nextWidth;
    currentHeight = nextHeight;
  }
  const context = createContext(targetWidth, targetHeight, readback);
  context.drawImage(current, 0, 0, targetWidth, targetHeight);
  return context;
}

/** 图片来源：边长超过上限时先等比缩小 */
export function sourceFromImage(image: HTMLImageElement): AsciiSource {
  const originalWidth = image.naturalWidth;
  const originalHeight = image.naturalHeight;
  if (!originalWidth || !originalHeight) throw new Error('图片无法读取，请换一张试试');
  const longest = Math.max(originalWidth, originalHeight);
  const scale = longest > MAX_SOURCE_SIDE ? MAX_SOURCE_SIDE / longest : 1;
  const width = Math.max(1, Math.round(originalWidth * scale));
  const height = Math.max(1, Math.round(originalHeight * scale));
  const context = shrink(image, originalWidth, originalHeight, width, height);
  return {
    canvas: context.canvas,
    width,
    height,
    originalWidth,
    originalHeight,
    shrunk: scale < 1
  };
}

/** 文字来源：按所选字体和字号画成位图，透明底黑字 */
export function sourceFromText(text: string, fontFamily: string, fontSize: number): AsciiSource {
  if (text.trim() === '') throw new Error('请先输入要转换的文字。');
  if (!Number.isFinite(fontSize) || fontSize < MIN_TEXT_SIZE || fontSize > MAX_TEXT_SIZE) {
    throw new Error(`文字字号请填 ${MIN_TEXT_SIZE} 到 ${MAX_TEXT_SIZE} 之间的数字。`);
  }
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const font = `${fontSize}px ${fontFamily}`;
  const measure = createContext(1, 1);
  measure.font = font;
  let textWidth = 0;
  for (const line of lines) {
    textWidth = Math.max(textWidth, measure.measureText(line).width);
  }
  const lineHeight = Math.ceil(fontSize * 1.2);
  const padding = Math.ceil(fontSize * 0.2);
  const originalWidth = Math.max(1, Math.ceil(textWidth) + padding * 2);
  const originalHeight = Math.max(1, lines.length * lineHeight + padding * 2);
  const longest = Math.max(originalWidth, originalHeight);
  const scale = longest > MAX_SOURCE_SIDE ? MAX_SOURCE_SIDE / longest : 1;
  const width = Math.max(1, Math.round(originalWidth * scale));
  const height = Math.max(1, Math.round(originalHeight * scale));
  const context = createContext(width, height);
  context.scale(scale, scale);
  context.font = font;
  context.fillStyle = '#000000';
  context.textBaseline = 'top';
  for (let index = 0; index < lines.length; index += 1) {
    context.fillText(lines[index], padding, padding + index * lineHeight);
  }
  return {
    canvas: context.canvas,
    width,
    height,
    originalWidth,
    originalHeight,
    shrunk: scale < 1
  };
}

/** 参数是否合法；合法返回空字符串，否则返回中文提示 */
export function validateOptions(options: AsciiOptions): string {
  const { columns, contrast, brightness, ratio, charset } = options;
  if (!Number.isInteger(columns) || columns < MIN_COLUMNS || columns > MAX_COLUMNS) {
    return `输出列数请填 ${MIN_COLUMNS} 到 ${MAX_COLUMNS} 之间的整数。`;
  }
  if (!Number.isFinite(contrast) || contrast < MIN_CONTRAST || contrast > MAX_CONTRAST) {
    return `对比度请填 ${MIN_CONTRAST} 到 ${MAX_CONTRAST} 之间的数字。`;
  }
  if (!Number.isFinite(brightness) || brightness < MIN_BRIGHTNESS || brightness > MAX_BRIGHTNESS) {
    return `亮度请填 ${MIN_BRIGHTNESS} 到 ${MAX_BRIGHTNESS} 之间的数字。`;
  }
  if (!Number.isFinite(ratio) || ratio < MIN_RATIO || ratio > MAX_RATIO) {
    return `字符格宽高比请填 ${MIN_RATIO} 到 ${MAX_RATIO} 之间的数字。`;
  }
  const chars = Array.from(charset);
  if (chars.length === 0) return '字符集不能为空，请至少填一个字符。';
  if (chars.some((char) => char === '\n' || char === '\r')) {
    return '字符集里不能有换行符。';
  }
  if (chars.every((char) => char === ' ')) {
    return '字符集里至少要有一个不是空格的字符。';
  }
  return '';
}

/** 按原图比例和字符格宽高比算出输出行数 */
export function gridRows(
  sourceWidth: number,
  sourceHeight: number,
  columns: number,
  ratio: number
): number {
  if (sourceWidth <= 0 || sourceHeight <= 0) return 1;
  return Math.max(1, Math.round((columns * sourceHeight * ratio) / sourceWidth));
}

/** 把来源位图转换成字符画；参数非法或行数过多时抛出带中文提示的 Error */
export function convert(source: AsciiSource, options: AsciiOptions): AsciiResult {
  const error = validateOptions(options);
  if (error) throw new Error(error);
  const { columns, contrast, brightness, ratio, invert, charset } = options;
  const rows = gridRows(source.width, source.height, columns, ratio);
  if (rows > MAX_ROWS) {
    throw new Error(
      `按当前参数会有 ${rows} 行，超过 ${MAX_ROWS} 行上限，请减少列数或换一张更宽的图片。`
    );
  }
  const chars = Array.from(charset);
  const last = chars.length - 1;
  const context = shrink(source.canvas, source.width, source.height, columns, rows, true);
  const data = context.getImageData(0, 0, columns, rows).data;
  const cells: string[] = [];
  const colors: string[] = [];
  const lines: string[] = [];
  let inkCount = 0;
  for (let y = 0; y < rows; y += 1) {
    let line = '';
    for (let x = 0; x < columns; x += 1) {
      const index = (y * columns + x) * 4;
      const alpha = data[index + 3];
      // 透明区域输出空格
      if (alpha < 128) {
        cells.push(' ');
        colors.push('');
        line += ' ';
        continue;
      }
      const red = data[index];
      const green = data[index + 1];
      const blue = data[index + 2];
      const luminance = 0.299 * red + 0.587 * green + 0.114 * blue;
      let value = (luminance - 128) * contrast + 128 + brightness;
      value = Math.min(255, Math.max(0, value));
      if (invert) value = 255 - value;
      const charIndex = Math.min(last, Math.max(0, Math.round((value / 255) * last)));
      const char = chars[charIndex];
      cells.push(char);
      colors.push(rgbToHex(red, green, blue));
      line += char;
      if (char !== ' ') inkCount += 1;
    }
    lines.push(line);
  }
  return {
    columns,
    rows,
    lines,
    cells,
    colors,
    text: lines.join('\n'),
    charCount: columns * rows,
    inkCount
  };
}

/** 彩色预览用：每行里连续同色的格子合并成一段，减少 <span> 数量 */
export function colorRuns(result: AsciiResult): AsciiRun[][] {
  const rows: AsciiRun[][] = [];
  for (let y = 0; y < result.rows; y += 1) {
    const runs: AsciiRun[] = [];
    const base = y * result.columns;
    let start = 0;
    for (let x = 1; x <= result.columns; x += 1) {
      const current = result.colors[base + start];
      if (x < result.columns && result.colors[base + x] === current) continue;
      runs.push({ text: result.cells.slice(base + start, base + x).join(''), color: current });
      start = x;
    }
    rows.push(runs);
  }
  return rows;
}

/** 等宽字体下一个字符的宽度（像素） */
export function measureCharWidth(fontSize: number): number {
  const context = createContext(1, 1);
  context.font = `${fontSize}px ${MONO_STACK}`;
  const width = context.measureText('M').width;
  return width > 0 ? width : fontSize * 0.6;
}

/** 把字符画按等宽字体画到 Canvas 并导出 PNG；背景色随明暗反转自动选深色或浅色 */
export async function renderPng(result: AsciiResult, options: PngOptions): Promise<Blob> {
  const { fontSize, ratio, invert, color } = options;
  if (!Number.isFinite(fontSize) || fontSize < 1 || fontSize > 200) {
    throw new Error('导出字号请填 1 到 200 之间的数字。');
  }
  const safeRatio = Number.isFinite(ratio) && ratio > 0 ? ratio : DEFAULT_RATIO;
  const charWidth = measureCharWidth(fontSize);
  const cellHeight = charWidth / safeRatio;
  const padding = Math.round(fontSize);
  const width = Math.ceil(result.columns * charWidth) + padding * 2;
  const height = Math.ceil(result.rows * cellHeight) + padding * 2;
  if (width > MAX_CANVAS_SIDE || height > MAX_CANVAS_SIDE) {
    throw new Error('导出的图片尺寸太大，请减少列数或调小字号。');
  }
  const context = createContext(width, height);
  context.fillStyle = invert ? '#111111' : '#ffffff';
  context.fillRect(0, 0, width, height);
  context.font = `${fontSize}px ${MONO_STACK}`;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  const plain = invert ? '#f7f7f7' : '#111111';
  for (let y = 0; y < result.rows; y += 1) {
    const centerY = padding + (y + 0.5) * cellHeight;
    for (let x = 0; x < result.columns; x += 1) {
      const index = y * result.columns + x;
      const char = result.cells[index];
      if (char === ' ') continue;
      const cellColor = result.colors[index];
      context.fillStyle = color && cellColor !== '' ? cellColor : plain;
      context.fillText(char, padding + (x + 0.5) * charWidth, centerY);
    }
  }
  const blob = await new Promise<Blob | null>((resolve) => {
    context.canvas.toBlob(resolve, 'image/png');
  });
  if (!blob) throw new Error('生成图片失败，请重试');
  return blob;
}
