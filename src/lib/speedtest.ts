/**
 * 网速测试：通过 speed.cloudflare.com 的公开测速端点测量延迟、抖动、
 * 下载与上传速度。请求由浏览器直接发往 Cloudflare。
 */

export const SPEED_DOWN_URL = 'https://speed.cloudflare.com/__down';
export const SPEED_UP_URL = 'https://speed.cloudflare.com/__up';

export type SpeedProfile = {
  id: 'quick' | 'standard' | 'full';
  label: string;
  downloadBytes: number;
  uploadBytes: number;
};

export const SPEED_PROFILES: SpeedProfile[] = [
  { id: 'quick', label: '快速（10 MB / 5 MB）', downloadBytes: 10e6, uploadBytes: 5e6 },
  { id: 'standard', label: '标准（25 MB / 10 MB）', downloadBytes: 25e6, uploadBytes: 10e6 },
  { id: 'full', label: '完整（50 MB / 25 MB）', downloadBytes: 50e6, uploadBytes: 25e6 }
];

export type PingSummary = {
  samples: number[];
  avg: number;
  min: number;
  /** 相邻两次延迟差的平均绝对值，越小越稳定 */
  jitter: number;
};

export type SpeedProgress = {
  loaded: number;
  total: number;
  mbps: number;
};

export type SpeedResult = {
  bytes: number;
  seconds: number;
  mbps: number;
};

export type ServerInfo = {
  colo: string;
  city: string;
  country: string;
  asn: string;
  clientIp: string;
};

export function isAbortError(cause: unknown): boolean {
  return cause instanceof DOMException && cause.name === 'AbortError';
}

export function mbpsOf(bytes: number, seconds: number): number {
  if (seconds <= 0) return 0;
  return (bytes * 8) / seconds / 1e6;
}

export async function fetchServerInfo(signal?: AbortSignal): Promise<ServerInfo> {
  const response = await fetch(`${SPEED_DOWN_URL}?bytes=0&r=${Math.random()}`, {
    signal,
    cache: 'no-store'
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  await response.arrayBuffer();
  // 响应里同时有 colo / city / asn 等头和 cf-meta-* 头，但跨域时浏览器只能读到
  // Access-Control-Expose-Headers 里列出的部分（目前实际可用的是 cf-meta-ip）。
  return {
    colo: response.headers.get('cf-meta-colo') ?? response.headers.get('colo') ?? '',
    city: response.headers.get('cf-meta-city') ?? response.headers.get('city') ?? '',
    country: response.headers.get('cf-meta-country') ?? response.headers.get('country') ?? '',
    asn: response.headers.get('cf-meta-asn') ?? response.headers.get('asn') ?? '',
    clientIp: response.headers.get('cf-meta-ip') ?? ''
  };
}

export function summarizePing(samples: number[]): PingSummary {
  if (samples.length === 0) return { samples: [], avg: 0, min: 0, jitter: 0 };
  const avg = samples.reduce((sum, value) => sum + value, 0) / samples.length;
  const min = Math.min(...samples);
  let jitter = 0;
  if (samples.length > 1) {
    let total = 0;
    for (let i = 1; i < samples.length; i += 1) total += Math.abs(samples[i] - samples[i - 1]);
    jitter = total / (samples.length - 1);
  }
  return { samples, avg, min, jitter };
}

/** 连续请求 0 字节，测量往返延迟（毫秒） */
export async function measurePing(
  count: number,
  signal?: AbortSignal,
  onSample?: (samples: number[]) => void
): Promise<PingSummary> {
  const samples: number[] = [];
  for (let i = 0; i < count; i += 1) {
    if (signal?.aborted) throw new DOMException('已取消', 'AbortError');
    const started = performance.now();
    const response = await fetch(`${SPEED_DOWN_URL}?bytes=0&r=${Math.random()}`, {
      signal,
      cache: 'no-store'
    });
    await response.arrayBuffer();
    if (!response.ok) throw new Error(`延迟测试失败：HTTP ${response.status}`);
    samples.push(performance.now() - started);
    onSample?.([...samples]);
  }
  return summarizePing(samples);
}

/** 下载指定字节数并统计速度；有流式进度时按接收到的字节更新 */
export async function measureDownload(
  bytes: number,
  onProgress?: (progress: SpeedProgress) => void,
  signal?: AbortSignal
): Promise<SpeedResult> {
  const started = performance.now();
  const response = await fetch(`${SPEED_DOWN_URL}?bytes=${Math.floor(bytes)}&r=${Math.random()}`, {
    signal,
    cache: 'no-store'
  });
  if (!response.ok) throw new Error(`下载测试失败：HTTP ${response.status}`);
  const total = Number(response.headers.get('content-length')) || bytes;

  let loaded = 0;
  let transferStart = 0;
  if (response.body) {
    const reader = response.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        if (transferStart === 0) transferStart = performance.now();
        loaded += value.byteLength;
        const seconds = (performance.now() - (transferStart || started)) / 1000;
        onProgress?.({ loaded, total, mbps: mbpsOf(loaded, seconds) });
      }
    }
  } else {
    const buffer = await response.arrayBuffer();
    loaded = buffer.byteLength;
    transferStart = started;
  }
  const end = performance.now();
  const seconds = (end - (transferStart || started)) / 1000;
  return { bytes: loaded, seconds, mbps: mbpsOf(loaded, seconds) };
}

/** 生成不带压缩规律的随机数据，避免上传时被中间层压缩影响结果 */
function randomPayload(bytes: number): Uint8Array<ArrayBuffer> {
  const data = new Uint8Array(bytes);
  const chunk = 65536;
  for (let offset = 0; offset < bytes; offset += chunk) {
    const size = Math.min(chunk, bytes - offset);
    crypto.getRandomValues(data.subarray(offset, offset + size));
  }
  return data;
}

/** 上传指定字节数；用 XHR 以便拿到上传进度 */
export function measureUpload(
  bytes: number,
  onProgress?: (progress: SpeedProgress) => void,
  signal?: AbortSignal
): Promise<SpeedResult> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('已取消', 'AbortError'));
      return;
    }
    const xhr = new XMLHttpRequest();
    let started = 0;
    let lastLoaded = 0;
    xhr.open('POST', `${SPEED_UP_URL}?r=${Math.random()}`);
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    xhr.upload.onloadstart = () => {
      started = performance.now();
    };
    xhr.upload.onprogress = (event) => {
      if (!event.lengthComputable) return;
      lastLoaded = event.loaded;
      const seconds = (performance.now() - started) / 1000;
      onProgress?.({ loaded: event.loaded, total: event.total, mbps: mbpsOf(event.loaded, seconds) });
    };
    xhr.onload = () => {
      if (xhr.status < 200 || xhr.status >= 300) {
        reject(new Error(`上传测试失败：HTTP ${xhr.status}`));
        return;
      }
      const seconds = (performance.now() - started) / 1000;
      resolve({ bytes: lastLoaded || bytes, seconds, mbps: mbpsOf(bytes, seconds) });
    };
    xhr.onerror = () => reject(new Error('上传测试失败：网络错误或跨域被拒绝。'));
    xhr.onabort = () => reject(new DOMException('已取消', 'AbortError'));
    signal?.addEventListener('abort', () => xhr.abort(), { once: true });

    try {
      xhr.send(randomPayload(bytes));
    } catch (cause) {
      reject(cause instanceof Error ? cause : new Error('上传测试失败。'));
    }
  });
}
