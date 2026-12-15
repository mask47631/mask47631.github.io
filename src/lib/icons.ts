import { strToU8, zipSync } from 'fflate';

export type Platform = 'ios' | 'android';

export type IconFile = {
  /** ZIP 内的路径 */
  path: string;
  platform: Platform;
  /** 预览分组 */
  group: string;
  size: number;
  blob: Blob;
};

export type IconResult = {
  files: IconFile[];
  /** 随图标一起打包的文本文件 */
  extraFiles: Array<{ path: string; content: string }>;
  /** 原图尺寸 */
  width: number;
  height: number;
};

const MASTER_SIZE = 1024;

// 传统 Xcode 模板使用的文件名
const IOS_ICONS: Array<[string, number]> = [
  ['Icon-App-20x20@2x.png', 40],
  ['Icon-App-20x20@3x.png', 60],
  ['Icon-App-29x29@2x.png', 58],
  ['Icon-App-29x29@3x.png', 87],
  ['Icon-App-40x40@2x.png', 80],
  ['Icon-App-40x40@3x.png', 120],
  ['Icon-App-60x60@2x.png', 120],
  ['Icon-App-60x60@3x.png', 180],
  ['Icon-App-76x76@1x.png', 76],
  ['Icon-App-76x76@2x.png', 152],
  ['Icon-App-83.5x83.5@2x.png', 167],
  ['Icon-App-1024x1024@1x.png', 1024]
];

// 目录名、旧版启动图标像素、自适应图标图层像素
const ANDROID_DENSITIES: Array<[string, number, number]> = [
  ['mipmap-mdpi', 48, 108],
  ['mipmap-hdpi', 72, 162],
  ['mipmap-xhdpi', 96, 216],
  ['mipmap-xxhdpi', 144, 324],
  ['mipmap-xxxhdpi', 192, 432]
];

const PLAY_STORE_SIZE = 512;
// 自适应图标的安全区：108dp 中间的 66dp
const SAFE_ZONE = 66 / 108;
// 旧版启动图标四周的留白
const LEGACY_INSET = 0.08;
const ROUND_INSET = 0.16;

// 自适应图标需要这个文件才能让前景、背景两层生效
const ADAPTIVE_XML = `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@mipmap/ic_launcher_background" />
    <foreground android:drawable="@mipmap/ic_launcher_foreground" />
</adaptive-icon>
`;

// opaque 为 true 时导出的 PNG 不带 alpha 通道
function createCanvas(size: number, opaque = false): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d', { alpha: !opaque });
  if (!context) throw new Error('浏览器不支持 Canvas');
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  return [canvas, context];
}

function loadImage(file: Blob): Promise<HTMLImageElement> {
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

// 等比缩放后居中放进正方形区域
function drawContained(context: CanvasRenderingContext2D, image: HTMLImageElement, size: number) {
  const scale = Math.min(size / image.naturalWidth, size / image.naturalHeight);
  const width = image.naturalWidth * scale;
  const height = image.naturalHeight * scale;
  context.drawImage(image, (size - width) / 2, (size - height) / 2, width, height);
}

// 逐级减半缩小，避免一次性大幅缩小产生锯齿
function downscale(source: HTMLCanvasElement, size: number, opaque = false): HTMLCanvasElement {
  let current = source;
  while (current.width / 2 >= size) {
    const half = current.width / 2;
    const [canvas, context] = createCanvas(half);
    context.drawImage(current, 0, 0, half, half);
    current = canvas;
  }
  const [canvas, context] = createCanvas(size, opaque);
  context.drawImage(current, 0, 0, size, size);
  return canvas;
}

// 把母版缩到画布的 ratio 比例后居中；round 为 true 时裁成圆形
function compose(
  size: number,
  background: string | null,
  master: HTMLCanvasElement,
  ratio: number,
  round = false
): HTMLCanvasElement {
  const [canvas, context] = createCanvas(size);
  if (background) {
    context.fillStyle = background;
    context.fillRect(0, 0, size, size);
  }
  const inner = Math.round(size * ratio);
  context.drawImage(downscale(master, inner), (size - inner) / 2, (size - inner) / 2, inner, inner);
  if (round) {
    context.globalCompositeOperation = 'destination-in';
    context.beginPath();
    context.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
    context.fill();
  }
  return canvas;
}

function toPng(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('生成图片失败'));
    }, 'image/png');
  });
}

export async function generateIcons(file: Blob, background: string): Promise<IconResult> {
  const image = await loadImage(file);
  const width = image.naturalWidth;
  const height = image.naturalHeight;
  if (!width || !height) throw new Error('图片无法读取，请换一张试试');

  // 带背景色的母版：用于不能透明的图标
  const [opaque, opaqueContext] = createCanvas(MASTER_SIZE);
  opaqueContext.fillStyle = background;
  opaqueContext.fillRect(0, 0, MASTER_SIZE, MASTER_SIZE);
  drawContained(opaqueContext, image, MASTER_SIZE);

  // 透明母版：用于安卓自适应图标的前景层
  const [clear, clearContext] = createCanvas(MASTER_SIZE);
  drawContained(clearContext, image, MASTER_SIZE);

  const files: IconFile[] = [];
  async function add(
    path: string,
    platform: Platform,
    group: string,
    size: number,
    canvas: HTMLCanvasElement
  ) {
    files.push({ path, platform, group, size, blob: await toPng(canvas) });
  }

  for (const [name, size] of IOS_ICONS) {
    // App Store 不接受带 alpha 通道的图标
    await add(`ios/${name}`, 'ios', 'iOS', size, downscale(opaque, size, true));
  }

  for (const [folder, legacy, adaptive] of ANDROID_DENSITIES) {
    await add(
      `android/${folder}/ic_launcher.png`,
      'android',
      'Android 旧版启动图标',
      legacy,
      compose(legacy, background, opaque, 1 - LEGACY_INSET * 2)
    );
    await add(
      `android/${folder}/ic_launcher_round.png`,
      'android',
      'Android 旧版启动图标',
      legacy,
      compose(legacy, background, opaque, 1 - ROUND_INSET * 2, true)
    );
    await add(
      `android/${folder}/ic_launcher_foreground.png`,
      'android',
      'Android 自适应图标',
      adaptive,
      compose(adaptive, null, clear, SAFE_ZONE)
    );
    const [layer, layerContext] = createCanvas(adaptive);
    layerContext.fillStyle = background;
    layerContext.fillRect(0, 0, adaptive, adaptive);
    await add(
      `android/${folder}/ic_launcher_background.png`,
      'android',
      'Android 自适应图标',
      adaptive,
      layer
    );
  }

  await add(
    'android/playstore-icon.png',
    'android',
    'Google Play',
    PLAY_STORE_SIZE,
    downscale(opaque, PLAY_STORE_SIZE)
  );

  return {
    files,
    extraFiles: [
      { path: 'android/mipmap-anydpi-v26/ic_launcher.xml', content: ADAPTIVE_XML }
    ],
    width,
    height
  };
}

export async function packZip(result: IconResult): Promise<Blob> {
  const entries: Record<string, Uint8Array> = {};
  for (const file of result.files) {
    entries[file.path] = new Uint8Array(await file.blob.arrayBuffer());
  }
  for (const file of result.extraFiles) {
    entries[file.path] = strToU8(file.content);
  }
  // PNG 本身已压缩，这里只打包不压缩
  return new Blob([zipSync(entries, { level: 0 })], { type: 'application/zip' });
}
