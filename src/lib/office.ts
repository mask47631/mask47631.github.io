import type { WorkSheet } from 'xlsx';

/** xlsx 模块类型，只有类型位置用到，运行时动态 import() */
type Xlsx = typeof import('xlsx');

/** 表格预览最多显示多少行、多少列 */
export const MAX_SHEET_ROWS = 300;
export const MAX_SHEET_COLS = 30;

export type OfficeKind = 'docx' | 'sheet' | 'unknown';

/** Word 预览结果：已消毒的 HTML，以及转换过程中的提示 */
export type DocxPreview = {
  html: string;
  messages: string[];
};

/** 单个工作表的预览 */
export type SheetPreview = {
  name: string;
  rows: string[][];
  /** 第一行在工作表里的行号，从 1 开始 */
  firstRow: number;
  /** 第一列的列号，从 0 开始 */
  firstCol: number;
  /** 工作表实际的总行数、总列数 */
  totalRows: number;
  totalCols: number;
  /** 是否因为超过上限而只显示了一部分 */
  truncated: boolean;
};

export type WorkbookPreview = {
  sheets: SheetPreview[];
  /** CSV 的解码方式；其他格式为空串 */
  encoding: string;
};

/** 按扩展名判断用哪个库处理 */
export function detectOfficeKind(name: string): OfficeKind {
  const lower = name.toLowerCase();
  if (lower.endsWith('.docx')) return 'docx';
  if (/\.(xlsx|xls|xlsm|xlsb|csv|ods)$/.test(lower)) return 'sheet';
  return 'unknown';
}

/** 表格单元格转成文字：只保留字符串、数字和布尔值，其余一律留空 */
function cellText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return '';
}

/** 取一个工作表的前若干行若干列 */
function previewSheet(xlsx: Xlsx, sheet: WorkSheet | undefined, name: string): SheetPreview {
  const empty: SheetPreview = {
    name,
    rows: [],
    firstRow: 1,
    firstCol: 0,
    totalRows: 0,
    totalCols: 0,
    truncated: false
  };
  const ref: unknown = sheet?.['!ref'];
  if (!sheet || typeof ref !== 'string') return empty;

  const range = xlsx.utils.decode_range(ref);
  const totalRows = range.e.r - range.s.r + 1;
  const totalCols = range.e.c - range.s.c + 1;
  const limited = {
    s: { r: range.s.r, c: range.s.c },
    e: {
      r: Math.min(range.e.r, range.s.r + MAX_SHEET_ROWS - 1),
      c: Math.min(range.e.c, range.s.c + MAX_SHEET_COLS - 1)
    }
  };
  // raw: false 取单元格里按格式显示的文字，日期和数字会和表格软件里看到的一致
  const raw = xlsx.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    raw: false,
    defval: '',
    range: limited
  });
  const rows = raw.map((row) => (Array.isArray(row) ? row.map(cellText) : []));
  // 去掉末尾全是空格的行
  while (rows.length > 0 && rows[rows.length - 1].every((cell) => cell === '')) rows.pop();
  return {
    name,
    rows,
    firstRow: range.s.r + 1,
    firstCol: range.s.c,
    totalRows,
    totalCols,
    truncated: totalRows > MAX_SHEET_ROWS || totalCols > MAX_SHEET_COLS
  };
}

/**
 * CSV 是纯文本，xlsx 直接读字节时会按单字节编码处理，中文会乱码，所以先自己解码。
 * 先按 UTF-8 严格解码，失败说明不是 UTF-8，再按 GBK 试一次。
 */
function decodeCsv(bytes: Uint8Array): { text: string; encoding: string } {
  const strip = (text: string) => text.replace(/^\uFEFF/, '');
  try {
    return { text: strip(new TextDecoder('utf-8', { fatal: true }).decode(bytes)), encoding: 'UTF-8' };
  } catch {
    try {
      return { text: strip(new TextDecoder('gbk').decode(bytes)), encoding: 'GBK' };
    } catch {
      return {
        text: strip(new TextDecoder('utf-8').decode(bytes)),
        encoding: 'UTF-8（部分字符无法识别）'
      };
    }
  }
}

/** 用 xlsx 读取 xlsx / xls / csv 等表格，列出工作表并转成文字表格 */
export async function readWorkbook(file: File): Promise<WorkbookPreview> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const xlsx = await import('xlsx');
  let book: ReturnType<Xlsx['read']>;
  let encoding = '';
  try {
    if (/\.csv$/i.test(file.name)) {
      const decoded = decodeCsv(bytes);
      encoding = decoded.encoding;
      book = xlsx.read(decoded.text, { type: 'string' });
    } else {
      book = xlsx.read(bytes, { type: 'array' });
    }
  } catch {
    throw new Error('无法解析这个表格文件，它可能已损坏，或者格式不受支持。');
  }
  if (book.SheetNames.length === 0) throw new Error('这个文件里没有工作表。');
  const sheets = book.SheetNames.map((name) => {
    const has = Object.prototype.hasOwnProperty.call(book.Sheets, name);
    return previewSheet(xlsx, has ? book.Sheets[name] : undefined, name);
  });
  return { sheets, encoding };
}

/** 列号转成 A、B、…、AA 这样的列名 */
export function columnLabel(index: number): string {
  let label = '';
  let rest = index;
  do {
    label = String.fromCharCode(65 + (rest % 26)) + label;
    rest = Math.floor(rest / 26) - 1;
  } while (rest >= 0);
  return label;
}

/**
 * 用 mammoth 把 docx 转成 HTML，再用 DOMPurify 消毒。
 * 返回的 html 已经是消毒后的内容，页面可以放心渲染。
 */
export async function docxToHtml(file: File): Promise<DocxPreview> {
  const buffer = await file.arrayBuffer();
  const mod = await import('mammoth');
  // 打包器可能把 CommonJS 模块挂在 default 上，也可能平铺成命名导出
  const mammoth = mod.default ?? mod;
  let result: Awaited<ReturnType<typeof mammoth.convertToHtml>>;
  try {
    result = await mammoth.convertToHtml({ arrayBuffer: buffer });
  } catch {
    throw new Error('无法解析这个 Word 文档，它可能不是有效的 .docx 文件，或者已损坏。');
  }
  const purify = (await import('dompurify')).default;
  const html = purify.sanitize(result.value, {
    USE_PROFILES: { html: true },
    FORBID_TAGS: [
      'form',
      'input',
      'button',
      'textarea',
      'select',
      'option',
      'iframe',
      'object',
      'embed',
      'link',
      'meta',
      'style'
    ]
  });
  return { html, messages: result.messages.map((message) => message.message) };
}
