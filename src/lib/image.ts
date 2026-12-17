import { zipSync } from 'fflate';

/** 输出格式，对应 canvas.toBlob 的 MIME 类型 */
export type OutputFormat = 'image/png' | 'image/jpeg' | 'image/webp';
/** 缩放方式：按百分比，或直接给宽高 */
export type SizeMode = 'percent' | 'size';
/** 水印位置：九宫格（t 上 / m 中 / b 下 + l 左 / c 中 / r 右），或平铺 */
export type WatermarkPosition =
  | 'tl'
  | 'tc'
  | 'tr'
  | 'ml'
  | 'mc'
  | 'mr'
  | 'bl'
  | 'bc'
  | 'br'
  | 'tile';

/** 裁剪框，坐标与宽高都是原图像素 */
export type CropRect = { x: number; y: number; width: number; height: number };

export type WatermarkOptions = {
  text: string;
  /** 字号，按输出图的像素算 */
  fontSize: number;
  /** #rrggbb */
  color: string;
  /** 0 到 1 */
  opacity: number;
  position: WatermarkPosition;
  /** 旋转角度，度，-180 到 180 */
  angle: number;
};

/** 页面上全部可调参数；数值输入框用字符串保存，方便用户清空重写 */
export type ImageSettings = {
  format: OutputFormat;
  /** 0 到 1，PNG 不用 */
  quality: number;
  sizeMode: SizeMode;
  /** 百分比，100 为原尺寸 */
  percent: number;
  width: string;
  height: string;
  lockRatio: boolean;
  /** 目标尺寸超过当前尺寸时不放大 */
  noUpscale: boolean;
  /** 顺时针 90° 的次数，0 到 3 */
  rotate: number;
  flipH: boolean;
  flipV: boolean;
  cropOn: boolean;
  cropX: string;
  cropY: string;
  cropWidth: string;
  cropHeight: string;
  wmOn: boolean;
  wmText: string;
  wmSize: string;
  wmColor: string;
  wmOpacity: number;
  wmPosition: WatermarkPosition;
  wmAngle: number;
};

type CropSettings = Pick<ImageSettings, 'cropOn' | 'cropX' | 'cropY' | 'cropWidth' | 'cropHeight'>;
type BaseSettings = CropSettings & Pick<ImageSettings, 'rotate'>;

/** 校验过参数后得到的处理方案 */
export type RenderPlan = {
  crop: CropRect | null;
  rotate: number;
  flipH: boolean;
  flipV: boolean;
  target: { width: number; height: number };
  watermark: WatermarkOptions | null;
};

export type PlanResult = { ok: true; plan: RenderPlan } | { ok: false; error: string };

/** 输出单边上限 */
export const MAX_OUTPUT_SIDE = 8192;
/** 输出总像素上限 */
export const MAX_OUTPUT_PIXELS = 40_000_000;
/** 超过这个边长就提示用户图片偏大 */
export const LARGE_SIDE = 4096;

export const FORMAT_LABELS: Record<OutputFormat, string> = {
  'image/png': 'PNG',
  'image/jpeg': 'JPEG',
  'image/webp': 'WebP'
};

export const FORMAT_EXTENSIONS: Record<OutputFormat, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp'
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** 新载入图片时的默认参数 */
export function defaultSettings(width: number, height: number): ImageSettings {
  return {
    format: 'image/png',
    quality: 0.85,
    sizeMode: 'percent',
    percent: 100,
    width: String(width),
    height: String(height),
    lockRatio: true,
    noUpscale: true,
    rotate: 0,
    flipH: false,
    flipV: false,
    cropOn: false,
    cropX: '0',
    cropY: '0',
    cropWidth: String(width),
    cropHeight: String(height),
    wmOn: false,
    wmText: '',
    wmSize: String(clamp(Math.round(Math.min(width, height) / 12), 12, 96)),
    wmColor: '#ffffff',
    wmOpacity: 0.6,
    wmPosition: 'br',
    wmAngle: 0
  };
}

/** 只接受整数字符串，其它一律返回 null */
export function parseIntStrict(text: string): number | null {
  const trimmed = text.trim();
  if (!/^-?\d+$/.test(trimmed)) return null;
  const value = Number(trimmed);
  return Number.isSafeInteger(value) ? value : null;
}

export function isImageFile(file: File): boolean {
  return file.type.startsWith('image/');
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

export function createCanvasContext(
  width: number,
  height: number
): { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('浏览器不支持 Canvas');
  // 超出浏览器上限的尺寸会被悄悄改掉
  if (canvas.width !== width || canvas.height !== height) {
    throw new Error('图片尺寸过大，浏览器无法处理');
  }
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  return { canvas, context };
}

/** 把裁剪框收进图片范围内；参数无效时返回 null */
export function normalizeCrop(
  crop: CropRect,
  imageWidth: number,
  imageHeight: number
): CropRect | null {
  if (
    !Number.isFinite(crop.x) ||
    !Number.isFinite(crop.y) ||
    !Number.isFinite(crop.width) ||
    !Number.isFinite(crop.height)
  ) {
    return null;
  }
  const x = Math.round(clamp(crop.x, 0, imageWidth - 1));
  const y = Math.round(clamp(crop.y, 0, imageHeight - 1));
  const width = Math.round(clamp(crop.width, 1, imageWidth - x));
  const height = Math.round(clamp(crop.height, 1, imageHeight - y));
  if (width < 1 || height < 1) return null;
  return { x, y, width, height };
}

/** 按当前设置算出裁剪框；没开裁剪或参数无效时返回 null */
export function cropOf(imageWidth: number, imageHeight: number, settings: CropSettings): CropRect | null {
  if (!settings.cropOn) return null;
  const x = parseIntStrict(settings.cropX);
  const y = parseIntStrict(settings.cropY);
  const width = parseIntStrict(settings.cropWidth);
  const height = parseIntStrict(settings.cropHeight);
  if (x === null || y === null || width === null || height === null) return null;
  if (x < 0 || y < 0 || width < 1 || height < 1) return null;
  if (x >= imageWidth || y >= imageHeight) return null;
  return normalizeCrop({ x, y, width, height }, imageWidth, imageHeight);
}

/** 裁剪、旋转之后、缩放之前的尺寸 */
export function transformedSize(
  width: number,
  height: number,
  rotate: number
): { width: number; height: number } {
  return ((rotate % 4) + 4) % 4 % 2 === 1 ? { width: height, height: width } : { width, height };
}

/** 裁剪、旋转之后（缩放之前）的尺寸 */
export function baseSize(
  imageWidth: number,
  imageHeight: number,
  settings: BaseSettings
): { width: number; height: number } {
  const crop = cropOf(imageWidth, imageHeight, settings);
  return transformedSize(crop ? crop.width : imageWidth, crop ? crop.height : imageHeight, settings.rotate);
}

/** 目标尺寸；noUpscale 为 true 时不会超过 base */
export function outputSize(
  base: { width: number; height: number },
  options: { sizeMode: SizeMode; percent: number; width: number; height: number; noUpscale: boolean }
): { width: number; height: number } {
  let width = base.width;
  let height = base.height;
  if (options.sizeMode === 'percent') {
    const scale = options.percent / 100;
    width = base.width * scale;
    height = base.height * scale;
  } else {
    width = options.width;
    height = options.height;
  }
  if (options.noUpscale) {
    const scale = Math.min(1, base.width / width, base.height / height);
    width *= scale;
    height *= scale;
  }
  return { width: Math.max(1, Math.round(width)), height: Math.max(1, Math.round(height)) };
}

/** 尺寸超出上限时返回中文提示，否则返回 null */
export function checkOutputSize(size: { width: number; height: number }): string | null {
  if (size.width > MAX_OUTPUT_SIDE || size.height > MAX_OUTPUT_SIDE) {
    return `输出尺寸过大，单边不能超过 ${MAX_OUTPUT_SIDE} 像素。`;
  }
  if (size.width * size.height > MAX_OUTPUT_PIXELS) {
    return `输出尺寸过大，总像素不能超过 ${Math.round(MAX_OUTPUT_PIXELS / 10000)} 万。`;
  }
  return null;
}

/** 校验页面参数并给出处理方案 */
export function planRender(
  imageWidth: number,
  imageHeight: number,
  settings: ImageSettings
): PlanResult {
  let crop: CropRect | null = null;
  if (settings.cropOn) {
    crop = cropOf(imageWidth, imageHeight, settings);
    if (!crop) {
      return {
        ok: false,
        error: '裁剪参数无效：x、y 要填 0 起的整数，宽高至少为 1，且起点要在图片范围内。'
      };
    }
  }

  const base = baseSize(imageWidth, imageHeight, settings);
  let target = base;
  if (settings.sizeMode === 'percent') {
    if (!Number.isFinite(settings.percent) || settings.percent <= 0) {
      return { ok: false, error: '缩放百分比无效。' };
    }
    target = outputSize(base, {
      sizeMode: 'percent',
      percent: settings.percent,
      width: base.width,
      height: base.height,
      noUpscale: settings.noUpscale
    });
  } else {
    const width = parseIntStrict(settings.width);
    const height = parseIntStrict(settings.height);
    if (width === null || height === null) {
      return { ok: false, error: '请在宽高里填整数。' };
    }
    if (width < 1 || height < 1) {
      return { ok: false, error: '宽高至少为 1 像素。' };
    }
    target = outputSize(base, {
      sizeMode: 'size',
      percent: 100,
      width,
      height,
      noUpscale: settings.noUpscale
    });
  }
  const tooLarge = checkOutputSize(target);
  if (tooLarge) return { ok: false, error: tooLarge };

  let watermark: WatermarkOptions | null = null;
  if (settings.wmOn) {
    const text = settings.wmText.trim();
    if (text === '') {
      return { ok: false, error: '请填写水印文字，或取消勾选「添加文字水印」。' };
    }
    const fontSize = parseIntStrict(settings.wmSize);
    if (fontSize === null || fontSize < 6 || fontSize > 512) {
      return { ok: false, error: '水印字号请填 6 到 512 之间的整数。' };
    }
    const color = /^#[0-9a-fA-F]{6}$/.test(settings.wmColor) ? settings.wmColor : '#ffffff';
    watermark = {
      text,
      fontSize,
      color,
      opacity: clamp(settings.wmOpacity, 0, 1),
      position: settings.wmPosition,
      angle: Number.isFinite(settings.wmAngle) ? clamp(settings.wmAngle, -180, 180) : 0
    };
  }

  return {
    ok: true,
    plan: {
      crop,
      rotate: settings.rotate,
      flipH: settings.flipH,
      flipV: settings.flipV,
      target,
      watermark
    }
  };
}

/** 缩放画布；大幅缩小时逐级减半，避免一次性缩小产生锯齿 */
export function resizeCanvas(
  source: HTMLCanvasElement,
  width: number,
  height: number
): HTMLCanvasElement {
  let current = source;
  while (current.width / 2 >= width && current.height / 2 >= height) {
    const halfWidth = Math.max(1, Math.round(current.width / 2));
    const halfHeight = Math.max(1, Math.round(current.height / 2));
    const step = createCanvasContext(halfWidth, halfHeight);
    step.context.drawImage(current, 0, 0, halfWidth, halfHeight);
    current = step.canvas;
  }
  const { canvas, context } = createCanvasContext(width, height);
  context.drawImage(current, 0, 0, width, height);
  return canvas;
}

/**
 * 按方案裁剪、旋转、翻转并缩放原图。
 * 顺序：先在原图上裁剪，再旋转，再翻转（翻转针对旋转后的结果），最后缩放到 target。
 */
export function renderBase(
  image: HTMLImageElement,
  plan: Pick<RenderPlan, 'crop' | 'rotate' | 'flipH' | 'flipV' | 'target'>
): HTMLCanvasElement {
  const naturalWidth = image.naturalWidth;
  const naturalHeight = image.naturalHeight;
  if (!naturalWidth || !naturalHeight) throw new Error('图片无法读取，请换一张试试');

  const crop = plan.crop ?? { x: 0, y: 0, width: naturalWidth, height: naturalHeight };
  const size = transformedSize(crop.width, crop.height, plan.rotate);
  const { canvas, context } = createCanvasContext(size.width, size.height);

  context.save();
  if (plan.flipH || plan.flipV) {
    context.translate(plan.flipH ? size.width : 0, plan.flipV ? size.height : 0);
    context.scale(plan.flipH ? -1 : 1, plan.flipV ? -1 : 1);
  }
  context.translate(size.width / 2, size.height / 2);
  context.rotate((plan.rotate * Math.PI) / 2);
  context.drawImage(
    image,
    crop.x,
    crop.y,
    crop.width,
    crop.height,
    -crop.width / 2,
    -crop.height / 2,
    crop.width,
    crop.height
  );
  context.restore();

  if (plan.target.width === size.width && plan.target.height === size.height) return canvas;
  return resizeCanvas(canvas, plan.target.width, plan.target.height);
}

type Anchor = {
  vertical: 'top' | 'middle' | 'bottom';
  horizontal: 'left' | 'center' | 'right';
};

const ANCHORS: Record<Exclude<WatermarkPosition, 'tile'>, Anchor> = {
  tl: { vertical: 'top', horizontal: 'left' },
  tc: { vertical: 'top', horizontal: 'center' },
  tr: { vertical: 'top', horizontal: 'right' },
  ml: { vertical: 'middle', horizontal: 'left' },
  mc: { vertical: 'middle', horizontal: 'center' },
  mr: { vertical: 'middle', horizontal: 'right' },
  bl: { vertical: 'bottom', horizontal: 'left' },
  bc: { vertical: 'bottom', horizontal: 'center' },
  br: { vertical: 'bottom', horizontal: 'right' }
};

/** 在画布上叠加文字水印，返回新画布；文字为空时原样返回 */
export function drawWatermark(
  source: HTMLCanvasElement,
  watermark: WatermarkOptions
): HTMLCanvasElement {
  const text = watermark.text.trim();
  if (text === '') return source;
  const fontSize = clamp(Math.round(watermark.fontSize), 6, 512);
  const { canvas, context } = createCanvasContext(source.width, source.height);
  context.drawImage(source, 0, 0);
  context.globalAlpha = clamp(watermark.opacity, 0, 1);
  context.fillStyle = watermark.color;
  context.font = `${fontSize}px sans-serif`;
  context.textBaseline = 'middle';
  const angle = (watermark.angle * Math.PI) / 180;
  const textWidth = context.measureText(text).width;
  // 文字与边缘的间距
  const gap = Math.round(fontSize * 0.8);

  if (watermark.position === 'tile') {
    context.translate(canvas.width / 2, canvas.height / 2);
    context.rotate(angle);
    context.textAlign = 'center';
    // 旋转后仍能铺满整张图的范围
    const reach = Math.hypot(canvas.width, canvas.height) / 2 + textWidth;
    const stepX = textWidth + gap * 2;
    const stepY = fontSize * 2.5;
    for (let y = -reach; y <= reach; y += stepY) {
      // 相邻两行错开半格，避免看起来像表格
      const shift = Math.abs(Math.round(y / stepY)) % 2 === 1 ? stepX / 2 : 0;
      for (let x = -reach; x <= reach; x += stepX) {
        context.fillText(text, x + shift, y);
      }
    }
    return canvas;
  }

  const anchor = ANCHORS[watermark.position] ?? ANCHORS.br;
  context.textAlign = anchor.horizontal;
  const x =
    anchor.horizontal === 'left'
      ? gap
      : anchor.horizontal === 'right'
        ? canvas.width - gap
        : canvas.width / 2;
  const y =
    anchor.vertical === 'top'
      ? gap + fontSize / 2
      : anchor.vertical === 'bottom'
        ? canvas.height - gap - fontSize / 2
        : canvas.height / 2;
  context.translate(x, y);
  context.rotate(angle);
  context.fillText(text, 0, 0);
  return canvas;
}

/** 原图按原始尺寸画到画布上（不做任何处理） */
export function drawFullImage(image: HTMLImageElement): HTMLCanvasElement {
  const { canvas, context } = createCanvasContext(image.naturalWidth, image.naturalHeight);
  context.drawImage(image, 0, 0);
  return canvas;
}

/** 画布编码成指定格式；JPEG 没有透明通道，透明区域先填白 */
export function encodeCanvas(
  canvas: HTMLCanvasElement,
  format: OutputFormat,
  quality: number
): Promise<Blob> {
  let target = canvas;
  if (format === 'image/jpeg') {
    const flat = createCanvasContext(canvas.width, canvas.height);
    flat.context.fillStyle = '#ffffff';
    flat.context.fillRect(0, 0, canvas.width, canvas.height);
    flat.context.drawImage(canvas, 0, 0);
    target = flat.canvas;
  }
  return new Promise((resolve, reject) => {
    try {
      target.toBlob(
        (blob) => {
          if (!blob) {
            reject(new Error('生成图片失败，可能是尺寸过大'));
            return;
          }
          // 不支持的格式浏览器会悄悄退回 PNG
          if (blob.type !== format) {
            reject(new Error(`当前浏览器不支持导出 ${FORMAT_LABELS[format]}，请换一种格式`));
            return;
          }
          resolve(blob);
        },
        format,
        format === 'image/png' ? undefined : clamp(quality, 0.01, 1)
      );
    } catch (cause) {
      reject(cause instanceof Error ? cause : new Error('生成图片失败'));
    }
  });
}

/** 把画布按 count×count 切成多块，从左到右、从上到下排列 */
export function splitGrid(source: HTMLCanvasElement, count: number): HTMLCanvasElement[] {
  const tiles: HTMLCanvasElement[] = [];
  const rows = Math.max(1, Math.round(count));
  for (let row = 0; row < rows; row += 1) {
    const top = Math.round((row * source.height) / rows);
    const bottom = Math.round(((row + 1) * source.height) / rows);
    for (let column = 0; column < rows; column += 1) {
      const left = Math.round((column * source.width) / rows);
      const right = Math.round(((column + 1) * source.width) / rows);
      const { canvas, context } = createCanvasContext(right - left, bottom - top);
      context.drawImage(source, left, top, right - left, bottom - top, 0, 0, right - left, bottom - top);
      tiles.push(canvas);
    }
  }
  return tiles;
}

/** 把若干文件打包成 zip；图片本身已压缩，这里只打包不压缩 */
export async function packZip(files: Array<{ path: string; blob: Blob }>): Promise<Blob> {
  const entries: Record<string, Uint8Array> = {};
  for (const file of files) {
    entries[file.path] = new Uint8Array(await file.blob.arrayBuffer());
  }
  return new Blob([zipSync(entries, { level: 0 })], { type: 'application/zip' });
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

/** 压缩比说明：输出大小相对原始文件大小 */
export function describeCompression(original: number, output: number): string {
  if (original <= 0 || !Number.isFinite(output)) return '—';
  const ratio = output / original;
  const percent = (ratio * 100).toFixed(1);
  if (output < original) return `${percent}%（比原文件小 ${formatBytes(original - output)}）`;
  if (output === original) return '100%（与原文件一样大）';
  return `${percent}%（比原文件大 ${formatBytes(output - original)}）`;
}

/** 去掉路径和扩展名，作为输出文件名 */
export function fileBaseName(name: string): string {
  const base = name.replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '').trim();
  return base === '' ? 'image' : base;
}
