// 本页面的 Web Vitals 自测：用 PerformanceObserver 采集本页自己的 FCP / LCP / CLS / INP。
// 评级按官方阈值：好 / 需改进 / 差。

export type VitalId = 'FCP' | 'LCP' | 'CLS' | 'INP';

export type VitalRating = 'good' | 'needs-improvement' | 'poor' | 'pending' | 'unsupported';

export type Vital = {
  id: VitalId;
  label: string;
  value: number | null;
  /** 已格式化的数值 */
  text: string;
  rating: VitalRating;
  /** 等待中或不支持时的原因 */
  reason: string;
};

export type VitalsWatcher = {
  stop: () => void;
  /** 用当前已采集的数据重新回调一次 */
  refresh: () => void;
};

/** [好, 需改进] 的上限，超过第二个值算差 */
export const VITAL_LIMITS: Record<VitalId, [number, number]> = {
  FCP: [1800, 3000],
  LCP: [2500, 4000],
  CLS: [0.1, 0.25],
  INP: [200, 500]
};

export const VITAL_LABELS: Record<VitalId, string> = {
  FCP: '首次内容绘制 FCP',
  LCP: '最大内容绘制 LCP',
  CLS: '累积布局偏移 CLS',
  INP: '交互到下一次绘制 INP'
};

export const VITAL_RATING_WORDS: Record<VitalRating, string> = {
  good: '好',
  'needs-improvement': '需改进',
  poor: '差',
  pending: '等待中',
  unsupported: '不支持'
};

const ENTRY_TYPES: Record<VitalId, string> = {
  FCP: 'paint',
  LCP: 'largest-contentful-paint',
  CLS: 'layout-shift',
  INP: 'event'
};

const IDS: VitalId[] = ['FCP', 'LCP', 'CLS', 'INP'];

// lib.dom 里没有这些条目的完整类型，这里按规范补最小声明
type ShiftEntry = PerformanceEntry & {
  value?: number;
  hadRecentInput?: boolean;
};

type InteractionEntry = PerformanceEntry & {
  interactionId?: number;
};

type ObserverOptions = PerformanceObserverInit & {
  durationThreshold?: number;
};

export function rateVital(id: VitalId, value: number): 'good' | 'needs-improvement' | 'poor' {
  const [good, fair] = VITAL_LIMITS[id];
  if (value <= good) return 'good';
  if (value <= fair) return 'needs-improvement';
  return 'poor';
}

export function formatVital(id: VitalId, value: number): string {
  if (id === 'CLS') return value.toFixed(3);
  if (value >= 1000) return `${(value / 1000).toFixed(2)} s`;
  return `${Math.round(value)} ms`;
}

function supportedTypes(): readonly string[] {
  if (typeof PerformanceObserver === 'undefined') return [];
  const types = PerformanceObserver.supportedEntryTypes;
  return Array.isArray(types) ? types : [];
}

function pending(id: VitalId, reason: string): Vital {
  return { id, label: VITAL_LABELS[id], value: null, text: '—', rating: 'pending', reason };
}

function unsupported(id: VitalId, reason: string): Vital {
  return { id, label: VITAL_LABELS[id], value: null, text: '—', rating: 'unsupported', reason };
}

function measured(id: VitalId, value: number): Vital {
  return {
    id,
    label: VITAL_LABELS[id],
    value,
    text: formatVital(id, value),
    rating: rateVital(id, value),
    reason: ''
  };
}

/**
 * 开始采集；指标有更新时回调。返回的 stop 用于离开页面时停止观察。
 * FCP / LCP 取自导航开始，CLS 只统计用户输入之后的偏移，INP 需要页面上有真实交互。
 */
export function observeVitals(onChange: (vitals: Vital[]) => void): VitalsWatcher {
  const types = supportedTypes();
  const observers: PerformanceObserver[] = [];

  let fcp: number | null = null;
  let lcp: number | null = null;
  let clsMax = 0;
  let sessionValue = 0;
  let sessionStart = 0;
  let lastShift = 0;
  let eventEntries = 0;
  let interactionEntries = 0;
  const interactions = new Map<number, number>();

  const clsValue = (): number | null => (types.includes(ENTRY_TYPES.CLS) ? clsMax : null);

  const inpValue = (): number | null => {
    if (interactions.size === 0) return null;
    const durations = [...interactions.values()].sort((a, b) => b - a);
    // 交互少于 50 次时 INP 就是最慢的一次
    const index = Math.min(durations.length - 1, Math.floor(durations.length / 50));
    return durations[index];
  };

  const snapshot = (): Vital[] =>
    IDS.map((id) => {
      const type = ENTRY_TYPES[id];
      if (typeof PerformanceObserver === 'undefined') {
        return unsupported(id, '当前浏览器不支持 PerformanceObserver');
      }
      if (!types.includes(type)) return unsupported(id, `当前浏览器不支持 ${type} 条目`);

      if (id === 'FCP') {
        return fcp === null
          ? pending(id, '还没有首次内容绘制，页面可能仍在加载或一直在后台标签页')
          : measured(id, fcp);
      }
      if (id === 'LCP') {
        return lcp === null
          ? pending(id, '还没有最大内容绘制，页面可能仍在加载或一直在后台标签页')
          : measured(id, lcp);
      }
      if (id === 'CLS') {
        const value = clsValue();
        return value === null ? unsupported(id, '当前浏览器不支持 layout-shift 条目') : measured(id, value);
      }
      const value = inpValue();
      if (value !== null) return measured(id, value);
      if (eventEntries > 0 && interactionEntries === 0) {
        return unsupported(id, '当前浏览器的 event 条目没有 interactionId，无法计算 INP');
      }
      return pending(id, '还没有交互；在页面上点击或按键后更新');
    });

  const emit = () => onChange(snapshot());

  const watch = (type: string, handler: (entries: PerformanceEntry[]) => void, extra?: ObserverOptions) => {
    try {
      const observer = new PerformanceObserver((list) => handler(list.getEntries()));
      const options: ObserverOptions = { type, buffered: true, ...extra };
      observer.observe(options);
      observers.push(observer);
    } catch {
      // 个别浏览器接受参数但直接抛错，按不支持处理
    }
  };

  if (typeof PerformanceObserver !== 'undefined') {
    if (types.includes(ENTRY_TYPES.FCP)) {
      watch(ENTRY_TYPES.FCP, (entries) => {
        for (const entry of entries) {
          if (entry.name === 'first-contentful-paint') fcp = entry.startTime;
        }
        emit();
      });
    }

    if (types.includes(ENTRY_TYPES.LCP)) {
      watch(ENTRY_TYPES.LCP, (entries) => {
        for (const entry of entries) {
          // LCP 可能被后续更大的元素刷新，取最后一条
          lcp = entry.startTime;
        }
        emit();
      });
    }

    if (types.includes(ENTRY_TYPES.CLS)) {
      watch(ENTRY_TYPES.CLS, (entries) => {
        for (const entry of entries as ShiftEntry[]) {
          if (entry.hadRecentInput) continue;
          const value = typeof entry.value === 'number' ? entry.value : 0;
          const now = entry.startTime;
          // 会话窗口：间隔超过 1 秒或持续超过 5 秒就另开一段
          const fresh = sessionValue === 0 || now - lastShift > 1000 || now - sessionStart > 5000;
          if (fresh) {
            sessionValue = 0;
            sessionStart = now;
          }
          sessionValue += value;
          lastShift = now;
          if (sessionValue > clsMax) clsMax = sessionValue;
        }
        emit();
      });
    }

    if (types.includes(ENTRY_TYPES.INP)) {
      watch(
        ENTRY_TYPES.INP,
        (entries) => {
          for (const entry of entries as InteractionEntry[]) {
            eventEntries += 1;
            const id = typeof entry.interactionId === 'number' ? entry.interactionId : 0;
            // 0 表示不属于一次交互，例如滚动和悬停
            if (!id) continue;
            interactionEntries += 1;
            const previous = interactions.get(id) ?? 0;
            if (entry.duration > previous) interactions.set(id, entry.duration);
          }
          emit();
        },
        { durationThreshold: 16 }
      );
    }
  }

  emit();

  return {
    stop: () => {
      for (const observer of observers) observer.disconnect();
      observers.length = 0;
    },
    refresh: emit
  };
}
