/**
 * 文本处理页面的纯逻辑：正则测试、文本整理、统计与命名风格转换。
 * 不依赖 React，所有函数都是纯函数。
 */

export type RegexFlag = 'g' | 'i' | 'm' | 's' | 'u' | 'y';

/** 可勾选的标志，顺序固定，拼接后直接交给 RegExp */
export const REGEX_FLAGS: ReadonlyArray<{ flag: RegexFlag; label: string }> = [
  { flag: 'g', label: 'g 全局' },
  { flag: 'i', label: 'i 忽略大小写' },
  { flag: 'm', label: 'm 多行' },
  { flag: 's', label: 's 点号匹配换行' },
  { flag: 'u', label: 'u Unicode' },
  { flag: 'y', label: 'y 粘性' }
];

export type CommonPattern = {
  id: string;
  name: string;
  pattern: string;
  flags: string;
  /** 点击填入时的简短说明 */
  note: string;
  /** 文本框为空时一并填入的示例文本 */
  sample: string;
};

/** 常用正则速查 */
export const COMMON_PATTERNS: ReadonlyArray<CommonPattern> = [
  {
    id: 'email',
    name: '邮箱',
    pattern: '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}',
    flags: 'g',
    note: '常见邮箱格式，不校验域名是否真实存在',
    sample: '联系邮箱：hello@example.com，备用 support@example.org。'
  },
  {
    id: 'ipv4',
    name: 'IPv4',
    pattern: '(?:(?:25[0-5]|2[0-4]\\d|1\\d{2}|[1-9]?\\d)\\.){3}(?:25[0-5]|2[0-4]\\d|1\\d{2}|[1-9]?\\d)',
    flags: 'g',
    note: '每段 0–255，不判断是否属于保留地址',
    sample: '网关 192.168.1.1，广播 255.255.255.255，错误写法 999.1.1.1。'
  },
  {
    id: 'ipv6',
    name: 'IPv6',
    pattern:
      '(?:[0-9A-Fa-f]{1,4}:){7}[0-9A-Fa-f]{1,4}|(?:[0-9A-Fa-f]{1,4}:){1,7}:|(?:[0-9A-Fa-f]{1,4}:){1,6}:[0-9A-Fa-f]{1,4}|(?:[0-9A-Fa-f]{1,4}:){1,5}(?::[0-9A-Fa-f]{1,4}){1,2}|(?:[0-9A-Fa-f]{1,4}:){1,4}(?::[0-9A-Fa-f]{1,4}){1,3}|(?:[0-9A-Fa-f]{1,4}:){1,3}(?::[0-9A-Fa-f]{1,4}){1,4}|(?:[0-9A-Fa-f]{1,4}:){1,2}(?::[0-9A-Fa-f]{1,4}){1,5}|[0-9A-Fa-f]{1,4}:(?::[0-9A-Fa-f]{1,4}){1,6}|:(?:(?::[0-9A-Fa-f]{1,4}){1,7}|:)|fe80:(?::[0-9A-Fa-f]{0,4}){0,4}%[0-9A-Za-z]+|::(?:ffff(?::0{1,4})?:)?(?:(?:25[0-5]|(?:2[0-4]|1?[0-9])?[0-9])\\.){3}(?:25[0-5]|(?:2[0-4]|1?[0-9])?[0-9])|(?:[0-9A-Fa-f]{1,4}:){1,4}:(?:(?:25[0-5]|(?:2[0-4]|1?[0-9])?[0-9])\\.){3}(?:25[0-5]|(?:2[0-4]|1?[0-9])?[0-9])',
    flags: 'g',
    note: '覆盖完整写法、:: 压缩写法与内嵌 IPv4，匹配结果可能偏宽',
    sample: '完整写法 2001:0db8:85a3:0000:0000:8a2e:0370:7334，压缩写法 ::1。'
  },
  {
    id: 'url',
    name: 'URL',
    pattern: 'https?://[^\\s<>"\' ]+',
    flags: 'g',
    note: '只匹配 http 与 https 链接',
    sample: '文档 https://example.com/docs?a=1#top ，本地 http://localhost:5173/ 。'
  },
  {
    id: 'phone',
    name: '手机号',
    pattern: '1[3-9]\\d{9}',
    flags: 'g',
    note: '中国大陆 11 位手机号',
    sample: '手机 13800138000，座机 010-88886666。'
  },
  {
    id: 'idcard',
    name: '身份证',
    pattern: '[1-9]\\d{5}(?:18|19|20)\\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\\d|3[01])\\d{3}[\\dXx]',
    flags: 'g',
    note: '18 位二代身份证的格式，不校验校验位',
    sample: '11010519900307123X'
  },
  {
    id: 'date',
    name: '日期',
    pattern: '\\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\\d|3[01])',
    flags: 'g',
    note: 'YYYY-MM-DD，不判断大小月与闰年',
    sample: '2026-12-17 发布，2026-13-45 不合法。'
  },
  {
    id: 'hex',
    name: '十六进制颜色',
    pattern: '#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\\b',
    flags: 'g',
    note: '3 位、6 位与带透明度的 8 位写法',
    sample: '主色 #111，次色 #f7f7f7，带透明度 #11223344。'
  },
  {
    id: 'int',
    name: '整数',
    pattern: '[-+]?\\d+',
    flags: 'g',
    note: '可带正负号的整数',
    sample: '从 -12 到 3400，共 5 个。'
  },
  {
    id: 'decimal',
    name: '小数',
    pattern: '[-+]?\\d+\\.\\d+',
    flags: 'g',
    note: '带小数点的数字',
    sample: '圆周率约 3.14159，温度 -2.5 度。'
  },
  {
    id: 'chinese',
    name: '中文字符',
    pattern: '[\\u4e00-\\u9fa5]+',
    flags: 'g',
    note: '常用汉字',
    sample: 'Hello 世界，你好 World。'
  },
  {
    id: 'blank',
    name: '空白行',
    pattern: '^[ \\t]*$',
    flags: 'gm',
    note: '只含空格或制表符的行，需要 m 标志',
    sample: '第一行\n\n第二行\n   \n第三行'
  }
];

export type RegexSegment = {
  text: string;
  /** 是否为匹配到的内容 */
  hit: boolean;
};

export type RegexMatch = {
  index: number;
  end: number;
  text: string;
  /** 编号捕获组，从 1 开始；未参与匹配为 null */
  groups: Array<string | null>;
  named: Array<{ name: string; value: string | null }>;
};

export type RegexResult =
  | { ok: true; matches: RegexMatch[]; segments: RegexSegment[]; truncated: boolean }
  | { ok: false; error: string };

/** 最多收集的匹配数量，超出后停止，避免正则写错时卡死页面 */
const MAX_MATCHES = 2000;

const ERROR_HINTS: ReadonlyArray<[string, string]> = [
  ['Unterminated group', '括号没有闭合'],
  ['Unterminated character class', '方括号没有闭合'],
  ['Nothing to repeat', '量词（*、+、?、{n}）前面没有可以重复的内容'],
  ['Lone quantifier brackets', '量词的花括号不成对'],
  ['Incomplete quantifier', '量词不完整'],
  ['Numbers out of order', '量词 {n,m} 里 n 大于 m'],
  ['Range out of order in character class', '字符类里的范围写反了，例如 [z-a]'],
  ['Invalid escape', '转义序列不合法'],
  ['Invalid unicode escape', '\\u 转义不完整'],
  ['Invalid group', '分组语法不正确'],
  ["Unmatched ')'", '有右括号没有对应的左括号'],
  ['Invalid capture group name', '命名分组的名字不合法（需以字母、下划线或 $ 开头）'],
  ['Duplicate capture group name', '命名分组的名字重复'],
  ['Invalid named reference', '引用了不存在的命名分组'],
  ['Backreference to undefined group', '反向引用了不存在的分组'],
  ['Invalid decimal escape', '反向引用了不存在的分组'],
  ['Invalid property name', 'Unicode 属性名不合法'],
  ['Invalid property value', 'Unicode 属性值不合法'],
  ['Invalid flags', '标志不合法'],
  ['Unexpected end', '正则表达式没有写完']
];

/** 把浏览器给出的英文报错翻译成中文原因，并保留原文 */
export function describeRegexError(cause: unknown): string {
  const raw = cause instanceof Error ? cause.message : String(cause);
  for (const [needle, hint] of ERROR_HINTS) {
    if (raw.includes(needle)) return `正则表达式不合法：${hint}。（浏览器提示：${raw}）`;
  }
  return `正则表达式不合法：${raw}`;
}

/** 零长度匹配后推进一个字符；启用 u 标志时按码点推进，避免拆开代理对 */
function nextIndex(text: string, index: number, unicode: boolean): number {
  if (!unicode || index >= text.length) return index + 1;
  const code = text.charCodeAt(index);
  if (code >= 0xd800 && code <= 0xdbff && index + 1 < text.length) {
    const next = text.charCodeAt(index + 1);
    if (next >= 0xdc00 && next <= 0xdfff) return index + 2;
  }
  return index + 1;
}

function toMatch(found: RegExpExecArray): RegexMatch {
  const groups: Array<string | null> = [];
  for (let i = 1; i < found.length; i++) groups.push(found[i] ?? null);
  const namedGroups = found.groups;
  const named = namedGroups
    ? Object.keys(namedGroups).map((name) => ({ name, value: namedGroups[name] ?? null }))
    : [];
  return {
    index: found.index,
    end: found.index + found[0].length,
    text: found[0],
    groups,
    named
  };
}

function buildSegments(text: string, matches: RegexMatch[]): RegexSegment[] {
  const segments: RegexSegment[] = [];
  let cursor = 0;
  for (const match of matches) {
    if (match.index > cursor) segments.push({ text: text.slice(cursor, match.index), hit: false });
    if (match.text !== '') segments.push({ text: match.text, hit: true });
    cursor = Math.max(cursor, match.end);
  }
  if (cursor < text.length) segments.push({ text: text.slice(cursor), hit: false });
  return segments;
}

/**
 * 执行正则并收集匹配结果。
 * 不含 g 标志时只取第一个匹配；含 y 标志时从上次结束位置继续。
 */
export function runRegex(pattern: string, flags: string, text: string): RegexResult {
  if (pattern === '') return { ok: false, error: '请输入正则表达式。' };

  let regex: RegExp;
  try {
    regex = new RegExp(pattern, flags);
  } catch (cause) {
    return { ok: false, error: describeRegexError(cause) };
  }

  const global = flags.includes('g');
  const sticky = flags.includes('y');
  const unicode = flags.includes('u');
  const matches: RegexMatch[] = [];
  let truncated = false;

  if (global || sticky) {
    for (;;) {
      const found = regex.exec(text);
      if (!found) break;
      matches.push(toMatch(found));
      if (matches.length >= MAX_MATCHES) {
        truncated = true;
        break;
      }
      // 零长度匹配不会推进 lastIndex，手动前移，否则会死循环
      if (found[0] === '') {
        const next = nextIndex(text, regex.lastIndex, unicode);
        if (next > text.length) break;
        regex.lastIndex = next;
      }
      // 只有粘性标志时只匹配一次
      if (!global) break;
    }
  } else {
    const found = regex.exec(text);
    if (found) matches.push(toMatch(found));
  }

  return { ok: true, matches, segments: buildSegments(text, matches), truncated };
}

export type ReplaceResult = { ok: true; output: string } | { ok: false; error: string };

/** 替换预览，支持 $1、$2、$<名字>、$&、$$ 等原生写法 */
export function replaceWithRegex(
  pattern: string,
  flags: string,
  text: string,
  replacement: string
): ReplaceResult {
  if (pattern === '') return { ok: false, error: '请输入正则表达式。' };
  try {
    return { ok: true, output: text.replace(new RegExp(pattern, flags), replacement) };
  } catch (cause) {
    return { ok: false, error: describeRegexError(cause) };
  }
}

/* ---------- 文本整理 ---------- */

export type SortMode = 'none' | 'asc' | 'desc' | 'length' | 'numeric';
export type LineEnding = 'keep' | 'LF' | 'CRLF';

export type TidyOptions = {
  /** 去掉每行首尾空白 */
  trim: boolean;
  /** 去掉空行 */
  removeEmpty: boolean;
  /** 按行去重，保留第一次出现的顺序 */
  unique: boolean;
  sort: SortMode;
  prefix: string;
  suffix: string;
  /** 加行号 */
  numbering: boolean;
  eol: LineEnding;
};

/** 按换行符切分，兼容 CRLF、LF 与单独的 CR */
export function splitLines(text: string): string[] {
  return text.split(/\r\n|\r|\n/);
}

export function uniqueLines(lines: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const line of lines) {
    if (seen.has(line)) continue;
    seen.add(line);
    result.push(line);
  }
  return result;
}

function codeLength(text: string): number {
  return Array.from(text).length;
}

function leadingNumber(line: string): number {
  const found = /[-+]?\d+(?:\.\d+)?/.exec(line);
  return found ? Number(found[0]) : Number.NaN;
}

export function sortLines(lines: string[], mode: SortMode): string[] {
  const result = lines.slice();
  if (mode === 'none') return result;

  if (mode === 'numeric') {
    // 没有数字的行排在后面，并保持原有相对顺序
    const withNumber: string[] = [];
    const without: string[] = [];
    for (const line of result) {
      if (Number.isNaN(leadingNumber(line))) without.push(line);
      else withNumber.push(line);
    }
    withNumber.sort((a, b) => leadingNumber(a) - leadingNumber(b));
    return withNumber.concat(without);
  }

  if (mode === 'length') {
    result.sort((a, b) => codeLength(a) - codeLength(b));
    return result;
  }

  const compare = (a: string, b: string): number => a.localeCompare(b, 'zh-CN');
  result.sort(mode === 'asc' ? compare : (a, b) => compare(b, a));
  return result;
}

/** 加行号，序号按最宽的序号补空格对齐 */
export function numberLines(lines: string[], start = 1): string[] {
  const width = String(start + lines.length - 1).length;
  return lines.map((line, index) => `${String(start + index).padStart(width, ' ')}. ${line}`);
}

function detectEol(text: string): string {
  return text.includes('\r\n') ? '\r\n' : '\n';
}

/**
 * 依次执行：去首尾空格 → 去空行 → 去重 → 排序 → 加前后缀 → 加行号 → 统一换行符。
 */
export function tidyText(text: string, options: TidyOptions): string {
  if (text === '') return '';
  let lines = splitLines(text);
  if (options.trim) lines = lines.map((line) => line.trim());
  if (options.removeEmpty) lines = lines.filter((line) => line.trim() !== '');
  if (options.unique) lines = uniqueLines(lines);
  lines = sortLines(lines, options.sort);
  if (options.prefix !== '' || options.suffix !== '') {
    lines = lines.map((line) => options.prefix + line + options.suffix);
  }
  if (options.numbering) lines = numberLines(lines);
  const eol = options.eol === 'keep' ? detectEol(text) : options.eol === 'CRLF' ? '\r\n' : '\n';
  return lines.join(eol);
}

/* ---------- 统计 ---------- */

export type TextStats = {
  /** 字符数，按码点统计 */
  chars: number;
  /** UTF-8 编码后的字节数 */
  bytes: number;
  lines: number;
  /** 拉丁字母与数字组成的单词数 */
  words: number;
  /** 汉字数 */
  chinese: number;
  uniqueLines: number;
};

function utf8Length(text: string): number {
  let bytes = 0;
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code < 0x10000) bytes += 3;
    else bytes += 4;
  }
  return bytes;
}

export function textStats(text: string): TextStats {
  const lines = splitLines(text);
  return {
    chars: codeLength(text),
    bytes: utf8Length(text),
    lines: text === '' ? 0 : lines.length,
    words: text.match(/[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*/g)?.length ?? 0,
    chinese: text.match(/[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/g)?.length ?? 0,
    uniqueLines: uniqueLines(lines).length
  };
}

/* ---------- 命名风格转换 ---------- */

export type NameStyle =
  | 'camel'
  | 'pascal'
  | 'snake'
  | 'kebab'
  | 'constant'
  | 'title'
  | 'sentence';

export const NAME_STYLES: ReadonlyArray<{ id: NameStyle; label: string }> = [
  { id: 'camel', label: 'camelCase' },
  { id: 'pascal', label: 'PascalCase' },
  { id: 'snake', label: 'snake_case' },
  { id: 'kebab', label: 'kebab-case' },
  { id: 'constant', label: 'CONSTANT_CASE' },
  { id: 'title', label: 'Title Case' },
  { id: 'sentence', label: '句子' }
];

/**
 * 把标识符拆成单词：分隔符（空白、下划线、连字符、点、斜杠、冒号）、
 * 小写或数字接大写（fooBar）、连续大写接单词（HTTPServer）都会被切开。
 */
export function splitIdentifier(input: string): string[] {
  return input
    .replace(/[\s_\-./\\:]+/g, ' ')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .split(' ')
    .filter((word) => word !== '')
    .map((word) => word.toLowerCase());
}

function capitalize(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1);
}

function joinWords(words: string[], style: NameStyle): string {
  if (words.length === 0) return '';
  switch (style) {
    case 'camel':
      return words.map((word, index) => (index === 0 ? word : capitalize(word))).join('');
    case 'pascal':
      return words.map(capitalize).join('');
    case 'snake':
      return words.join('_');
    case 'kebab':
      return words.join('-');
    case 'constant':
      return words.map((word) => word.toUpperCase()).join('_');
    case 'title':
      return words.map(capitalize).join(' ');
    case 'sentence':
      return [capitalize(words[0])].concat(words.slice(1)).join(' ');
  }
}

/** 多行输入时逐行转换，每种风格的结果各占一行 */
export function convertName(input: string, style: NameStyle): string {
  return splitLines(input)
    .map((line) => joinWords(splitIdentifier(line), style))
    .filter((line) => line !== '')
    .join('\n');
}
