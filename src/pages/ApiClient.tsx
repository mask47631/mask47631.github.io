import { useEffect, useMemo, useRef, useState } from 'react';
import Layout from '../components/Layout';
import AuthEditor from '../components/api/AuthEditor';
import BodyEditor from '../components/api/BodyEditor';
import KeyValueTable, { HEADER_NAMES } from '../components/api/KeyValueTable';
import RequestList from '../components/api/RequestList';
import ResponseView from '../components/api/ResponseView';
import SettingsEditor from '../components/api/SettingsEditor';
import WsPanel from '../components/api/WsPanel';
import { ConfirmDialog } from '../components/shell/Prompts';
import { usePageTitle } from '../hooks/usePageTitle';
import { activeCount, newId } from '../lib/api/kv';
import { describeFetchError, prepareRequest, sendRequest, toCurl, variablesMap } from '../lib/api/request';
import {
  buildExport,
  defaultDraft,
  fingerprint,
  loadDraft,
  loadRequests,
  loadVariables,
  mergeRequests,
  mergeVariables,
  parseImport,
  saveDraft,
  saveRequests,
  saveVariables,
  sortRequests,
  suggestName,
  trimRequests
} from '../lib/api/storage';
import {
  HTTP_METHODS,
  type Draft,
  type HttpConfig,
  type HttpMethod,
  type KeyValue,
  type PreparedRequest,
  type ResponseData,
  type SavedRequest,
  type WsConfig
} from '../lib/api/types';
import { copyText } from '../lib/clipboard';
import { downloadBlob, messageOf } from '../lib/shell/format';
import { apiTool } from '../tools';

type Tab = 'params' | 'headers' | 'body' | 'auth' | 'settings' | 'variables';

/** send：发送或连接时自动保存；save：保存到当前这条；fork：另存为新的一条 */
type StoreMode = 'send' | 'save' | 'fork';

type Notice = { text: string; kind: '' | 'ok' | 'error' };

const TABS: Array<{ key: Tab; label: string }> = [
  { key: 'params', label: '参数' },
  { key: 'headers', label: '请求头' },
  { key: 'body', label: '请求体' },
  { key: 'auth', label: '认证' },
  { key: 'settings', label: '设置' },
  { key: 'variables', label: '变量' }
];

export default function ApiClient() {
  usePageTitle(apiTool.title);

  const [requests, setRequests] = useState<SavedRequest[]>(() => loadRequests());
  const [draft, setDraft] = useState<Draft>(() => loadDraft());
  const [variables, setVariables] = useState<KeyValue[]>(() => loadVariables());
  // 文件不能存进本地存储，只在页面打开期间保留
  const [files, setFiles] = useState<Record<string, File>>({});
  const [binaryFile, setBinaryFile] = useState<File | null>(null);
  const [tab, setTab] = useState<Tab>('params');
  const [sent, setSent] = useState<PreparedRequest | null>(null);
  const [response, setResponse] = useState<ResponseData | null>(null);
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<Notice>({ text: '', kind: '' });
  const [storageError, setStorageError] = useState('');
  const [listOpen, setListOpen] = useState(() => window.matchMedia('(min-width: 900px)').matches);
  const [deleting, setDeleting] = useState<SavedRequest | null>(null);
  const [clearing, setClearing] = useState(false);
  const controllerRef = useRef<AbortController | null>(null);

  // 编辑中的内容随时写进本地存储，刷新或关掉页面后还在
  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (!saveDraft(draft)) setStorageError('保存失败：浏览器本地存储已满或不可用。');
    }, 300);
    return () => window.clearTimeout(timer);
  }, [draft]);

  // 页面关掉时取消还在进行的请求
  useEffect(() => () => controllerRef.current?.abort(), []);

  const vars = useMemo(() => variablesMap(variables), [variables]);
  const sorted = useMemo(() => sortRequests(requests), [requests]);

  // 发送前就把请求组装好，地址和提示可以实时显示
  const preview = useMemo(() => {
    if (!draft.http.url.trim()) return { request: null, problem: '' };
    try {
      return { request: prepareRequest({ http: draft.http, vars, files, binaryFile }), problem: '' };
    } catch (error) {
      return { request: null, problem: messageOf(error) };
    }
  }, [draft.http, vars, files, binaryFile]);

  const linked = requests.find((item) => item.id === draft.id) ?? null;
  const dirty =
    linked === null || fingerprint(draft.kind, draft.http, draft.ws) !== fingerprint(linked.kind, linked.http, linked.ws);

  function updateHttp(patch: Partial<HttpConfig>) {
    setDraft((current) => ({ ...current, http: { ...current.http, ...patch } }));
  }

  function updateWs(patch: Partial<WsConfig>) {
    setDraft((current) => ({ ...current, ws: { ...current.ws, ...patch } }));
  }

  function persist(next: SavedRequest[]): boolean {
    const trimmed = trimRequests(next);
    const ok = saveRequests(trimmed);
    setStorageError(ok ? '' : '保存失败：浏览器本地存储已满或不可用。');
    if (ok) setRequests(trimmed);
    return ok;
  }

  /** 把编辑器里的请求写进列表；地址为空时返回 false */
  function store(mode: StoreMode): boolean {
    const target = (draft.kind === 'ws' ? draft.ws.url : draft.http.url).trim();
    if (!target) {
      setNotice({ text: '请先填写地址。', kind: 'error' });
      return false;
    }
    const now = Date.now();
    const print = fingerprint(draft.kind, draft.http, draft.ws);
    const current = requests.find((item) => item.id === draft.id) ?? null;
    // 新请求里内容完全相同的只留一条
    const twin = requests.find((item) => fingerprint(item.kind, item.http, item.ws) === print) ?? null;
    const suggested = suggestName(draft.kind, draft.http, draft.ws);
    const build = (id: string, name: string, base: SavedRequest | null): SavedRequest => ({
      id,
      name,
      kind: draft.kind,
      http: draft.http,
      ws: draft.ws,
      pinned: base?.pinned ?? false,
      createdAt: base?.createdAt ?? now,
      updatedAt: now,
      useCount: (base?.useCount ?? 0) + (mode === 'send' ? 1 : 0)
    });

    let next: SavedRequest[];
    let id: string;
    let draftName = draft.name.trim();
    if (mode === 'fork') {
      id = newId();
      // 副本的名字带“副本”后缀，免得和原来的请求重名
      draftName = current ? `${draftName || current.name} 副本` : draftName || suggested;
      next = [build(id, draftName, null), ...requests];
    } else {
      const base = current ?? twin;
      id = base?.id ?? newId();
      const item = build(id, draftName || suggested, base);
      next = base ? requests.map((existing) => (existing.id === base.id ? item : existing)) : [item, ...requests];
    }
    const ok = persist(next);
    setDraft((currentDraft) => ({ ...currentDraft, id, name: draftName }));
    if (ok && mode !== 'send') {
      setNotice({ text: mode === 'fork' ? '已另存为新请求。' : '已保存到列表。', kind: 'ok' });
    }
    return ok;
  }

  /** 改了名字就写回列表；留空的名字按地址自动生成 */
  function commitName() {
    const item = requests.find((existing) => existing.id === draft.id);
    if (!item) return;
    const name = draft.name.trim() || suggestName(item.kind, item.http, item.ws);
    if (name === item.name) return;
    persist(requests.map((existing) => (existing.id === item.id ? { ...existing, name } : existing)));
  }

  async function send() {
    const request = preview.request;
    if (!request) {
      setNotice({ text: preview.problem || '请先填写地址。', kind: 'error' });
      return;
    }
    store('send');
    setSent(request);
    setSending(true);
    setNotice({ text: '', kind: '' });

    const controller = new AbortController();
    controllerRef.current = controller;
    const timeout = request.settings.timeout;
    let timedOut = false;
    const timer =
      timeout > 0
        ? window.setTimeout(() => {
            timedOut = true;
            controller.abort();
          }, timeout)
        : 0;
    try {
      const result = await sendRequest(request, controller.signal);
      setResponse(result);
      setNotice({
        text: `请求完成：${result.status} ${result.statusText}，耗时 ${result.timeMs} 毫秒。`,
        kind: result.ok ? 'ok' : 'error'
      });
    } catch (error) {
      setResponse(null);
      if (controller.signal.aborted) {
        setNotice({
          text: timedOut ? `请求超时：超过 ${timeout} 毫秒没有完成。` : '已取消请求。',
          kind: 'error'
        });
      } else {
        setNotice({ text: describeFetchError(error, request.url), kind: 'error' });
      }
    } finally {
      if (timer) window.clearTimeout(timer);
      controllerRef.current = null;
      setSending(false);
    }
  }

  async function copyCurl() {
    const request = preview.request;
    if (!request) {
      setNotice({ text: preview.problem || '请先填写地址。', kind: 'error' });
      return;
    }
    try {
      await copyText(toCurl(request));
      setNotice({ text: '已复制 cURL 命令。', kind: 'ok' });
    } catch {
      setNotice({ text: '复制失败，请手动选择复制。', kind: 'error' });
    }
  }

  function resetView() {
    setFiles({});
    setBinaryFile(null);
    setResponse(null);
    setSent(null);
    setNotice({ text: '', kind: '' });
  }

  function createNew() {
    setDraft(defaultDraft());
    resetView();
  }

  // 名字和自动生成的一样时当作没起名，改了地址以后名字跟着变
  function load(item: SavedRequest) {
    const auto = item.name === suggestName(item.kind, item.http, item.ws);
    setDraft({ id: item.id, name: auto ? '' : item.name, kind: item.kind, http: item.http, ws: item.ws });
    resetView();
  }

  function togglePin(id: string) {
    persist(requests.map((item) => (item.id === id ? { ...item, pinned: !item.pinned } : item)));
  }

  function duplicate(id: string) {
    const item = requests.find((existing) => existing.id === id);
    if (!item) return;
    const now = Date.now();
    const copy: SavedRequest = {
      ...item,
      id: newId(),
      name: `${item.name} 副本`,
      pinned: false,
      createdAt: now,
      updatedAt: now,
      useCount: 0
    };
    persist([copy, ...requests]);
  }

  function remove(item: SavedRequest) {
    persist(requests.filter((existing) => existing.id !== item.id));
    if (draft.id === item.id) setDraft((current) => ({ ...current, id: null }));
    setDeleting(null);
  }

  function clearAll() {
    persist([]);
    setDraft((current) => ({ ...current, id: null }));
    setClearing(false);
  }

  async function importFile(file: File) {
    try {
      const data = parseImport(await file.text());
      if (data.variables) {
        const merged = mergeVariables(variables, data.variables);
        if (saveVariables(merged)) setVariables(merged);
      }
      const merged = mergeRequests(requests, data.requests);
      const added = Math.max(0, trimRequests(merged).length - requests.length);
      const ok = persist(merged);
      // 导入的文件改写了当前打开的请求的名字时，编辑器里的名字跟着变
      const current = merged.find((item) => item.id === draft.id);
      if (current && !draft.name.trim() && current.name !== suggestName(current.kind, current.http, current.ws)) {
        setDraft((state) => ({ ...state, name: current.name }));
      }
      setNotice({
        text: ok
          ? `已导入 ${data.requests.length} 条请求，新增 ${added} 条。`
          : '导入失败：浏览器本地存储已满或不可用。',
        kind: ok ? 'ok' : 'error'
      });
    } catch (error) {
      setNotice({ text: `导入失败：${messageOf(error)}。`, kind: 'error' });
    }
  }

  function exportFile() {
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    downloadBlob(
      new Blob([buildExport(requests, variables)], { type: 'application/json' }),
      `api-requests-${stamp}.json`
    );
  }

  function changeVariables(next: KeyValue[]) {
    setVariables(next);
    if (!saveVariables(next)) setStorageError('保存失败：浏览器本地存储已满或不可用。');
  }

  function setMultipartFile(rowId: string, file: File | null) {
    setFiles((current) => {
      const next = { ...current };
      if (file) next[rowId] = file;
      else delete next[rowId];
      return next;
    });
    // 文件本身不保存，只记下文件名，列表里能看出用的是哪个文件
    setDraft((current) => ({
      ...current,
      http: {
        ...current.http,
        body: {
          ...current.http.body,
          multipart: current.http.body.multipart.map((row) =>
            row.id === rowId ? { ...row, value: file?.name ?? '' } : row
          )
        }
      }
    }));
  }

  const counts: Partial<Record<Tab, number>> = {
    params: activeCount(draft.http.params),
    headers: activeCount(draft.http.headers),
    variables: activeCount(variables)
  };
  const request = preview.request;

  let hint = '';
  if (linked === null) hint = '新请求：发送或保存后进入列表。';
  else if (dirty) hint = '有未保存的修改：发送或点“保存”后写回列表。';

  return (
    <Layout wide>
      <div className="api-head">
        <div>
          <h1 className="page-title">{apiTool.title}</h1>
          <p className="api-lead">
            像 Postman 一样发送 GET、POST 等请求，或者连接 WebSocket 收发消息。请求自动保存在这台电脑的浏览器里。
          </p>
        </div>
        <button type="button" className="btn btn-small" onClick={() => setListOpen(!listOpen)}>
          {listOpen ? '收起列表' : '请求列表'}
        </button>
      </div>
      {notice.text && (
        <p className={`status ${notice.kind}`} role="status">
          {notice.text}
        </p>
      )}

      <div className="api-body">
        {listOpen && (
          <RequestList
            requests={sorted}
            currentId={draft.id}
            currentName={draft.name.trim()}
            storageError={storageError}
            onSelect={load}
            onNew={createNew}
            onPin={togglePin}
            onDuplicate={duplicate}
            onDelete={setDeleting}
            onExport={exportFile}
            onImport={(file) => void importFile(file)}
            onClear={() => setClearing(true)}
          />
        )}

        <div className="api-main">
          <section className="api-card">
            <div className="api-bar">
              <input
                className="api-name"
                value={draft.name}
                onChange={(event) => setDraft((current) => ({ ...current, name: event.target.value }))}
                onBlur={commitName}
                placeholder="请求名称（留空自动生成）"
                aria-label="请求名称"
              />
              <div className="api-seg" role="group" aria-label="请求类型">
                <button
                  type="button"
                  className={draft.kind === 'http' ? 'is-on' : ''}
                  onClick={() => setDraft((current) => ({ ...current, kind: 'http' }))}
                >
                  HTTP
                </button>
                <button
                  type="button"
                  className={draft.kind === 'ws' ? 'is-on' : ''}
                  onClick={() => setDraft((current) => ({ ...current, kind: 'ws' }))}
                >
                  WebSocket
                </button>
              </div>
              <button type="button" className="btn btn-small" onClick={createNew}>
                新建
              </button>
              <button type="button" className="btn btn-small" onClick={() => store('save')}>
                保存
              </button>
              <button type="button" className="btn btn-small" onClick={() => store('fork')}>
                另存为
              </button>
              {draft.kind === 'http' && (
                <button type="button" className="btn btn-small" onClick={() => void copyCurl()}>
                  复制 cURL
                </button>
              )}
            </div>
            {hint && <p className="api-dirty">{hint}</p>}

            {draft.kind === 'http' ? (
              <>
                <form
                  className="api-url-form"
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (!sending) void send();
                  }}
                >
                  <select
                    value={draft.http.method}
                    onChange={(event) => updateHttp({ method: event.target.value as HttpMethod })}
                    aria-label="请求方法"
                  >
                    {HTTP_METHODS.map((method) => (
                      <option key={method} value={method}>
                        {method}
                      </option>
                    ))}
                  </select>
                  <input
                    className="api-url"
                    value={draft.http.url}
                    onChange={(event) => updateHttp({ url: event.target.value })}
                    placeholder="https://example.com/api 或 {{base}}/users"
                    aria-label="请求地址"
                    spellCheck={false}
                    autoComplete="off"
                    autoCapitalize="off"
                    autoCorrect="off"
                  />
                  {sending ? (
                    <button type="button" className="btn btn-danger" onClick={() => controllerRef.current?.abort()}>
                      取消
                    </button>
                  ) : (
                    <button type="submit" className="btn btn-primary">
                      发送
                    </button>
                  )}
                </form>

                {preview.problem && <p className="api-preview is-error">{preview.problem}</p>}
                {request && request.url !== draft.http.url.trim() && (
                  <p className="api-preview">最终地址：{request.url}</p>
                )}
                {request && request.warnings.length > 0 && (
                  <ul className="api-warnings">
                    {request.warnings.map((warning) => (
                      <li key={warning}>{warning}</li>
                    ))}
                  </ul>
                )}

                <div className="api-tabs" role="tablist">
                  {TABS.map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      role="tab"
                      aria-selected={tab === item.key}
                      className={tab === item.key ? 'api-tab is-on' : 'api-tab'}
                      onClick={() => setTab(item.key)}
                    >
                      {item.label}
                      {counts[item.key] ? `（${counts[item.key]}）` : ''}
                    </button>
                  ))}
                </div>

                <div className="api-pane">
                  {tab === 'params' && (
                    <>
                      <KeyValueTable
                        name="params"
                        rows={draft.http.params}
                        onChange={(params) => updateHttp({ params })}
                        keyPlaceholder="参数名"
                        valuePlaceholder="值"
                      />
                      <p className="api-hint">会追加到地址的查询参数后面，地址里已经写的参数会保留。</p>
                    </>
                  )}
                  {tab === 'headers' && (
                    <>
                      <KeyValueTable
                        name="headers"
                        rows={draft.http.headers}
                        onChange={(headers) => updateHttp({ headers })}
                        keyPlaceholder="请求头名称"
                        valuePlaceholder="值"
                        suggestions={HEADER_NAMES}
                      />
                      <p className="api-hint">Cookie、Host、Origin、Referer 等请求头浏览器不允许设置，填了也会被忽略。</p>
                    </>
                  )}
                  {tab === 'body' && (
                    <BodyEditor
                      method={draft.http.method}
                      body={draft.http.body}
                      onChange={(body) => updateHttp({ body })}
                      files={files}
                      onFile={setMultipartFile}
                      binaryFile={binaryFile}
                      onBinaryFile={setBinaryFile}
                    />
                  )}
                  {tab === 'auth' && (
                    <AuthEditor auth={draft.http.auth} onChange={(auth) => updateHttp({ auth })} />
                  )}
                  {tab === 'settings' && (
                    <SettingsEditor
                      settings={draft.http.settings}
                      onChange={(settings) => updateHttp({ settings })}
                    />
                  )}
                  {tab === 'variables' && (
                    <>
                      <KeyValueTable
                        name="variables"
                        rows={variables}
                        onChange={changeVariables}
                        keyPlaceholder="变量名"
                        valuePlaceholder="值"
                      />
                      <p className="api-hint">
                        在地址、参数、请求头、请求体、认证和 WebSocket 地址里用 {'{{变量名}}'} 引用。变量对所有请求生效。
                      </p>
                    </>
                  )}
                </div>
              </>
            ) : (
              <WsPanel config={draft.ws} onChange={updateWs} vars={vars} onConnect={() => store('send')} />
            )}
          </section>

          {draft.kind === 'http' && <ResponseView response={response} request={sent} sending={sending} />}
        </div>
      </div>

      {deleting && (
        <ConfirmDialog
          title="删除请求"
          message={`确定删除「${deleting.name}」？`}
          confirmText="删除"
          danger
          onConfirm={() => remove(deleting)}
          onCancel={() => setDeleting(null)}
        />
      )}
      {clearing && (
        <ConfirmDialog
          title="清空列表"
          message={`确定清空全部 ${requests.length} 条请求？清空后无法恢复，建议先导出。`}
          confirmText="清空"
          danger
          onConfirm={clearAll}
          onCancel={() => setClearing(false)}
        />
      )}
    </Layout>
  );
}
