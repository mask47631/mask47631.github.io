import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type DragEvent, type FormEvent } from 'react';
import {
  decodeText,
  downloadBlob,
  encodeText,
  formatMode,
  formatSize,
  formatTime,
  isDirectory,
  joinPath,
  messageOf,
  parentPath,
  quoteShell,
  sortEntries,
  type SortKey
} from '../../lib/shell/format';
import type { ShellSession } from '../../lib/shell/session';
import { newId } from '../../lib/shell/storage';
import type { FileEntry, SftpList, SftpRead } from '../../lib/shell/types';
import Modal from './Modal';
import { ConfirmDialog } from './Prompts';

type Transfer = { id: string; name: string; kind: 'up' | 'down'; ratio: number; error?: string };
type Editor = { path: string; name: string; mode: number; content: string; saved: string; error: string; saving: boolean };
type Prompt = { kind: 'mkdir' | 'rename' | 'chmod'; entry?: FileEntry; value: string };
type UploadItem = { file: File; relative: string };

type Props = {
  session: ShellSession | null;
  showHidden: boolean;
  onToggleHidden: () => void;
  onNotice: (text: string, kind?: '' | 'ok' | 'error') => void;
};

// 选文件夹的输入框：webkitdirectory 不在 JSX 属性里，挂载后补上
function DirectoryInput({ onPick }: { onPick: (event: ChangeEvent<HTMLInputElement>) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    ref.current?.setAttribute('webkitdirectory', '');
  }, []);
  return <input ref={ref} type="file" onChange={onPick} hidden />;
}

async function collect(entry: FileSystemEntry, prefix: string, out: UploadItem[]): Promise<void> {
  if (entry.isFile) {
    const file = await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject));
    out.push({ file, relative: prefix + entry.name });
    return;
  }
  if (!entry.isDirectory) return;
  const reader = (entry as FileSystemDirectoryEntry).createReader();
  // 一次最多读 100 项，读到返回空为止
  for (;;) {
    const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
    if (batch.length === 0) break;
    for (const child of batch) await collect(child, `${prefix}${entry.name}/`, out);
  }
}

export default function SftpPanel({ session, showHidden, onToggleHidden, onNotice }: Props) {
  const [path, setPath] = useState('');
  const [draft, setDraft] = useState('');
  const [entries, setEntries] = useState<FileEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [sort, setSort] = useState<{ key: SortKey; asc: boolean }>({ key: 'name', asc: true });
  const [transfers, setTransfers] = useState<Transfer[]>([]);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [prompt, setPrompt] = useState<Prompt | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  // 只采用最后一次列目录的结果，避免快速切换目录时旧结果盖掉新的
  const loadId = useRef(0);
  const status = session?.status;

  const load = useCallback(
    async (target: string) => {
      const client = session?.client;
      if (!client) return;
      const id = ++loadId.current;
      setLoading(true);
      setError('');
      try {
        const result = await client.request<SftpList>('list', { path: target });
        if (id !== loadId.current) return;
        setPath(result.path);
        setDraft(result.path);
        setEntries(result.entries);
        setSelected([]);
      } catch (err) {
        if (id !== loadId.current) return;
        setError(messageOf(err));
      } finally {
        if (id === loadId.current) setLoading(false);
      }
    },
    [session]
  );

  // 换会话或会话状态变化时重新开始：连接成功后进入主目录
  useEffect(() => {
    setSelected([]);
    setEditor(null);
    setPrompt(null);
    const client = session?.client;
    if (session?.status !== 'connected' || !client) {
      loadId.current += 1;
      setEntries([]);
      setPath('');
      setDraft('');
      setError('');
      setLoading(false);
      return;
    }
    const id = ++loadId.current;
    setLoading(true);
    void (async () => {
      try {
        const init = await client.request<{ home: string }>('init');
        if (id === loadId.current) await load(init.home);
      } catch (err) {
        if (id === loadId.current) {
          setError(messageOf(err));
          setLoading(false);
        }
      }
    })();
  }, [session, status, load]);

  const visible = useMemo(
    () =>
      sortEntries(
        showHidden ? entries : entries.filter((entry) => !entry.name.startsWith('.')),
        sort.key,
        sort.asc
      ),
    [entries, showHidden, sort]
  );
  const selectedEntries = useMemo(
    () => visible.filter((entry) => selected.includes(entry.name)),
    [visible, selected]
  );
  const single = selectedEntries.length === 1 ? selectedEntries[0] : null;

  function updateTransfer(id: string, patch: Partial<Transfer>): void {
    setTransfers((current) => current.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  }

  function toggle(name: string): void {
    setSelected((current) =>
      current.includes(name) ? current.filter((item) => item !== name) : [...current, name]
    );
  }

  function toggleAll(): void {
    setSelected(visible.length > 0 && selected.length === visible.length ? [] : visible.map((entry) => entry.name));
  }

  function resort(key: SortKey): void {
    setSort((current) => (current.key === key ? { key, asc: !current.asc } : { key, asc: true }));
  }

  async function upload(items: UploadItem[]): Promise<void> {
    const client = session?.client;
    if (!client || !path || items.length === 0) return;
    for (const { file, relative } of items) {
      const target = joinPath(path, relative);
      const folder = parentPath(target);
      const id = newId();
      setTransfers((current) => [...current, { id, name: relative, kind: 'up', ratio: 0 }]);
      try {
        if (folder !== path) await client.request('mkdir', { path: folder, recursive: true });
        await client.upload(target, file, (ratio) => updateTransfer(id, { ratio }));
      } catch (err) {
        updateTransfer(id, { error: messageOf(err) });
      }
    }
    await load(path);
  }

  function pick(event: ChangeEvent<HTMLInputElement>, folder: boolean): void {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    void upload(
      files.map((file) => ({ file, relative: folder ? file.webkitRelativePath || file.name : file.name }))
    );
  }

  async function drop(event: DragEvent<HTMLDivElement>): Promise<void> {
    event.preventDefault();
    setDragOver(false);
    const items: UploadItem[] = [];
    const entries = Array.from(event.dataTransfer.items)
      .map((item) => item.webkitGetAsEntry?.() ?? null)
      .filter((entry): entry is FileSystemEntry => entry !== null);
    if (entries.length > 0) {
      try {
        for (const entry of entries) await collect(entry, '', items);
      } catch {
        onNotice('读取拖入的文件夹失败。', 'error');
        return;
      }
    } else {
      for (const file of Array.from(event.dataTransfer.files)) items.push({ file, relative: file.name });
    }
    await upload(items);
  }

  async function download(entry: FileEntry): Promise<void> {
    const client = session?.client;
    if (!client) return;
    const id = newId();
    setTransfers((current) => [...current, { id, name: entry.name, kind: 'down', ratio: 0 }]);
    try {
      const result = await client.download(joinPath(path, entry.name), (ratio) => updateTransfer(id, { ratio }));
      downloadBlob(result.blob, result.name);
      updateTransfer(id, { ratio: 1 });
    } catch (err) {
      updateTransfer(id, { error: messageOf(err) });
    }
  }

  async function downloadSelected(): Promise<void> {
    for (const entry of selectedEntries) {
      if (!isDirectory(entry)) await download(entry);
    }
  }

  async function edit(full: string, entry: FileEntry): Promise<void> {
    const client = session?.client;
    if (!client) return;
    try {
      const result = await client.request<SftpRead>('read', { path: full });
      let content: string;
      try {
        content = decodeText(result.content);
      } catch {
        onNotice(`「${entry.name}」不是 UTF-8 文本文件，无法在线编辑。`, 'error');
        return;
      }
      setEditor({ path: full, name: entry.name, mode: result.mode, content, saved: content, error: '', saving: false });
    } catch (err) {
      onNotice(messageOf(err), 'error');
    }
  }

  function closeEditor(): void {
    if (editor && editor.content !== editor.saved) {
      setDiscarding(true);
      return;
    }
    setEditor(null);
  }

  async function saveEditor(): Promise<void> {
    const client = session?.client;
    if (!editor || !client) return;
    setEditor({ ...editor, saving: true, error: '' });
    try {
      await client.request('write', { path: editor.path, content: encodeText(editor.content), mode: editor.mode });
      setEditor(null);
      onNotice(`已保存「${editor.name}」。`, 'ok');
      await load(path);
    } catch (err) {
      setEditor((current) => (current ? { ...current, saving: false, error: messageOf(err) } : null));
    }
  }

  function open(entry: FileEntry): void {
    const full = joinPath(path, entry.name);
    if (isDirectory(entry)) void load(full);
    else if (entry.type === 'file' || entry.linkType === 'file') void edit(full, entry);
    else onNotice('这种文件不能在线查看，请下载后打开。');
  }

  function openInTerminal(entry: FileEntry): void {
    const dir = isDirectory(entry) ? joinPath(path, entry.name) : path;
    if (!session?.sendText(`cd ${quoteShell(dir)}`, true)) onNotice('当前会话没有可用的终端。', 'error');
  }

  async function submitPrompt(event: FormEvent): Promise<void> {
    event.preventDefault();
    const client = session?.client;
    if (!prompt || !client || !path) return;
    const value = prompt.value.trim();
    if (prompt.kind === 'chmod') {
      if (!/^[0-7]{3,4}$/.test(value)) {
        onNotice('权限要写成 3 或 4 位八进制数，例如 644。', 'error');
        return;
      }
    } else if (!value || value.includes('/')) {
      onNotice('名称不能为空，也不能包含 /。', 'error');
      return;
    }
    try {
      if (prompt.kind === 'mkdir') {
        await client.request('mkdir', { path: joinPath(path, value) });
      } else if (prompt.entry) {
        const from = joinPath(path, prompt.entry.name);
        if (prompt.kind === 'rename') {
          if (value === prompt.entry.name) {
            setPrompt(null);
            return;
          }
          await client.request('rename', { from, to: joinPath(path, value) });
        } else {
          await client.request('chmod', { path: from, mode: parseInt(value, 8) });
        }
      }
      setPrompt(null);
      await load(path);
    } catch (err) {
      onNotice(messageOf(err), 'error');
    }
  }

  async function removeSelected(): Promise<void> {
    const client = session?.client;
    setDeleting(false);
    if (!client || !path) return;
    for (const entry of selectedEntries) {
      try {
        await client.request('delete', { path: joinPath(path, entry.name), recursive: true });
      } catch (err) {
        onNotice(`删除「${entry.name}」失败：${messageOf(err)}`, 'error');
      }
    }
    await load(path);
  }

  if (!session || session.status !== 'connected') {
    return (
      <div className="sftp">
        <div className="shell-panel-head">
          <h2 className="shell-panel-title">文件</h2>
        </div>
        <p className="shell-empty">{session ? '会话已断开，重新连接后才能管理文件。' : '连接服务器后可以在这里管理文件。'}</p>
      </div>
    );
  }

  const sortMark = (key: SortKey) => (sort.key === key ? (sort.asc ? ' ↑' : ' ↓') : '');
  const allSelected = visible.length > 0 && selected.length === visible.length;

  return (
    <div className="sftp">
      <div className="shell-panel-head">
        <h2 className="shell-panel-title">文件</h2>
        <span className="sftp-host">{session.server.name}</span>
      </div>

      <form
        className="sftp-bar"
        onSubmit={(event) => {
          event.preventDefault();
          void load(draft.trim() || path);
        }}
      >
        <button type="button" className="btn btn-small" onClick={() => void load('~')} title="主目录">
          主目录
        </button>
        <button
          type="button"
          className="btn btn-small"
          onClick={() => void load(parentPath(path))}
          disabled={!path || path === '/'}
          title="上一级"
        >
          上一级
        </button>
        <input
          className="sftp-path"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          aria-label="路径"
          spellCheck={false}
        />
        <button type="submit" className="btn btn-small">
          转到
        </button>
      </form>

      <div className="sftp-actions">
        <label className="btn btn-small">
          上传文件
          <input type="file" multiple onChange={(event) => pick(event, false)} hidden />
        </label>
        <label className="btn btn-small">
          上传文件夹
          <DirectoryInput onPick={(event) => pick(event, true)} />
        </label>
        <button type="button" className="btn btn-small" onClick={() => setPrompt({ kind: 'mkdir', value: '' })}>
          新建文件夹
        </button>
        <button type="button" className="btn btn-small" onClick={() => void load(path)}>
          刷新
        </button>
        <label className="shell-check">
          <input type="checkbox" checked={showHidden} onChange={onToggleHidden} />
          隐藏文件
        </label>
      </div>

      {selectedEntries.length > 0 && (
        <div className="sftp-selected">
          <span>已选 {selectedEntries.length} 项</span>
          <button
            type="button"
            className="btn btn-small"
            onClick={() => void downloadSelected()}
            disabled={selectedEntries.every(isDirectory)}
          >
            下载
          </button>
          {single && !isDirectory(single) && (
            <button type="button" className="btn btn-small" onClick={() => void edit(joinPath(path, single.name), single)}>
              编辑
            </button>
          )}
          {single && (
            <button type="button" className="btn btn-small" onClick={() => setPrompt({ kind: 'rename', entry: single, value: single.name })}>
              重命名
            </button>
          )}
          {single && (
            <button
              type="button"
              className="btn btn-small"
              onClick={() =>
                setPrompt({
                  kind: 'chmod',
                  entry: single,
                  value: (single.mode & 0o7777).toString(8).padStart(3, '0')
                })
              }
            >
              权限
            </button>
          )}
          {single && (
            <button type="button" className="btn btn-small" onClick={() => openInTerminal(single)}>
              在终端打开
            </button>
          )}
          <button type="button" className="btn btn-small" onClick={() => setDeleting(true)}>
            删除
          </button>
          <button type="button" className="btn btn-small" onClick={() => setSelected([])}>
            取消选择
          </button>
        </div>
      )}

      <div
        className={dragOver ? 'sftp-list is-drag' : 'sftp-list'}
        onDragOver={(event) => {
          event.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(event) => void drop(event)}
      >
        <table>
          <thead>
            <tr>
              <th className="sftp-check">
                <input type="checkbox" checked={allSelected} onChange={toggleAll} aria-label="全选" />
              </th>
              <th>
                <button type="button" className="sftp-sort" onClick={() => resort('name')}>
                  名称{sortMark('name')}
                </button>
              </th>
              <th>
                <button type="button" className="sftp-sort" onClick={() => resort('size')}>
                  大小{sortMark('size')}
                </button>
              </th>
              <th>
                <button type="button" className="sftp-sort" onClick={() => resort('mtime')}>
                  修改时间{sortMark('mtime')}
                </button>
              </th>
              <th>权限</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((entry) => (
              <tr key={entry.name} className={selected.includes(entry.name) ? 'is-selected' : ''}>
                <td className="sftp-check">
                  <input
                    type="checkbox"
                    checked={selected.includes(entry.name)}
                    onChange={() => toggle(entry.name)}
                    aria-label={`选择 ${entry.name}`}
                  />
                </td>
                <td className="sftp-name">
                  <button
                    type="button"
                    className="sftp-open"
                    onClick={() => open(entry)}
                    title={entry.linkTarget ? `→ ${entry.linkTarget}` : entry.name}
                  >
                    <span className={`sftp-mark is-${entry.type}`} aria-hidden="true" />
                    <span className={isDirectory(entry) ? 'sftp-label is-dir' : 'sftp-label'}>{entry.name}</span>
                    {entry.type === 'link' && <span className="sftp-link">→ {entry.linkTarget ?? '?'}</span>}
                  </button>
                </td>
                <td className="sftp-num">{isDirectory(entry) ? '—' : formatSize(entry.size)}</td>
                <td className="sftp-time">{formatTime(entry.mtime)}</td>
                <td className="sftp-mode">{formatMode(entry.mode)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {loading && <p className="shell-empty">加载中…</p>}
        {!loading && visible.length === 0 && !error && <p className="shell-empty">这个目录是空的。</p>}
        {error && <p className="status error">{error}</p>}
      </div>
      <p className="sftp-tip">把文件或文件夹拖到这里可以上传；点击名称可以打开文件夹或编辑文本文件。</p>

      {transfers.length > 0 && (
        <div className="sftp-transfers">
          <div className="sftp-transfers-head">
            <span>传输</span>
            <button
              type="button"
              className="btn btn-small"
              onClick={() => setTransfers((current) => current.filter((item) => item.error === undefined && item.ratio < 1))}
            >
              清除已完成
            </button>
          </div>
          <ul>
            {transfers.map((item) => (
              <li key={item.id}>
                <span className="sftp-transfer-name">
                  {item.kind === 'up' ? '上传' : '下载'} {item.name}
                </span>
                {item.error ? <span className="sftp-transfer-error">{item.error}</span> : <progress max={1} value={item.ratio} />}
              </li>
            ))}
          </ul>
        </div>
      )}

      {prompt && (
        <Modal
          title={prompt.kind === 'mkdir' ? '新建文件夹' : prompt.kind === 'rename' ? '重命名' : '修改权限'}
          onClose={() => setPrompt(null)}
        >
          <form className="prompt-form" onSubmit={(event) => void submitPrompt(event)}>
            <label className="field-block">
              {prompt.kind === 'mkdir' ? '文件夹名称' : prompt.kind === 'rename' ? '新名称' : '权限（八进制）'}
              <input
                value={prompt.value}
                onChange={(event) => setPrompt({ ...prompt, value: event.target.value })}
                placeholder={prompt.kind === 'chmod' ? '例如 644' : ''}
                autoFocus
                spellCheck={false}
              />
            </label>
            {prompt.kind === 'chmod' && <p className="prompt-hint">当前权限：{formatMode(prompt.entry?.mode ?? 0)}</p>}
            <div className="prompt-actions">
              <button type="button" className="btn" onClick={() => setPrompt(null)}>
                取消
              </button>
              <button type="submit" className="btn btn-primary">
                确定
              </button>
            </div>
          </form>
        </Modal>
      )}

      {deleting && (
        <ConfirmDialog
          title="删除"
          message={`确定删除选中的 ${selectedEntries.length} 项？文件夹会连同里面的内容一起删除，无法恢复。`}
          confirmText="删除"
          danger
          onConfirm={() => void removeSelected()}
          onCancel={() => setDeleting(false)}
        />
      )}

      {editor && (
        <Modal title={`编辑 ${editor.name}`} wide onClose={closeEditor}>
          <textarea
            className="editor-text"
            value={editor.content}
            onChange={(event) => setEditor({ ...editor, content: event.target.value })}
            spellCheck={false}
          />
          {editor.error && <p className="status error">{editor.error}</p>}
          <div className="prompt-actions">
            <button type="button" className="btn" onClick={closeEditor}>
              关闭
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void saveEditor()}
              disabled={editor.saving || editor.content === editor.saved}
            >
              {editor.saving ? '保存中…' : '保存'}
            </button>
          </div>
        </Modal>
      )}

      {discarding && (
        <ConfirmDialog
          title="放弃修改？"
          message="这个文件有未保存的修改，关闭后修改会丢失。"
          confirmText="放弃修改"
          danger
          onConfirm={() => {
            setDiscarding(false);
            setEditor(null);
          }}
          onCancel={() => setDiscarding(false)}
        />
      )}
    </div>
  );
}
