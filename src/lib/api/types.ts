/** 接口调试：HTTP 请求和 WebSocket 测试的数据结构 */

export type RequestKind = 'http' | 'ws';

// 浏览器不允许脚本发送 TRACE、CONNECT、TRACK，所以不提供
export const HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'] as const;
export type HttpMethod = (typeof HTTP_METHODS)[number];

/** 参数、请求头、表单、变量共用的一行 */
export type KeyValue = {
  id: string;
  key: string;
  value: string;
  enabled: boolean;
};

export const BODY_TYPES = ['none', 'json', 'form', 'multipart', 'raw', 'binary'] as const;
export type BodyType = (typeof BODY_TYPES)[number];

export type MultipartRow = KeyValue & {
  type: 'text' | 'file';
};

export type BodyConfig = {
  type: BodyType;
  json: string;
  /** application/x-www-form-urlencoded */
  form: KeyValue[];
  /** multipart/form-data；文件行的 value 只记文件名，文件本身不落盘 */
  multipart: MultipartRow[];
  raw: string;
  /** 原始文本请求体的 Content-Type */
  rawType: string;
};

export const AUTH_TYPES = ['none', 'basic', 'bearer', 'apikey'] as const;
export type AuthType = (typeof AUTH_TYPES)[number];

export type AuthConfig = {
  type: AuthType;
  username: string;
  password: string;
  token: string;
  /** Bearer 的前缀，默认 Bearer */
  prefix: string;
  apiKey: string;
  apiValue: string;
  apiIn: 'header' | 'query';
};

export const CREDENTIALS = ['omit', 'same-origin', 'include'] as const;
export type CredentialsMode = (typeof CREDENTIALS)[number];

export const MODES = ['cors', 'no-cors', 'same-origin'] as const;
export type ModeOption = (typeof MODES)[number];

export const CACHES = ['default', 'no-store', 'reload', 'no-cache', 'force-cache', 'only-if-cached'] as const;
export type CacheOption = (typeof CACHES)[number];

export const REDIRECTS = ['follow', 'manual', 'error'] as const;
export type RedirectOption = (typeof REDIRECTS)[number];

export const REFERRER_POLICIES = [
  'no-referrer',
  'no-referrer-when-downgrade',
  'origin',
  'origin-when-cross-origin',
  'same-origin',
  'strict-origin',
  'strict-origin-when-cross-origin',
  'unsafe-url'
] as const;
export type ReferrerPolicyOption = (typeof REFERRER_POLICIES)[number];

/** 响应解码用的字符集；auto 表示按 Content-Type 里的 charset */
export const CHARSETS = ['auto', 'utf-8', 'gbk', 'gb18030', 'big5', 'iso-8859-1', 'utf-16le'] as const;

export type HttpSettings = {
  /** 超时（毫秒），0 表示不限制 */
  timeout: number;
  credentials: CredentialsMode;
  mode: ModeOption;
  cache: CacheOption;
  redirect: RedirectOption;
  referrerPolicy: ReferrerPolicyOption;
  integrity: string;
  keepalive: boolean;
  charset: string;
};

export type HttpConfig = {
  method: HttpMethod;
  url: string;
  params: KeyValue[];
  headers: KeyValue[];
  body: BodyConfig;
  auth: AuthConfig;
  settings: HttpSettings;
};

export type WsConfig = {
  url: string;
  /** 子协议，逗号分隔 */
  protocols: string;
  /** 连接成功后自动发送的消息 */
  autoSend: string;
  /** 心跳间隔（秒），0 表示不发心跳 */
  heartbeat: number;
  heartbeatText: string;
  reconnect: boolean;
  /** 重连间隔（秒） */
  reconnectDelay: number;
  /** 重连次数上限，0 表示不限 */
  reconnectMax: number;
};

/** 编辑器里正在编辑的请求；id 为 null 表示还没进列表 */
export type Draft = {
  id: string | null;
  name: string;
  kind: RequestKind;
  http: HttpConfig;
  ws: WsConfig;
};

export type SavedRequest = Omit<Draft, 'id'> & {
  id: string;
  pinned: boolean;
  createdAt: number;
  /** 最近一次发送或保存的时间 */
  updatedAt: number;
  useCount: number;
};

export type PreparedPart = {
  key: string;
  value: string;
  /** 有值表示这一行是文件 */
  fileName: string;
};

export type PreparedRequest = {
  method: HttpMethod;
  url: string;
  /** 交给 fetch 的请求头，含默认 Content-Type 和认证 */
  headers: Array<[string, string]>;
  /** 用户填写的请求头；cURL 不受浏览器限制，按这份生成 */
  userHeaders: Array<[string, string]>;
  body: BodyInit | null;
  /** 实际使用的请求体类型；none 表示没有请求体 */
  bodyType: BodyType;
  /** 文本形式的请求体，文件请求体为空 */
  bodyText: string;
  parts: PreparedPart[];
  /** 二进制请求体的文件名 */
  fileName: string;
  settings: HttpSettings;
  warnings: string[];
};

export type ResponseData = {
  status: number;
  statusText: string;
  ok: boolean;
  /** basic / cors / opaque / opaqueredirect */
  type: string;
  url: string;
  redirected: boolean;
  timeMs: number;
  size: number;
  headers: Array<[string, string]>;
  contentType: string;
  /** text：文本；binary：二进制；opaque：浏览器不让我们读 */
  bodyKind: 'text' | 'binary' | 'opaque';
  body: string;
  /** 二进制内容的十六进制预览 */
  hex: string;
  blob: Blob | null;
  /** 文本太长，只保留了开头 */
  truncated: boolean;
};

export type WsStatus = 'idle' | 'connecting' | 'open' | 'closing' | 'retrying' | 'closed';

export type WsMessage = {
  id: string;
  dir: 'in' | 'out' | 'sys';
  text: string;
  time: number;
  size: number;
  binary: boolean;
};

/** 文本响应最多读取这么多，超出部分不读进内存 */
export const MAX_TEXT_BODY = 2 * 1024 * 1024;
/** 二进制响应做十六进制预览的字节数 */
export const MAX_HEX_BYTES = 1024;
/** 单条 WebSocket 消息最多保留的字符数 */
export const MAX_WS_TEXT = 256 * 1024;
/** 消息记录最多保留的条数 */
export const MAX_WS_MESSAGES = 500;
