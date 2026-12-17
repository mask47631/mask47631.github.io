/**
 * GIF 合成的纯逻辑：GIF89a 编码（全局调色板量化 + LZW）、输出尺寸规划、
 * 图片读入与视频逐帧抓取。不依赖 React；读像素用到浏览器的 <video> 与 Canvas。
 */

/** 视频转 GIF 最多抓多少帧 */
export const MAX_FRAMES = 120;
/** 图片序列最多多少帧 */
export const MAX_IMAGE_FRAMES = 200;
/** 输出边长范围（像素） */
export const MIN_SIDE = 16;
export const MAX_SIDE = 1024;
/** 所有帧的像素总数上限；每像素 4 字节，超过就不处理，免得占满内存 */
export const MAX_TOTAL_PIXELS = 30_000_000;
/** 单帧延时范围（毫秒）。GIF 的延时单位是 1/100 秒，小于 20 毫秒多数浏览器会当成 100 毫秒 */
export const MIN_DELAY_MS = 20;
export const MAX_DELAY_MS = 60_000;
/** 视频片段最多处理多少秒 */
export const MAX_VIDEO_SECONDS = 30;
/** 视频文件超过这个大小就提示用户 */
export const LARGE_VIDEO_BYTES = 200 * 1024 * 1024;
/** 单张图片超过这个大小就不读入 */
export const MAX_IMAGE_BYTES = 40 * 1024 * 1024;
/** 定位视频某一帧最多等多久（毫秒） */
const SEEK_TIMEOUT_MS = 15_000;
/** 量化时最多采样多少个像素 */
const PALETTE_SAMPLES = 300_000;
/** alpha 低于这个值算透明 */
const ALPHA_LIMIT = 128;

/** 一帧 RGBA 像素，尺寸必须和输出画布一致 */
export type RgbaFrame = {
  width: number;
  height: number;
  data: Uint8ClampedArray;
  /** 这一帧显示多久（毫秒） */
  delayMs: number;
};

/** 输出尺寸方式：保持原比例（留空处透明），或统一裁成正方形 */
export type SizeMode = 'fit' | 'square';

/** 已读入内存的视频，close 之后就不能再用 */
export type OpenedVideo = {
  video: HTMLVideoElement;
  duration: number;
  width: number;
  height: number;
  close: () => void;
};

/** 视频抓帧方案：等间隔取 frameCount 帧，每帧显示 delayMs */
export type VideoGrabPlan = {
  start: number;
  end: number;
  /** 实际帧率，向上取整到方案算出的值 */
  fps: number;
  frameCount: number;
  delayMs: number;
};

/** 抓帧方案与给用户的说明（被截断的地方） */
export type VideoPlanResult =
  | { ok: true; plan: VideoGrabPlan; note: string }
  | { ok: false; error: string };

/** 递增的字节缓冲 */
class ByteWriter {
  private bytes: Uint8Array;
  private length = 0;

  constructor(capacity = 1 << 16) {
    this.bytes = new Uint8Array(capacity);
  }

  private ensure(extra: number): void {
    if (this.length + extra <= this.bytes.length) return;
    let size = this.bytes.length * 2;
    while (size < this.length + extra) size *= 2;
    const next = new Uint8Array(size);
    next.set(this.bytes.subarray(0, this.length));
    this.bytes = next;
  }

  byte(value: number): void {
    this.ensure(1);
    this.bytes[this.length] = value & 0xff;
    this.length += 1;
  }

  short(value: number): void {
    this.byte(value & 0xff);
    this.byte((value >> 8) & 0xff);
  }

  ascii(text: string): void {
    for (let index = 0; index < text.length; index += 1) {
      this.byte(text.charCodeAt(index));
    }
  }

  chunk(bytes: Uint8Array): void {
    this.ensure(bytes.length);
    this.bytes.set(bytes, this.length);
    this.length += bytes.length;
  }

  toUint8Array(): Uint8Array {
    return this.bytes.slice(0, this.length);
  }
}

type ColorEntry = { color: number; count: number };

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** 把延时毫秒换成 GIF 的 1/100 秒单位，并收进允许范围 */
export function delayToCentiseconds(ms: number): number {
  if (!Number.isFinite(ms)) return 10;
  return clamp(Math.round(clamp(ms, MIN_DELAY_MS, MAX_DELAY_MS) / 10), 2, 65535);
}

function hasTransparentPixel(frame: RgbaFrame): boolean {
  const { data } = frame;
  for (let offset = 3; offset < data.length; offset += 4) {
    if (data[offset] < ALPHA_LIMIT) return true;
  }
  return false;
}

/** 抽样的颜色直方图；像素太多时隔几个取一个 */
function collectColors(frames: RgbaFrame[], limit: number): ColorEntry[] {
  let total = 0;
  for (const frame of frames) total += frame.width * frame.height;
  const step = Math.max(1, Math.floor(total / limit));
  const histogram = new Map<number, number>();
  for (const frame of frames) {
    const { data } = frame;
    const count = frame.width * frame.height;
    for (let index = 0; index < count; index += step) {
      const offset = index * 4;
      if (data[offset + 3] < ALPHA_LIMIT) continue;
      const color = (data[offset] << 16) | (data[offset + 1] << 8) | data[offset + 2];
      histogram.set(color, (histogram.get(color) ?? 0) + 1);
    }
  }
  const entries: ColorEntry[] = [];
  histogram.forEach((count, color) => entries.push({ color, count }));
  return entries;
}

function channelOf(color: number, channel: number): number {
  return (color >> (16 - channel * 8)) & 0xff;
}

/** 中位切分：反复把范围最宽的一组颜色从中间切开，直到凑够颜色数 */
function medianCut(entries: ColorEntry[], maxColors: number): number[] {
  if (entries.length === 0) return [];
  const boxes: ColorEntry[][] = [entries];
  while (boxes.length < maxColors) {
    let target = -1;
    let targetRange = 0;
    let targetPixels = 0;
    let targetChannel = 0;
    for (let index = 0; index < boxes.length; index += 1) {
      const box = boxes[index];
      if (box.length < 2) continue;
      const low = [255, 255, 255];
      const high = [0, 0, 0];
      let pixels = 0;
      for (const entry of box) {
        pixels += entry.count;
        for (let channel = 0; channel < 3; channel += 1) {
          const value = channelOf(entry.color, channel);
          if (value < low[channel]) low[channel] = value;
          if (value > high[channel]) high[channel] = value;
        }
      }
      let channel = 0;
      let range = high[0] - low[0];
      for (let candidate = 1; candidate < 3; candidate += 1) {
        const value = high[candidate] - low[candidate];
        if (value > range) {
          range = value;
          channel = candidate;
        }
      }
      if (range === 0) continue;
      if (range > targetRange || (range === targetRange && pixels > targetPixels)) {
        target = index;
        targetRange = range;
        targetPixels = pixels;
        targetChannel = channel;
      }
    }
    if (target < 0) break;

    const box = boxes[target];
    box.sort((a, b) => channelOf(a.color, targetChannel) - channelOf(b.color, targetChannel));
    const half = targetPixels / 2;
    let accumulated = 0;
    let split = 1;
    for (let index = 0; index < box.length - 1; index += 1) {
      accumulated += box[index].count;
      split = index + 1;
      if (accumulated >= half) break;
    }
    boxes.splice(target, 1, box.slice(0, split), box.slice(split));
  }

  // 每组颜色取加权平均
  return boxes.map((box) => {
    let red = 0;
    let green = 0;
    let blue = 0;
    let pixels = 0;
    for (const entry of box) {
      red += channelOf(entry.color, 0) * entry.count;
      green += channelOf(entry.color, 1) * entry.count;
      blue += channelOf(entry.color, 2) * entry.count;
      pixels += entry.count;
    }
    const red8 = Math.round(red / pixels);
    const green8 = Math.round(green / pixels);
    const blue8 = Math.round(blue / pixels);
    return (red8 << 16) | (green8 << 8) | blue8;
  });
}

function nearestColor(
  palette: Uint8Array,
  colorCount: number,
  red: number,
  green: number,
  blue: number
): number {
  let best = 0;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (let index = 0; index < colorCount; index += 1) {
    const offset = index * 3;
    const dr = red - palette[offset];
    const dg = green - palette[offset + 1];
    const db = blue - palette[offset + 2];
    const distance = dr * dr + dg * dg + db * db;
    if (distance < bestDistance) {
      bestDistance = distance;
      best = index;
      if (distance === 0) break;
    }
  }
  return best;
}

/** 最近色缓存按 6 位每通道分桶，共 2 的 18 次方个桶 */
const CACHE_BITS = 6;
const CACHE_SIZE = 1 << (CACHE_BITS * 3);

/** 把一帧 RGBA 换成调色板索引；缓存按 6 位每通道分桶，同一桶里的颜色只查一次 */
function mapToPalette(
  frame: RgbaFrame,
  palette: Uint8Array,
  colorCount: number,
  transparentIndex: number,
  cache: Int16Array
): Uint8Array {
  const { data } = frame;
  const indexes = new Uint8Array(frame.width * frame.height);
  const shift = 8 - CACHE_BITS;
  for (let index = 0; index < indexes.length; index += 1) {
    const offset = index * 4;
    if (data[offset + 3] < ALPHA_LIMIT) {
      indexes[index] = transparentIndex;
      continue;
    }
    const red = data[offset];
    const green = data[offset + 1];
    const blue = data[offset + 2];
    const key = ((red >> shift) << (CACHE_BITS * 2)) | ((green >> shift) << CACHE_BITS) | (blue >> shift);
    let mapped = cache[key];
    if (mapped < 0) {
      mapped = nearestColor(palette, colorCount, red, green, blue);
      cache[key] = mapped;
    }
    indexes[index] = mapped;
  }
  return indexes;
}

/** LZW 字典用的开放寻址哈希表大小：最多 4096 个码字，取 4 倍留出空位 */
const HASH_SIZE = 1 << 14;
const MAX_CODE = 4096;

/**
 * LZW 压缩，直接把 GIF 的子块（每块最多 255 字节）写进 writer。
 * 码长规则要和标准解码器对上：发完一个码、准备把下一个码字写进字典之前，
 * 如果这个码字已经超出当前位宽能表示的范围，就先把位宽加一位。
 */
function lzwEncode(indexes: Uint8Array, minCodeSize: number, writer: ByteWriter): void {
  const clearCode = 1 << minCodeSize;
  const endCode = clearCode + 1;
  let nextCode = endCode + 1;
  let codeSize = minCodeSize + 1;
  // 存 key + 1，0 表示空位
  const keys = new Int32Array(HASH_SIZE);
  const codes = new Int32Array(HASH_SIZE);

  let bitBuffer = 0;
  let bitCount = 0;
  const block = new Uint8Array(255);
  let blockLength = 0;

  function flushBlock(): void {
    if (blockLength === 0) return;
    writer.byte(blockLength);
    writer.chunk(block.subarray(0, blockLength));
    blockLength = 0;
  }

  function emit(code: number): void {
    bitBuffer |= code << bitCount;
    bitCount += codeSize;
    while (bitCount >= 8) {
      block[blockLength] = bitBuffer & 0xff;
      blockLength += 1;
      if (blockLength === 255) flushBlock();
      bitBuffer >>>= 8;
      bitCount -= 8;
    }
  }

  function reset(): void {
    keys.fill(0);
    nextCode = endCode + 1;
    codeSize = minCodeSize + 1;
  }

  emit(clearCode);
  if (indexes.length > 0) {
    let prefix = indexes[0];
    for (let index = 1; index < indexes.length; index += 1) {
      const byte = indexes[index];
      const key = (prefix << 8) | byte;
      let slot = (Math.imul(key, 0x9e3779b1) >>> 0) & (HASH_SIZE - 1);
      let hit = -1;
      while (keys[slot] !== 0) {
        if (keys[slot] === key + 1) {
          hit = codes[slot];
          break;
        }
        slot = (slot + 1) & (HASH_SIZE - 1);
      }
      if (hit >= 0) {
        prefix = hit;
        continue;
      }
      emit(prefix);
      if (nextCode === MAX_CODE) {
        // 字典满了：发清除码重新开始
        emit(clearCode);
        reset();
      } else {
        if (nextCode >= 1 << codeSize && codeSize < 12) codeSize += 1;
        keys[slot] = key + 1;
        codes[slot] = nextCode;
        nextCode += 1;
      }
      prefix = byte;
    }
    emit(prefix);
  }
  emit(endCode);
  if (bitCount > 0) {
    block[blockLength] = bitBuffer & 0xff;
    blockLength += 1;
  }
  flushBlock();
  writer.byte(0);
}

/** NETSCAPE2.0 循环扩展；count 是第一遍之后再重复多少遍，0 表示无限循环 */
function writeLoopExtension(writer: ByteWriter, count: number): void {
  writer.byte(0x21);
  writer.byte(0xff);
  writer.byte(0x0b);
  writer.ascii('NETSCAPE2.0');
  writer.byte(0x03);
  writer.byte(0x01);
  writer.short(count);
  writer.byte(0x00);
}

/**
 * 把若干帧编码成 GIF89a。全部帧共用一张 256 色调色板；
 * 任何一帧带半透明像素时保留一个透明色。
 *
 * @param loop 0 表示无限循环；n 表示总共播放 n 遍（n 为 1 时不写循环扩展）
 */
export function encodeGif(frames: RgbaFrame[], loop: number): Uint8Array {
  if (frames.length === 0) throw new Error('没有可编码的帧');
  const { width, height } = frames[0];
  if (width < 1 || height < 1) throw new Error('输出尺寸无效');
  for (const frame of frames) {
    if (frame.width !== width || frame.height !== height) {
      throw new Error('所有帧的尺寸必须一致');
    }
    if (frame.data.length !== width * height * 4) {
      throw new Error('帧数据长度与尺寸不符');
    }
  }
  const repeat = Number.isFinite(loop) ? Math.max(0, Math.floor(loop)) : 0;

  const transparent = frames.some(hasTransparentPixel);
  const colors = medianCut(collectColors(frames, PALETTE_SAMPLES), transparent ? 255 : 256);
  const palette = new Uint8Array(256 * 3);
  colors.forEach((color, index) => {
    palette[index * 3] = (color >> 16) & 0xff;
    palette[index * 3 + 1] = (color >> 8) & 0xff;
    palette[index * 3 + 2] = color & 0xff;
  });
  const colorCount = Math.max(1, colors.length);
  const transparentIndex = transparent ? 255 : 0;
  const cache = new Int16Array(CACHE_SIZE).fill(-1);

  const writer = new ByteWriter();
  writer.ascii('GIF89a');
  writer.short(width);
  writer.short(height);
  // 全局调色板、256 色
  writer.byte(0xf7);
  writer.byte(0);
  writer.byte(0);
  writer.chunk(palette);
  if (repeat === 0) writeLoopExtension(writer, 0);
  else if (repeat > 1) writeLoopExtension(writer, repeat - 1);

  for (const frame of frames) {
    const indexes = mapToPalette(frame, palette, colorCount, transparentIndex, cache);
    // 图形控制扩展：处置方式 2（透明时恢复到背景）或 1，透明色标志
    writer.byte(0x21);
    writer.byte(0xf9);
    writer.byte(0x04);
    writer.byte((transparent ? 2 : 1) << 2 | (transparent ? 1 : 0));
    writer.short(delayToCentiseconds(frame.delayMs));
    writer.byte(transparent ? transparentIndex : 0);
    writer.byte(0x00);
    // 图像描述符：整幅画布，不带局部调色板
    writer.byte(0x2c);
    writer.short(0);
    writer.short(0);
    writer.short(width);
    writer.short(height);
    writer.byte(0x00);
    // 最小码长 8（256 色）
    writer.byte(0x08);
    lzwEncode(indexes, 8, writer);
  }
  writer.byte(0x3b);
  return writer.toUint8Array();
}

/** 所有帧加起来的像素数，用来判断会不会占满内存 */
export function totalPixels(frameCount: number, width: number, height: number): number {
  return frameCount * width * height;
}

/**
 * 按最长边缩到 side 算出画布尺寸；square 模式直接输出 side × side。
 * noUpscale 为真时，比 side 小的图片保持原尺寸。
 */
export function planOutputSize(
  sources: Array<{ width: number; height: number }>,
  side: number,
  mode: SizeMode,
  noUpscale: boolean
): { width: number; height: number } {
  const limit = clamp(Math.round(side), MIN_SIDE, MAX_SIDE);
  if (mode === 'square') return { width: limit, height: limit };
  let width = 1;
  let height = 1;
  for (const source of sources) {
    if (source.width < 1 || source.height < 1) continue;
    const longest = Math.max(source.width, source.height);
    const scale = noUpscale ? Math.min(1, limit / longest) : limit / longest;
    width = Math.max(width, Math.max(1, Math.round(source.width * scale)));
    height = Math.max(height, Math.max(1, Math.round(source.height * scale)));
  }
  return { width: Math.min(width, MAX_SIDE), height: Math.min(height, MAX_SIDE) };
}

function createCanvas(width: number, height: number): {
  canvas: HTMLCanvasElement;
  context: CanvasRenderingContext2D;
} {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('浏览器不支持 Canvas');
  if (canvas.width !== width || canvas.height !== height) {
    throw new Error('输出尺寸过大，浏览器无法处理');
  }
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  return { canvas, context };
}

/**
 * 把一个图像来源（<img> 或 <video>）画进目标尺寸并取出 RGBA 像素。
 * fit：等比缩放后居中，留空处保持透明；square：居中裁成正方形再铺满。
 */
export function frameFromSource(
  source: CanvasImageSource,
  sourceWidth: number,
  sourceHeight: number,
  target: { width: number; height: number },
  mode: SizeMode,
  delayMs: number
): RgbaFrame {
  const { canvas, context } = createCanvas(target.width, target.height);
  let sx = 0;
  let sy = 0;
  let sw = sourceWidth;
  let sh = sourceHeight;
  let dw = target.width;
  let dh = target.height;
  if (mode === 'square') {
    const side = Math.min(sourceWidth, sourceHeight);
    sx = Math.floor((sourceWidth - side) / 2);
    sy = Math.floor((sourceHeight - side) / 2);
    sw = side;
    sh = side;
  } else {
    const scale = Math.min(target.width / sourceWidth, target.height / sourceHeight);
    dw = Math.max(1, Math.round(sourceWidth * scale));
    dh = Math.max(1, Math.round(sourceHeight * scale));
  }
  const dx = Math.floor((target.width - dw) / 2);
  const dy = Math.floor((target.height - dh) / 2);
  context.clearRect(0, 0, target.width, target.height);
  context.drawImage(source, sx, sy, sw, sh, dx, dy, dw, dh);
  const image = context.getImageData(0, 0, target.width, target.height);
  // 画布用完即弃，画大图时不要留着
  canvas.width = 1;
  canvas.height = 1;
  return { width: target.width, height: target.height, data: image.data, delayMs };
}

/** 读入一张图片；读不了的格式抛中文错误。返回的 url 归调用方所有，用完要 revoke */
export function loadImageFile(
  file: Blob
): Promise<{ image: HTMLImageElement; url: string }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      if (image.naturalWidth < 1 || image.naturalHeight < 1) {
        URL.revokeObjectURL(url);
        reject(new Error('图片尺寸无效，请换一张'));
        return;
      }
      resolve({ image, url });
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('图片无法读取，请换一张试试'));
    };
    image.src = url;
  });
}

/** 载入视频并等首帧就绪；用完要调用 close 释放对象地址 */
export function openVideo(file: Blob): Promise<OpenedVideo> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'auto';
    video.muted = true;
    video.playsInline = true;
    const close = (): void => {
      video.removeAttribute('src');
      video.load();
      URL.revokeObjectURL(url);
    };
    video.onloadeddata = () => {
      video.onloadeddata = null;
      video.onerror = null;
      const duration = video.duration;
      const width = video.videoWidth;
      const height = video.videoHeight;
      if (!Number.isFinite(duration) || duration <= 0 || width < 1 || height < 1) {
        close();
        reject(new Error('视频信息读取失败，可能是不支持的格式或文件已损坏'));
        return;
      }
      resolve({ video, duration, width, height, close });
    };
    video.onerror = () => {
      close();
      reject(new Error('视频无法读取，请换一个浏览器能播放的视频'));
    };
    video.src = url;
  });
}

/**
 * 按起止时间、帧率和上限算抓帧方案。
 * 超出 120 帧或 30 秒的部分会被截掉，并在 note 里说明。
 */
export function planVideoGrab(
  duration: number,
  start: number,
  end: number,
  fps: number
): VideoPlanResult {
  if (!Number.isFinite(start) || !Number.isFinite(end)) {
    return { ok: false, error: '请填写有效的起止时间' };
  }
  if (start < 0 || end > duration + 0.01 || start >= end) {
    return {
      ok: false,
      error: `起止时间要在 0 到 ${duration.toFixed(2)} 秒之间，且结束时间要大于开始时间`
    };
  }
  if (!Number.isFinite(fps) || fps <= 0) {
    return { ok: false, error: '请填写有效的帧率' };
  }
  const notes: string[] = [];
  let from = start;
  let to = Math.min(end, duration);
  if (to - from > MAX_VIDEO_SECONDS) {
    to = from + MAX_VIDEO_SECONDS;
    notes.push(`片段超过 ${MAX_VIDEO_SECONDS} 秒，只处理前 ${MAX_VIDEO_SECONDS} 秒`);
  }
  const wanted = Math.max(1, Math.round((to - from) * fps));
  let frameCount = wanted;
  if (wanted > MAX_FRAMES) {
    frameCount = MAX_FRAMES;
    notes.push(`帧数超过 ${MAX_FRAMES}，已降到 ${MAX_FRAMES} 帧`);
  }
  const span = to - from;
  const delayMs = Math.max(MIN_DELAY_MS, Math.round(span / frameCount / 10) * 10);
  return {
    ok: true,
    plan: {
      start: from,
      end: to,
      fps: frameCount / span,
      frameCount,
      delayMs
    },
    note: notes.join('；')
  };
}

/** 定位到某一秒：设置 currentTime 后等 seeked 事件 */
function seekTo(video: HTMLVideoElement, time: number): Promise<void> {
  return new Promise((resolve, reject) => {
    // 已经停在这个位置时浏览器不会再发 seeked
    if (!video.seeking && Math.abs(video.currentTime - time) < 0.0005 && video.readyState >= 2) {
      resolve();
      return;
    }
    let timer = 0;
    const cleanup = (): void => {
      window.clearTimeout(timer);
      video.removeEventListener('seeked', onSeeked);
      video.removeEventListener('error', onError);
    };
    const onSeeked = (): void => {
      cleanup();
      resolve();
    };
    const onError = (): void => {
      cleanup();
      reject(new Error('视频定位失败，请换一个视频试试'));
    };
    timer = window.setTimeout(() => {
      cleanup();
      reject(new Error('视频定位超时，请换一个编码更简单的视频'));
    }, SEEK_TIMEOUT_MS);
    video.addEventListener('seeked', onSeeked);
    video.addEventListener('error', onError);
    video.currentTime = time;
  });
}

/**
 * 逐帧抓取：等间隔定位到片段里的每个时间点，定位完成后画到画布上。
 * 这是按时间点取帧，不是实时录屏，所以不会漏帧，但比播放一遍要慢。
 */
export async function grabVideoFrames(
  opened: OpenedVideo,
  plan: VideoGrabPlan,
  target: { width: number; height: number },
  mode: SizeMode,
  onProgress: (done: number, total: number) => void
): Promise<RgbaFrame[]> {
  const frames: RgbaFrame[] = [];
  const span = plan.end - plan.start;
  for (let index = 0; index < plan.frameCount; index += 1) {
    // 末尾留半步，避免正好落在片尾取不到画面
    const time = plan.start + (span * (index + 0.5)) / plan.frameCount;
    await seekTo(opened.video, time);
    frames.push(
      frameFromSource(opened.video, opened.width, opened.height, target, mode, plan.delayMs)
    );
    onProgress(index + 1, plan.frameCount);
    // 每抓一帧让出一次主线程，进度条才画得出来
    await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
  }
  return frames;
}

/** 触发浏览器下载，用完释放对象地址 */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename.replace(/[\\/:*?"<>|]/g, '_');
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

/** 去掉路径和扩展名，作为输出文件名 */
export function baseName(name: string): string {
  const base = name.replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '').trim();
  return base === '' ? 'animation' : base;
}

/** 把输入框里的数字转成数值；空串或非数字返回 null */
export function toNumber(text: string): number | null {
  const trimmed = text.trim();
  if (trimmed === '') return null;
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : null;
}
