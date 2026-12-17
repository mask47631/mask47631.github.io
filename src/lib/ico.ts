import { createCanvasContext, encodeCanvas, resizeCanvas } from './image';

/** favicon 常用尺寸 */
export const ICO_SIZES: number[] = [16, 32, 48, 64, 128, 256];

export type IcoImage = { size: number; data: Uint8Array };

export type Favicon = { size: number; path: string; blob: Blob };

export type FaviconSet = {
  /** 各尺寸的 PNG */
  pngs: Favicon[];
  /** 内嵌全部尺寸的 .ico */
  ico: Blob;
  /** .ico 的字节数 */
  icoBytes: number;
};

/**
 * 自写 ICO 文件：6 字节文件头 + 每个 16 字节目录项 + 各尺寸的 PNG 数据。
 * 目录项里的宽高各占 1 字节，256 写成 0。
 */
export function buildIco(images: IcoImage[]): Uint8Array<ArrayBuffer> {
  const headerSize = 6 + images.length * 16;
  let total = headerSize;
  for (const image of images) total += image.data.length;

  const bytes = new Uint8Array(total);
  const view = new DataView(bytes.buffer);
  // ICONDIR：保留字 0，类型 1（图标），图像数量
  view.setUint16(0, 0, true);
  view.setUint16(2, 1, true);
  view.setUint16(4, images.length, true);

  let offset = headerSize;
  images.forEach((image, index) => {
    const entry = 6 + index * 16;
    const side = image.size >= 256 ? 0 : image.size;
    bytes[entry] = side;
    bytes[entry + 1] = side;
    // 调色板颜色数、保留字
    bytes[entry + 2] = 0;
    bytes[entry + 3] = 0;
    // 颜色平面数、每像素位数
    view.setUint16(entry + 4, 1, true);
    view.setUint16(entry + 6, 32, true);
    view.setUint32(entry + 8, image.data.length, true);
    view.setUint32(entry + 12, offset, true);
    bytes.set(image.data, offset);
    offset += image.data.length;
  });

  return bytes;
}

/**
 * 把一张图等比缩放后居中放进各尺寸的正方形画布，输出 PNG 和一个多尺寸 .ico。
 * 透明区域保留，短边方向留白。
 */
export async function generateFavicons(
  source: HTMLCanvasElement,
  sizes: number[] = ICO_SIZES
): Promise<FaviconSet> {
  if (source.width < 1 || source.height < 1) throw new Error('图片无法读取，请换一张试试');

  const pngs: Favicon[] = [];
  const images: IcoImage[] = [];
  for (const size of sizes) {
    const scale = Math.min(size / source.width, size / source.height);
    const width = Math.max(1, Math.round(source.width * scale));
    const height = Math.max(1, Math.round(source.height * scale));
    const { canvas, context } = createCanvasContext(size, size);
    const scaled = resizeCanvas(source, width, height);
    context.drawImage(
      scaled,
      Math.round((size - width) / 2),
      Math.round((size - height) / 2),
      width,
      height
    );
    const blob = await encodeCanvas(canvas, 'image/png', 1);
    const data = new Uint8Array(await blob.arrayBuffer());
    pngs.push({ size, path: `favicon-${size}x${size}.png`, blob });
    images.push({ size, data });
  }

  const ico = buildIco(images);
  return {
    pngs,
    ico: new Blob([ico], { type: 'image/x-icon' }),
    icoBytes: ico.length
  };
}
