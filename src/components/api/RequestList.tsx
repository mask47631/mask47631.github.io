import { useMemo, useRef, useState } from 'react';
import type { RequestKind, SavedRequest } from '../../lib/api/types';
import { formatTime } from '../../lib/shell/format';

type Props = {
  /** 已经排好序的请求 */
  requests: SavedRequest[];
  currentId: string | null;
  /** 编辑器里当前请求自己起的名字；没起名的显示列表里保存的名字 */
  currentName: string;
  storageError: string;
  onSelect: (request: SavedRequest) => void;
  onNew: () => void;
  onPin: (id: string) => void;
  onDuplicate: (id: string) => void;
  onDelete: (request: SavedRequest) => void;
  onExport: () => void;
  onImport: (file: File) => void;
  onClear: () => void;
};

export default function RequestList({
  requests,
  currentId,
  currentName,
  storageError,
  onSelect,
  onNew,
  onPin,
  onDuplicate,
  onDelete,
  onExport,
  onImport,
  onClear
}: Props) {
  const [keyword, setKeyword] = useState('');
  const [kind, setKind] = useState<'all' | RequestKind>('all');
  const importRef = useRef<HTMLInputElement>(null);

  const visible = useMemo(() => {
    const word = keyword.trim().toLowerCase();
    return requests.filter((item) => {
      if (kind !== 'all' && item.kind !== kind) return false;
      if (!word) return true;
      const url = item.kind === 'ws' ? item.ws.url : item.http.url;
      return `${item.name} ${url}`.toLowerCase().includes(word);
    });
  }, [requests, keyword, kind]);

  return (
    <aside className="api-side">
      <div className="api-side-bar">
        <input
          className="api-input"
          value={keyword}
          onChange={(event) => setKeyword(event.target.value)}
          placeholder="搜索名称或地址"
          aria-label="搜索请求"
        />
        <button type="button" className="btn btn-small btn-primary" onClick={onNew}>
          新建
        </button>
      </div>
      <div className="api-seg is-full" role="group" aria-label="按类型筛选">
        <button type="button" className={kind === 'all' ? 'is-on' : ''} onClick={() => setKind('all')}>
          全部
        </button>
        <button type="button" className={kind === 'http' ? 'is-on' : ''} onClick={() => setKind('http')}>
          HTTP
        </button>
        <button type="button" className={kind === 'ws' ? 'is-on' : ''} onClick={() => setKind('ws')}>
          WebSocket
        </button>
      </div>

      {visible.length === 0 ? (
        <p className="api-empty">
          {requests.length === 0 ? '还没有请求。发送过的请求会自动保存在这里。' : '没有匹配的请求。'}
        </p>
      ) : (
        <ul className="api-list">
          {visible.map((item) => {
            const url = item.kind === 'ws' ? item.ws.url : item.http.url;
            const name = item.id === currentId && currentName ? currentName : item.name;
            return (
              <li
                className={`api-item${item.id === currentId ? ' is-active' : ''}${item.pinned ? ' is-pinned' : ''}`}
                key={item.id}
              >
                <button type="button" className="api-item-main" onClick={() => onSelect(item)}>
                  <span className={`api-badge is-${item.kind === 'ws' ? 'ws' : item.http.method.toLowerCase()}`}>
                    {item.kind === 'ws' ? 'WS' : item.http.method}
                  </span>
                  <span className="api-item-text">
                    <span className="api-item-name">{name}</span>
                    <span className="api-item-url">{url}</span>
                  </span>
                </button>
                <div className="api-item-foot">
                  <span className="api-item-time">{formatTime(item.updatedAt / 1000)}</span>
                  <span className="api-item-actions">
                    <button type="button" className="btn btn-small" onClick={() => onPin(item.id)}>
                      {item.pinned ? '取消置顶' : '置顶'}
                    </button>
                    <button type="button" className="btn btn-small" onClick={() => onDuplicate(item.id)}>
                      复制
                    </button>
                    <button type="button" className="btn btn-small" onClick={() => onDelete(item)}>
                      删除
                    </button>
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <div className="api-side-foot">
        <button type="button" className="btn btn-small" onClick={onExport} disabled={requests.length === 0}>
          导出
        </button>
        <button type="button" className="btn btn-small" onClick={() => importRef.current?.click()}>
          导入
        </button>
        <input
          ref={importRef}
          type="file"
          accept=".json,application/json"
          className="api-hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) onImport(file);
            // 同名文件再选一次也要触发 change
            event.target.value = '';
          }}
        />
        <button type="button" className="btn btn-small btn-danger" onClick={onClear} disabled={requests.length === 0}>
          清空
        </button>
      </div>
      {storageError && <p className="api-side-error">{storageError}</p>}
    </aside>
  );
}
