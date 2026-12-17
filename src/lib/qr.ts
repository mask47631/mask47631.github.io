/**
 * 二维码：生成用 qrcode（SVG 字符串与 PNG dataURL），解析用 jsQR。
 * 图片与摄像头画面只在浏览器本地解码，不上传。
 */
import { toDataURL, toString as toSvgString } from 'qrcode';
import jsQR from 'jsqr';

export type QrLevel = 'L' | 'M' | 'Q' | 'H';

export type QrOptions = {
  text: string;
  level: QrLevel;
  /** 静区宽度，单位是模块数 */
  margin: number;
  /** 输出边长（像素） */
  size: number;
  /** 前景色，#rrggbb */
  dark: string;
  /** 背景色，#rrggbb */
  light: string;
};

export type QrResult = {
  svg: string;
  png: string;
};

export const QR_LEVELS: Array<{ value: QrLevel; label: string; hint: string }> = [
  { value: 'L', label: 'L（约 7%）', hint: '容错最低，图案最简单' },
  { value: 'M', label: 'M（约 15%）', hint: '常用默认值' },
  { value: 'Q', label: 'Q（约 25%）', hint: '容错较高' },
  { value: 'H', label: 'H（约 30%）', hint: '容错最高，适合贴 logo 或易磨损' }
];

export const QR_MIN_SIZE = 64;
export const QR_MAX_SIZE = 1024;
export const QR_MIN_MARGIN = 0;
export const QR_MAX_MARGIN = 10;

/** 摄像头抽帧时的最长边（像素），太大时每帧解码会明显变慢 */
const SCAN_MAX_SIDE = 640;
/** 上传图片解码时的最长边（像素），超大的图片先缩小再识别，避免卡住页面 */
const IMAGE_MAX_SIDE = 2048;
/** 在最长边的基础上再逐级缩小重试，原尺寸识别不到时用 */
const IMAGE_RETRY_RATIOS = [1, 0.5, 0.25];

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

export function isHexColor(value: string): boolean {
  return HEX_COLOR.test(value);
}

/** 校验生成参数，返回中文错误或 null */
export function validateQrOptions(options: QrOptions): string | null {
  if (options.text === '') return '请输入要生成二维码的内容。';
  if (!isHexColor(options.dark) || !isHexColor(options.light)) {
    return '前景色和背景色需要是 #rrggbb 形式的颜色。';
  }
  if (options.dark.toLowerCase() === options.light.toLowerCase()) {
    return '前景色与背景色不能相同，否则扫不出来。';
  }
  if (
    !Number.isInteger(options.margin) ||
    options.margin < QR_MIN_MARGIN ||
    options.margin > QR_MAX_MARGIN
  ) {
    return `边距请输入 ${QR_MIN_MARGIN}–${QR_MAX_MARGIN} 之间的整数。`;
  }
  if (
    !Number.isInteger(options.size) ||
    options.size < QR_MIN_SIZE ||
    options.size > QR_MAX_SIZE
  ) {
    return `尺寸请输入 ${QR_MIN_SIZE}–${QR_MAX_SIZE} 之间的整数（像素）。`;
  }
  return null;
}

export function qrErrorText(cause: unknown): string {
  const message = cause instanceof Error ? cause.message : '';
  if (/too big|too long|capacity/i.test(message)) {
    return '内容太长，超出了二维码的容量，请缩短后重试。';
  }
  return '二维码生成失败，请检查内容后重试。';
}

export async function generateQr(options: QrOptions): Promise<QrResult> {
  const render = {
    errorCorrectionLevel: options.level,
    margin: options.margin,
    width: options.size,
    color: { dark: options.dark, light: options.light }
  };
  const [svg, png] = await Promise.all([
    toSvgString(options.text, { ...render, type: 'svg' }),
    toDataURL(options.text, { ...render, type: 'image/png' })
  ]);
  return { svg, png };
}

/** 把 dataURL 转成 Blob，用于下载 */
export function dataUrlToBlob(url: string): Blob {
  const comma = url.indexOf(',');
  const header = comma < 0 ? '' : url.slice(0, comma);
  const body = comma < 0 ? '' : url.slice(comma + 1);
  if (body === '') throw new Error('图片数据为空');
  const mime = /:(.*?);/.exec(header)?.[1] ?? 'image/png';
  const binary = atob(body);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('图片无法读取，请换一张图片试试。'));
    image.src = url;
  });
}

function scanSource(
  source: CanvasImageSource,
  width: number,
  height: number,
  scale: number
): string | null {
  const targetWidth = Math.max(1, Math.round(width * scale));
  const targetHeight = Math.max(1, Math.round(height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const context = canvas.getContext('2d');
  if (!context) return null;
  context.drawImage(source, 0, 0, targetWidth, targetHeight);
  const image = context.getImageData(0, 0, targetWidth, targetHeight);
  const code = jsQR(image.data, targetWidth, targetHeight);
  return code ? code.data : null;
}

/** 识别上传的图片，识别不到时抛出带中文说明的 Error */
export async function decodeImageFile(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const image = await loadImage(url);
    const width = image.naturalWidth;
    const height = image.naturalHeight;
    if (width === 0 || height === 0) {
      throw new Error('图片尺寸为空，请换一张图片试试。');
    }
    const base = Math.min(1, IMAGE_MAX_SIDE / Math.max(width, height));
    for (const ratio of IMAGE_RETRY_RATIOS) {
      const found = scanSource(image, width, height, base * ratio);
      if (found !== null && found !== '') return found;
    }
    throw new Error('没有识别到二维码，请确认图片清晰、二维码完整且未被裁掉定位角。');
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** 抽取视频当前帧并识别，返回内容或 null */
export function decodeVideoFrame(
  video: HTMLVideoElement,
  canvas: HTMLCanvasElement
): string | null {
  const width = video.videoWidth;
  const height = video.videoHeight;
  if (width === 0 || height === 0) return null;
  const ratio = Math.min(1, SCAN_MAX_SIDE / Math.max(width, height));
  const targetWidth = Math.max(1, Math.round(width * ratio));
  const targetHeight = Math.max(1, Math.round(height * ratio));
  if (canvas.width !== targetWidth) canvas.width = targetWidth;
  if (canvas.height !== targetHeight) canvas.height = targetHeight;
  const context = canvas.getContext('2d');
  if (!context) return null;
  context.drawImage(video, 0, 0, targetWidth, targetHeight);
  const image = context.getImageData(0, 0, targetWidth, targetHeight);
  const code = jsQR(image.data, targetWidth, targetHeight);
  return code ? code.data : null;
}

/** 摄像头相关错误的中文提示 */
export function cameraErrorText(cause: unknown): string {
  const name = cause instanceof DOMException ? cause.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return '摄像头权限被拒绝，请在浏览器地址栏的权限设置里允许访问摄像头后重试。';
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') {
    return '没有找到可用的摄像头。';
  }
  if (name === 'NotReadableError') {
    return '摄像头被其他程序占用，请关闭占用它的程序后重试。';
  }
  return '无法开启摄像头，请检查设备与浏览器权限后重试。';
}
