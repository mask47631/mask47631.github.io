// 网络诊断：navigator.connection、已请求资源的 PerformanceResourceTiming、最近一次导航的 timing。
// 只读取浏览器已经记录的数据，不额外发请求。

export type ConnectionInfo = {
  supported: boolean;
  effectiveType: string;
  effectiveTypeLabel: string;
  /** 往返时延，毫秒 */
  rtt: number | null;
  /** 下行带宽估计，Mbps */
  downlink: number | null;
  saveData: boolean | null;
  /** 物理连接类型，只有部分 Android 浏览器提供 */
  type: string;
  reason: string;
};

export type ResourceTarget = {
  id: string;
  label: string;
  url: string;
};

export type ResourceTiming = {
  id: string;
  label: string;
  host: string;
  state: 'ok' | 'missing' | 'restricted';
  dns: number | null;
  tcp: number | null;
  tls: number | null;
  ttfb: number | null;
  total: number | null;
  protocol: string;
  note: string;
};

export type NavigationTiming = {
  type: string;
  protocol: string;
  redirect: number | null;
  dns: number | null;
  tcp: number | null;
  tls: number | null;
  ttfb: number | null;
  domInteractive: number | null;
  domContentLoaded: number | null;
  load: number | null;
  transferSize: number | null;
  decodedBodySize: number | null;
  restricted: boolean;
};

type NetworkInformationLike = {
  effectiveType?: string;
  rtt?: number;
  downlink?: number;
  saveData?: boolean;
  type?: string;
  addEventListener?: (type: string, listener: () => void) => void;
  removeEventListener?: (type: string, listener: () => void) => void;
};

const EFFECTIVE_TYPES: Record<string, string> = {
  'slow-2g': '极慢（slow-2g）',
  '2g': '2G',
  '3g': '3G',
  '4g': '4G'
};

const CONNECTION_TYPES: Record<string, string> = {
  bluetooth: '蓝牙',
  cellular: '蜂窝网络',
  ethernet: '有线网络',
  none: '无网络',
  wifi: 'Wi-Fi',
  wimax: 'WiMAX',
  other: '其他',
  unknown: '未知'
};

function finite(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function span(start: number, end: number): number | null {
  if (!(start > 0) || !(end >= start)) return null;
  return Math.round((end - start) * 10) / 10;
}

/** 从导航开始算起的时间点 */
function since(value: number): number | null {
  return value > 0 ? Math.round(value * 10) / 10 : null;
}

function connectionOf(): NetworkInformationLike | null {
  const value = (navigator as Navigator & { connection?: NetworkInformationLike }).connection;
  return value ?? null;
}

export function readConnection(): ConnectionInfo {
  const connection = connectionOf();
  if (!connection) {
    return {
      supported: false,
      effectiveType: '',
      effectiveTypeLabel: '未知',
      rtt: null,
      downlink: null,
      saveData: null,
      type: '',
      reason: '当前浏览器不提供 navigator.connection（Firefox 与 Safari 都没有）'
    };
  }

  const effectiveType = connection.effectiveType ?? '';
  const type = connection.type ?? '';
  return {
    supported: true,
    effectiveType,
    effectiveTypeLabel: EFFECTIVE_TYPES[effectiveType] ?? (effectiveType || '未知'),
    rtt: finite(connection.rtt),
    downlink: finite(connection.downlink),
    saveData: typeof connection.saveData === 'boolean' ? connection.saveData : null,
    type: CONNECTION_TYPES[type] ?? (type || '未提供'),
    reason: ''
  };
}

/** 网络切换时回调；浏览器不支持时返回空函数 */
export function watchConnection(onChange: () => void): () => void {
  const connection = connectionOf();
  if (!connection || typeof connection.addEventListener !== 'function') return () => undefined;
  connection.addEventListener('change', onChange);
  return () => {
    if (typeof connection.removeEventListener === 'function') {
      connection.removeEventListener('change', onChange);
    }
  };
}

export function msText(value: number | null): string {
  return value === null ? '—' : `${Math.round(value)} ms`;
}

/** 读取每个地址最近一次的资源计时；跨域且没有 Timing-Allow-Origin 时只有总耗时 */
export function readResourceTimings(targets: ResourceTarget[]): ResourceTiming[] {
  const entries = performance.getEntriesByType('resource');
  return targets.map((target) => {
    const base = {
      id: target.id,
      label: target.label,
      host: (() => {
        try {
          return new URL(target.url).host;
        } catch {
          return target.url;
        }
      })()
    };

    let latest: PerformanceResourceTiming | null = null;
    for (const entry of entries) {
      if (entry.name === target.url) latest = entry as PerformanceResourceTiming;
    }

    if (!latest) {
      return {
        ...base,
        state: 'missing' as const,
        dns: null,
        tcp: null,
        tls: null,
        ttfb: null,
        total: null,
        protocol: '',
        note: '没有资源计时记录，请求可能没有发出或被浏览器拦截'
      };
    }

    const total = finite(latest.duration);
    const restricted =
      latest.domainLookupStart === 0 && latest.connectStart === 0 && latest.requestStart === 0;
    if (restricted) {
      return {
        ...base,
        state: 'restricted' as const,
        dns: null,
        tcp: null,
        tls: null,
        ttfb: null,
        total,
        protocol: latest.nextHopProtocol || '',
        note: '跨域资源没有开放 Timing-Allow-Origin，只有总耗时'
      };
    }

    return {
      ...base,
      state: 'ok' as const,
      dns: span(latest.domainLookupStart, latest.domainLookupEnd),
      tcp: span(latest.connectStart, latest.connectEnd),
      tls: latest.secureConnectionStart > 0 ? span(latest.secureConnectionStart, latest.connectEnd) : null,
      ttfb: span(latest.requestStart, latest.responseStart),
      total,
      protocol: latest.nextHopProtocol || '',
      note: latest.connectStart === 0 ? '连接已复用，没有重新建立连接' : ''
    };
  });
}

const NAVIGATION_TYPES: Record<string, string> = {
  navigate: '普通导航',
  reload: '重新加载',
  back_forward: '前进 / 后退',
  prerender: '预渲染'
};

/** 最近一次导航的 timing；取不到时返回 null */
export function readNavigationTiming(): NavigationTiming | null {
  const entry = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
  if (!entry) return null;

  const restricted = entry.domainLookupStart === 0 && entry.connectStart === 0 && entry.requestStart === 0;
  return {
    type: NAVIGATION_TYPES[entry.type] ?? entry.type,
    protocol: entry.nextHopProtocol || '',
    redirect: restricted ? null : span(entry.redirectStart, entry.redirectEnd),
    dns: restricted ? null : span(entry.domainLookupStart, entry.domainLookupEnd),
    tcp: restricted ? null : span(entry.connectStart, entry.connectEnd),
    tls:
      restricted || !(entry.secureConnectionStart > 0)
        ? null
        : span(entry.secureConnectionStart, entry.connectEnd),
    ttfb: restricted ? null : span(entry.requestStart, entry.responseStart),
    domInteractive: since(entry.domInteractive),
    domContentLoaded: since(entry.domContentLoadedEventEnd),
    load: since(entry.loadEventEnd),
    transferSize: finite(entry.transferSize),
    decodedBodySize: finite(entry.decodedBodySize),
    restricted
  };
}

export function bytesText(value: number | null): string {
  if (value === null) return '—';
  if (value < 1024) return `${Math.round(value)} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / 1024 / 1024).toFixed(2)} MB`;
}
