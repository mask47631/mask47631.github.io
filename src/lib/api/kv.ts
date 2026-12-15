import type { KeyValue } from './types';

export function newId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}

export function newRow(key = '', value = ''): KeyValue {
  return { id: newId(), key, value, enabled: true };
}

/** 勾选且填了键的行才会发出去；键前后的空格去掉，值原样保留 */
export function activePairs(rows: KeyValue[]): Array<[string, string]> {
  return rows.filter((row) => row.enabled && row.key.trim() !== '').map((row) => [row.key.trim(), row.value]);
}

export function activeCount(rows: KeyValue[]): number {
  return rows.filter((row) => row.enabled && row.key.trim() !== '').length;
}

/** 批量编辑：每行“键: 值”，以 # 开头的行不发送 */
export function formatBulk(rows: KeyValue[]): string {
  return rows.map((row) => `${row.enabled ? '' : '#'}${row.key}: ${row.value}`).join('\n');
}

/** 解析批量编辑的内容；位置没变的行沿用原来的 id，避免输入框失去焦点 */
export function parseBulk(text: string, previous: KeyValue[] = []): KeyValue[] {
  return text
    .split(/\r?\n/)
    .filter((line) => line.trim() !== '')
    .map((line, index) => {
      const enabled = !line.trimStart().startsWith('#');
      const content = enabled ? line : line.slice(line.indexOf('#') + 1);
      const split = content.indexOf(':');
      return {
        id: previous[index]?.id ?? newId(),
        key: (split < 0 ? content : content.slice(0, split)).trim(),
        value: split < 0 ? '' : content.slice(split + 1).trim(),
        enabled
      };
    });
}
