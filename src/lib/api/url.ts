/** 本机和内网地址默认用不加密的协议，其余默认用加密的 */
function isLocalHost(host: string): boolean {
  const name = host.toLowerCase().replace(/^\[|\]$/g, '');
  if (['localhost', '0.0.0.0', '::1'].includes(name)) return true;
  if (name.endsWith('.local') || name.endsWith('.localhost')) return true;
  return (
    /^127\./.test(name) ||
    /^10\./.test(name) ||
    /^192\.168\./.test(name) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(name)
  );
}

/** 没写协议时补上协议；已经写了协议的不动 */
export function withScheme(input: string, secure: string, plain: string): string {
  const value = input.trim().replace(/^\/\//, '');
  if (!value) return '';
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(value)) return value;
  // "ws:example.com" 这种漏了斜杠的写法
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(value)) return value.replace(/^([a-zA-Z][a-zA-Z0-9+.-]*):/, '$1://');
  const authority = value.split(/[/?#]/, 1)[0];
  const host = authority.slice(authority.lastIndexOf('@') + 1);
  return `${isLocalHost(host) ? plain : secure}://${value}`;
}

export function normalizeHttpUrl(input: string): URL {
  let url: URL;
  try {
    url = new URL(withScheme(input, 'https', 'http'));
  } catch {
    throw new Error('地址格式不正确，请填写完整的 URL，例如 https://example.com/api');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('只支持 http:// 和 https:// 地址');
  }
  return url;
}

export function normalizeWsUrl(input: string): string {
  let url: URL;
  try {
    url = new URL(withScheme(input, 'wss', 'ws'));
  } catch {
    throw new Error('地址格式不正确，请填写完整的 URL，例如 wss://example.com/ws');
  }
  // http(s) 地址可以直接当成 ws(s) 用
  if (url.protocol === 'http:') url.protocol = 'ws:';
  else if (url.protocol === 'https:') url.protocol = 'wss:';
  if (url.protocol !== 'ws:' && url.protocol !== 'wss:') {
    throw new Error('只支持 ws:// 和 wss:// 地址');
  }
  return url.toString();
}

/** 在地址后面追加查询参数，地址里原有的参数保留 */
export function appendParams(url: URL, params: Array<[string, string]>): string {
  for (const [key, value] of params) url.searchParams.append(key, value);
  return url.toString();
}
