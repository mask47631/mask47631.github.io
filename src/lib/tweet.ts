// 推文数据来自 FxTwitter 的公开接口：https://docs.fxembed.com/api/introduction

export type TweetMedia = {
  type: 'photo' | 'video' | 'gif';
  url: string;
  width: number | null;
  height: number | null;
  thumbnailUrl: string | null;
  duration: number | null;
};

export type Tweet = {
  id: string;
  url: string;
  text: string;
  author: {
    name: string;
    screenName: string;
    avatarUrl: string;
  };
  media: TweetMedia[];
};

const API = 'https://api.fxtwitter.com/2/status/';
const STATUS_PATH = /\/status\/(\d{5,25})(?:$|\/)/;

// 从推文链接或纯数字里取出推文 ID
export function parseTweetLink(input: string): string | null {
  const value = input.trim();
  if (/^\d{5,25}$/.test(value)) return value;

  let path = value;
  try {
    path = new URL(value).pathname;
  } catch {
    // 不是完整链接时按路径处理
  }
  const match = STATUS_PATH.exec(path);
  return match ? match[1] : null;
}

// 只信任 X 的媒体域名，接口返回的其他地址一律不用
function isXMediaUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && (url.hostname === 'twimg.com' || url.hostname.endsWith('.twimg.com'));
  } catch {
    return false;
  }
}

function isTweetUrl(value: string): boolean {
  try {
    const url = new URL(value);
    const host = url.hostname;
    return (
      url.protocol === 'https:' &&
      (host === 'x.com' || host.endsWith('.x.com') || host === 'twitter.com' || host.endsWith('.twitter.com'))
    );
  } catch {
    return false;
  }
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function numberOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

type ApiMedia = {
  type?: unknown;
  url?: unknown;
  width?: unknown;
  height?: unknown;
  thumbnail_url?: unknown;
  duration?: unknown;
};

type ApiResponse = {
  code?: unknown;
  status?: {
    id?: unknown;
    url?: unknown;
    text?: unknown;
    author?: { name?: unknown; screen_name?: unknown; avatar_url?: unknown };
    media?: { all?: unknown };
  } | null;
};

function toMedia(item: ApiMedia): TweetMedia | null {
  const url = text(item.url);
  if (!isXMediaUrl(url)) return null;

  const type = text(item.type);
  const thumbnail = text(item.thumbnail_url);
  return {
    type: type === 'video' || type === 'gif' ? type : 'photo',
    url,
    width: numberOrNull(item.width),
    height: numberOrNull(item.height),
    thumbnailUrl: isXMediaUrl(thumbnail) ? thumbnail : null,
    duration: numberOrNull(item.duration)
  };
}

function failureMessage(status: number): string {
  if (status === 400) return '推文链接无效';
  if (status === 401) return '这条推文来自受保护的账号，无法获取';
  if (status === 404) return '找不到这条推文，可能已删除或账号受保护';
  if (status === 429) return '请求太频繁，请稍后再试';
  return `获取失败（错误码 ${status}）`;
}

export async function fetchTweet(id: string): Promise<Tweet> {
  let response: Response;
  try {
    response = await fetch(API + id);
  } catch {
    throw new Error('无法连接 FxTwitter 接口，请稍后重试');
  }

  let data: ApiResponse;
  try {
    data = (await response.json()) as ApiResponse;
  } catch {
    throw new Error('接口返回的数据无法解析，请稍后重试');
  }

  const status = data.status;
  if (!response.ok || !status) throw new Error(failureMessage(response.status));

  const author = status.author ?? {};
  const avatar = text(author.avatar_url);
  const url = text(status.url);
  const all = Array.isArray(status.media?.all) ? (status.media.all as ApiMedia[]) : [];

  return {
    id: text(status.id) || id,
    url: isTweetUrl(url) ? url : '',
    text: text(status.text),
    author: {
      name: text(author.name),
      screenName: text(author.screen_name),
      avatarUrl: isXMediaUrl(avatar) ? avatar : ''
    },
    media: all.map(toMedia).filter((item): item is TweetMedia => item !== null)
  };
}

export function mediaFileName(id: string, index: number, item: TweetMedia): string {
  let extension = 'mp4';
  if (item.type === 'photo') {
    const match = /\.(jpe?g|png|webp)$/i.exec(new URL(item.url).pathname);
    extension = match ? match[1].toLowerCase().replace('jpeg', 'jpg') : 'jpg';
  }
  return `tweet-${id}-${index + 1}.${extension}`;
}
