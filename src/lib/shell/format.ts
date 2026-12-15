import type { FileEntry } from './types';

const UNITS = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];

export function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export function formatSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${unit === 0 ? value : value.toFixed(value >= 100 ? 0 : 1)} ${UNITS[unit]}`;
}

export function formatTime(seconds: number): string {
  if (!seconds) return '—';
  const date = new Date(seconds * 1000);
  const pad = (value: number) => String(value).padStart(2, '0');
  const month = pad(date.getMonth() + 1);
  const day = pad(date.getDate());
  // 本年的文件不显示年份，给表格省出一列的宽度
  if (date.getFullYear() === new Date().getFullYear()) {
    return `${month}-${day} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
  }
  return `${date.getFullYear()}-${month}-${day}`;
}

const TYPE_CHARS: Record<number, string> = {
  0o100000: '-',
  0o040000: 'd',
  0o120000: 'l',
  0o020000: 'c',
  0o060000: 'b',
  0o010000: 'p',
  0o140000: 's'
};

/** 把权限位写成 ls -l 的样子，例如 -rw-r--r-- */
export function formatMode(mode: number): string {
  let text = TYPE_CHARS[mode & 0o170000] ?? '?';
  const triad = (bits: number, special: number, set: string, unset: string) => {
    text += bits & 4 ? 'r' : '-';
    text += bits & 2 ? 'w' : '-';
    if (bits & 1) text += special ? set : 'x';
    else text += special ? unset : '-';
  };
  triad((mode >> 6) & 7, mode & 0o4000, 's', 'S');
  triad((mode >> 3) & 7, mode & 0o2000, 's', 'S');
  triad(mode & 7, mode & 0o1000, 't', 'T');
  return text;
}

export function joinPath(dir: string, name: string): string {
  return dir.endsWith('/') ? dir + name : `${dir}/${name}`;
}

export function parentPath(path: string): string {
  const trimmed = path.replace(/\/+$/, '');
  const index = trimmed.lastIndexOf('/');
  return index <= 0 ? '/' : trimmed.slice(0, index);
}

export function baseName(path: string): string {
  const trimmed = path.replace(/\/+$/, '');
  const index = trimmed.lastIndexOf('/');
  return index < 0 ? trimmed : trimmed.slice(index + 1);
}

/** 把路径包成 shell 里的单引号字符串 */
export function quoteShell(value: string): string {
  return `'${value.replace(/'/g, "'\\''")}'`;
}

export function isDirectory(entry: FileEntry): boolean {
  return entry.type === 'dir' || (entry.type === 'link' && entry.linkType === 'dir');
}

export type SortKey = 'name' | 'size' | 'mtime';

/** 文件夹排在前面，其余按指定的列排序 */
export function sortEntries(entries: FileEntry[], key: SortKey, ascending: boolean): FileEntry[] {
  const direction = ascending ? 1 : -1;
  const byName = (a: FileEntry, b: FileEntry) => a.name.localeCompare(b.name, 'zh-CN', { numeric: true });
  return [...entries].sort((a, b) => {
    const folders = (isDirectory(a) ? 0 : 1) - (isDirectory(b) ? 0 : 1);
    if (folders !== 0) return folders;
    if (key === 'name') return byName(a, b) * direction;
    return (a[key] - b[key]) * direction || byName(a, b);
  });
}

export function downloadBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name.replace(/[\\/:*?"<>|]/g, '_');
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** 把 base64 内容按 UTF-8 解码成文本；不是合法 UTF-8 时抛出异常 */
export function decodeText(base64: string): string {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}

export function encodeText(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}
