export class XmlParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'XmlParseError';
  }
}

const serializer = new XMLSerializer();
const PARSER_ERROR = 'parsererror';

function declarationOf(src: string): string {
  const match = /^\s*(<\?xml[^?]*\?>)/i.exec(src);
  return match ? match[1] : '';
}

// 解析器不保留 DOCTYPE 的内部子集，这里从原文取回，输出时按原样放回
function doctypeOf(src: string): string {
  let i = 0;
  const len = src.length;

  function skipWhitespace(): void {
    while (i < len && /\s/.test(src[i])) i++;
  }

  function skipUntil(mark: string): boolean {
    const end = src.indexOf(mark, i);
    if (end === -1) return false;
    i = end + mark.length;
    return true;
  }

  for (;;) {
    skipWhitespace();
    if (src.slice(i, i + 2) === '<?') {
      i += 2;
      if (!skipUntil('?>')) return '';
    } else if (src.slice(i, i + 4) === '<!--') {
      i += 4;
      if (!skipUntil('-->')) return '';
    } else if (/^<!DOCTYPE/i.test(src.slice(i, i + 9))) {
      const start = i;
      let quote = '';
      let subset = 0;
      for (; i < len; i++) {
        const ch = src[i];
        if (quote) {
          if (ch === quote) quote = '';
        } else if (ch === '"' || ch === "'") {
          quote = ch;
        } else if (src.slice(i, i + 4) === '<!--') {
          const end = src.indexOf('-->', i + 4);
          if (end === -1) return '';
          i = end + 2;
        } else if (ch === '[') {
          subset++;
        } else if (ch === ']') {
          subset--;
        } else if (ch === '>' && subset === 0) {
          return src.slice(start, i + 1);
        }
      }
      return '';
    } else {
      return '';
    }
  }
}

function doctypeString(node: DocumentType): string {
  let out = `<!DOCTYPE ${node.name}`;
  if (node.publicId) out += ` PUBLIC "${node.publicId}" "${node.systemId}"`;
  else if (node.systemId) out += ` SYSTEM "${node.systemId}"`;
  return out + '>';
}

// 解析失败时，各浏览器会在文档里插入带命名空间的 parsererror 元素
function findParserError(doc: Document): Element | null {
  const nodes = doc.getElementsByTagNameNS('*', PARSER_ERROR);
  for (let k = 0; k < nodes.length; k++) {
    if (nodes[k].namespaceURI) return nodes[k];
  }
  return null;
}

function readParserError(node: Element): string {
  const text = node.textContent || '';
  let match = /error on line (\d+) at column (\d+):\s*(.*)/i.exec(text);
  if (match) {
    const detail = match[3]
      .replace(/^error on line \d+ at column \d+:\s*/i, '')
      .replace(/Below is a rendering of the page up to the first error\.?\s*$/i, '')
      .trim();
    return `第 ${match[1]} 行第 ${match[2]} 列，${detail || '格式有误'}`;
  }
  match = /Line Number (\d+), Column (\d+)/i.exec(text);
  if (match) {
    return `第 ${match[1]} 行第 ${match[2]} 列，${text.split('\n')[0].trim()}`;
  }
  return text.replace(/\s+/g, ' ').trim() || '格式有误';
}

function parse(src: string): Document {
  const doc = new DOMParser().parseFromString(src, 'application/xml');
  const error = findParserError(doc);
  if (error) throw new XmlParseError(readParserError(error));
  return doc;
}

// 含文字内容的元素保持原样，只整理元素之间的纯空白文本节点
function hasInlineContent(node: Node): boolean {
  for (const child of Array.from(node.childNodes)) {
    if (child.nodeType === 4) return true;
    if (child.nodeType === 3) {
      const value = child.nodeValue;
      if (value !== null && value.trim() !== '') return true;
    }
  }
  return false;
}

function stripWhitespace(node: Node): void {
  for (const child of Array.from(node.childNodes)) {
    if (child.nodeType === 3) {
      if (child.nodeValue?.trim() === '') node.removeChild(child);
    } else if (child.nodeType === 1 && !hasInlineContent(child)) {
      stripWhitespace(child);
    }
  }
}

function addIndentation(doc: Document, element: Element, unit: string, depth: number): void {
  if (!element.childNodes.length || hasInlineContent(element)) return;

  for (const child of Array.from(element.childNodes)) {
    const type = child.nodeType;
    if (type !== 1 && type !== 7 && type !== 8) continue;
    element.insertBefore(doc.createTextNode('\n' + unit.repeat(depth + 1)), child);
    if (type === 1) addIndentation(doc, child as Element, unit, depth + 1);
  }
  element.appendChild(doc.createTextNode('\n' + unit.repeat(depth)));
}

function serialize(doc: Document, src: string, pretty: boolean): string {
  const declaration = declarationOf(src);
  let doctype = doctypeOf(src);
  if (doc.doctype) {
    if (!doctype) doctype = doctypeString(doc.doctype);
    doc.removeChild(doc.doctype);
  }

  let body: string;
  if (pretty) {
    // 文档节点内不能插入文本节点，顶层节点逐个序列化后用换行连接
    const parts: string[] = [];
    for (const child of Array.from(doc.childNodes)) {
      parts.push(serializer.serializeToString(child));
    }
    body = parts.join('\n');
  } else {
    body = serializer.serializeToString(doc);
  }
  body = body.replace(/^<\?xml[^?]*\?>\s*/, '');

  const gap = pretty ? '\n' : '';
  return ((declaration ? declaration + gap : '') + (doctype ? doctype + gap : '') + body).trim();
}

export function formatXml(src: string, indent: string): string {
  const doc = parse(src);
  stripWhitespace(doc);
  for (const child of Array.from(doc.childNodes)) {
    if (child.nodeType === 1) addIndentation(doc, child as Element, indent, 0);
  }
  return serialize(doc, src, true);
}

export function minifyXml(src: string): string {
  const doc = parse(src);
  stripWhitespace(doc);
  return serialize(doc, src, false);
}

export function describeXmlError(_text: string, error: unknown): string {
  const prefix = error instanceof XmlParseError ? 'XML 有误：' : '处理失败：';
  return prefix + (error instanceof Error ? error.message : '无法解析');
}
