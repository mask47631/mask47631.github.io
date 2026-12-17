import { parse as parseToml, stringify as stringifyToml, TomlError } from 'smol-toml';
import { parse as parseYaml, stringify as stringifyYaml, YAMLParseError } from 'yaml';
import type { ErrorCode } from 'yaml';
import { describeJsonError, minifyJson } from './json';

/** 转换出错时抛出，message 已经是给用户看的中文提示 */
export class ConvertError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConvertError';
  }
}

export type ConvertResult = {
  /** 转换结果 */
  text: string;
  /** 转换过程中的提醒，例如被忽略的 null */
  notes: string[];
};

/** 把字符串里的偏移量换算成「第几行第几列」 */
export function positionText(src: string, offset: number): string {
  const end = Math.min(offset, src.length);
  let line = 1;
  let column = 1;
  for (let i = 0; i < end; i++) {
    if (src.charAt(i) === '\n') {
      line++;
      column = 1;
    } else {
      column++;
    }
  }
  return `第 ${line} 行第 ${column} 列`;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : '未知错误';
}

/** 把值写成缩进 2 空格的 JSON 文本，bigint 写成字符串避免报错 */
export function toJsonText(value: unknown): string {
  const text = JSON.stringify(
    value,
    (_key: string, item: unknown) => (typeof item === 'bigint' ? item.toString() : item),
    2
  );
  return text === undefined ? 'null' : text;
}

/** 解析 JSON；语法错误时给出带行列的中文提示 */
export function parseJsonValue(src: string): unknown {
  try {
    // 先用项目自带的校验器，这样报错能指出行列
    minifyJson(src);
  } catch (error) {
    throw new ConvertError(describeJsonError(src, error));
  }
  try {
    return JSON.parse(src);
  } catch (error) {
    throw new ConvertError(`JSON 有误：${messageOf(error)}`);
  }
}

/* ------------------------------ CSV ------------------------------ */

export type CsvDelimiter = ',' | ';' | '\t' | '|';

/** 嵌套对象写成 CSV 时的处理方式 */
export type CsvNested = 'flatten' | 'json';

const DELIMITERS: CsvDelimiter[] = [',', ';', '\t', '|'];

export type CsvToJsonOptions = {
  /** auto 表示自动识别 */
  delimiter: CsvDelimiter | 'auto';
  /** 把纯数字的字段转成数字 */
  numbers: boolean;
};

export type JsonToCsvOptions = {
  delimiter: CsvDelimiter;
  nested: CsvNested;
};

type CsvRecord = { fields: string[]; line: number };

function stripBom(src: string): string {
  return src.charCodeAt(0) === 0xfeff ? src.slice(1) : src;
}

/** 统计前若干条记录里，分隔符在引号外出现的次数 */
function countDelimiters(text: string, delimiter: string, maxRecords: number): number[] {
  const counts: number[] = [];
  let count = 0;
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charAt(i);
    if (inQuotes) {
      if (ch === '"') {
        if (text.charAt(i + 1) === '"') i++;
        else inQuotes = false;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
      continue;
    }
    if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && text.charAt(i + 1) === '\n') i++;
      counts.push(count);
      count = 0;
      if (counts.length >= maxRecords) return counts;
      continue;
    }
    if (ch === delimiter) count++;
  }
  if (count > 0 || counts.length === 0) counts.push(count);
  return counts;
}

/** 自动识别分隔符：优先选每行字段数一致、且字段数最多的那个 */
export function detectDelimiter(src: string): CsvDelimiter {
  const text = stripBom(src);
  let best: CsvDelimiter = ',';
  let bestScore = -1;
  for (const candidate of DELIMITERS) {
    const counts = countDelimiters(text, candidate, 10);
    const total = counts.reduce((sum, item) => sum + item, 0);
    if (total === 0) continue;
    const consistent = counts.every((item) => item === counts[0]);
    const score = (consistent ? 1000 : 0) + total / counts.length;
    if (score > bestScore) {
      bestScore = score;
      best = candidate;
    }
  }
  return best;
}

/** 按 RFC 4180 解析，引号内的分隔符与换行都算在字段里 */
function parseCsv(src: string, delimiter: string): CsvRecord[] {
  const text = stripBom(src);
  const records: CsvRecord[] = [];
  let fields: string[] = [];
  let field = '';
  let fieldStarted = false;
  let recordQuoted = false;
  let inQuotes = false;
  let quoteLine = 1;
  let line = 1;
  let recordLine = 1;

  const endField = (): void => {
    fields.push(field);
    field = '';
    fieldStarted = false;
  };

  const endRecord = (): void => {
    endField();
    // 什么都没有的空行不产生记录
    if (recordQuoted || fields.length > 1 || fields[0] !== '') {
      records.push({ fields, line: recordLine });
    }
    fields = [];
    recordQuoted = false;
  };

  let i = 0;
  while (i < text.length) {
    const ch = text.charAt(i);
    if (inQuotes) {
      if (ch === '"') {
        if (text.charAt(i + 1) === '"') {
          field += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i++;
        continue;
      }
      if (ch === '\n') line++;
      field += ch;
      i++;
      continue;
    }
    if (ch === '"' && !fieldStarted) {
      inQuotes = true;
      fieldStarted = true;
      recordQuoted = true;
      quoteLine = line;
      i++;
      continue;
    }
    if (ch === '\r' || ch === '\n') {
      i += ch === '\r' && text.charAt(i + 1) === '\n' ? 2 : 1;
      line++;
      endRecord();
      recordLine = line;
      continue;
    }
    if (ch === delimiter) {
      endField();
      i++;
      continue;
    }
    field += ch;
    fieldStarted = true;
    i++;
  }

  if (inQuotes) throw new ConvertError(`CSV 有误：第 ${quoteLine} 行的引号没有闭合。`);
  if (fieldStarted || fields.length > 0) endRecord();
  return records;
}

// 前导零（邮编之类）不算数字，避免被吃掉
const NUMBER_RE = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/;

function cellValue(text: string, numbers: boolean): string | number {
  if (numbers && text.length <= 15 && NUMBER_RE.test(text)) return Number(text);
  return text;
}

export function csvToJson(src: string, options: CsvToJsonOptions): ConvertResult {
  const delimiter = options.delimiter === 'auto' ? detectDelimiter(src) : options.delimiter;
  const records = parseCsv(src, delimiter);
  const notes: string[] = [];
  if (records.length === 0) throw new ConvertError('没有解析到任何内容，请检查分隔符设置。');

  const names: string[] = [];
  const used = new Set<string>();
  let blank = 0;
  let renamed = 0;
  records[0].fields.forEach((raw, index) => {
    let name = raw.trim();
    if (name === '') {
      name = `列${index + 1}`;
      blank++;
    }
    if (used.has(name)) {
      let suffix = 2;
      while (used.has(`${name}_${suffix}`)) suffix++;
      name = `${name}_${suffix}`;
      renamed++;
    }
    used.add(name);
    names.push(name);
  });
  if (blank > 0) notes.push(`表头有 ${blank} 个空白的列，已命名为「列N」。`);
  if (renamed > 0) notes.push(`表头有 ${renamed} 个重名的列，已加后缀区分。`);

  const rows: Array<Record<string, unknown>> = [];
  let longer = 0;
  let shorter = 0;
  for (let r = 1; r < records.length; r++) {
    const fields = records[r].fields;
    if (fields.length > names.length) longer++;
    if (fields.length < names.length) shorter++;
    const row: Record<string, unknown> = {};
    for (let c = 0; c < fields.length; c++) {
      const name = c < names.length ? names[c] : `列${c + 1}`;
      row[name] = cellValue(fields[c], options.numbers);
    }
    for (let c = fields.length; c < names.length; c++) row[names[c]] = null;
    rows.push(row);
  }
  if (longer > 0) notes.push(`有 ${longer} 行的字段比表头多，多出的字段命名为「列N」。`);
  if (shorter > 0) notes.push(`有 ${shorter} 行的字段比表头少，缺少的字段为 null。`);
  if (rows.length === 0) notes.push('只有表头，没有数据行。');

  return { text: toJsonText(rows), notes };
}

function scalarText(value: unknown): string {
  if (value === null || value === undefined) return '';
  return typeof value === 'string' ? value : String(value);
}

function flattenRow(
  row: Record<string, unknown>,
  nested: CsvNested,
  counter: { arrays: number }
): Record<string, string> {
  const cells: Record<string, string> = {};
  const walk = (table: Record<string, unknown>, prefix: string): void => {
    for (const [key, item] of Object.entries(table)) {
      const name = prefix === '' ? key : `${prefix}.${key}`;
      if (Array.isArray(item)) {
        // CSV 没有数组类型，一律写成 JSON 字符串
        counter.arrays++;
        cells[name] = JSON.stringify(item);
      } else if (isPlainObject(item)) {
        if (nested === 'flatten') walk(item, name);
        else cells[name] = JSON.stringify(item);
      } else {
        cells[name] = scalarText(item);
      }
    }
  };
  walk(row, '');
  return cells;
}

function escapeCsvField(text: string, delimiter: string, onlyColumn: boolean): string {
  const needsQuote =
    text === ''
      ? onlyColumn
      : /["\r\n]/.test(text) || text.indexOf(delimiter) !== -1 || text !== text.trim();
  if (!needsQuote) return text;
  return `"${text.split('"').join('""')}"`;
}

export function jsonToCsv(src: string, options: JsonToCsvOptions): ConvertResult {
  const value = parseJsonValue(src);
  const notes: string[] = [];
  const rows: unknown[] = Array.isArray(value) ? value : [value];
  if (!Array.isArray(value)) notes.push('输入是单个对象，已当作一行处理。');
  if (rows.length === 0) throw new ConvertError('JSON 数组为空，没有可转换的数据。');
  rows.forEach((row, index) => {
    if (!isPlainObject(row)) {
      throw new ConvertError(`JSON 数组的第 ${index + 1} 项不是对象，无法写成 CSV 的一行。`);
    }
  });

  const counter = { arrays: 0 };
  const flat = rows.map((row) => flattenRow(row as Record<string, unknown>, options.nested, counter));
  const columns: string[] = [];
  const seen = new Set<string>();
  for (const cells of flat) {
    for (const key of Object.keys(cells)) {
      if (!seen.has(key)) {
        seen.add(key);
        columns.push(key);
      }
    }
  }

  const onlyColumn = columns.length === 1;
  const quote = (text: string): string => escapeCsvField(text, options.delimiter, onlyColumn);
  const lines = [columns.map(quote).join(options.delimiter)];
  for (const cells of flat) {
    lines.push(columns.map((name) => quote(cells[name] ?? '')).join(options.delimiter));
  }

  if (counter.arrays > 0) notes.push(`有 ${counter.arrays} 个数组写成了 JSON 字符串（CSV 没有数组类型）。`);
  if (options.nested === 'json') notes.push('嵌套对象写成了 JSON 字符串。');
  return { text: lines.join('\n'), notes };
}

/* ------------------------------ YAML ------------------------------ */

const YAML_HINTS: Partial<Record<ErrorCode, string>> = {
  BAD_INDENT: '缩进不正确',
  TAB_AS_INDENT: '缩进不能使用制表符',
  DUPLICATE_KEY: '键重复',
  MISSING_CHAR: '缺少字符',
  UNEXPECTED_TOKEN: '出现了意料之外的标记',
  BAD_ALIAS: '别名无效',
  BAD_DQ_ESCAPE: '双引号字符串里的转义无效',
  NON_STRING_KEY: '键必须是字符串',
  TAG_RESOLVE_FAILED: '无法解析标签',
  MULTIPLE_DOCS: '包含多个文档（用 --- 分隔），请只保留一个',
  BLOCK_AS_IMPLICIT_KEY: '多行内容不能直接作为键',
  BLOCK_IN_FLOW: '块状内容不能出现在 {} 或 [] 里'
};

function describeYamlError(src: string, error: unknown): string {
  if (error instanceof YAMLParseError) {
    const pos = error.linePos && error.linePos[0];
    const where = pos ? `第 ${pos.line} 行第 ${pos.col} 列` : positionText(src, error.pos[0]);
    const hint = YAML_HINTS[error.code];
    // 原始信息带代码片段和重复的行列，这里只留第一句原因
    const reason = error.message
      .split('\n')[0]
      .replace(/\s*at line \d+, column \d+:?$/, '')
      .trim();
    return `YAML 有误：${where}，${hint ? `${hint}（${reason}）` : reason}`;
  }
  return `YAML 有误：${messageOf(error)}`;
}

export function yamlToJson(src: string): ConvertResult {
  let value: unknown;
  try {
    value = parseYaml(src);
  } catch (error) {
    throw new ConvertError(describeYamlError(src, error));
  }
  return { text: toJsonText(value), notes: [] };
}

export function jsonToYaml(src: string): ConvertResult {
  const value = parseJsonValue(src);
  try {
    const text = stringifyYaml(value, { indent: 2 });
    return { text: text.replace(/\n+$/, ''), notes: [] };
  } catch (error) {
    throw new ConvertError(`无法生成 YAML：${messageOf(error)}`);
  }
}

/* ------------------------------ TOML ------------------------------ */

/** 把解析结果换成 JSON 能表示的值：日期写回原文，bigint 写成字符串 */
function toPlain(value: unknown): unknown {
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map((item) => toPlain(item));
  if (typeof value === 'bigint') return value.toString();
  if (isPlainObject(value)) {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) out[key] = toPlain(item);
    return out;
  }
  return value;
}

export function tomlToJson(src: string): ConvertResult {
  let table: unknown;
  try {
    table = parseToml(src);
  } catch (error) {
    if (error instanceof TomlError) {
      // 原始信息带代码片段，这里只留第一句原因
      const reason = error.message.split('\n')[0].trim();
      throw new ConvertError(`TOML 有误：第 ${error.line} 行第 ${error.column} 列，${reason}`);
    }
    throw new ConvertError(`TOML 有误：${messageOf(error)}`);
  }
  return { text: toJsonText(toPlain(table)), notes: [] };
}

function sanitizeForToml(value: unknown, path: string, dropped: { count: number }): unknown {
  if (Array.isArray(value)) {
    return value.map((item, index) => {
      if (item === null) {
        throw new ConvertError(`TOML 的数组不能包含 null（${path}[${index}]），请改成字符串或删掉。`);
      }
      return sanitizeForToml(item, `${path}[${index}]`, dropped);
    });
  }
  if (isPlainObject(value)) {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      if (item === null) {
        dropped.count++;
        continue;
      }
      out[key] = sanitizeForToml(item, path === '' ? key : `${path}.${key}`, dropped);
    }
    return out;
  }
  return value;
}

export function jsonToToml(src: string): ConvertResult {
  const value = parseJsonValue(src);
  if (!isPlainObject(value)) throw new ConvertError('TOML 的顶层必须是表（JSON 对象）。');
  const dropped = { count: 0 };
  const table = sanitizeForToml(value, '', dropped);
  const notes: string[] = [];
  if (dropped.count > 0) notes.push(`TOML 不支持 null，已忽略 ${dropped.count} 个 null 值。`);
  try {
    const text = stringifyToml(table);
    return { text: text.replace(/\n+$/, ''), notes };
  } catch (error) {
    throw new ConvertError(`无法生成 TOML：${messageOf(error)}`);
  }
}

/* ------------------------------ INI ------------------------------ */

function parseIniValue(raw: string, lineNo: number): string {
  const text = raw.trim();
  const quote = text.charAt(0);
  if (quote === '"' || quote === "'") {
    let value = '';
    let i = 1;
    let closed = false;
    while (i < text.length) {
      const ch = text.charAt(i);
      if (quote === '"' && ch === '\\' && i + 1 < text.length) {
        value += text.charAt(i + 1);
        i += 2;
        continue;
      }
      if (ch === quote) {
        if (text.charAt(i + 1) === quote) {
          value += quote;
          i += 2;
          continue;
        }
        closed = true;
        i++;
        break;
      }
      value += ch;
      i++;
    }
    if (!closed) throw new ConvertError(`INI 有误：第 ${lineNo} 行的引号没有闭合。`);
    const rest = text.slice(i).trim();
    if (rest !== '' && rest.charAt(0) !== ';' && rest.charAt(0) !== '#') {
      throw new ConvertError(`INI 有误：第 ${lineNo} 行引号结束后还有多余内容。`);
    }
    return value;
  }
  // 没加引号的值：; 或 # 前面有空白时算行内注释
  for (let i = 0; i < text.length; i++) {
    const ch = text.charAt(i);
    if (ch !== ';' && ch !== '#') continue;
    if (i === 0) return '';
    if (/\s/.test(text.charAt(i - 1))) return text.slice(0, i).trim();
  }
  return text;
}

export function iniToJson(src: string): ConvertResult {
  const root: Record<string, unknown> = {};
  const notes: string[] = [];
  const lines = src.split(/\r\n|\r|\n/);
  let current = root;
  let duplicates = 0;
  let merged = 0;

  for (let index = 0; index < lines.length; index++) {
    const lineNo = index + 1;
    const line = lines[index].trim();
    if (line === '' || line.charAt(0) === ';' || line.charAt(0) === '#') continue;

    if (line.charAt(0) === '[') {
      const end = line.indexOf(']');
      if (end === -1) throw new ConvertError(`INI 有误：第 ${lineNo} 行的节名缺少右方括号 ]。`);
      const name = line.slice(1, end).trim();
      if (name === '') throw new ConvertError(`INI 有误：第 ${lineNo} 行的节名为空。`);
      const rest = line.slice(end + 1).trim();
      if (rest !== '' && rest.charAt(0) !== ';' && rest.charAt(0) !== '#') {
        throw new ConvertError(`INI 有误：第 ${lineNo} 行节名后面还有多余内容。`);
      }
      const exists = Object.prototype.hasOwnProperty.call(root, name);
      if (exists && isPlainObject(root[name])) {
        current = root[name] as Record<string, unknown>;
        merged++;
      } else if (exists) {
        throw new ConvertError(`INI 有误：第 ${lineNo} 行的节名「${name}」与前面的键重名。`);
      } else {
        current = {};
        root[name] = current;
      }
      continue;
    }

    let separator = -1;
    for (let i = 0; i < line.length; i++) {
      const ch = line.charAt(i);
      if (ch === '=' || ch === ':') {
        separator = i;
        break;
      }
    }
    if (separator === -1) {
      throw new ConvertError(`INI 有误：第 ${lineNo} 行既不是 [节] 也不是「键 = 值」。`);
    }
    const key = line.slice(0, separator).trim();
    if (key === '') throw new ConvertError(`INI 有误：第 ${lineNo} 行的键名为空。`);
    if (Object.prototype.hasOwnProperty.call(current, key)) duplicates++;
    current[key] = parseIniValue(line.slice(separator + 1), lineNo);
  }

  if (duplicates > 0) notes.push(`有 ${duplicates} 个重复的键，已保留后出现的值。`);
  if (merged > 0) notes.push(`有 ${merged} 个重复的节，已合并到一起。`);
  if (Object.keys(root).length === 0) notes.push('没有解析到任何键值。');
  return { text: toJsonText(root), notes };
}

function quoteIniValue(text: string): string {
  if (/[\r\n]/.test(text)) throw new ConvertError('INI 不支持多行值，请先去掉值里的换行。');
  return `"${text.split('\\').join('\\\\').split('"').join('\\"')}"`;
}

function formatIniValue(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  const text = String(value);
  const needsQuote =
    text !== text.trim() ||
    /[;#\r\n]/.test(text) ||
    text.charAt(0) === '"' ||
    text.charAt(0) === "'";
  return needsQuote ? quoteIniValue(text) : text;
}

function checkIniName(name: string, kind: string): void {
  if (name.trim() === '') throw new ConvertError(`INI 的${kind}不能为空。`);
  if (/[=:[\]\r\n]/.test(name) || name !== name.trim()) {
    throw new ConvertError(`${kind}「${name}」含有 = : [ ] 或首尾空白，无法写进 INI。`);
  }
}

export function jsonToIni(src: string): ConvertResult {
  const value = parseJsonValue(src);
  if (!isPlainObject(value)) throw new ConvertError('INI 的顶层必须是对象（JSON 对象）。');
  const notes: string[] = [];
  const lines: string[] = [];
  let arrays = 0;

  const writeTable = (table: Record<string, unknown>, prefix: string): void => {
    const children: Array<[string, Record<string, unknown>]> = [];
    for (const [key, item] of Object.entries(table)) {
      checkIniName(key, '键名');
      if (isPlainObject(item)) {
        children.push([key, item]);
      } else if (Array.isArray(item)) {
        arrays++;
        lines.push(`${key} = ${quoteIniValue(JSON.stringify(item))}`);
      } else {
        const value = formatIniValue(item);
        lines.push(value === '' ? `${key} =` : `${key} = ${value}`);
      }
    }
    // 先写本层的键值，再写子表
    for (const [key, child] of children) {
      const name = prefix === '' ? key : `${prefix}.${key}`;
      checkIniName(name, '节名');
      if (lines.length > 0) lines.push('');
      lines.push(`[${name}]`);
      writeTable(child, name);
    }
  };
  writeTable(value, '');

  if (arrays > 0) notes.push(`有 ${arrays} 个数组写成了 JSON 字符串（INI 没有数组类型）。`);
  if (lines.length === 0) notes.push('对象是空的，没有可写出的内容。');
  return { text: lines.join('\n'), notes };
}
