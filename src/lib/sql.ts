import { ConvertError, positionText } from './convert';

type TokenKind = 'word' | 'string' | 'ident' | 'number' | 'punct' | 'comment';

type Token = { kind: TokenKind; text: string };

const TWO_CHAR_OPERATORS = ['<=', '>=', '<>', '!=', '||', '::', '->', '&&', '<<', '>>'];

const WORD_START = /[A-Za-z_@$]/;
const WORD_CHAR = /[A-Za-z0-9_@$.]/;
const NON_ASCII = /[\u0080-\uFFFF]/;
const NUMBER_CHAR = /[0-9A-Za-z_.]/;

// 需要统一成大写的关键字；函数名不在其中，避免改掉叫 count、min 的列
const KEYWORDS = new Set([
  'SELECT', 'FROM', 'WHERE', 'GROUP', 'BY', 'ORDER', 'HAVING', 'LIMIT', 'OFFSET', 'JOIN', 'LEFT',
  'RIGHT', 'INNER', 'OUTER', 'FULL', 'CROSS', 'NATURAL', 'ON', 'USING', 'AS', 'AND', 'OR', 'NOT',
  'IN', 'EXISTS', 'BETWEEN', 'LIKE', 'ILIKE', 'IS', 'NULL', 'TRUE', 'FALSE', 'INSERT', 'INTO',
  'VALUES', 'UPDATE', 'SET', 'DELETE', 'CREATE', 'TABLE', 'ALTER', 'DROP', 'ADD', 'COLUMN', 'INDEX',
  'VIEW', 'PRIMARY', 'KEY', 'FOREIGN', 'REFERENCES', 'CONSTRAINT', 'UNIQUE', 'DEFAULT', 'CHECK',
  'CASE', 'WHEN', 'THEN', 'ELSE', 'END', 'DISTINCT', 'ALL', 'UNION', 'EXCEPT', 'INTERSECT', 'WITH',
  'RECURSIVE', 'ASC', 'DESC', 'OVER', 'PARTITION', 'ROWS', 'RANGE', 'FETCH', 'NEXT', 'ONLY',
  'RETURNING', 'IF', 'REPLACE', 'IGNORE', 'DUPLICATE', 'INTERVAL', 'CAST'
]);

// 独占一行的大子句
const MAJOR_CLAUSES = new Set([
  'SELECT', 'FROM', 'WHERE', 'HAVING', 'LIMIT', 'OFFSET', 'VALUES', 'SET', 'UPDATE', 'INSERT',
  'DELETE', 'UNION', 'EXCEPT', 'INTERSECT', 'WITH', 'RETURNING'
]);

const JOIN_MODIFIERS = new Set(['LEFT', 'RIGHT', 'INNER', 'OUTER', 'FULL', 'CROSS', 'NATURAL']);

// 另起一行并多缩进一层的子句
const MINOR_CLAUSES = new Set(['ON', 'AND', 'OR']);

function wordOf(token: Token | undefined): string {
  return token && token.kind === 'word' ? token.text.toUpperCase() : '';
}

function isKeyword(token: Token): boolean {
  return token.kind === 'word' && KEYWORDS.has(token.text.toUpperCase());
}

/** 切分 SQL，字符串与标识符原样保留，注释单独成块 */
function tokenize(src: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < src.length) {
    const ch = src.charAt(i);
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\f') {
      i++;
      continue;
    }
    if (ch === '-' && src.charAt(i + 1) === '-') {
      const end = src.indexOf('\n', i);
      const stop = end === -1 ? src.length : end;
      tokens.push({ kind: 'comment', text: src.slice(i, stop) });
      i = stop;
      continue;
    }
    if (ch === '/' && src.charAt(i + 1) === '*') {
      const end = src.indexOf('*/', i + 2);
      if (end === -1) {
        throw new ConvertError(`SQL 有误：${positionText(src, i)}的注释 /* 没有闭合。`);
      }
      tokens.push({ kind: 'comment', text: src.slice(i, end + 2) });
      i = end + 2;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      const start = i;
      const kind: TokenKind = ch === "'" ? 'string' : 'ident';
      i++;
      let closed = false;
      while (i < src.length) {
        const current = src.charAt(i);
        if (current === '\\') {
          i += 2;
          continue;
        }
        if (current === ch) {
          if (src.charAt(i + 1) === ch) {
            i += 2;
            continue;
          }
          i++;
          closed = true;
          break;
        }
        i++;
      }
      if (!closed) {
        throw new ConvertError(`SQL 有误：${positionText(src, start)}的 ${ch} 没有闭合。`);
      }
      tokens.push({ kind, text: src.slice(start, i) });
      continue;
    }
    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(src.charAt(i + 1)))) {
      const start = i;
      i++;
      while (i < src.length && NUMBER_CHAR.test(src.charAt(i))) i++;
      tokens.push({ kind: 'number', text: src.slice(start, i) });
      continue;
    }
    if (WORD_START.test(ch) || NON_ASCII.test(ch)) {
      const start = i;
      i++;
      while (i < src.length && (WORD_CHAR.test(src.charAt(i)) || NON_ASCII.test(src.charAt(i)))) i++;
      tokens.push({ kind: 'word', text: src.slice(start, i) });
      continue;
    }
    const two = src.slice(i, i + 2);
    if (TWO_CHAR_OPERATORS.indexOf(two) !== -1) {
      tokens.push({ kind: 'punct', text: two });
      i += 2;
      continue;
    }
    tokens.push({ kind: 'punct', text: ch });
    i++;
  }
  return tokens;
}

type Clause = {
  /** 子句占用的 token 数 */
  length: number;
  /** 是否多缩进一层 */
  minor: boolean;
};

function readClause(tokens: Token[], index: number): Clause | null {
  const word = wordOf(tokens[index]);
  if (word === '') return null;
  const next = wordOf(tokens[index + 1]);
  if (JOIN_MODIFIERS.has(word)) {
    // LEFT JOIN、LEFT OUTER JOIN 之类；LEFT(...) 这样的函数不算
    let end = index + 1;
    while (wordOf(tokens[end]) !== '' && JOIN_MODIFIERS.has(wordOf(tokens[end]))) end++;
    if (wordOf(tokens[end]) !== 'JOIN') return null;
    return { length: end - index + 1, minor: false };
  }
  if (word === 'JOIN') return { length: 1, minor: false };
  if (word === 'GROUP' || word === 'ORDER' || word === 'PARTITION') {
    return next === 'BY' ? { length: 2, minor: false } : null;
  }
  if (word === 'INSERT' && next === 'INTO') return { length: 2, minor: false };
  if (word === 'DELETE' && next === 'FROM') return { length: 2, minor: false };
  if (word === 'UNION' && (next === 'ALL' || next === 'DISTINCT')) return { length: 2, minor: false };
  if (MAJOR_CLAUSES.has(word)) return { length: 1, minor: false };
  if (MINOR_CLAUSES.has(word)) return { length: 1, minor: true };
  return null;
}

/** 前一个 token 之后出现 - 或 + 时，按一元符号处理 */
function isUnaryPosition(prev: Token | null): boolean {
  if (prev === null) return true;
  if (prev.kind === 'punct') return prev.text !== ')' && prev.text !== ']';
  return isKeyword(prev);
}

/** 关键字统一大写，各子句另起一行；字符串与标识符原样输出 */
export function formatSql(src: string): string {
  const tokens = tokenize(src);
  const lines: string[] = [];
  // 每一层括号里是否出现过子句，用来决定右括号要不要另起一行
  const blocks: boolean[] = [];
  let current = '';
  let indent = 0;
  let depth = 0;
  let clauseDepth = 0;
  let glueNext = false;
  let prev: Token | null = null;

  const pad = (level: number): string => '  '.repeat(Math.max(0, level));

  const startLine = (level: number): void => {
    if (current !== '') lines.push(pad(indent) + current);
    current = '';
    indent = level;
  };

  const append = (text: string, glue: boolean): void => {
    if (current === '') current = text;
    else current += glue ? text : ` ${text}`;
  };

  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index];
    const clause = readClause(tokens, index);
    if (clause) {
      startLine(clause.minor ? depth + 1 : depth);
      clauseDepth = depth;
      if (blocks.length > 0) blocks[blocks.length - 1] = true;
      for (let k = 0; k < clause.length; k++) {
        append(tokens[index + k].text.toUpperCase(), false);
      }
      index += clause.length - 1;
      prev = tokens[index];
      glueNext = false;
      continue;
    }

    if (token.kind === 'comment') {
      append(token.text, glueNext);
      // 行注释后面必须换行
      if (token.text.charAt(0) === '-') startLine(indent);
      prev = token;
      glueNext = false;
      continue;
    }

    const text = isKeyword(token) ? token.text.toUpperCase() : token.text;

    if (token.kind === 'punct') {
      if (text === '(') {
        const call =
          prev !== null &&
          (prev.kind === 'ident' ||
            prev.kind === 'string' ||
            (prev.kind === 'word' && !isKeyword(prev)) ||
            prev.text === ')' ||
            prev.text === ']');
        append(text, glueNext || call);
        depth++;
        blocks.push(false);
        glueNext = true;
      } else if (text === ')') {
        depth = Math.max(0, depth - 1);
        const hadClause = blocks.pop() ?? false;
        if (hadClause && indent > depth) startLine(depth);
        append(text, true);
        glueNext = false;
      } else if (text === ',') {
        append(text, true);
        if (depth === clauseDepth) startLine(depth + 1);
        glueNext = false;
      } else if (text === ';') {
        append(text, true);
        startLine(0);
        depth = 0;
        clauseDepth = 0;
        blocks.length = 0;
        glueNext = false;
        if (index < tokens.length - 1) lines.push('');
      } else if (text === '.' || text === '::') {
        append(text, true);
        glueNext = true;
      } else if ((text === '-' || text === '+') && isUnaryPosition(prev)) {
        append(text, glueNext);
        glueNext = true;
      } else {
        append(text, glueNext);
        glueNext = false;
      }
      prev = token;
      continue;
    }

    append(text, glueNext);
    glueNext = false;
    prev = token;
  }

  if (current !== '') lines.push(pad(indent) + current);

  // 去掉多余的空行
  const result: string[] = [];
  for (const line of lines) {
    if (line === '' && (result.length === 0 || result[result.length - 1] === '')) continue;
    result.push(line);
  }
  while (result.length > 0 && result[result.length - 1] === '') result.pop();
  return result.join('\n');
}

/** 压缩：去掉注释、换行和多余空白，不改关键字大小写 */
export function minifySql(src: string): string {
  const tokens = tokenize(src);
  const parts: string[] = [];
  let prev: Token | null = null;
  for (const token of tokens) {
    if (token.kind === 'comment') continue;
    if (prev === null) {
      parts.push(token.text);
      prev = token;
      continue;
    }
    const before = prev.text;
    const after = token.text;
    const tight = before === '(' || before === '.' || after === ')' || after === ',' || after === ';' || after === '.';
    parts.push(tight ? after : ` ${after}`);
    prev = token;
  }
  return parts.join('');
}
