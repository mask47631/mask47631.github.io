import { useMemo, useState } from 'react';
import type { AuthMethod, ServerInfo } from '../../lib/shell/types';

type Props = {
  servers: ServerInfo[];
  /** 已经打开会话的服务器 id */
  openIds: string[];
  onConnect: (server: ServerInfo) => void;
  onAdd: () => void;
  onEdit: (server: ServerInfo) => void;
  onDelete: (server: ServerInfo) => void;
};

const AUTH_LABELS: Record<AuthMethod, string> = {
  password: '密码',
  key: '私钥',
  agent: '代理',
  keyboard: '交互'
};

export default function ServerPanel({ servers, openIds, onConnect, onAdd, onEdit, onDelete }: Props) {
  const [filter, setFilter] = useState('');

  // 按分组展示；没有分组的排在最前面
  const groups = useMemo(() => {
    const keyword = filter.trim().toLowerCase();
    const matched = keyword
      ? servers.filter((server) =>
          `${server.name} ${server.host} ${server.username} ${server.group} ${server.note}`
            .toLowerCase()
            .includes(keyword)
        )
      : servers;
    const map = new Map<string, ServerInfo[]>();
    for (const server of matched) {
      const items = map.get(server.group);
      if (items) items.push(server);
      else map.set(server.group, [server]);
    }
    return [...map.entries()];
  }, [servers, filter]);

  return (
    <div className="shell-panel">
      <div className="shell-panel-bar">
        <input
          className="shell-filter"
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
          placeholder="搜索服务器"
          aria-label="搜索服务器"
        />
        <button type="button" className="btn btn-small btn-primary" onClick={onAdd}>
          添加
        </button>
      </div>
      {groups.length === 0 ? (
        <p className="shell-empty">
          {servers.length === 0 ? '还没有服务器。点击“添加”保存第一台。' : '没有匹配的服务器。'}
        </p>
      ) : (
        <ul className="server-list">
          {groups.map(([group, items]) => (
            <li key={group}>
              {group && <h3 className="server-group">{group}</h3>}
              <ul>
                {items.map((server) => (
                  <li
                    className={openIds.includes(server.id) ? 'server-item is-open' : 'server-item'}
                    key={server.id}
                  >
                    <button
                      type="button"
                      className="server-main"
                      onClick={() => onConnect(server)}
                      title={`连接 ${server.username}@${server.host}:${server.port}`}
                    >
                      <span className="server-name">{server.name}</span>
                      <span className="server-addr">
                        {server.username}@{server.host}:{server.port}
                      </span>
                      <span className="server-tags">
                        {AUTH_LABELS[server.auth]}
                        {server.remember ? ' · 已存凭据' : ''}
                        {server.note ? ` · ${server.note}` : ''}
                      </span>
                    </button>
                    <span className="server-actions">
                      <button type="button" className="btn btn-small" onClick={() => onEdit(server)}>
                        编辑
                      </button>
                      <button type="button" className="btn btn-small" onClick={() => onDelete(server)}>
                        删除
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
