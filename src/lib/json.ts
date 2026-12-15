export class JsonSyntaxError extends Error {
  readonly offset: number;

  constructor(offset: number, message: string) {
    super(message);
    this.name = 'JsonSyntaxError';
    this.offset = offset;
  }
}

function isWhitespace(ch: string): boolean {
  return ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r';
}

function isDigit(ch: string): boolean {
  return ch >= '0' && ch <= '9';
}

// 校验并重新输出 JSON。indent 为 null 时输出压缩结果，否则按给定缩进换行。
// 字符串与数字按原文输出，不经过 JSON.parse，避免大整数丢失精度。
function rewrite(src: string, indent: string | null): string {
  let i = 0;
  const len = src.length;
  const out: string[] = [];

  function fail(expected: string): never {
    const found = i >= len ? '内容到此结束' : `遇到 ${JSON.stringify(src[i])}`;
    throw new JsonSyntaxError(i, `${expected}，但${found}`);
  }

  function skipWhitespace(): void {
    while (i < len && isWhitespace(src[i])) i++;
  }

  function newline(depth: number): void {
    if (indent === null) return;
    out.push('\n');
    for (let k = 0; k < depth; k++) out.push(indent);
  }

  function readString(): void {
    const start = i;
    i++;
    while (i < len) {
      const ch = src[i];
      if (ch === '"') {
        i++;
        out.push(src.slice(start, i));
        return;
      }
      if (ch === '\\') {
        i++;
        const escape = src[i];
        if (escape === 'u') {
          if (!/^[0-9a-fA-F]{4}$/.test(src.slice(i + 1, i + 5))) fail('需要 4 位十六进制数');
          i += 4;
        } else if (i >= len || '"\\/bfnrt'.indexOf(escape) === -1) {
          fail('需要合法的转义字符');
        }
        i++;
        continue;
      }
      if (ch.charCodeAt(0) < 0x20) fail('字符串中不能直接出现控制字符');
      i++;
    }
    i = len;
    fail('需要结束的双引号');
  }

  function readNumber(): void {
    const start = i;
    if (src[i] === '-') i++;
    if (src[i] === '0') {
      i++;
    } else if (isDigit(src[i])) {
      while (isDigit(src[i])) i++;
    } else {
      fail('需要数字');
    }
    if (src[i] === '.') {
      i++;
      if (!isDigit(src[i])) fail('小数点后需要数字');
      while (isDigit(src[i])) i++;
    }
    if (src[i] === 'e' || src[i] === 'E') {
      i++;
      if (src[i] === '+' || src[i] === '-') i++;
      if (!isDigit(src[i])) fail('指数部分需要数字');
      while (isDigit(src[i])) i++;
    }
    out.push(src.slice(start, i));
  }

  function readLiteral(word: string): void {
    if (src.slice(i, i + word.length) !== word) fail(`需要 ${word}`);
    i += word.length;
    out.push(word);
  }

  function readObject(depth: number): void {
    out.push('{');
    i++;
    skipWhitespace();
    if (src[i] === '}') {
      i++;
      out.push('}');
      return;
    }
    for (;;) {
      newline(depth + 1);
      skipWhitespace();
      if (src[i] !== '"') fail('需要双引号括起的键名');
      readString();
      skipWhitespace();
      if (src[i] !== ':') fail('需要冒号');
      i++;
      out.push(indent === null ? ':' : ': ');
      readValue(depth + 1);
      skipWhitespace();
      if (src[i] === ',') {
        i++;
        out.push(',');
        continue;
      }
      if (src[i] === '}') {
        i++;
        newline(depth);
        out.push('}');
        return;
      }
      fail('需要逗号或 }');
    }
  }

  function readArray(depth: number): void {
    out.push('[');
    i++;
    skipWhitespace();
    if (src[i] === ']') {
      i++;
      out.push(']');
      return;
    }
    for (;;) {
      newline(depth + 1);
      readValue(depth + 1);
      skipWhitespace();
      if (src[i] === ',') {
        i++;
        out.push(',');
        continue;
      }
      if (src[i] === ']') {
        i++;
        newline(depth);
        out.push(']');
        return;
      }
      fail('需要逗号或 ]');
    }
  }

  function readValue(depth: number): void {
    skipWhitespace();
    const ch = src[i];
    if (ch === '{') return readObject(depth);
    if (ch === '[') return readArray(depth);
    if (ch === '"') return readString();
    if (ch === '-' || isDigit(ch)) return readNumber();
    if (ch === 't') return readLiteral('true');
    if (ch === 'f') return readLiteral('false');
    if (ch === 'n') return readLiteral('null');
    fail('需要一个值');
  }

  readValue(0);
  skipWhitespace();
  if (i < len) fail('JSON 结束后不应再有多余内容');
  return out.join('');
}

export function formatJson(src: string, indent: string): string {
  return rewrite(src, indent);
}

export function minifyJson(src: string): string {
  return rewrite(src, null);
}

export function describeJsonError(src: string, error: unknown): string {
  if (error instanceof JsonSyntaxError) {
    const offset = Math.min(error.offset, src.length);
    let line = 1;
    let column = 1;
    for (let k = 0; k < offset; k++) {
      if (src[k] === '\n') {
        line++;
        column = 1;
      } else {
        column++;
      }
    }
    return `JSON 有误：第 ${line} 行第 ${column} 列，${error.message}`;
  }
  return `处理失败：${error instanceof Error ? error.message : '无法解析'}`;
}
