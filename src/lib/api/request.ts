import { formatJson } from '../json';
import { formatXml } from '../xml';
import { activePairs } from './kv';
import { appendParams, normalizeHttpUrl } from './url';
import {
  MAX_HEX_BYTES,
  MAX_TEXT_BODY,
  type HttpConfig,
  type KeyValue,
  type PreparedPart,
  type PreparedRequest,
  type ResponseData
} from './types';

const VAR_PATTERN = /\{\{\s*([^{}\s]+)\s*\}\}/g;

const hasOwn = (target: object, key: string): boolean => Object.prototype.hasOwnProperty.call(target, key);

// 浏览器不允许脚本设置的请求头，写了也会被忽略
const FORBIDDEN_HEADERS = new Set([
  'accept-charset',
  'accept-encoding',
  'access-control-request-headers',
  'access-control-request-method',
  'connection',
  'content-length',
  'cookie',
  'cookie2',
  'date',
  'dnt',
  'expect',
  'host',
  'keep-alive',
  'origin',
  'referer',
  'set-cookie',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'via'
]);

function isForbiddenHeader(name: string): boolean {
  const lower = name.trim().toLowerCase();
  return FORBIDDEN_HEADERS.has(lower) || lower.startsWith('proxy-') || lower.startsWith('sec-');
}

// ---------- 变量 ----------

/** 勾选且填了名称的变量；重名时取第一条 */
export function variablesMap(rows: KeyValue[]): Record<string, string> {
  const map: Record<string, string> = {};
  for (const row of rows) {
    const key = row.key.trim();
    if (row.enabled && key && !hasOwn(map, key)) map[key] = row.value;
  }
  return map;
}

/** 把 {{名称}} 换成变量的值；没有定义的保持原样 */
export function applyVariables(text: string, vars: Record<string, string>): string {
  return text.replace(VAR_PATTERN, (match, name: string) => (hasOwn(vars, name) ? vars[name] : match));
}

export function variableNames(text: string): string[] {
  const names: string[] = [];
  for (const match of text.matchAll(VAR_PATTERN)) {
    if (!names.includes(match[1])) names.push(match[1]);
  }
  return names;
}

// ---------- 组装请求 ----------

export type PrepareInput = {
  http: HttpConfig;
  vars: Record<string, string>;
  /** multipart 里选中的文件，按行 id */
  files: Record<string, File>;
  binaryFile: File | null;
};

function encodeBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function appendHeader(headers: Headers, name: string, value: string, warnings: string[]): void {
  try {
    headers.append(name, value);
  } catch {
    warnings.push(`请求头 ${name} 的名称或值不合法，已跳过。`);
  }
}

/** 把表单里的内容变成可以交给 fetch 的请求；地址不合法时抛出带中文说明的异常 */
export function prepareRequest({ http, vars, files, binaryFile }: PrepareInput): PreparedRequest {
  const warnings: string[] = [];
  const used = new Set<string>();
  const resolve = (text: string): string => {
    for (const name of variableNames(text)) used.add(name);
    return applyVariables(text, vars);
  };

  const params = activePairs(http.params).map(([key, value]) => [resolve(key), resolve(value)] as [string, string]);
  const userHeaders = activePairs(http.headers).map(([key, value]) => [resolve(key), resolve(value)] as [string, string]);

  const auth = http.auth;
  if (auth.type === 'apikey' && auth.apiIn === 'query' && auth.apiKey.trim()) {
    params.push([resolve(auth.apiKey), resolve(auth.apiValue)]);
  }
  const url = appendParams(normalizeHttpUrl(resolve(http.url)), params);

  const headers = new Headers();
  for (const [name, value] of userHeaders) {
    if (isForbiddenHeader(name)) {
      warnings.push(`浏览器会忽略请求头 ${name}，确实需要的话用“复制 cURL”在终端里发。`);
      continue;
    }
    appendHeader(headers, name, value, warnings);
  }

  if (auth.type === 'basic') {
    const username = resolve(auth.username);
    const password = resolve(auth.password);
    if (username || password) headers.set('Authorization', `Basic ${encodeBase64(`${username}:${password}`)}`);
  } else if (auth.type === 'bearer') {
    const token = resolve(auth.token);
    if (token) headers.set('Authorization', `${resolve(auth.prefix).trim() || 'Bearer'} ${token}`);
  } else if (auth.type === 'apikey' && auth.apiIn === 'header' && auth.apiKey.trim()) {
    appendHeader(headers, resolve(auth.apiKey), resolve(auth.apiValue), warnings);
  }

  // 用户自己填了 Content-Type 就按用户的来
  const setContentType = (value: string) => {
    if (!headers.has('content-type')) headers.set('Content-Type', value);
  };

  const { body: config } = http;
  let body: BodyInit | null = null;
  let bodyType: PreparedRequest['bodyType'] = 'none';
  let bodyText = '';
  let parts: PreparedPart[] = [];
  let fileName = '';

  if (config.type !== 'none' && (http.method === 'GET' || http.method === 'HEAD')) {
    warnings.push(`${http.method} 请求不能带请求体，已忽略。`);
  } else if (config.type === 'json') {
    bodyText = resolve(config.json);
    if (bodyText.trim()) {
      body = bodyText;
      bodyType = 'json';
      setContentType('application/json');
      try {
        JSON.parse(bodyText);
      } catch {
        warnings.push('JSON 请求体格式不正确，服务器可能无法解析。');
      }
    }
  } else if (config.type === 'form') {
    const form = new URLSearchParams();
    for (const [key, value] of activePairs(config.form)) form.append(resolve(key), resolve(value));
    bodyText = form.toString();
    if (bodyText) {
      body = bodyText;
      bodyType = 'form';
      setContentType('application/x-www-form-urlencoded');
    }
  } else if (config.type === 'raw') {
    bodyText = resolve(config.raw);
    if (bodyText) {
      body = bodyText;
      bodyType = 'raw';
      setContentType(config.rawType.trim() || 'text/plain;charset=UTF-8');
    }
  } else if (config.type === 'multipart') {
    const form = new FormData();
    for (const row of config.multipart) {
      if (!row.enabled || !row.key.trim()) continue;
      const key = resolve(row.key);
      if (row.type === 'file') {
        const file = files[row.id];
        if (!file) {
          warnings.push(`文件字段 ${key} 还没有选择文件，已跳过。`);
          continue;
        }
        form.append(key, file, file.name);
        parts.push({ key, value: '', fileName: file.name });
      } else {
        const value = resolve(row.value);
        form.append(key, value);
        parts.push({ key, value, fileName: '' });
      }
    }
    if (parts.length) {
      body = form;
      bodyType = 'multipart';
      // boundary 要由浏览器生成，不能让手动设置的 Content-Type 盖掉
      if (headers.has('content-type')) {
        headers.delete('content-type');
        warnings.push('multipart 请求的 Content-Type 由浏览器生成，已忽略手动设置的。');
      }
    }
  } else if (config.type === 'binary') {
    if (binaryFile) {
      body = binaryFile;
      bodyType = 'binary';
      fileName = binaryFile.name;
      setContentType(binaryFile.type || 'application/octet-stream');
    } else {
      warnings.push('还没有选择二进制文件，请求体为空。');
    }
  }

  const missing = [...used].filter((name) => !hasOwn(vars, name));
  if (missing.length) warnings.push(`有未定义的变量：${missing.map((name) => `{{${name}}}`).join('、')}。`);

  return {
    method: http.method,
    url,
    headers: Array.from(headers.entries()),
    userHeaders,
    body,
    bodyType,
    bodyText,
    parts,
    fileName,
    settings: http.settings,
    warnings
  };
}

// ---------- 发送与读取响应 ----------

function isTextContent(contentType: string): boolean {
  const type = contentType.split(';', 1)[0].trim().toLowerCase();
  // 没写类型时先当文本试一下
  if (!type) return true;
  if (type.startsWith('text/') || type === 'application/x-www-form-urlencoded') return true;
  if (type.endsWith('+json') || type.endsWith('+xml')) return true;
  return /\b(json|xml|javascript|ecmascript|graphql|yaml)\b/.test(type);
}

function charsetOf(contentType: string, override: string): string {
  if (override !== 'auto') return override;
  const match = /charset\s*=\s*"?([^";\s]+)/i.exec(contentType);
  return match ? match[1].toLowerCase() : 'utf-8';
}

function decodeText(buffer: ArrayBuffer, charset: string): string {
  try {
    return new TextDecoder(charset).decode(buffer);
  } catch {
    // 浏览器不认识这个字符集时按 UTF-8 解码
    return new TextDecoder().decode(buffer);
  }
}

export function hexPreview(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const lines: string[] = [];
  for (let offset = 0; offset < bytes.length; offset += 16) {
    const slice = bytes.subarray(offset, offset + 16);
    const hex = Array.from(slice, (byte) => byte.toString(16).padStart(2, '0')).join(' ');
    const text = Array.from(slice, (byte) => (byte >= 32 && byte < 127 ? String.fromCharCode(byte) : '.')).join('');
    lines.push(`${offset.toString(16).padStart(8, '0')}  ${hex.padEnd(47, ' ')}  ${text}`);
  }
  return lines.join('\n');
}

/** 读取响应；被取消或超时时抛出 AbortError，其余失败抛出 fetch 的异常 */
export async function sendRequest(request: PreparedRequest, signal: AbortSignal): Promise<ResponseData> {
  const { settings } = request;
  const init: RequestInit = {
    method: request.method,
    headers: request.headers,
    body: request.body ?? undefined,
    credentials: settings.credentials,
    mode: settings.mode,
    cache: settings.cache,
    redirect: settings.redirect,
    referrerPolicy: settings.referrerPolicy,
    integrity: settings.integrity.trim() || undefined,
    keepalive: settings.keepalive,
    signal
  };

  const started = performance.now();
  const response = await fetch(request.url, init);
  const base = {
    status: response.status,
    statusText: response.statusText,
    ok: response.ok,
    type: response.type,
    url: response.url || request.url,
    redirected: response.redirected,
    headers: Array.from(response.headers.entries()),
    contentType: response.headers.get('content-type') ?? ''
  };

  if (response.type === 'opaque' || response.type === 'opaqueredirect') {
    return {
      ...base,
      timeMs: Math.round(performance.now() - started),
      size: 0,
      bodyKind: 'opaque',
      body: '',
      hex: '',
      blob: null,
      truncated: false
    };
  }

  const blob = await response.blob();
  const timeMs = Math.round(performance.now() - started);
  if (isTextContent(base.contentType)) {
    const truncated = blob.size > MAX_TEXT_BODY;
    const part = truncated ? blob.slice(0, MAX_TEXT_BODY) : blob;
    const body = decodeText(await part.arrayBuffer(), charsetOf(base.contentType, settings.charset));
    return { ...base, timeMs, size: blob.size, bodyKind: 'text', body, hex: '', blob, truncated };
  }
  const hex = hexPreview(await blob.slice(0, MAX_HEX_BYTES).arrayBuffer());
  return { ...base, timeMs, size: blob.size, bodyKind: 'binary', body: '', hex, blob, truncated: false };
}

export function describeFetchError(error: unknown, url: string): string {
  const message = error instanceof Error ? error.message : String(error);
  if (location.protocol === 'https:' && url.startsWith('http://')) {
    return `请求失败：${message}。当前页面是 HTTPS，浏览器会拦截发往 HTTP 的请求。`;
  }
  return `请求失败：${message}。可能是网络不通、地址有误，或者目标服务器没有允许跨域（CORS）请求。`;
}

// ---------- 展示与导出 ----------

/** JSON、XML 响应排版；排不了就按原文显示 */
export function prettyBody(body: string, contentType: string): string {
  const trimmed = body.trim();
  if (!trimmed) return body;
  const type = contentType.toLowerCase();
  try {
    if (type.includes('json') || trimmed.startsWith('{') || trimmed.startsWith('[')) return formatJson(body, '  ');
    if (type.includes('xml') || trimmed.startsWith('<')) return formatXml(body, '  ');
  } catch {
    // 不是合法的 JSON 或 XML
  }
  return body;
}

const EXTENSIONS: Record<string, string> = {
  'application/json': '.json',
  'application/xml': '.xml',
  'text/xml': '.xml',
  'text/html': '.html',
  'text/plain': '.txt',
  'text/csv': '.csv',
  'text/javascript': '.js',
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/gif': '.gif',
  'image/webp': '.webp',
  'image/svg+xml': '.svg',
  'application/pdf': '.pdf',
  'application/zip': '.zip'
};

/** 下载响应时用的文件名，取自地址路径，没有扩展名时按类型补一个 */
export function suggestFileName(response: ResponseData): string {
  let name = 'response';
  try {
    const path = new URL(response.url).pathname;
    const base = path.slice(path.lastIndexOf('/') + 1);
    if (base) name = decodeURIComponent(base);
  } catch {
    // 地址解析不了就用默认名
  }
  const type = response.contentType.split(';', 1)[0].trim().toLowerCase();
  const extension = EXTENSIONS[type];
  if (extension && !name.toLowerCase().endsWith(extension)) name += extension;
  return name;
}

const quote = (value: string): string => `'${value.replace(/'/g, "'\\''")}'`;

/** 生成等价的 cURL 命令；cURL 不受浏览器限制，可以带上被浏览器忽略的请求头 */
export function toCurl(request: PreparedRequest): string {
  const lines = [`curl -X ${request.method} ${quote(request.url)}`];
  const names = new Set(request.userHeaders.map(([name]) => name.toLowerCase()));
  const headers = [...request.userHeaders];
  // 认证和默认 Content-Type 是页面补上的，命令里也要有
  for (const header of request.headers) {
    if (!names.has(header[0].toLowerCase())) headers.push(header);
  }
  for (const [name, value] of headers) lines.push(`  -H ${quote(`${name}: ${value}`)}`);

  if (request.bodyType === 'json' || request.bodyType === 'raw') {
    lines.push(`  --data-raw ${quote(request.bodyText)}`);
  } else if (request.bodyType === 'form') {
    lines.push(`  --data ${quote(request.bodyText)}`);
  } else if (request.bodyType === 'multipart') {
    for (const part of request.parts) {
      lines.push(`  -F ${quote(part.fileName ? `${part.key}=@${part.fileName}` : `${part.key}=${part.value}`)}`);
    }
  } else if (request.bodyType === 'binary') {
    lines.push(`  --data-binary ${quote(`@${request.fileName}`)}`);
  }

  const { settings } = request;
  if (settings.redirect === 'follow') lines.push('  -L');
  else if (settings.redirect === 'error') lines.push('  --max-redirs 0');
  if (settings.timeout > 0) lines.push(`  --max-time ${Math.max(1, Math.round(settings.timeout / 1000))}`);
  return lines.join(' \\\n');
}
