import { useMemo, useState, type FormEvent } from 'react';
import type { QuickCommand } from '../../lib/shell/types';

type Draft = { id: string | null; name: string; command: string; group: string };

type Props = {
  commands: QuickCommand[];
  runOnClick: boolean;
  onToggleRunOnClick: (value: boolean) => void;
  onRun: (command: QuickCommand, execute: boolean) => void;
  onAdd: (command: Omit<QuickCommand, 'id'>) => void;
  onUpdate: (command: QuickCommand) => void;
  onDelete: (id: string) => void;
  onMove: (id: string, delta: -1 | 1) => void;
};

export default function CommandPanel({
  commands,
  runOnClick,
  onToggleRunOnClick,
  onRun,
  onAdd,
  onUpdate,
  onDelete,
  onMove
}: Props) {
  const [filter, setFilter] = useState('');
  const [draft, setDraft] = useState<Draft | null>(null);
  const editingId = draft?.id ?? null;

  const groups = useMemo(() => {
    const keyword = filter.trim().toLowerCase();
    const matched = keyword
      ? commands.filter((command) => `${command.name} ${command.command} ${command.group}`.toLowerCase().includes(keyword))
      : commands;
    const map = new Map<string, QuickCommand[]>();
    for (const command of matched) {
      const items = map.get(command.group);
      if (items) items.push(command);
      else map.set(command.group, [command]);
    }
    return [...map.entries()];
  }, [commands, filter]);

  function save(event: FormEvent) {
    event.preventDefault();
    if (!draft || !draft.command.trim()) return;
    const item = {
      name: draft.name.trim() || draft.command.trim().slice(0, 24),
      command: draft.command.trim(),
      group: draft.group.trim()
    };
    if (draft.id) onUpdate({ id: draft.id, ...item });
    else onAdd(item);
    setDraft(null);
  }

  return (
    <div className="shell-panel">
      <div className="shell-panel-bar">
        <input
          className="shell-filter"
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
          placeholder="搜索命令"
          aria-label="搜索命令"
        />
        <button
          type="button"
          className="btn btn-small btn-primary"
          onClick={() => setDraft({ id: null, name: '', command: '', group: '' })}
        >
          添加
        </button>
      </div>
      <label className="shell-check">
        <input
          type="checkbox"
          checked={runOnClick}
          onChange={(event) => onToggleRunOnClick(event.target.checked)}
        />
        点击命令时直接执行（关闭则只填入终端）
      </label>

      {draft && (
        <form className="cmd-form" onSubmit={save}>
          <label className="field-block">
            名称
            <input
              value={draft.name}
              onChange={(event) => setDraft({ ...draft, name: event.target.value })}
              placeholder="留空则用命令开头"
            />
          </label>
          <label className="field-block">
            命令
            <textarea
              value={draft.command}
              onChange={(event) => setDraft({ ...draft, command: event.target.value })}
              rows={2}
              spellCheck={false}
              autoFocus
            />
          </label>
          <label className="field-block">
            分组
            <input
              value={draft.group}
              onChange={(event) => setDraft({ ...draft, group: event.target.value })}
              placeholder="例如 系统"
            />
          </label>
          <div className="prompt-actions">
            {editingId && (
              <>
                <button type="button" className="btn btn-small" onClick={() => onMove(editingId, -1)}>
                  上移
                </button>
                <button type="button" className="btn btn-small" onClick={() => onMove(editingId, 1)}>
                  下移
                </button>
              </>
            )}
            <button type="button" className="btn btn-small" onClick={() => setDraft(null)}>
              取消
            </button>
            <button type="submit" className="btn btn-small btn-primary">
              保存
            </button>
          </div>
        </form>
      )}

      {groups.length === 0 ? (
        <p className="shell-empty">{commands.length === 0 ? '还没有常用命令。点击“添加”新建一条。' : '没有匹配的命令。'}</p>
      ) : (
        <ul className="cmd-list">
          {groups.map(([group, items]) => (
            <li key={group}>
              {group && <h3 className="server-group">{group}</h3>}
              <ul>
                {items.map((command) => (
                  <li className="cmd-item" key={command.id}>
                    <button
                      type="button"
                      className="cmd-main"
                      onClick={() => onRun(command, runOnClick)}
                      title={runOnClick ? '点击执行' : '点击填入终端'}
                    >
                      <span className="cmd-name">{command.name}</span>
                      <code className="cmd-code">{command.command}</code>
                    </button>
                    <span className="cmd-actions">
                      <button type="button" className="btn btn-small" onClick={() => onRun(command, !runOnClick)}>
                        {runOnClick ? '填入' : '执行'}
                      </button>
                      <button
                        type="button"
                        className="btn btn-small"
                        onClick={() =>
                          setDraft({
                            id: command.id,
                            name: command.name,
                            command: command.command,
                            group: command.group
                          })
                        }
                      >
                        编辑
                      </button>
                      <button type="button" className="btn btn-small" onClick={() => onDelete(command.id)}>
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
