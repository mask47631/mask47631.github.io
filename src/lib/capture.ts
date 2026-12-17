/**
 * 录制与拍照的纯逻辑：能力检测、录制格式、错误提示、文件名、音量与截帧。
 * 不依赖 React，页面只负责界面和状态。
 */

/** 三种采集方式 */
export type CaptureKind = 'screen' | 'audio' | 'camera';

/** MediaRecorder 选中的格式 */
export type RecorderFormat = {
  mimeType: string;
  /** 下载文件用的扩展名，不带点 */
  extension: string;
};

/** 摄像头列表里的一项 */
export type CameraDevice = {
  id: string;
  label: string;
};

/** 浏览器对三种采集方式的支持情况 */
export type MediaSupport = {
  /** 页面是否处于安全上下文（HTTPS 或 localhost），否则浏览器不提供媒体设备接口 */
  secure: boolean;
  screen: boolean;
  audio: boolean;
  camera: boolean;
};

/** 照片导出格式 */
export type PhotoFormat = 'image/png' | 'image/jpeg';

/** 多路音轨混成一路的结果 */
export type AudioMixer = {
  /** 只含一条混音后的音轨 */
  stream: MediaStream;
  /** 用完关闭音频上下文 */
  close: () => void;
};

// 带音轨的录屏格式，优先 WebM
const VIDEO_WITH_AUDIO = [
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
  'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
  'video/mp4'
];

// 没有音轨时的录屏格式
const VIDEO_ONLY = [
  'video/webm;codecs=vp9',
  'video/webm;codecs=vp8',
  'video/webm',
  'video/mp4'
];

const AUDIO_ONLY = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/mp4;codecs=mp4a.40.2',
  'audio/mp4',
  'audio/ogg;codecs=opus'
];

function pad2(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

/** 检测浏览器支持哪些采集方式 */
export function mediaSupport(): MediaSupport {
  // 非安全上下文里 navigator.mediaDevices 是 undefined
  const devices: MediaDevices | undefined = navigator.mediaDevices;
  const recorder = typeof MediaRecorder === 'function';
  const secure = window.isSecureContext === true;
  const userMedia = secure && typeof devices?.getUserMedia === 'function';
  return {
    secure,
    screen: secure && typeof devices?.getDisplayMedia === 'function' && recorder,
    audio: userMedia && recorder && typeof AudioContext === 'function',
    camera: userMedia
  };
}

/** 浏览器不支持时给用户看的说明 */
export function unsupportedText(kind: CaptureKind, support: MediaSupport): string {
  if (!support.secure) {
    return '当前页面不是安全上下文（需要 HTTPS 或 localhost），浏览器不提供屏幕录制、录音和摄像头接口。';
  }
  if (kind === 'screen') return '当前浏览器不支持屏幕录制（需要 getDisplayMedia 和 MediaRecorder）。';
  if (kind === 'audio') return '当前浏览器不支持录音（需要 getUserMedia、MediaRecorder 和 Web Audio）。';
  return '当前浏览器不支持拍照（需要 getUserMedia）。';
}

/** 从 MIME 类型得到文件扩展名 */
export function extensionForMime(mimeType: string): string {
  const type = mimeType.split(';')[0].trim().toLowerCase();
  if (type === 'video/mp4' || type === 'audio/mp4') return 'mp4';
  if (type === 'video/ogg' || type === 'audio/ogg') return 'ogg';
  return 'webm';
}

/**
 * 按 MediaRecorder.isTypeSupported 挑一个能用的格式，优先 WebM。
 * 都不在候选里时返回 null，交给浏览器用默认格式。
 */
export function pickRecorderFormat(kind: 'video' | 'audio', hasAudio = true): RecorderFormat | null {
  if (typeof MediaRecorder !== 'function' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return null;
  }
  const candidates = kind === 'audio' ? AUDIO_ONLY : hasAudio ? VIDEO_WITH_AUDIO : VIDEO_ONLY;
  for (const mimeType of candidates) {
    if (MediaRecorder.isTypeSupported(mimeType)) {
      return { mimeType, extension: extensionForMime(mimeType) };
    }
  }
  return null;
}

/** 异常的 name 属性，取不到时为空字符串 */
export function mediaErrorName(cause: unknown): string {
  if (typeof cause === 'object' && cause !== null && 'name' in cause) {
    const name = (cause as { name: unknown }).name;
    if (typeof name === 'string') return name;
  }
  return '';
}

function mediaErrorMessage(cause: unknown): string {
  if (cause instanceof Error && cause.message) return cause.message;
  if (typeof cause === 'string' && cause) return cause;
  return '';
}

/** 把权限被拒绝、用户取消、设备被占用等异常转成中文提示 */
export function describeMediaError(cause: unknown, kind: CaptureKind): string {
  const device = kind === 'audio' ? '麦克风' : '摄像头';
  switch (mediaErrorName(cause)) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
    case 'SecurityError':
      if (kind === 'screen') {
        return '没有获得屏幕录制权限：你在浏览器的共享窗口里取消了，或浏览器拒绝了这次请求。';
      }
      return `${device}权限被拒绝。请在浏览器地址栏的权限设置里允许访问${device}后重试。`;
    case 'NotFoundError':
    case 'DevicesNotFoundError':
      return kind === 'screen' ? '没有可用的屏幕来源。' : `没有找到可用的${device}。`;
    case 'NotReadableError':
    case 'TrackStartError':
      return kind === 'screen' ? '屏幕内容无法读取，请重试。' : `${device}无法启动，可能被其他程序占用。`;
    case 'OverconstrainedError':
    case 'ConstraintNotSatisfiedError':
      return '所选的摄像头不可用。';
    case 'AbortError':
      return kind === 'screen' ? '屏幕共享已取消。' : `${device}启动被中断，请重试。`;
    case 'NotSupportedError':
      return '当前浏览器不支持这种录制方式。';
    case 'TypeError':
      return '浏览器不接受这次请求的参数。';
    default: {
      const message = mediaErrorMessage(cause);
      return message ? `操作失败：${message}` : '操作失败，请重试。';
    }
  }
}

/** 毫秒时长写成 mm:ss，超过一小时写成 hh:mm:ss */
export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const seconds = total % 60;
  const minutes = Math.floor(total / 60) % 60;
  const hours = Math.floor(total / 3600);
  if (hours > 0) return `${hours}:${pad2(minutes)}:${pad2(seconds)}`;
  return `${pad2(minutes)}:${pad2(seconds)}`;
}

/** 字节数写成 B / KB / MB */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** 下载文件名，例如 screen-20261217-093012.webm */
export function buildFileName(prefix: string, extension: string, date: Date = new Date()): string {
  const day = `${date.getFullYear()}${pad2(date.getMonth() + 1)}${pad2(date.getDate())}`;
  const time = `${pad2(date.getHours())}${pad2(date.getMinutes())}${pad2(date.getSeconds())}`;
  return `${prefix}-${day}-${time}.${extension}`;
}

/** 停止流里的所有轨道，释放摄像头、麦克风和屏幕共享 */
export function stopStream(stream: MediaStream | null): void {
  if (!stream) return;
  for (const track of stream.getTracks()) track.stop();
}

/**
 * 把多路音轨混成一路。
 * 一个 MediaStream 里有两条以上音轨时，MediaRecorder 未必都能录进去，所以先混音。
 */
export function mixAudioTracks(tracks: MediaStreamTrack[]): AudioMixer | null {
  if (tracks.length === 0) return null;
  const context = new AudioContext();
  const destination = context.createMediaStreamDestination();
  for (const track of tracks) {
    const source = context.createMediaStreamSource(new MediaStream([track]));
    source.connect(destination);
  }
  return {
    stream: destination.stream,
    close: () => {
      void context.close();
    }
  };
}

/** 读当前音量，返回 0 到 1 之间的值 */
export function readLevel(analyser: AnalyserNode, buffer: Uint8Array<ArrayBuffer>): number {
  analyser.getByteTimeDomainData(buffer);
  let sum = 0;
  for (let index = 0; index < buffer.length; index += 1) {
    const sample = (buffer[index] - 128) / 128;
    sum += sample * sample;
  }
  const rms = Math.sqrt(sum / buffer.length);
  // 普通说话音量约 0.05 到 0.2，放大三倍让音量条更直观
  return Math.min(1, rms * 3);
}

/** 把视频当前画面画到画布上，尺寸是视频的实际分辨率；mirror 为真时左右翻转 */
export function grabFrame(video: HTMLVideoElement, mirror: boolean): HTMLCanvasElement {
  const width = video.videoWidth;
  const height = video.videoHeight;
  if (width === 0 || height === 0) throw new Error('摄像头画面还没准备好');
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('浏览器不支持 Canvas');
  if (mirror) {
    context.translate(width, 0);
    context.scale(-1, 1);
  }
  context.drawImage(video, 0, 0, width, height);
  return canvas;
}

/** 画布导出成图片；JPEG 用 quality 控制体积，PNG 忽略它 */
export function canvasToBlob(
  canvas: HTMLCanvasElement,
  type: PhotoFormat,
  quality?: number
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('图片导出失败'));
      },
      type,
      quality
    );
  });
}

/** 列出摄像头；没有权限时标签为空，用序号代替 */
export async function listCameras(): Promise<CameraDevice[]> {
  const devices: MediaDevices | undefined = navigator.mediaDevices;
  if (typeof devices?.enumerateDevices !== 'function') return [];
  const all = await devices.enumerateDevices();
  return all
    .filter((device) => device.kind === 'videoinput')
    .map((device, index) => ({
      id: device.deviceId,
      label: device.label || `摄像头 ${index + 1}`
    }));
}

/** 用 Blob + <a download> 下载，地址用完即释放 */
export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
