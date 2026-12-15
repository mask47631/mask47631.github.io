import { useState } from 'react';
import { formatBulk, newRow, parseBulk } from '../../lib/api/kv';
import type { KeyValue } from '../../lib/api/types';

/** 请求头名称的候选项 */
export const HEADER_NAMES = [
  'Accept',
  'Accept-Language',
  'Authorization',
  'Cache-Control',
  'Content-Type',
  'If-Modified-Since',
  'If-None-Match',
  'X-API-Key',
  'X-CSRF-Token',
  'X-Request-ID',
  'X-Requested-With'
];

type Props = {
  rows: KeyValue[];
  onChange: (rows: KeyValue[]) => void;
  /** 同一页面有多个表格时，用来区分候选列表的 id */
  name: string;
  keyPlaceholder: string;
  valuePlaceholder: string;
  suggestions?: string[];
};

export default function KeyValueTable({
  rows,
  onChange,
  name,
  keyPlaceholder,
  valuePlaceholder,
  suggestions
}: Props) {
  // 批量编辑时保存文本内容；null 表示在逐行编辑
  const [bulk, setBulk] = useState<string | null>(null);
  const listId = suggestions ? `${name}-keys` : undefined;

  function update(id: string, patch: Partial<KeyValue>) {
    onChange(rows.map((row) => (row.id === id ? { ...row, ...patch } : row)));
  }

  if (bulk !== null) {
    return (
      <div className="api-bulk">
        <textarea
          className="api-text"
          value={bulk}
          onChange={(event) => setBulk(event.target.value)}
          spellCheck={false}
          placeholder="每行一条：键: 值；以 # 开头的行不发送"
        />
        <div className="api-row-actions">
          <button type="button" className="btn btn-small" onClick={() => setBulk(null)}>
            取消
          </button>
          <button
            type="button"
            className="btn btn-small btn-primary"
            onClick={() => {
              onChange(parseBulk(bulk, rows));
              setBulk(null);
            }}
          >
            完成
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="api-kv">
      {rows.map((row) => (
        <div className="api-kv-row" key={row.id}>
          <input
            type="checkbox"
            checked={row.enabled}
            onChange={(event) => update(row.id, { enabled: event.target.checked })}
            aria-label="启用这一行"
          />
          <input
            className="api-input api-kv-key"
            value={row.key}
            list={listId}
            onChange={(event) => update(row.id, { key: event.target.value })}
            placeholder={keyPlaceholder}
            spellCheck={false}
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
          />
          <input
            className="api-input api-kv-value"
            value={row.value}
            onChange={(event) => update(row.id, { value: event.target.value })}
            placeholder={valuePlaceholder}
            spellCheck={false}
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
          />
          <button
            type="button"
            className="api-icon-btn"
            onClick={() => onChange(rows.filter((item) => item.id !== row.id))}
            aria-label="删除这一行"
          >
            ×
          </button>
        </div>
      ))}
      {suggestions && (
        <datalist id={listId}>
          {suggestions.map((item) => (
            <option key={item} value={item} />
          ))}
        </datalist>
      )}
      <div className="api-row-actions">
        <button type="button" className="btn btn-small" onClick={() => onChange([...rows, newRow()])}>
          添加一行
        </button>
        <button type="button" className="btn btn-small" onClick={() => setBulk(formatBulk(rows))}>
          批量编辑
        </button>
        {rows.length > 0 && (
          <button type="button" className="btn btn-small" onClick={() => onChange([])}>
            清空
          </button>
        )}
      </div>
    </div>
  );
}
