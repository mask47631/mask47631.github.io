/**
 * 音频处理的纯逻辑：解码、裁剪、淡入淡出、增益、归一化、单声道、变采样率、
 * 波形峰值和 16 位 PCM WAV 编码。不依赖 React；解码与变采样率用到浏览器的 Web Audio。
 */

/** 文件超过这个大小就提示用户 */
export const LARGE_AUDIO_BYTES = 100 * 1024 * 1024;
/** 解码后超过这么多采样点就提示用户（每点每声道 4 字节） */
export const LARGE_SAMPLE_COUNT = 30_000_000;
/** 可选的输出采样率；空串表示保持原样 */
export const SAMPLE_RATES: number[] = [8000, 11025, 16000, 22050, 32000, 44100, 48000];
/** 增益范围（分贝） */
export const MIN_GAIN_DB = -40;
export const MAX_GAIN_DB = 40;
/** 归一化的目标峰值，约 -1 dBFS */
export const NORMALIZE_PEAK = 0.89;

/** 一段音频：每条声道一个 Float32Array，采样值在 -1 到 1 之间（处理过程中可能超出） */
export type AudioData = {
  sampleRate: number;
  channels: Float32Array[];
};

/** 页面上全部可调参数；数值输入框用字符串保存，方便用户清空重写 */
export type AudioSettings = {
  trimStart: string;
  trimEnd: string;
  fadeIn: string;
  fadeOut: string;
  gainDb: string;
  normalize: boolean;
  mono: boolean;
  /** 空串表示保持原样 */
  sampleRate: string;
};

/** 校验过参数后得到的处理方案 */
export type AudioPlan = {
  start: number;
  end: number;
  fadeIn: number;
  fadeOut: number;
  gainDb: number;
  normalize: boolean;
  mono: boolean;
  /** null 表示保持原样 */
  sampleRate: number | null;
};

export type PlanResult = { ok: true; plan: AudioPlan } | { ok: false; error: string };

export type AudioStats = {
  /** 秒 */
  duration: number;
  sampleRate: number;
  channels: number;
  /** 最大绝对采样值 */
  peak: number;
  /** 峰值对应的分贝（满刻度为 0） */
  peakDb: number;
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** 把输入框里的数字转成数值；空串或非数字返回 null */
export function toNumber(text: string): number | null {
  const trimmed = text.trim();
  if (trimmed === '') return null;
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : null;
}

export function dbToGain(db: number): number {
  return Math.pow(10, db / 20);
}

export function gainToDb(gain: number): number {
  if (!(gain > 0)) return Number.NEGATIVE_INFINITY;
  return 20 * Math.log10(gain);
}

function frameCount(data: AudioData): number {
  return data.channels.length === 0 ? 0 : data.channels[0].length;
}

/** 最大绝对采样值 */
export function peakOf(data: AudioData): number {
  let peak = 0;
  for (const channel of data.channels) {
    for (let index = 0; index < channel.length; index += 1) {
      const value = channel[index] < 0 ? -channel[index] : channel[index];
      if (value > peak) peak = value;
    }
  }
  return peak;
}

export function statsOf(data: AudioData): AudioStats {
  const peak = peakOf(data);
  return {
    duration: data.sampleRate > 0 ? frameCount(data) / data.sampleRate : 0,
    sampleRate: data.sampleRate,
    channels: data.channels.length,
    peak,
    peakDb: gainToDb(peak)
  };
}

/** 把 File 解码成 PCM。注意：浏览器会把音频重采样到当前音频上下文的采样率 */
export async function decodeAudioFile(file: Blob): Promise<AudioData> {
  if (typeof AudioContext === 'undefined') {
    throw new Error('浏览器不支持 Web Audio，无法解码音频');
  }
  const context = new AudioContext();
  let buffer: AudioBuffer;
  try {
    buffer = await context.decodeAudioData(await file.arrayBuffer());
  } catch {
    throw new Error('这个音频浏览器无法解码，请换一个格式（常见的有 MP3、WAV、OGG、M4A、FLAC）');
  } finally {
    void context.close().catch(() => undefined);
  }
  const channels: Float32Array[] = [];
  for (let index = 0; index < buffer.numberOfChannels; index += 1) {
    channels.push(new Float32Array(buffer.getChannelData(index)));
  }
  if (channels.length === 0 || channels[0].length === 0) {
    throw new Error('音频里没有可用的采样');
  }
  return { sampleRate: buffer.sampleRate, channels };
}

/** 裁剪：保留 [start, end) 秒 */
export function trimAudio(data: AudioData, start: number, end: number): AudioData {
  const frames = frameCount(data);
  const from = clamp(Math.round(start * data.sampleRate), 0, frames);
  const to = clamp(Math.round(end * data.sampleRate), from, frames);
  return {
    sampleRate: data.sampleRate,
    channels: data.channels.map((channel) => channel.slice(from, to))
  };
}

/** 淡入淡出：开头 fadeIn 秒从 0 线性升到原值，结尾 fadeOut 秒线性降到 0 */
export function applyFade(data: AudioData, fadeIn: number, fadeOut: number): AudioData {
  const frames = frameCount(data);
  const inFrames = clamp(Math.round(fadeIn * data.sampleRate), 0, frames);
  const outFrames = clamp(Math.round(fadeOut * data.sampleRate), 0, frames);
  if (inFrames === 0 && outFrames === 0) return data;
  return {
    sampleRate: data.sampleRate,
    channels: data.channels.map((channel) => {
      const next = new Float32Array(channel);
      for (let index = 0; index < inFrames; index += 1) {
        next[index] *= index / inFrames;
      }
      for (let index = 0; index < outFrames; index += 1) {
        next[frames - 1 - index] *= index / outFrames;
      }
      return next;
    })
  };
}

/** 音量增益：乘以一个系数，不做限幅（导出时才截断） */
export function applyGain(data: AudioData, gain: number): AudioData {
  if (gain === 1) return data;
  return {
    sampleRate: data.sampleRate,
    channels: data.channels.map((channel) => {
      const next = new Float32Array(channel.length);
      for (let index = 0; index < channel.length; index += 1) {
        next[index] = channel[index] * gain;
      }
      return next;
    })
  };
}

/** 归一化：整体缩放，让峰值等于 target；整段静音时原样返回 */
export function normalizeAudio(data: AudioData, target: number = NORMALIZE_PEAK): AudioData {
  const peak = peakOf(data);
  if (!(peak > 0)) return data;
  return applyGain(data, target / peak);
}

/** 混成单声道：各声道取平均 */
export function mixToMono(data: AudioData): AudioData {
  if (data.channels.length <= 1) return data;
  const frames = frameCount(data);
  const mono = new Float32Array(frames);
  const scale = 1 / data.channels.length;
  for (const channel of data.channels) {
    for (let index = 0; index < frames; index += 1) {
      mono[index] += channel[index] * scale;
    }
  }
  return { sampleRate: data.sampleRate, channels: [mono] };
}

/** 变采样率：用浏览器的离线渲染做重采样，质量比手写插值好 */
export async function resampleAudio(data: AudioData, targetRate: number): Promise<AudioData> {
  if (targetRate === data.sampleRate) return data;
  const frames = frameCount(data);
  if (frames === 0) return data;
  if (typeof OfflineAudioContext === 'undefined') {
    throw new Error('浏览器不支持离线音频渲染，无法变采样率');
  }
  const length = Math.max(1, Math.round((frames * targetRate) / data.sampleRate));
  const context = new OfflineAudioContext(data.channels.length, length, targetRate);
  const buffer = context.createBuffer(data.channels.length, frames, data.sampleRate);
  data.channels.forEach((channel, index) => buffer.getChannelData(index).set(channel));
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.connect(context.destination);
  source.start();
  const rendered = await context.startRendering();
  const channels: Float32Array[] = [];
  for (let index = 0; index < rendered.numberOfChannels; index += 1) {
    channels.push(new Float32Array(rendered.getChannelData(index)));
  }
  return { sampleRate: rendered.sampleRate, channels };
}

/** 校验参数；没有问题返回方案，有问题返回中文提示 */
export function planAudio(source: AudioData, settings: AudioSettings): PlanResult {
  const duration = statsOf(source).duration;
  const start = toNumber(settings.trimStart);
  const end = toNumber(settings.trimEnd);
  if (start === null || end === null) {
    return { ok: false, error: '请填写裁剪的开始时间和结束时间（秒）' };
  }
  if (start < 0 || end > duration + 0.001 || start >= end) {
    return {
      ok: false,
      error: `裁剪范围要在 0 到 ${duration.toFixed(2)} 秒之间，且结束时间要大于开始时间`
    };
  }
  const fadeIn = toNumber(settings.fadeIn);
  const fadeOut = toNumber(settings.fadeOut);
  if (fadeIn === null || fadeOut === null || fadeIn < 0 || fadeOut < 0) {
    return { ok: false, error: '淡入、淡出时长要是不小于 0 的数字（秒）' };
  }
  const span = end - start;
  if (fadeIn > span || fadeOut > span) {
    return { ok: false, error: '淡入或淡出时长不能超过裁剪后的片段长度' };
  }
  const gainDb = toNumber(settings.gainDb);
  if (gainDb === null || gainDb < MIN_GAIN_DB || gainDb > MAX_GAIN_DB) {
    return { ok: false, error: `音量增益要在 ${MIN_GAIN_DB} 到 ${MAX_GAIN_DB} 分贝之间` };
  }
  let sampleRate: number | null = null;
  if (settings.sampleRate !== '') {
    const parsed = toNumber(settings.sampleRate);
    if (parsed === null || !SAMPLE_RATES.includes(parsed)) {
      return { ok: false, error: '请选择有效的输出采样率' };
    }
    sampleRate = parsed;
  }
  return {
    ok: true,
    plan: {
      start,
      end: Math.min(end, duration),
      fadeIn,
      fadeOut,
      gainDb,
      normalize: settings.normalize,
      mono: settings.mono,
      sampleRate
    }
  };
}

/** 按方案处理：裁剪 → 单声道 → 变采样率 → 淡入淡出 → 增益 → 归一化 */
export async function processAudio(source: AudioData, plan: AudioPlan): Promise<AudioData> {
  let data = trimAudio(source, plan.start, plan.end);
  if (plan.mono) data = mixToMono(data);
  if (plan.sampleRate !== null) data = await resampleAudio(data, plan.sampleRate);
  data = applyFade(data, plan.fadeIn, plan.fadeOut);
  data = applyGain(data, dbToGain(plan.gainDb));
  if (plan.normalize) data = normalizeAudio(data);
  return data;
}

function writeAscii(bytes: Uint8Array, offset: number, text: string): void {
  for (let index = 0; index < text.length; index += 1) {
    bytes[offset + index] = text.charCodeAt(index);
  }
}

/** 导出 16 位 PCM 的 WAV；超出 -1 到 1 的采样会被截断 */
export function encodeWav(data: AudioData): Uint8Array {
  const channelCount = data.channels.length;
  const frames = frameCount(data);
  const dataBytes = frames * channelCount * 2;
  const bytes = new Uint8Array(44 + dataBytes);
  const view = new DataView(bytes.buffer);
  writeAscii(bytes, 0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeAscii(bytes, 8, 'WAVE');
  writeAscii(bytes, 12, 'fmt ');
  view.setUint32(16, 16, true);
  // 1 表示未压缩的 PCM
  view.setUint16(20, 1, true);
  view.setUint16(22, channelCount, true);
  view.setUint32(24, data.sampleRate, true);
  view.setUint32(28, data.sampleRate * channelCount * 2, true);
  view.setUint16(32, channelCount * 2, true);
  view.setUint16(34, 16, true);
  writeAscii(bytes, 36, 'data');
  view.setUint32(40, dataBytes, true);

  let offset = 44;
  for (let frame = 0; frame < frames; frame += 1) {
    for (let channel = 0; channel < channelCount; channel += 1) {
      const sample = clamp(data.channels[channel][frame], -1, 1);
      view.setInt16(offset, Math.round(sample * 32767), true);
      offset += 2;
    }
  }
  return bytes;
}

/** 导出 WAV 会有多少字节（不实际编码） */
export function wavByteLength(data: AudioData): number {
  return 44 + frameCount(data) * data.channels.length * 2;
}

/** 画波形用：把整段音频平均分成 buckets 份，取每份里的最大绝对值 */
export function waveformPeaks(data: AudioData, buckets: number): Float32Array {
  const count = Math.max(1, Math.floor(buckets));
  const peaks = new Float32Array(count);
  const frames = frameCount(data);
  if (frames === 0) return peaks;
  const step = frames / count;
  for (let bucket = 0; bucket < count; bucket += 1) {
    const from = Math.floor(bucket * step);
    const to = Math.min(frames, Math.max(from + 1, Math.floor((bucket + 1) * step)));
    let peak = 0;
    for (const channel of data.channels) {
      for (let index = from; index < to; index += 1) {
        const value = channel[index] < 0 ? -channel[index] : channel[index];
        if (value > peak) peak = value;
      }
    }
    peaks[bucket] = peak;
  }
  return peaks;
}

/** 把 PCM 装进 AudioBuffer，用于试听 */
export function toAudioBuffer(data: AudioData, context: BaseAudioContext): AudioBuffer {
  const frames = frameCount(data);
  const buffer = context.createBuffer(data.channels.length, Math.max(1, frames), data.sampleRate);
  data.channels.forEach((channel, index) => buffer.getChannelData(index).set(channel));
  return buffer;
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

/** 秒数显示成「x.xx 秒」，超过一分钟时加上分钟 */
export function formatSeconds(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '—';
  if (seconds < 60) return `${seconds.toFixed(2)} 秒`;
  const minutes = Math.floor(seconds / 60);
  return `${minutes} 分 ${(seconds - minutes * 60).toFixed(2)} 秒`;
}

/** 分贝显示；负无穷显示成 -∞ */
export function formatDb(db: number): string {
  if (!Number.isFinite(db)) return '-∞ dBFS';
  return `${db.toFixed(1)} dBFS`;
}

/** 去掉路径和扩展名，作为输出文件名 */
export function baseName(name: string): string {
  const base = name.replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '').trim();
  return base === '' ? 'audio' : base;
}
