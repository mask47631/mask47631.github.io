import { zipSync } from 'fflate';
import type { PDFDocument } from 'pdf-lib';

/** pdf-lib 的模块类型，只有类型位置用到，运行时一律动态 import() */
type PdfLib = typeof import('pdf-lib');

/** 单个 PDF 的体积上限，超过后浏览器内存很可能不够 */
export const MAX_PDF_BYTES = 200 * 1024 * 1024;

/** 页面宽度或高度相差多少 pt 以内算同一种纸张 */
const SIZE_TOLERANCE = 2;

/** 常见纸张尺寸，单位 pt，均按纵向书写 */
const NAMED_SIZES: Array<{ name: string; width: number; height: number }> = [
  { name: 'A3', width: 841.89, height: 1190.55 },
  { name: 'A4', width: 595.28, height: 841.89 },
  { name: 'A5', width: 419.53, height: 595.28 },
  { name: 'A6', width: 297.64, height: 419.53 },
  { name: 'B5', width: 498.9, height: 708.66 },
  { name: 'Letter', width: 612, height: 792 },
  { name: 'Legal', width: 612, height: 1008 }
];

/** 平铺水印时每页最多画多少个，超出就拉大间距 */
const MAX_TILES_PER_PAGE = 300;

/** 可以在页面上直接编辑的元数据 */
export type PdfMeta = {
  title: string;
  author: string;
  subject: string;
  keywords: string;
};

/** 单个页面的尺寸与旋转 */
export type PdfPageInfo = {
  /** 从 0 开始的页码 */
  index: number;
  /** 未旋转的页面宽度，单位 pt */
  width: number;
  /** 未旋转的页面高度，单位 pt */
  height: number;
  /** 顺时针旋转角度，0 / 90 / 180 / 270 */
  rotation: number;
};

/** 读取 PDF 后得到的概要 */
export type PdfInfo = {
  pageCount: number;
  pages: PdfPageInfo[];
  meta: PdfMeta;
  creator: string;
  producer: string;
  created: string;
  modified: string;
};

/** 已读入内存的 PDF */
export type PdfSource = {
  name: string;
  bytes: Uint8Array;
  info: PdfInfo;
};

/** 导出时单个页面的安排：取原文件的第几页、旋转成什么角度 */
export type PagePlanItem = {
  /** 原文件里从 0 开始的页码 */
  source: number;
  /** 目标旋转角度，0 / 90 / 180 / 270 */
  rotation: number;
};

export type WatermarkPosition =
  | 'center'
  | 'tile'
  | 'top-left'
  | 'top-right'
  | 'bottom-left'
  | 'bottom-right';

export type WatermarkFont = 'Helvetica' | 'HelveticaBold' | 'TimesRoman' | 'Courier';

export type WatermarkOptions = {
  text: string;
  font: WatermarkFont;
  /** 字号，单位 pt */
  fontSize: number;
  /** 透明度，0 到 1 */
  opacity: number;
  /** 逆时针角度，单位度 */
  angle: number;
  position: WatermarkPosition;
  /** 只加到这些页面（从 0 开始）；null 表示全部页面 */
  pages: number[] | null;
};

/** 页码范围解析结果 */
export type RangeResult = { ok: true; groups: number[][] } | { ok: false; error: string };

/** 摊平成页码列表的解析结果 */
export type PagesResult = { ok: true; pages: number[] } | { ok: false; error: string };

/** 已经换算成中文提示的错误，页面直接显示 message 即可 */
export class PdfError extends Error {}

/** 把任意异常转成带中文提示的 PdfError，自身的提示原样保留 */
function toPdfError(cause: unknown, message: string): PdfError {
  return cause instanceof PdfError ? cause : new PdfError(message);
}

/** 把异常转成给用户看的文字 */
export function describePdfError(cause: unknown): string {
  return cause instanceof Error ? cause.message : '处理失败，请重试。';
}

/** 角度归一到 0 / 90 / 180 / 270 */
function normalizeRotation(angle: number): number {
  const normalized = ((Math.round(angle / 90) * 90) % 360 + 360) % 360;
  return normalized;
}

/** 文件头里有没有 %PDF- 标记，允许前面有少量垃圾字节 */
function looksLikePdf(bytes: Uint8Array): boolean {
  const limit = Math.min(bytes.length, 1024);
  for (let i = 0; i + 4 < limit; i++) {
    if (
      bytes[i] === 0x25 &&
      bytes[i + 1] === 0x50 &&
      bytes[i + 2] === 0x44 &&
      bytes[i + 3] === 0x46 &&
      bytes[i + 4] === 0x2d
    ) {
      return true;
    }
  }
  return false;
}

/** 加载失败时判断原因，给出对应的中文提示 */
function describeLoadFailure(lib: PdfLib, cause: unknown): string {
  const text = cause instanceof Error ? cause.message : '';
  if (cause instanceof lib.EncryptedPDFError || /encrypt/i.test(text)) {
    return '这个 PDF 已加密，本工具不支持带密码或权限限制的文档，请先用阅读器解除保护后再试。';
  }
  if (/header/i.test(text)) {
    return '这不是有效的 PDF 文件（缺少 %PDF- 文件头）。';
  }
  return 'PDF 已损坏或格式不受支持，无法读取。';
}

/** 解析 PDF；任何失败都转成中文提示 */
async function loadPdf(bytes: Uint8Array): Promise<PDFDocument> {
  if (!looksLikePdf(bytes)) {
    throw new PdfError('这不是有效的 PDF 文件（缺少 %PDF- 文件头）。');
  }
  const lib = await import('pdf-lib');
  try {
    return await lib.PDFDocument.load(bytes, { updateMetadata: false });
  } catch (cause) {
    throw new PdfError(describeLoadFailure(lib, cause));
  }
}

/** 读取可能抛错的字段，出错时当作没有 */
function safeText(read: () => string | undefined): string {
  try {
    return read() ?? '';
  } catch {
    return '';
  }
}

/** 日期按本地时间显示，解析不出来时返回空串 */
function safeDate(read: () => Date | undefined): string {
  try {
    const date = read();
    if (!date || Number.isNaN(date.getTime())) return '';
    const pad = (value: number) => String(value).padStart(2, '0');
    return (
      `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ` +
      `${pad(date.getHours())}:${pad(date.getMinutes())}`
    );
  } catch {
    return '';
  }
}

/** 读入一个 PDF 文件并取出页数、页面尺寸与元数据 */
export async function readPdfFile(file: File): Promise<PdfSource> {
  if (file.size > MAX_PDF_BYTES) {
    throw new PdfError('文件超过 200 MB，浏览器内存可能不够，请换一个较小的文件。');
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  const doc = await loadPdf(bytes);
  const lib = await import('pdf-lib');
  const pages = doc.getPages().map((page, index) => {
    const { width, height } = page.getSize();
    return { index, width, height, rotation: normalizeRotation(lib.toDegrees(page.getRotation())) };
  });
  const info: PdfInfo = {
    pageCount: doc.getPageCount(),
    pages,
    meta: {
      title: safeText(() => doc.getTitle()),
      author: safeText(() => doc.getAuthor()),
      subject: safeText(() => doc.getSubject()),
      keywords: safeText(() => doc.getKeywords())
    },
    creator: safeText(() => doc.getCreator()),
    producer: safeText(() => doc.getProducer()),
    created: safeDate(() => doc.getCreationDate()),
    modified: safeDate(() => doc.getModificationDate())
  };
  return { name: file.name, bytes, info };
}

/** 把关键词字符串拆成数组：pdf-lib 写入时用空格连接，所以空格和逗号都算分隔符 */
export function splitKeywords(text: string): string[] {
  return text
    .split(/[\s,，;；、]+/)
    .map((word) => word.trim())
    .filter((word) => word !== '');
}

/** 按顺序把多个 PDF 的全部页面合并成一个 */
export async function mergePdfs(sources: Uint8Array[]): Promise<Uint8Array> {
  if (sources.length < 2) throw new PdfError('至少需要两个 PDF 才能合并。');
  const lib = await import('pdf-lib');
  const out = await lib.PDFDocument.create();
  try {
    for (const bytes of sources) {
      const doc = await loadPdf(bytes);
      const copied = await out.copyPages(doc, doc.getPageIndices());
      copied.forEach((page) => out.addPage(page));
    }
    out.setModificationDate(new Date());
    return await out.save();
  } catch (cause) {
    throw toPdfError(cause, '合并失败，某个 PDF 的内容可能已损坏。');
  }
}

/** 按给定顺序和旋转角度重新生成 PDF：删除、重排、旋转都走这里 */
export async function applyPagePlan(bytes: Uint8Array, plan: PagePlanItem[]): Promise<Uint8Array> {
  if (plan.length === 0) throw new PdfError('没有可导出的页面，请至少保留一页。');
  const lib = await import('pdf-lib');
  const source = await loadPdf(bytes);
  const out = await lib.PDFDocument.create();
  try {
    const copied = await out.copyPages(
      source,
      plan.map((item) => item.source)
    );
    copied.forEach((page, index) => {
      page.setRotation(lib.degrees(normalizeRotation(plan[index].rotation)));
      out.addPage(page);
    });
    out.setModificationDate(new Date());
    return await out.save();
  } catch (cause) {
    throw toPdfError(cause, '生成 PDF 失败，文件内容可能已损坏。');
  }
}

/** 按分组拆分：每一组导出成一个 PDF，顺序与分组一致 */
export async function splitPdf(bytes: Uint8Array, groups: number[][]): Promise<Uint8Array[]> {
  if (groups.length === 0) throw new PdfError('没有可导出的页面。');
  const lib = await import('pdf-lib');
  const source = await loadPdf(bytes);
  const results: Uint8Array[] = [];
  try {
    for (const group of groups) {
      const out = await lib.PDFDocument.create();
      const copied = await out.copyPages(source, group);
      copied.forEach((page) => out.addPage(page));
      out.setModificationDate(new Date());
      results.push(await out.save());
    }
    return results;
  } catch (cause) {
    throw toPdfError(cause, '拆分失败，文件内容可能已损坏。');
  }
}

/** 视觉坐标（原点在旋转后页面的左下角）换算回页面自身的未旋转坐标 */
function pageVisualToPage(
  u: number,
  v: number,
  width: number,
  height: number,
  rotation: number
): { x: number; y: number } {
  switch (normalizeRotation(rotation)) {
    case 90:
      // 页面顺时针转 90°：视觉坐标 (u, v) 对应未旋转坐标 (W - v, u)
      return { x: width - v, y: u };
    case 180:
      return { x: width - u, y: height - v };
    case 270:
      return { x: v, y: height - u };
    default:
      return { x: u, y: v };
  }
}

/** 文字框里用于对齐的点（相对基线起点），按位置给出 */
function anchorOffset(
  position: WatermarkPosition,
  textWidth: number,
  textHeight: number
): { x: number; y: number } {
  switch (position) {
    case 'top-left':
      return { x: 0, y: textHeight };
    case 'top-right':
      return { x: textWidth, y: textHeight };
    case 'bottom-left':
      return { x: 0, y: 0 };
    case 'bottom-right':
      return { x: textWidth, y: 0 };
    default:
      return { x: textWidth / 2, y: textHeight / 2 };
  }
}

/** 把若干 PDF 打包成 zip；PDF 本身已压缩，这里只打包不压缩 */
export function zipPdfs(files: Array<{ name: string; bytes: Uint8Array }>): Blob {
  const entries: Record<string, Uint8Array> = {};
  const used = new Set<string>();
  for (const file of files) {
    const base = file.name.replace(/[\\/:*?"<>|]/g, '_').replace(/\.pdf$/i, '') || 'page';
    let name = `${base}.pdf`;
    let counter = 2;
    while (used.has(name.toLowerCase())) {
      name = `${base}-${counter}.pdf`;
      counter++;
    }
    used.add(name.toLowerCase());
    entries[name] = file.bytes;
  }
  return new Blob([zipSync(entries, { level: 0 })], { type: 'application/zip' });
}

/** 给页面加文字水印；返回新的 PDF，不改动传入的字节 */
export async function addWatermark(bytes: Uint8Array, options: WatermarkOptions): Promise<Uint8Array> {
  const text = options.text.replace(/[\r\n\t]+/g, ' ').trim();
  if (text === '') throw new PdfError('请输入水印文字。');
  if (!Number.isFinite(options.fontSize) || options.fontSize < 4 || options.fontSize > 500) {
    throw new PdfError('字号请填 4 到 500 之间的数字。');
  }
  if (!Number.isFinite(options.opacity) || options.opacity <= 0 || options.opacity > 1) {
    throw new PdfError('透明度请填大于 0 且不超过 100 的百分比。');
  }
  if (!Number.isFinite(options.angle)) throw new PdfError('角度请填数字。');

  const lib = await import('pdf-lib');
  const doc = await loadPdf(bytes);
  const font = await doc.embedFont(lib.StandardFonts[options.font]);
  const supported = new Set(font.getCharacterSet());
  const unsupported: string[] = [];
  for (const char of Array.from(text)) {
    const code = char.codePointAt(0);
    if (code === undefined || !supported.has(code)) {
      if (!unsupported.includes(char)) unsupported.push(char);
    }
  }
  if (unsupported.length > 0) {
    const sample = unsupported.slice(0, 8).join('、');
    const more = unsupported.length > 8 ? ` 等 ${unsupported.length} 个` : '';
    throw new PdfError(
      `水印文字里有内置字体不支持的字符：${sample}${more}。PDF 内置字体只覆盖拉丁字符，中文水印需要嵌入字体文件，本工具没有内置字体。`
    );
  }

  const size = options.fontSize;
  const textWidth = font.widthOfTextAtSize(text, size);
  const textHeight = font.heightAtSize(size);
  const pages = doc.getPages();
  const chosen = options.pages ?? pages.map((_, index) => index);
  if (chosen.length === 0) throw new PdfError('没有选中任何页面。');

  try {
    for (const index of chosen) {
      const page = pages[index];
      if (!page) continue;
      const { width, height } = page.getSize();
      const rotation = normalizeRotation(lib.toDegrees(page.getRotation()));
      // 页面自带顺时针旋转，要让水印在视觉上的角度与输入一致，需要补偿
      const angle = options.angle + rotation;
      const radians = (angle * Math.PI) / 180;
      const cos = Math.cos(radians);
      const sin = Math.sin(radians);
      const visualWidth = rotation % 180 === 0 ? width : height;
      const visualHeight = rotation % 180 === 0 ? height : width;
      const offset = anchorOffset(options.position, textWidth, textHeight);

      const draw = (u: number, v: number, align: { x: number; y: number }) => {
        const target = pageVisualToPage(u, v, width, height, rotation);
        // 旋转后的文字框偏移：把对齐点挪到目标位置
        const x = target.x - (align.x * cos - align.y * sin);
        const y = target.y - (align.x * sin + align.y * cos);
        page.drawText(text, {
          x,
          y,
          size,
          font,
          opacity: options.opacity,
          rotate: lib.degrees(angle),
          color: lib.rgb(0, 0, 0)
        });
      };

      if (options.position === 'tile') {
        let stepX = textWidth + size * 4;
        let stepY = size * 6;
        const count = (visualWidth / stepX) * (visualHeight / stepY);
        if (count > MAX_TILES_PER_PAGE) {
          const scale = Math.sqrt(count / MAX_TILES_PER_PAGE);
          stepX *= scale;
          stepY *= scale;
        }
        let row = 0;
        for (let v = stepY / 2; v < visualHeight; v += stepY) {
          const shift = row % 2 === 1 ? stepX / 2 : 0;
          for (let u = stepX / 2 + shift; u < visualWidth; u += stepX) {
            draw(u, v, offset);
          }
          row++;
        }
      } else {
        const margin = Math.max(18, size * 0.6);
        const u =
          options.position === 'top-right' || options.position === 'bottom-right'
            ? visualWidth - margin
            : options.position === 'center'
              ? visualWidth / 2
              : margin;
        const v =
          options.position === 'top-left' || options.position === 'top-right'
            ? visualHeight - margin
            : options.position === 'center'
              ? visualHeight / 2
              : margin;
        draw(u, v, offset);
      }
    }
    doc.setModificationDate(new Date());
    return await doc.save();
  } catch (cause) {
    throw toPdfError(cause, '添加水印失败，文件内容可能已损坏。');
  }
}

/** 写入标题、作者、主题、关键词，返回新的 PDF */
export async function writeMetadata(bytes: Uint8Array, meta: PdfMeta): Promise<Uint8Array> {
  const doc = await loadPdf(bytes);
  try {
    doc.setTitle(meta.title);
    doc.setAuthor(meta.author);
    doc.setSubject(meta.subject);
    doc.setKeywords(splitKeywords(meta.keywords));
    doc.setModificationDate(new Date());
    return await doc.save();
  } catch (cause) {
    throw toPdfError(cause, '写入元数据失败，文件内容可能已损坏。');
  }
}

/** 把 "1-3, 5, 8-10" 这样的页码范围拆成若干组，每组是一个导出文件；页码从 1 开始 */
export function parsePageRanges(text: string, pageCount: number): RangeResult {
  const trimmed = text.trim();
  if (trimmed === '') {
    return { ok: false, error: '请输入页码范围，例如 1-3, 5, 8-10。' };
  }
  const tokens = trimmed.split(/[,，;；、\n]+/).map((token) => token.trim());
  const groups: number[][] = [];
  for (const token of tokens) {
    if (token === '') continue;
    const range = /^(\d+)?\s*[-–~]\s*(\d+)?$/.exec(token);
    const single = /^(\d+)$/.exec(token);
    let from: number;
    let to: number;
    if (single) {
      from = Number(single[1]);
      to = from;
    } else if (range && (range[1] || range[2])) {
      from = range[1] ? Number(range[1]) : 1;
      to = range[2] ? Number(range[2]) : pageCount;
    } else {
      return { ok: false, error: `看不懂这个页码范围：${token}。请写成 1-3、5 或 8-10 这样的形式。` };
    }
    if (from < 1 || to < 1 || from > pageCount || to > pageCount) {
      return { ok: false, error: `页码 ${token} 超出范围，这个文件只有 ${pageCount} 页。` };
    }
    if (from > to) {
      return { ok: false, error: `起始页不能大于结束页：${token}。` };
    }
    const group: number[] = [];
    for (let page = from; page <= to; page++) group.push(page - 1);
    groups.push(group);
  }
  if (groups.length === 0) return { ok: false, error: '请输入页码范围，例如 1-3, 5, 8-10。' };
  return { ok: true, groups };
}

/** 把页码范围摊平成去重后的页码列表（从 0 开始），用于"只处理部分页面" */
export function flattenRanges(text: string, pageCount: number): PagesResult {
  const parsed = parsePageRanges(text, pageCount);
  if (!parsed.ok) return parsed;
  const seen = new Set<number>();
  const pages: number[] = [];
  for (const group of parsed.groups) {
    for (const page of group) {
      if (!seen.has(page)) {
        seen.add(page);
        pages.push(page);
      }
    }
  }
  return { ok: true, pages };
}

/** 每 size 页分成一组 */
export function chunkPages(pageCount: number, size: number): number[][] {
  const groups: number[][] = [];
  for (let start = 0; start < pageCount; start += size) {
    const group: number[] = [];
    for (let page = start; page < Math.min(start + size, pageCount); page++) group.push(page);
    groups.push(group);
  }
  return groups;
}

/** 每页一组 */
export function singlePages(pageCount: number): number[][] {
  return chunkPages(pageCount, 1);
}

/** 页面尺寸的文字说明，例如 "A4 纵向 · 210 × 297 mm" */
export function formatPageSize(width: number, height: number, rotation: number): string {
  const swapped = normalizeRotation(rotation) % 180 !== 0;
  const w = swapped ? height : width;
  const h = swapped ? width : height;
  const named = NAMED_SIZES.find(
    (size) =>
      (Math.abs(size.width - w) <= SIZE_TOLERANCE &&
        Math.abs(size.height - h) <= SIZE_TOLERANCE) ||
      (Math.abs(size.width - h) <= SIZE_TOLERANCE && Math.abs(size.height - w) <= SIZE_TOLERANCE)
  );
  const toMm = (value: number) => Math.round((value * 25.4) / 72);
  const orientation = w > h ? '横向' : '纵向';
  return `${named ? `${named.name} ` : ''}${orientation} · ${toMm(w)} × ${toMm(h)} mm`;
}

/** 一句话概括所有页面的尺寸：尺寸都相同就给出尺寸，否则说明有几种 */
export function summarizePageSizes(pages: PdfPageInfo[]): string {
  if (pages.length === 0) return '没有页面';
  const first = formatPageSize(pages[0].width, pages[0].height, pages[0].rotation);
  const same = pages.every(
    (page) => formatPageSize(page.width, page.height, page.rotation) === first
  );
  return same ? first : `${pages.length} 页，尺寸各不相同`;
}

/** 把选中的页面向左或向右挪一格，保持它们之间的先后顺序 */
export function movePages(
  pages: PagePlanItem[],
  selected: number[],
  direction: -1 | 1
): { pages: PagePlanItem[]; selected: number[] } {
  const next = pages.slice();
  const chosen = new Set(selected.map((index) => pages[index]));
  // 从移动方向的那一侧开始换位，相邻的选中项才能跟着一起挪
  const order = [...selected].sort((a, b) => (direction < 0 ? a - b : b - a));
  for (const index of order) {
    const target = index + direction;
    if (target < 0 || target >= next.length) continue;
    // 邻居也是选中项，说明它已经在边上、挪不动了
    if (chosen.has(next[target])) continue;
    const moved = next[index];
    next[index] = next[target];
    next[target] = moved;
  }
  // 每个页面对象只出现一次，所以可以靠对象本身找回新的位置
  const nextSelected = next
    .map((item, index) => (chosen.has(item) ? index : -1))
    .filter((index) => index >= 0);
  return { pages: next, selected: nextSelected };
}

/** 给选中的页面叠加一个旋转角度 */
export function rotatePages(pages: PagePlanItem[], selected: number[], angle: number): PagePlanItem[] {
  const chosen = new Set(selected);
  return pages.map((item, index) =>
    chosen.has(index) ? { ...item, rotation: normalizeRotation(item.rotation + angle) } : item
  );
}

/** 删掉选中的页面 */
export function removePages(pages: PagePlanItem[], selected: number[]): PagePlanItem[] {
  const chosen = new Set(selected);
  return pages.filter((_, index) => !chosen.has(index));
}
