/** 画布单边最多多少格 */
export const MAX_SIDE = 128;

/** 常用像素画调色板（PICO-8 的 16 色） */
export const PALETTE: string[] = [
  '#000000',
  '#1d2b53',
  '#7e2553',
  '#008751',
  '#ab5236',
  '#5f574f',
  '#c2c3c7',
  '#fff1e8',
  '#ff004d',
  '#ffa300',
  '#ffec27',
  '#00e436',
  '#29adff',
  '#83769c',
  '#ff77a8',
  '#ffccaa'
];

export type PixelSource = {
  /** 读出的像素，RGBA，按 width×height 排列 */
  data: Uint8ClampedArray;
  /** 读出数据的宽高；大图已逐级减半，可能小于原图 */
  width: number;
  height: number;
  /** 原图宽高 */
  imageWidth: number;
  imageHeight: number;
};

export type PixelCanvas = {
  width: number;
  height: number;
  /** 每格的颜色，空字符串表示透明 */
  pixels: string[];
};

// 读入原图时单边最多保留多少像素，再大的图先逐级减半
const MAX_READ_SIDE = 2048;
// 像素化后长边最少保留多少格
const MIN_SIDE = 8;
// 像素大小默认让长边落在多少格左右
const DEFAULT_SIDE = 64;
// 透明格子的棋盘格底色
const CHECKER_LIGHT = '#ffffff';
const CHECKER_DARK = '#e6e6e6';
// 格子小于这个尺寸时不画网格线，否则线会把格子盖住
const MIN_GRID_CELL = 4;

function createCanvas(width: number, height: number): CanvasRenderingContext2D {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('浏览器不支持 Canvas');
  return context;
}

function clampSide(value: number): number {
  return Math.min(MAX_SIDE, Math.max(1, value));
}

/** 空画布 */
export function createPixels(width: number, height: number): string[] {
  return new Array<string>(width * height).fill('');
}

/** 改变画布尺寸，保留左上角已有的内容 */
export function resizePixels(
  pixels: string[],
  width: number,
  height: number,
  nextWidth: number,
  nextHeight: number
): string[] {
  const next = createPixels(nextWidth, nextHeight);
  const copyWidth = Math.min(width, nextWidth);
  const copyHeight = Math.min(height, nextHeight);
  for (let y = 0; y < copyHeight; y += 1) {
    for (let x = 0; x < copyWidth; x += 1) {
      next[y * nextWidth + x] = pixels[y * width + x];
    }
  }
  return next;
}

/** 两点之间的格子（Bresenham 直线），保证快速拖动时笔画不断开 */
export function lineCells(
  fromX: number,
  fromY: number,
  toX: number,
  toY: number
): Array<[number, number]> {
  const cells: Array<[number, number]> = [];
  const dx = Math.abs(toX - fromX);
  const dy = -Math.abs(toY - fromY);
  const stepX = fromX < toX ? 1 : -1;
  const stepY = fromY < toY ? 1 : -1;
  let error = dx + dy;
  let x = fromX;
  let y = fromY;
  for (;;) {
    cells.push([x, y]);
    if (x === toX && y === toY) break;
    const doubled = error * 2;
    if (doubled >= dy) {
      error += dy;
      x += stepX;
    }
    if (doubled <= dx) {
      error += dx;
      y += stepY;
    }
  }
  return cells;
}

/** 以 (cx, cy) 为中心涂一个 size×size 的方块，返回是否改动了画面 */
export function stamp(
  pixels: string[],
  width: number,
  height: number,
  cx: number,
  cy: number,
  size: number,
  color: string
): boolean {
  const from = Math.floor((size - 1) / 2);
  let changed = false;
  for (let y = cy - from; y < cy - from + size; y += 1) {
    if (y < 0 || y >= height) continue;
    for (let x = cx - from; x < cx - from + size; x += 1) {
      if (x < 0 || x >= width) continue;
      const index = y * width + x;
      if (pixels[index] === color) continue;
      pixels[index] = color;
      changed = true;
    }
  }
  return changed;
}

/** 从 (startX, startY) 出发把相邻的同色格子换成 color；没有可填的格子时返回原数组 */
export function floodFill(
  pixels: string[],
  width: number,
  startX: number,
  startY: number,
  color: string
): string[] {
  const target = pixels[startY * width + startX];
  if (target === color) return pixels;
  const next = pixels.slice();
  const stack: number[] = [];
  const visit = (index: number) => {
    if (next[index] !== target) return;
    next[index] = color;
    stack.push(index);
  };
  visit(startY * width + startX);
  while (stack.length > 0) {
    const index = stack.pop();
    if (index === undefined) break;
    const x = index % width;
    if (x > 0) visit(index - 1);
    if (x < width - 1) visit(index + 1);
    if (index >= width) visit(index - width);
    if (index + width < next.length) visit(index + width);
  }
  return next;
}

export function rgbToHex(red: number, green: number, blue: number): string {
  const channel = (value: number) =>
    Math.min(255, Math.max(0, Math.round(value)))
      .toString(16)
      .padStart(2, '0');
  return `#${channel(red)}${channel(green)}${channel(blue)}`;
}

/** 像素大小（每格取原图多少像素）的可选范围和默认值 */
export function blockRange(imageWidth: number, imageHeight: number): {
  min: number;
  max: number;
  initial: number;
} {
  const long = Math.max(imageWidth, imageHeight);
  const min = Math.max(1, Math.ceil(long / MAX_SIDE));
  const max = Math.max(min, Math.ceil(long / MIN_SIDE));
  const initial = Math.min(max, Math.max(min, Math.round(long / DEFAULT_SIDE)));
  return { min, max, initial };
}

/** 原图按 block 像素一块取样后的画布尺寸 */
export function gridSize(
  imageWidth: number,
  imageHeight: number,
  block: number
): { width: number; height: number } {
  return {
    width: clampSide(Math.round(imageWidth / block)),
    height: clampSide(Math.round(imageHeight / block))
  };
}

export function loadImage(file: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('图片无法读取，请换一张试试'));
    };
    image.src = url;
  });
}

/** 读出原图像素；大图先逐级减半，避免一次性读入过大的数据 */
export function readImage(image: HTMLImageElement): PixelSource {
  const imageWidth = image.naturalWidth;
  const imageHeight = image.naturalHeight;
  if (!imageWidth || !imageHeight) throw new Error('图片无法读取，请换一张试试');
  let width = imageWidth;
  let height = imageHeight;
  let source: CanvasImageSource = image;
  while (Math.max(width, height) > MAX_READ_SIDE) {
    width = Math.max(1, Math.round(width / 2));
    height = Math.max(1, Math.round(height / 2));
    const context = createCanvas(width, height);
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';
    context.drawImage(source, 0, 0, width, height);
    source = context.canvas;
  }
  const context = createCanvas(width, height);
  context.drawImage(source, 0, 0, width, height);
  return {
    data: context.getImageData(0, 0, width, height).data,
    width,
    height,
    imageWidth,
    imageHeight
  };
}

/** 把原图像素化成 block 像素一块的像素画，每格取对应区域的平均色 */
export function pixelate(image: PixelSource, block: number): PixelCanvas {
  const { width, height } = gridSize(image.imageWidth, image.imageHeight, block);
  const pixels = createPixels(width, height);
  for (let y = 0; y < height; y += 1) {
    const top = Math.floor((y * image.height) / height);
    const bottom = Math.max(top + 1, Math.floor(((y + 1) * image.height) / height));
    for (let x = 0; x < width; x += 1) {
      const left = Math.floor((x * image.width) / width);
      const right = Math.max(left + 1, Math.floor(((x + 1) * image.width) / width));
      let red = 0;
      let green = 0;
      let blue = 0;
      let alpha = 0;
      let count = 0;
      for (let sy = top; sy < bottom; sy += 1) {
        for (let sx = left; sx < right; sx += 1) {
          const index = (sy * image.width + sx) * 4;
          const opacity = image.data[index + 3];
          red += image.data[index] * opacity;
          green += image.data[index + 1] * opacity;
          blue += image.data[index + 2] * opacity;
          alpha += opacity;
          count += 1;
        }
      }
      // 透明像素不参与平均；平均不透明度不到一半的格子按透明处理
      if (alpha / count < 128) continue;
      pixels[y * width + x] = rgbToHex(red / alpha, green / alpha, blue / alpha);
    }
  }
  return { width, height, pixels };
}

function cellColor(
  pixels: string[],
  width: number,
  x: number,
  y: number,
  checker: boolean
): string {
  const color = pixels[y * width + x];
  if (color) return color;
  if (!checker) return '';
  return (x + y) % 2 === 0 ? CHECKER_LIGHT : CHECKER_DARK;
}

/**
 * 逐行扫描像素画，把同一行里连续的同色格子合并成一段，
 * 依次回调 (y, start, end, color)；透明格子没有颜色，不回调。
 */
function forEachRun(
  pixels: string[],
  width: number,
  height: number,
  checker: boolean,
  visit: (y: number, start: number, end: number, color: string) => void
): void {
  for (let y = 0; y < height; y += 1) {
    let start = 0;
    let current: string | null = cellColor(pixels, width, 0, y, checker);
    for (let x = 1; x <= width; x += 1) {
      const color = x < width ? cellColor(pixels, width, x, y, checker) : null;
      if (color === current) continue;
      if (current) visit(y, start, x, current);
      start = x;
      current = color;
    }
  }
}

/**
 * 把像素画画到画布上，每格边长 cell 像素。
 * checker 为 true 时透明格子铺棋盘格，grid 为 true 时画网格线；导出时两者都不画。
 */
export function drawPixels(
  context: CanvasRenderingContext2D,
  pixels: string[],
  width: number,
  height: number,
  cell: number,
  options: { grid?: boolean; checker?: boolean } = {}
): void {
  const { grid = false, checker = false } = options;
  context.clearRect(0, 0, width * cell, height * cell);
  forEachRun(pixels, width, height, checker, (y, start, end, color) => {
    context.fillStyle = color;
    context.fillRect(start * cell, y * cell, (end - start) * cell, cell);
  });
  if (grid && cell >= MIN_GRID_CELL) {
    context.fillStyle = 'rgba(0, 0, 0, 0.14)';
    for (let x = 1; x < width; x += 1) context.fillRect(x * cell, 0, 1, height * cell);
    for (let y = 1; y < height; y += 1) context.fillRect(0, y * cell, width * cell, 1);
  }
}

/** 导出 PNG，每格放大成 scale×scale 像素，透明处保持透明 */
export function exportPng(
  pixels: string[],
  width: number,
  height: number,
  scale: number
): Promise<Blob> {
  let context: CanvasRenderingContext2D;
  try {
    context = createCanvas(width * scale, height * scale);
  } catch (cause) {
    return Promise.reject(cause instanceof Error ? cause : new Error('浏览器不支持 Canvas'));
  }
  drawPixels(context, pixels, width, height, scale);
  return new Promise((resolve, reject) => {
    context.canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('生成图片失败'));
    }, 'image/png');
  });
}

/**
 * 导出 SVG：每格是一个单位方块，同一行里连续的同色格子合并成一个矩形，透明格子不输出。
 * scale 只决定默认显示尺寸，矢量图本身可以任意放大。
 */
export function exportSvg(
  pixels: string[],
  width: number,
  height: number,
  scale: number
): Blob {
  const rects: string[] = [];
  forEachRun(pixels, width, height, false, (y, start, end, color) => {
    rects.push(`<rect x="${start}" y="${y}" width="${end - start}" height="1" fill="${color}"/>`);
  });
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width * scale}" height="${height * scale}" shape-rendering="crispEdges">`,
    ...rects,
    '</svg>',
    ''
  ].join('\n');
  return new Blob([svg], { type: 'image/svg+xml' });
}
