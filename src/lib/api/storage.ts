import { newId, newRow } from './kv';
import { withScheme } from './url';
import {
  AUTH_TYPES,
  BODY_TYPES,
  CACHES,
  CHARSETS,
  CREDENTIALS,
  HTTP_METHODS,
  MODES,
  REDIRECTS,
  REFERRER_POLICIES,
  type AuthConfig,
  type BodyConfig,
  type Draft,
  type HttpConfig,
  type HttpSettings,
  type KeyValue,
  type MultipartRow,
  type RequestKind,
  type SavedRequest,
  type WsConfig
} from './types';

const KEYS = {
  requests: 'apiclient.requests',
  draft: 'apiclient.draft',
  variables: 'apiclient.variables'
};

export const EXPORT_APP = 'mask47631-apiclient';
export const EXPORT_VERSION = 1;
/** 列表最多保留的请求数，超出时去掉最久没用的（置顶的除外） */
export const MAX_REQUESTS = 200;

const MAX_ROWS = 200;
const MAX_URL = 8192;
const MAX_FIELD = 64 * 1024;
const MAX_BODY = 1024 * 1024;

// ---------- 默认值 ----------

export function defaultBody(): BodyConfig {
  return {
    type: 'none',
    json: '',
    form: [newRow()],
    multipart: [],
    raw: '',
    rawType: 'text/plain;charset=UTF-8'
  };
}

export function defaultAuth(): AuthConfig {
  return {
    type: 'none',
    username: '',
    password: '',
    token: '',
    prefix: 'Bearer',
    apiKey: '',
    apiValue: '',
    apiIn: 'header'
  };
}

export function defaultSettings(): HttpSettings {
  return {
    timeout: 30000,
    credentials: 'same-origin',
    mode: 'cors',
    cache: 'default',
    redirect: 'follow',
    referrerPolicy: 'no-referrer',
    integrity: '',
    keepalive: false,
    charset: 'auto'
  };
}

export function defaultHttp(): HttpConfig {
  return {
    method: 'GET',
    url: '',
    params: [newRow()],
    headers: [newRow()],
    body: defaultBody(),
    auth: defaultAuth(),
    settings: defaultSettings()
  };
}

export function defaultWs(): WsConfig {
  return {
    url: '',
    protocols: '',
    autoSend: '',
    heartbeat: 0,
    heartbeatText: 'ping',
    reconnect: false,
    reconnectDelay: 3,
    reconnectMax: 0
  };
}

export function defaultDraft(): Draft {
  return { id: null, name: '', kind: 'http', http: defaultHttp(), ws: defaultWs() };
}

/** 没起名字的请求用“方法 + 地址”当名字 */
export function suggestName(kind: RequestKind, http: HttpConfig, ws: WsConfig): string {
  const raw = (kind === 'ws' ? ws.url : http.url).trim();
  let target = raw;
  try {
    const url = new URL(withScheme(raw, kind === 'ws' ? 'wss' : 'https', kind === 'ws' ? 'ws' : 'http'));
    target = url.host + url.pathname;
  } catch {
    // 地址还没写完整，按原样显示
  }
  return `${kind === 'ws' ? 'WS' : http.method} ${target}`.slice(0, 120);
}

// ---------- 读写本地存储 ----------

function readJson<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? null : (JSON.parse(raw) as T);
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

// ---------- 校验：本地存储和导入文件里的数据都不可信 ----------

function str(value: unknown, max: number): string {
  return typeof value === 'string' ? value.slice(0, max) : '';
}

function int(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max ? value : fallback;
}

function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function oneOf<T extends string>(value: unknown, options: readonly T[], fallback: T): T {
  return typeof value === 'string' && (options as readonly string[]).includes(value) ? (value as T) : fallback;
}

// id 重复或缺失的行重新生成 id，避免同一行出现两次
function rowId(value: unknown, seen: Set<string>): string {
  const id = str(value, 64);
  if (!id || seen.has(id)) return newId();
  seen.add(id);
  return id;
}

function keyValues(value: unknown): KeyValue[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  return value.slice(0, MAX_ROWS).map((item) => {
    const raw = record(item);
    return {
      id: rowId(raw.id, seen),
      key: str(raw.key, MAX_URL),
      value: str(raw.value, MAX_FIELD),
      enabled: bool(raw.enabled, true)
    };
  });
}

function multipartRows(value: unknown): MultipartRow[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  return value.slice(0, MAX_ROWS).map((item) => {
    const raw = record(item);
    return {
      id: rowId(raw.id, seen),
      key: str(raw.key, MAX_URL),
      value: str(raw.value, MAX_FIELD),
      enabled: bool(raw.enabled, true),
      type: raw.type === 'file' ? 'file' : 'text'
    };
  });
}

function normalizeBody(value: unknown): BodyConfig {
  const raw = record(value);
  const defaults = defaultBody();
  return {
    type: oneOf(raw.type, BODY_TYPES, defaults.type),
    json: str(raw.json, MAX_BODY),
    form: keyValues(raw.form),
    multipart: multipartRows(raw.multipart),
    raw: str(raw.raw, MAX_BODY),
    rawType: str(raw.rawType, 200) || defaults.rawType
  };
}

function normalizeAuth(value: unknown): AuthConfig {
  const raw = record(value);
  const defaults = defaultAuth();
  return {
    type: oneOf(raw.type, AUTH_TYPES, defaults.type),
    username: str(raw.username, 1024),
    password: str(raw.password, 4096),
    token: str(raw.token, 8192),
    prefix: str(raw.prefix, 200) || defaults.prefix,
    apiKey: str(raw.apiKey, 1024),
    apiValue: str(raw.apiValue, 8192),
    apiIn: raw.apiIn === 'query' ? 'query' : 'header'
  };
}

function normalizeSettings(value: unknown): HttpSettings {
  const raw = record(value);
  const defaults = defaultSettings();
  return {
    timeout: int(raw.timeout, 0, 600000, defaults.timeout),
    credentials: oneOf(raw.credentials, CREDENTIALS, defaults.credentials),
    mode: oneOf(raw.mode, MODES, defaults.mode),
    cache: oneOf(raw.cache, CACHES, defaults.cache),
    redirect: oneOf(raw.redirect, REDIRECTS, defaults.redirect),
    referrerPolicy: oneOf(raw.referrerPolicy, REFERRER_POLICIES, defaults.referrerPolicy),
    integrity: str(raw.integrity, 512),
    keepalive: bool(raw.keepalive, defaults.keepalive),
    charset: oneOf(raw.charset, CHARSETS, defaults.charset)
  };
}

export function normalizeHttp(value: unknown): HttpConfig {
  const raw = record(value);
  return {
    method: oneOf(raw.method, HTTP_METHODS, 'GET'),
    url: str(raw.url, MAX_URL),
    params: keyValues(raw.params),
    headers: keyValues(raw.headers),
    body: normalizeBody(raw.body),
    auth: normalizeAuth(raw.auth),
    settings: normalizeSettings(raw.settings)
  };
}

export function normalizeWs(value: unknown): WsConfig {
  const raw = record(value);
  const defaults = defaultWs();
  return {
    url: str(raw.url, MAX_URL),
    protocols: str(raw.protocols, 1024),
    autoSend: str(raw.autoSend, MAX_BODY),
    heartbeat: int(raw.heartbeat, 0, 86400, defaults.heartbeat),
    heartbeatText: str(raw.heartbeatText, MAX_FIELD),
    reconnect: bool(raw.reconnect, defaults.reconnect),
    reconnectDelay: int(raw.reconnectDelay, 1, 3600, defaults.reconnectDelay),
    reconnectMax: int(raw.reconnectMax, 0, 1000, defaults.reconnectMax)
  };
}

export function normalizeDraft(value: unknown): Draft {
  const raw = record(value);
  return {
    id: str(raw.id, 64) || null,
    name: str(raw.name, 120),
    kind: raw.kind === 'ws' ? 'ws' : 'http',
    http: normalizeHttp(raw.http),
    ws: normalizeWs(raw.ws)
  };
}

export function normalizeRequest(value: unknown): SavedRequest | null {
  const raw = record(value);
  const kind: RequestKind = raw.kind === 'ws' ? 'ws' : 'http';
  const http = normalizeHttp(raw.http);
  const ws = normalizeWs(raw.ws);
  // 没有地址的请求没有保存价值
  if (!(kind === 'ws' ? ws.url : http.url).trim()) return null;
  const now = Date.now();
  return {
    id: str(raw.id, 64) || newId(),
    name: str(raw.name, 120).trim() || suggestName(kind, http, ws),
    kind,
    http,
    ws,
    pinned: bool(raw.pinned, false),
    createdAt: int(raw.createdAt, 0, Number.MAX_SAFE_INTEGER, now),
    updatedAt: int(raw.updatedAt, 0, Number.MAX_SAFE_INTEGER, now),
    useCount: int(raw.useCount, 0, Number.MAX_SAFE_INTEGER, 0)
  };
}

// id 重复的数据只保留第一条，避免列表里出现两个同名项
function uniqueById<T extends { id: string }>(items: T[]): T[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    if (seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });
}

function list<T>(value: unknown, normalize: (item: unknown) => T | null): T[] {
  if (!Array.isArray(value)) return [];
  return value.map(normalize).filter((item): item is T => item !== null);
}

// ---------- 加载与保存 ----------

export function loadRequests(): SavedRequest[] {
  return uniqueById(list(readJson(KEYS.requests), normalizeRequest));
}

export function saveRequests(requests: SavedRequest[]): boolean {
  return writeJson(KEYS.requests, requests);
}

export function loadDraft(): Draft {
  const stored = readJson(KEYS.draft);
  return stored === null ? defaultDraft() : normalizeDraft(stored);
}

export function saveDraft(draft: Draft): boolean {
  return writeJson(KEYS.draft, draft);
}

export function loadVariables(): KeyValue[] {
  const stored = readJson(KEYS.variables);
  return stored === null ? [newRow()] : keyValues(stored);
}

export function saveVariables(variables: KeyValue[]): boolean {
  return writeJson(KEYS.variables, variables);
}

// ---------- 列表处理 ----------

/** 置顶的在前，其余按最近使用时间倒序 */
export function sortRequests(requests: SavedRequest[]): SavedRequest[] {
  return [...requests].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return b.updatedAt - a.updatedAt;
  });
}

/** 超出上限时去掉最久没用的请求，置顶的始终保留 */
export function trimRequests(requests: SavedRequest[]): SavedRequest[] {
  if (requests.length <= MAX_REQUESTS) return requests;
  const keep = new Set(
    sortRequests(requests)
      .slice(0, MAX_REQUESTS)
      .map((item) => item.id)
  );
  return requests.filter((item) => keep.has(item.id));
}

/** 请求内容完全一样时指纹相同，用来判断是否需要新建一条 */
export function fingerprint(kind: RequestKind, http: HttpConfig, ws: WsConfig): string {
  const pairs = (rows: KeyValue[]) => rows.map((row) => [row.key, row.value, row.enabled]);
  if (kind === 'ws') {
    const { url, protocols, autoSend, heartbeat, heartbeatText, reconnect, reconnectDelay, reconnectMax } = ws;
    return JSON.stringify(['ws', url.trim(), protocols, autoSend, heartbeat, heartbeatText, reconnect, reconnectDelay, reconnectMax]);
  }
  const { method, url, params, headers, body, auth, settings } = http;
  const multipart = body.multipart.map((row) => [row.key, row.value, row.enabled, row.type]);
  return JSON.stringify([
    'http',
    method,
    url.trim(),
    pairs(params),
    pairs(headers),
    [body.type, body.json, pairs(body.form), multipart, body.raw, body.rawType],
    [auth.type, auth.username, auth.password, auth.token, auth.prefix, auth.apiKey, auth.apiValue, auth.apiIn],
    [
      settings.timeout,
      settings.credentials,
      settings.mode,
      settings.cache,
      settings.redirect,
      settings.referrerPolicy,
      settings.integrity,
      settings.keepalive,
      settings.charset
    ]
  ]);
}

// ---------- 导出与导入 ----------

export function buildExport(requests: SavedRequest[], variables: KeyValue[]): string {
  return JSON.stringify(
    { app: EXPORT_APP, version: EXPORT_VERSION, exportedAt: new Date().toISOString(), requests, variables },
    null,
    2
  );
}

export type ImportedData = {
  requests: SavedRequest[];
  /** 文件里没有变量时为 null */
  variables: KeyValue[] | null;
};

/** 解析导入文件；内容不对时抛出带中文说明的异常 */
export function parseImport(text: string): ImportedData {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('文件不是有效的 JSON');
  }
  const raw = record(data);
  if (raw.app !== EXPORT_APP) throw new Error('这不是接口调试导出的文件');
  return {
    requests: uniqueById(list(raw.requests, normalizeRequest)),
    variables: Array.isArray(raw.variables) ? keyValues(raw.variables) : null
  };
}

/** 导入的请求并入现有列表：同 id 的被导入的覆盖，其余保留 */
export function mergeRequests(current: SavedRequest[], imported: SavedRequest[]): SavedRequest[] {
  const result = [...current];
  for (const item of imported) {
    const index = result.findIndex((existing) => existing.id === item.id);
    if (index >= 0) result[index] = item;
    else result.push(item);
  }
  return result;
}

/** 导入的变量并入现有变量：同名的被导入的覆盖，其余保留 */
export function mergeVariables(current: KeyValue[], imported: KeyValue[]): KeyValue[] {
  const result = [...current];
  for (const row of imported) {
    if (!row.key.trim()) continue;
    const index = result.findIndex((existing) => existing.key === row.key);
    if (index >= 0) result[index] = { ...row, id: result[index].id };
    else result.push(row);
  }
  return result;
}
