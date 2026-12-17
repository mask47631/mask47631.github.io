import { ConvertError, positionText } from './convert';
import { describeJsonError, minifyJson } from './json';

// 这些字符两侧不需要空白
const TIGHT = new Set(['{', '}', ';', ',']);

/** 读取引号字符串，返回结束引号之后的位置 */
function readQuoted(src: string, start: number, quote: string, label: string): number {
  let i = start + 1;
  while (i < src.length) {
    const ch = src.charAt(i);
    if (ch === '\\') {
      i += 2;
      continue;
    }
    if (ch === quote) return i + 1;
    i++;
  }
  throw new ConvertError(`${label} 有误：${positionText(src, start)}的 ${quote} 没有闭合。`);
}

function isUrlStart(src: string, index: number): boolean {
  if (src.slice(index, index + 4).toLowerCase() !== 'url(') return false;
  const before = index === 0 ? '' : src.charAt(index - 1);
  return !/[A-Za-z0-9_-]/.test(before);
}

/** url( ... ) 里的内容原样保留 */
function readUrl(src: string, start: number): number {
  let i = start + 4;
  while (i < src.length) {
    const ch = src.charAt(i);
    if (ch === '"' || ch === "'") {
      i = readQuoted(src, i, ch, 'CSS');
      continue;
    }
    if (ch === ')') return i + 1;
    i++;
  }
  throw new ConvertError(`CSS 有误：${positionText(src, start)}的 url( 没有闭合。`);
}

/** 去注释、折叠空白；字符串与 url() 里的内容不动 */
export function minifyCss(src: string): string {
  const out: string[] = [];
  let pendingSpace = false;

  const lastChar = (): string => {
    for (let k = out.length - 1; k >= 0; k--) {
      const text = out[k];
      if (text.length > 0) return text.charAt(text.length - 1);
    }
    return '';
  };

  const push = (text: string): void => {
    if (out.length > 0 && pendingSpace) {
      const tight = TIGHT.has(lastChar()) || TIGHT.has(text.charAt(0));
      if (!tight) out.push(' ');
    }
    out.push(text);
    pendingSpace = false;
  };

  let i = 0;
  while (i < src.length) {
    const ch = src.charAt(i);
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\f') {
      pendingSpace = true;
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      const end = readQuoted(src, i, ch, 'CSS');
      push(src.slice(i, end));
      i = end;
      continue;
    }
    if (ch === '/' && src.charAt(i + 1) === '*') {
      const end = src.indexOf('*/', i + 2);
      if (end === -1) {
        throw new ConvertError(`CSS 有误：${positionText(src, i)}的注释 /* 没有闭合。`);
      }
      // 注释相当于一个空白，避免两侧的词粘在一起
      pendingSpace = true;
      i = end + 2;
      continue;
    }
    if (isUrlStart(src, i)) {
      const end = readUrl(src, i);
      push(src.slice(i, end));
      i = end;
      continue;
    }
    push(ch);
    i++;
  }
  return out.join('');
}

const PRESERVED = new Set(['pre', 'textarea', 'script', 'style']);

const TAG_NAME_RE = /^<\s*(\/?)\s*([A-Za-z][A-Za-z0-9:-]*)/;

/** 读一个标签，返回 > 之后的位置；属性值里的 > 不算标签结束 */
function readTag(src: string, start: number): number {
  let i = start + 1;
  while (i < src.length) {
    const ch = src.charAt(i);
    if (ch === '"' || ch === "'") {
      i = readQuoted(src, i, ch, 'HTML');
      continue;
    }
    if (ch === '>') return i + 1;
    i++;
  }
  throw new ConvertError(`HTML 有误：${positionText(src, start)}的标签没有闭合。`);
}

function findClosingTag(src: string, from: number, name: string): { start: number; end: number } {
  const match = new RegExp(`</${name}\\s*>`, 'i').exec(src.slice(from));
  if (!match) {
    throw new ConvertError(`HTML 有误：${positionText(src, from)}的 <${name}> 没有对应的 </${name}>。`);
  }
  const start = from + match.index;
  return { start, end: start + match[0].length };
}

function pushText(out: string[], text: string): void {
  const collapsed = text.replace(/\s+/g, ' ');
  if (collapsed !== ' ') {
    out.push(collapsed);
    return;
  }
  // 标签之间只含空白的文本：含换行就整段删掉，否则留一个空格，避免行内元素粘在一起
  const last = out.length > 0 ? out[out.length - 1] : '';
  if (last === '' || !last.endsWith('>')) return;
  if (/[\r\n]/.test(text)) return;
  out.push(' ');
}

/** 去注释、去掉标签之间的空白；pre / textarea / script / style 内部原样保留 */
export function minifyHtml(src: string): string {
  const out: string[] = [];
  let i = 0;
  while (i < src.length) {
    if (src.startsWith('<!--', i)) {
      const end = src.indexOf('-->', i + 4);
      if (end === -1) {
        throw new ConvertError(`HTML 有误：${positionText(src, i)}的注释 <!-- 没有闭合。`);
      }
      i = end + 3;
      continue;
    }
    if (src.charAt(i) === '<') {
      const end = readTag(src, i);
      const tag = src.slice(i, end);
      out.push(tag);
      i = end;
      const match = TAG_NAME_RE.exec(tag);
      const name = match ? match[2].toLowerCase() : '';
      const closing = match !== null && match[1] === '/';
      if (name !== '' && !closing && PRESERVED.has(name) && !tag.endsWith('/>')) {
        const close = findClosingTag(src, i, name);
        out.push(src.slice(i, close.start));
        out.push(src.slice(close.start, close.end));
        i = close.end;
      }
      continue;
    }
    const next = src.indexOf('<', i);
    const stop = next === -1 ? src.length : next;
    pushText(out, src.slice(i, stop));
    i = stop;
  }
  return out.join('');
}

/** JSON 压缩复用项目自带的校验器，出错时给出行列 */
export function minifyJsonText(src: string): string {
  try {
    return minifyJson(src);
  } catch (error) {
    throw new ConvertError(describeJsonError(src, error));
  }
}
