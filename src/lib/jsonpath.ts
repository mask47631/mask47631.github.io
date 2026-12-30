/**
 * JSONPath 子集实现：$ 根、.key、['key']、[n]、[*]、[start:end:step]、
 * 联合选择 [a,b]、.. 递归下降与 [?()] 过滤。全部在本地执行。
 */

export type JsonPathMatch = {
  /** 规范化的路径文本，例如 $.items[0].name */
  path: string;
  value: unknown;
};

export class JsonPathError extends Error {}

type UnionItem = { type: 'field'; name: string } | { type: 'index'; index: number };

type Selector =
  | { kind: 'field'; name: string }
  | { kind: 'wildcard' }
  | { kind: 'index'; index: number }
  | { kind: 'slice'; start: number | null; end: number | null; step: number }
  | { kind: 'union'; items: UnionItem[] }
  | { kind: 'recursive'; inner: Selector }
  | { kind: 'filter'; source: string };

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function formatKey(name: string): string {
  return /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name)
    ? `.${name}`
    : `['${name.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}']`;
}

function joinKey(path: string, name: string): string {
  return `${path}${formatKey(name)}`;
}

function joinIndex(path: string, index: number): string {
  return `${path}[${index}]`;
}

/* ---------- 路径解析 ---------- */

function readName(text: string, start: number): string {
  let end = start;
  while (end < text.length && !'.[]() \t\n\r?<>=!&|,'.includes(text[end])) end += 1;
  return text.slice(start, end);
}

function parseInteger(text: string, what: string): number {
  if (!/^-?\d+$/.test(text)) throw new JsonPathError(`${what}「${text}」不是整数。`);
  return Number(text);
}

function findClosingBracket(text: string, start: number): number {
  let quote = '';
  for (let i = start + 1; i < text.length; i += 1) {
    const ch = text[i];
    if (quote !== '') {
      if (ch === '\\') i += 1;
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === "'" || ch === '"') quote = ch;
    else if (ch === ']') return i;
  }
  throw new JsonPathError('方括号没有闭合。');
}

function unquote(text: string): string {
  let out = '';
  for (let i = 1; i < text.length - 1; i += 1) {
    const ch = text[i];
    if (ch === '\\' && i + 1 < text.length - 1) {
      i += 1;
      const next = text[i];
      if (next === 'n') out += '\n';
      else if (next === 't') out += '\t';
      else out += next;
    } else {
      out += ch;
    }
  }
  return out;
}

function splitTopLevel(text: string): string[] {
  const parts: string[] = [];
  let quote = '';
  let current = '';
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quote !== '') {
      current += ch;
      if (ch === '\\' && i + 1 < text.length) {
        i += 1;
        current += text[i];
      } else if (ch === quote) {
        quote = '';
      }
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      current += ch;
    } else if (ch === ',') {
      parts.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim() !== '') parts.push(current.trim());
  return parts;
}

function parseBracket(text: string, start: number): { selector: Selector; next: number } {
  const end = findClosingBracket(text, start);
  const body = text.slice(start + 1, end).trim();
  const next = end + 1;
  if (body === '') throw new JsonPathError('方括号里不能为空。');
  if (body === '*') return { selector: { kind: 'wildcard' }, next };

  if (body.startsWith('?')) {
    const inner = body.slice(1).trim();
    if (!inner.startsWith('(') || !inner.endsWith(')')) {
      throw new JsonPathError('过滤写法应为 [?(@.字段 == 值)]。');
    }
    return { selector: { kind: 'filter', source: inner.slice(1, -1) }, next };
  }

  const parts = splitTopLevel(body);
  if (parts.length > 1) {
    const items: UnionItem[] = parts.map((part) => {
      if (
        (part.startsWith("'") && part.endsWith("'")) ||
        (part.startsWith('"') && part.endsWith('"'))
      ) {
        return { type: 'field', name: unquote(part) };
      }
      return { type: 'index', index: parseInteger(part, '下标') };
    });
    return { selector: { kind: 'union', items }, next };
  }

  const single = parts[0] ?? body;
  if (
    (single.startsWith("'") && single.endsWith("'")) ||
    (single.startsWith('"') && single.endsWith('"'))
  ) {
    return { selector: { kind: 'field', name: unquote(single) }, next };
  }

  if (single.includes(':')) {
    const pieces = single.split(':');
    if (pieces.length > 3) throw new JsonPathError(`切片写法不对：${single}。`);
    const startValue = pieces[0] === '' ? null : parseInteger(pieces[0], '切片起点');
    const endValue = pieces[1] === undefined || pieces[1] === '' ? null : parseInteger(pieces[1], '切片终点');
    const step = pieces[2] === undefined || pieces[2] === '' ? 1 : parseInteger(pieces[2], '切片步长');
    if (step === 0) throw new JsonPathError('切片步长不能是 0。');
    return { selector: { kind: 'slice', start: startValue, end: endValue, step }, next };
  }

  if (/^-?\d+$/.test(single)) {
    return { selector: { kind: 'index', index: Number(single) }, next };
  }
  throw new JsonPathError(`方括号里无法识别：${single}。`);
}

function parsePath(source: string): Selector[] {
  const text = source.trim();
  if (text === '') throw new JsonPathError('请输入 JSONPath 表达式。');
  if (text[0] !== '$') {
    throw new JsonPathError('JSONPath 应以 $ 开头，例如 $.data.items[0]。');
  }
  const steps: Selector[] = [];
  let i = 1;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '.') {
      if (text[i + 1] === '.') {
        i += 2;
        if (text[i] === '*') {
          steps.push({ kind: 'recursive', inner: { kind: 'wildcard' } });
          i += 1;
        } else if (text[i] === '[') {
          const parsed = parseBracket(text, i);
          steps.push({ kind: 'recursive', inner: parsed.selector });
          i = parsed.next;
        } else {
          const name = readName(text, i);
          if (name === '') throw new JsonPathError('.. 后面缺少字段名。');
          steps.push({ kind: 'recursive', inner: { kind: 'field', name } });
          i += name.length;
        }
      } else {
        i += 1;
        if (text[i] === '*') {
          steps.push({ kind: 'wildcard' });
          i += 1;
        } else {
          const name = readName(text, i);
          if (name === '') throw new JsonPathError('点号后面缺少字段名。');
          steps.push({ kind: 'field', name });
          i += name.length;
        }
      }
    } else if (ch === '[') {
      const parsed = parseBracket(text, i);
      steps.push(parsed.selector);
      i = parsed.next;
    } else {
      throw new JsonPathError(`第 ${i + 1} 个字符「${ch}」无法识别，字段前需要点号或方括号。`);
    }
  }
  return steps;
}

/* ---------- 过滤表达式 ---------- */

class FilterParser {
  private index = 0;
  private readonly text: string;
  private readonly node: unknown;

  constructor(source: string, node: unknown) {
    this.text = source;
    this.node = node;
  }

  private skipSpace(): void {
    while (this.index < this.text.length && /\s/.test(this.text[this.index])) this.index += 1;
  }

  private eat(value: string): boolean {
    this.skipSpace();
    if (this.text.startsWith(value, this.index)) {
      this.index += value.length;
      return true;
    }
    return false;
  }

  parse(): boolean {
    const value = this.parseOr();
    this.skipSpace();
    if (this.index < this.text.length) {
      throw new JsonPathError(`过滤表达式第 ${this.index + 1} 个字符附近有多余内容。`);
    }
    return truthy(value);
  }

  private parseOr(): unknown {
    let left = this.parseAnd();
    while (this.eat('||')) {
      const right = this.parseAnd();
      left = truthy(left) || truthy(right);
    }
    return left;
  }

  private parseAnd(): unknown {
    let left = this.parseNot();
    while (this.eat('&&')) {
      const right = this.parseNot();
      left = truthy(left) && truthy(right);
    }
    return left;
  }

  private parseNot(): unknown {
    this.skipSpace();
    if (this.text[this.index] === '!' && this.text[this.index + 1] !== '=') {
      this.index += 1;
      return !truthy(this.parseNot());
    }
    return this.parseCompare();
  }

  private parseCompare(): unknown {
    const left = this.parsePrimary();
    this.skipSpace();
    const ops = ['==', '!=', '<=', '>=', '<', '>'];
    const op = ops.find((item) => this.text.startsWith(item, this.index));
    if (!op) return left;
    this.index += op.length;
    const right = this.parsePrimary();
    return compareValues(op, left, right);
  }

  private parsePrimary(): unknown {
    this.skipSpace();
    const ch = this.text[this.index];
    if (ch === '(') {
      this.index += 1;
      const value = this.parseOr();
      if (!this.eat(')')) throw new JsonPathError('过滤表达式缺少右括号。');
      return value;
    }
    if (ch === '@') {
      this.index += 1;
      let current: unknown = this.node;
      for (;;) {
        if (this.text[this.index] === '.') {
          this.index += 1;
          const name = readName(this.text, this.index);
          if (name === '') throw new JsonPathError('过滤表达式里点号后缺少字段名。');
          this.index += name.length;
          current = isObject(current) ? current[name] : undefined;
        } else if (this.text[this.index] === '[') {
          const parsed = parseBracket(this.text, this.index);
          this.index = parsed.next;
          current = pickOne(current, parsed.selector);
        } else {
          break;
        }
      }
      return current;
    }
    if (ch === "'" || ch === '"') {
      let i = this.index + 1;
      let out = '';
      while (i < this.text.length && this.text[i] !== ch) {
        if (this.text[i] === '\\' && i + 1 < this.text.length) {
          i += 1;
          out += this.text[i];
        } else {
          out += this.text[i];
        }
        i += 1;
      }
      if (i >= this.text.length) throw new JsonPathError('过滤表达式里的字符串没有闭合。');
      this.index = i + 1;
      return out;
    }
    const rest = this.text.slice(this.index);
    const number = /^-?(?:\d+\.?\d*|\.\d+)/.exec(rest);
    if (number) {
      this.index += number[0].length;
      return Number(number[0]);
    }
    const word = /^(true|false|null)\b/.exec(rest);
    if (word) {
      this.index += word[0].length;
      return word[1] === 'true' ? true : word[1] === 'false' ? false : null;
    }
    throw new JsonPathError(`过滤表达式第 ${this.index + 1} 个字符附近无法识别。`);
  }
}

function truthy(value: unknown): boolean {
  return value !== undefined && value !== null && value !== false && value !== '' && value !== 0;
}

function compareValues(op: string, left: unknown, right: unknown): boolean {
  if (op === '==') {
    if (left === undefined || right === undefined) return false;
    // 数字和字符串之间做一次转换，例如 @.id == '1' 也能匹配数字 1
    if (typeof left === typeof right) return left === right;
    if (typeof left === 'number' && typeof right === 'string') return left === Number(right);
    if (typeof left === 'string' && typeof right === 'number') return Number(left) === right;
    return false;
  }
  if (op === '!=') {
    if (left === undefined || right === undefined) return left !== right;
    return !compareValues('==', left, right);
  }
  if (left === undefined || right === undefined) return false;
  const a = typeof left === 'string' && typeof right === 'string' ? left : Number(left);
  const b = typeof left === 'string' && typeof right === 'string' ? right : Number(right);
  if (Number.isNaN(a) || Number.isNaN(b)) return false;
  if (op === '<') return a < b;
  if (op === '<=') return a <= b;
  if (op === '>') return a > b;
  return a >= b;
}

/* ---------- 求值 ---------- */

function pickOne(value: unknown, selector: Selector): unknown {
  if (selector.kind === 'field') {
    return isObject(value) ? value[selector.name] : undefined;
  }
  if (selector.kind === 'index' && Array.isArray(value)) {
    const index = selector.index < 0 ? value.length + selector.index : selector.index;
    return index >= 0 && index < value.length ? value[index] : undefined;
  }
  return undefined;
}

function normalizeSlice(
  length: number,
  start: number | null,
  end: number | null,
  step: number
): { start: number; end: number } {
  if (step > 0) {
    let from = start ?? 0;
    let to = end ?? length;
    if (from < 0) from += length;
    if (to < 0) to += length;
    return { start: Math.min(length, Math.max(0, from)), end: Math.min(length, Math.max(0, to)) };
  }
  let from = start ?? length - 1;
  let to = end ?? -length - 1;
  if (from < 0) from += length;
  if (to < 0) to += length;
  return {
    start: Math.min(length - 1, Math.max(-1, from)),
    end: Math.min(length, Math.max(-1, to))
  };
}

function pushChild(out: JsonPathMatch[], path: string, key: string, value: unknown): void {
  out.push({ path: joinKey(path, key), value });
}

function applySelector(selector: Selector, match: JsonPathMatch, out: JsonPathMatch[]): void {
  const value = match.value;
  switch (selector.kind) {
    case 'field': {
      if (isObject(value) && Object.prototype.hasOwnProperty.call(value, selector.name)) {
        pushChild(out, match.path, selector.name, value[selector.name]);
      }
      break;
    }
    case 'wildcard': {
      if (Array.isArray(value)) {
        value.forEach((item, index) => out.push({ path: joinIndex(match.path, index), value: item }));
      } else if (isObject(value)) {
        for (const key of Object.keys(value)) pushChild(out, match.path, key, value[key]);
      }
      break;
    }
    case 'index': {
      if (!Array.isArray(value)) break;
      const index = selector.index < 0 ? value.length + selector.index : selector.index;
      if (index >= 0 && index < value.length) {
        out.push({ path: joinIndex(match.path, index), value: value[index] });
      }
      break;
    }
    case 'slice': {
      if (!Array.isArray(value)) break;
      const step = selector.step;
      const { start, end } = normalizeSlice(value.length, selector.start, selector.end, step);
      if (step > 0) {
        for (let i = start; i < end; i += step) {
          out.push({ path: joinIndex(match.path, i), value: value[i] });
        }
      } else {
        for (let i = start; i > end; i += step) {
          out.push({ path: joinIndex(match.path, i), value: value[i] });
        }
      }
      break;
    }
    case 'union': {
      for (const item of selector.items) {
        if (item.type === 'field') {
          applySelector({ kind: 'field', name: item.name }, match, out);
        } else {
          applySelector({ kind: 'index', index: item.index }, match, out);
        }
      }
      break;
    }
    case 'recursive': {
      const walk = (current: JsonPathMatch): void => {
        applySelector(selector.inner, current, out);
        const inner = current.value;
        if (Array.isArray(inner)) {
          inner.forEach((item, index) =>
            walk({ path: joinIndex(current.path, index), value: item })
          );
        } else if (isObject(inner)) {
          for (const key of Object.keys(inner)) {
            walk({ path: joinKey(current.path, key), value: inner[key] });
          }
        }
      };
      walk(match);
      break;
    }
    case 'filter': {
      const matches: JsonPathMatch[] = [];
      if (Array.isArray(value)) {
        value.forEach((item, index) =>
          matches.push({ path: joinIndex(match.path, index), value: item })
        );
      } else if (isObject(value)) {
        for (const key of Object.keys(value)) {
          matches.push({ path: joinKey(match.path, key), value: value[key] });
        }
      }
      for (const item of matches) {
        try {
          if (new FilterParser(selector.source, item.value).parse()) out.push(item);
        } catch (cause) {
          throw cause instanceof JsonPathError ? cause : new JsonPathError('过滤表达式有误。');
        }
      }
      break;
    }
  }
}

/** 执行查询，返回所有匹配的路径与值；表达式有误时抛出 JsonPathError */
export function queryJsonPath(root: unknown, expression: string): JsonPathMatch[] {
  const steps = parsePath(expression);
  let nodes: JsonPathMatch[] = [{ path: '$', value: root }];
  for (const step of steps) {
    const next: JsonPathMatch[] = [];
    for (const node of nodes) applySelector(step, node, next);
    nodes = next;
  }
  return nodes;
}
