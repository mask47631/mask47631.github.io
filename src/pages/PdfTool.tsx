import { useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import Layout from '../components/Layout';
import { usePageTitle } from '../hooks/usePageTitle';
import { formatSize } from '../lib/hex';
import {
  addWatermark,
  applyPagePlan,
  chunkPages,
  describePdfError,
  flattenRanges,
  formatPageSize,
  mergePdfs,
  movePages,
  parsePageRanges,
  readPdfFile,
  removePages,
  rotatePages,
  singlePages,
  splitPdf,
  summarizePageSizes,
  writeMetadata,
  zipPdfs,
  type PagePlanItem,
  type PdfMeta,
  type PdfSource,
  type WatermarkFont,
  type WatermarkPosition
} from '../lib/pdf';
import styles from './PdfTool.module.css';

/** 已读入内存的 PDF，附带列表里用的编号和原始大小 */
type PdfItem = PdfSource & { id: string; size: number };

type Message = { text: string; kind: '' | 'ok' | 'error' };

type SplitMode = 'range' | 'every' | 'single';

const EMPTY_META: PdfMeta = { title: '', author: '', subject: '', keywords: '' };

/** 页面尺寸列表默认只显示这么多条 */
const PAGE_LIST_LIMIT = 12;

const FONT_OPTIONS: Array<{ value: WatermarkFont; label: string }> = [
  { value: 'Helvetica', label: 'Helvetica（无衬线）' },
  { value: 'HelveticaBold', label: 'Helvetica 粗体' },
  { value: 'TimesRoman', label: 'Times（衬线）' },
  { value: 'Courier', label: 'Courier（等宽）' }
];

const POSITION_OPTIONS: Array<{ value: WatermarkPosition; label: string }> = [
  { value: 'center', label: '每页居中' },
  { value: 'tile', label: '平铺整页' },
  { value: 'top-left', label: '左上角' },
  { value: 'top-right', label: '右上角' },
  { value: 'bottom-left', label: '左下角' },
  { value: 'bottom-right', label: '右下角' }
];

/** 跟着当前文件走的草稿：换文件后自动回到新文件的初始值 */
function useDraft<T>(id: string, initial: T): [T, (value: T) => void] {
  const [draft, setDraft] = useState<{ id: string; value: T } | null>(null);
  const value = draft !== null && draft.id === id ? draft.value : initial;
  return [value, (next: T) => setDraft({ id, value: next })];
}

/** 去掉 .pdf 后缀 */
function baseName(name: string): string {
  return name.replace(/\.pdf$/i, '') || 'document';
}

/** 拆分出的文件名：按这一组的第一页和最后一页命名 */
function splitName(base: string, group: number[]): string {
  const first = group[0] + 1;
  const last = group[group.length - 1] + 1;
  return first === last ? `${base}-p${first}.pdf` : `${base}-p${first}-${last}.pdf`;
}

/** 把输入框里的数字转成数值，空串或非数字返回 null */
function toNumber(text: string): number | null {
  const trimmed = text.trim();
  if (trimmed === '') return null;
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : null;
}

/** 触发浏览器下载，用完立即释放对象地址 */
function download(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name.replace(/[\\/:*?"<>|]/g, '_');
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function savePdf(bytes: Uint8Array, name: string): void {
  // pdf-lib 返回的是普通 Uint8Array，这里转成 Blob 构造函数需要的类型
  download(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/pdf' }), name);
}

export default function PdfTool() {
  usePageTitle('PDF 工具');

  const [items, setItems] = useState<PdfItem[]>([]);
  const [activeId, setActiveId] = useState('');
  const [selected, setSelected] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message>({ text: '', kind: '' });
  const [showAllPages, setShowAllPages] = useState(false);

  const [splitMode, setSplitMode] = useState<SplitMode>('range');
  const [splitRange, setSplitRange] = useState('');
  const [splitEvery, setSplitEvery] = useState('1');

  const [markText, setMarkText] = useState('');
  const [markFont, setMarkFont] = useState<WatermarkFont>('Helvetica');
  const [markSize, setMarkSize] = useState('48');
  const [markOpacity, setMarkOpacity] = useState('30');
  const [markAngle, setMarkAngle] = useState('45');
  const [markPosition, setMarkPosition] = useState<WatermarkPosition>('center');
  const [markRange, setMarkRange] = useState('');

  const nextId = useRef(1);

  const active = items.find((item) => item.id === activeId) ?? null;
  const activeKey = active?.id ?? '';
  const [plan, setPlan] = useDraft<PagePlanItem[]>(
    activeKey,
    active ? active.info.pages.map((page) => ({ source: page.index, rotation: page.rotation })) : []
  );
  const [meta, setMeta] = useDraft<PdfMeta>(activeKey, active?.info.meta ?? EMPTY_META);
  const changed =
    active !== null &&
    (plan.length !== active.info.pageCount ||
      plan.some(
        (item, index) => item.source !== index || item.rotation !== active.info.pages[index].rotation
      ));

  /** 统一处理忙碌状态和出错提示，各操作只需要负责成功时的提示 */
  async function run(task: () => Promise<void>): Promise<void> {
    if (busy) return;
    setBusy(true);
    setMessage({ text: '正在处理…', kind: '' });
    try {
      await task();
    } catch (cause) {
      setMessage({ text: describePdfError(cause), kind: 'error' });
    } finally {
      setBusy(false);
    }
  }

  function uploadFiles(list: FileList | null): void {
    const files = list ? Array.from(list) : [];
    if (files.length === 0) return;
    void run(async () => {
      const added: PdfItem[] = [];
      const failed: string[] = [];
      for (const file of files) {
        try {
          const source = await readPdfFile(file);
          added.push({ ...source, id: `pdf-${nextId.current++}`, size: file.size });
        } catch (cause) {
          failed.push(`${file.name}：${describePdfError(cause)}`);
        }
      }
      if (added.length > 0) {
        setItems((previous) => [...previous, ...added]);
        if (activeId === '') setActiveId(added[0].id);
      }
      const ok = added.length > 0 ? `已载入 ${added.length} 个文件。` : '没有载入任何文件。';
      setMessage({
        text: failed.length > 0 ? `${ok}${failed.join(' ')}` : ok,
        kind: failed.length > 0 && added.length === 0 ? 'error' : 'ok'
      });
    });
  }

  function handleChange(event: ChangeEvent<HTMLInputElement>): void {
    uploadFiles(event.currentTarget.files);
    // 清空选择框，这样同一个文件可以再选一次
    event.currentTarget.value = '';
  }

  function handleDrop(event: DragEvent<HTMLLabelElement>): void {
    event.preventDefault();
    uploadFiles(event.dataTransfer.files);
  }

  function choose(id: string): void {
    setActiveId(id);
    setSelected([]);
    setShowAllPages(false);
  }

  function removeFile(id: string): void {
    const next = items.filter((item) => item.id !== id);
    setItems(next);
    if (activeId === id) {
      setActiveId(next[0]?.id ?? '');
      setSelected([]);
      setShowAllPages(false);
    }
  }

  function reorderFile(index: number, direction: -1 | 1): void {
    const target = index + direction;
    if (target < 0 || target >= items.length) return;
    const next = items.slice();
    const moved = next[index];
    next[index] = next[target];
    next[target] = moved;
    setItems(next);
  }

  function merge(): void {
    void run(async () => {
      const bytes = await mergePdfs(items.map((item) => item.bytes));
      const pages = items.reduce((total, item) => total + item.info.pageCount, 0);
      savePdf(bytes, 'merged.pdf');
      setMessage({
        text: `已按列表顺序合并 ${items.length} 个文件，共 ${pages} 页，已开始下载 merged.pdf。`,
        kind: 'ok'
      });
    });
  }

  function toggle(index: number): void {
    setSelected((previous) =>
      previous.includes(index) ? previous.filter((item) => item !== index) : [...previous, index]
    );
  }

  function selectAll(): void {
    setSelected(plan.map((_, index) => index));
  }

  function invertSelection(): void {
    setSelected(
      plan.map((_, index) => index).filter((index) => !selected.includes(index))
    );
  }

  function move(direction: -1 | 1): void {
    const next = movePages(plan, selected, direction);
    setPlan(next.pages);
    setSelected(next.selected);
  }

  function moveOne(index: number, direction: -1 | 1): void {
    const next = movePages(plan, [index], direction);
    setPlan(next.pages);
    setSelected(next.selected);
  }

  function rotate(angle: number): void {
    setPlan(rotatePages(plan, selected, angle));
  }

  function removeSelected(): void {
    if (selected.length === 0) return;
    if (selected.length === plan.length) {
      setMessage({ text: '不能删掉全部页面，至少保留一页。', kind: 'error' });
      return;
    }
    setPlan(removePages(plan, selected));
    setSelected([]);
  }

  function resetPlan(): void {
    if (!active) return;
    setPlan(
      active.info.pages.map((page) => ({ source: page.index, rotation: page.rotation }))
    );
    setSelected([]);
  }

  function exportPlan(): void {
    if (!active) return;
    const name = `${baseName(active.name)}-edited.pdf`;
    void run(async () => {
      const bytes = await applyPagePlan(active.bytes, plan);
      savePdf(bytes, name);
      setMessage({ text: `已导出 ${plan.length} 页，已开始下载 ${name}。`, kind: 'ok' });
    });
  }

  function split(): void {
    if (!active) return;
    void run(async () => {
      const count = active.info.pageCount;
      let groups: number[][];
      if (splitMode === 'range') {
        const parsed = parsePageRanges(splitRange, count);
        if (!parsed.ok) {
          setMessage({ text: parsed.error, kind: 'error' });
          return;
        }
        groups = parsed.groups;
      } else if (splitMode === 'every') {
        const size = toNumber(splitEvery);
        if (size === null || !Number.isInteger(size) || size < 1) {
          setMessage({ text: '每份的页数请填 1 以上的整数。', kind: 'error' });
          return;
        }
        groups = chunkPages(count, size);
      } else {
        groups = singlePages(count);
      }
      const base = baseName(active.name);
      const parts = await splitPdf(active.bytes, groups);
      const files = parts.map((bytes, index) => ({ name: splitName(base, groups[index]), bytes }));
      if (files.length === 1) {
        savePdf(files[0].bytes, files[0].name);
        setMessage({ text: `已导出 1 个文件，已开始下载 ${files[0].name}。`, kind: 'ok' });
        return;
      }
      const zipName = `${base}-split.zip`;
      download(zipPdfs(files), zipName);
      setMessage({
        text: `已拆成 ${files.length} 个 PDF 并打包，已开始下载 ${zipName}。`,
        kind: 'ok'
      });
    });
  }

  function watermark(): void {
    if (!active) return;
    void run(async () => {
      if (markText.trim() === '') {
        setMessage({ text: '请输入水印文字。', kind: 'error' });
        return;
      }
      const size = toNumber(markSize);
      const opacity = toNumber(markOpacity);
      const angle = toNumber(markAngle);
      if (size === null || size <= 0) {
        setMessage({ text: '字号请填大于 0 的数字。', kind: 'error' });
        return;
      }
      if (opacity === null || opacity <= 0 || opacity > 100) {
        setMessage({ text: '透明度请填大于 0 且不超过 100 的百分比。', kind: 'error' });
        return;
      }
      if (angle === null) {
        setMessage({ text: '角度请填数字。', kind: 'error' });
        return;
      }
      let pages: number[] | null = null;
      if (markRange.trim() !== '') {
        const parsed = flattenRanges(markRange, active.info.pageCount);
        if (!parsed.ok) {
          setMessage({ text: parsed.error, kind: 'error' });
          return;
        }
        pages = parsed.pages;
      }
      const name = `${baseName(active.name)}-watermark.pdf`;
      const bytes = await addWatermark(active.bytes, {
        text: markText,
        font: markFont,
        fontSize: size,
        opacity: opacity / 100,
        angle,
        position: markPosition,
        pages
      });
      savePdf(bytes, name);
      setMessage({
        text: `已给 ${pages === null ? active.info.pageCount : pages.length} 页加上水印，已开始下载 ${name}。`,
        kind: 'ok'
      });
    });
  }

  function saveMeta(): void {
    if (!active) return;
    const name = `${baseName(active.name)}-meta.pdf`;
    void run(async () => {
      const bytes = await writeMetadata(active.bytes, meta);
      savePdf(bytes, name);
      setMessage({ text: `已写入元数据，已开始下载 ${name}。`, kind: 'ok' });
    });
  }

  const visiblePages =
    active === null
      ? []
      : showAllPages
        ? active.info.pages
        : active.info.pages.slice(0, PAGE_LIST_LIMIT);

  return (
    <Layout wide>
      <h1 className="page-title">PDF 工具</h1>
      <p className="lead">
        合并、拆分、删除、重排、旋转页面，加文字水印，读取与写入元数据。文件只在浏览器本地处理，不会上传到任何服务器。
      </p>

      <label className="upload" onDragOver={(event) => event.preventDefault()} onDrop={handleDrop}>
        <input type="file" accept="application/pdf,.pdf" multiple onChange={handleChange} />
        <span className="upload-title">点击选择 PDF，或拖到这里</span>
        <span className="upload-hint">可以一次选多个文件；单个文件不超过 200 MB</span>
      </label>

      <p
        className={message.kind ? `status ${message.kind}` : 'status'}
        role="status"
        aria-live="polite"
      >
        {message.text}
      </p>

      {items.length > 0 && (
        <section className="ip-card">
          <h2 className="ip-title">已载入的文件</h2>
          <ul className="ip-list">
            {items.map((item, index) => (
              <li className="ip-row" key={item.id}>
                <span className="ip-host">{item.name}</span>
                <span className="ip-meta">{formatSize(item.size)}</span>
                <span className="ip-text">
                  {item.info.pageCount} 页 · {summarizePageSizes(item.info.pages)}
                </span>
                <div className={styles.fileActions}>
                  <button
                    type="button"
                    className={item.id === activeId ? 'btn btn-small is-on' : 'btn btn-small'}
                    aria-pressed={item.id === activeId}
                    onClick={() => choose(item.id)}
                  >
                    操作这个文件
                  </button>
                  <button
                    type="button"
                    className="btn btn-small"
                    onClick={() => reorderFile(index, -1)}
                    disabled={index === 0}
                  >
                    上移
                  </button>
                  <button
                    type="button"
                    className="btn btn-small"
                    onClick={() => reorderFile(index, 1)}
                    disabled={index === items.length - 1}
                  >
                    下移
                  </button>
                  <button
                    type="button"
                    className="btn btn-small btn-danger"
                    onClick={() => removeFile(item.id)}
                  >
                    移除
                  </button>
                </div>
              </li>
            ))}
          </ul>
          <div className={`toolbar ${styles.mergeBar}`}>
            <button
              type="button"
              className="btn btn-primary"
              onClick={merge}
              disabled={busy || items.length < 2}
            >
              合并并下载
            </button>
            <span className="field-hint">
              按上面的顺序把 {items.length} 个文件合成一个 PDF；用上移、下移调整顺序。
            </span>
          </div>
        </section>
      )}

      {active && (
        <>
          <section className="ip-card">
            <h2 className="ip-title">文件信息 · {active.name}</h2>
            <ul className="ip-list ip-table">
              <li className="ip-row">
                <span className="ip-host">页数</span>
                <span className="ip-text">{active.info.pageCount} 页</span>
              </li>
              <li className="ip-row">
                <span className="ip-host">标题</span>
                <span className="ip-text">{active.info.meta.title || '（未设置）'}</span>
              </li>
              <li className="ip-row">
                <span className="ip-host">作者</span>
                <span className="ip-text">{active.info.meta.author || '（未设置）'}</span>
              </li>
              <li className="ip-row">
                <span className="ip-host">主题</span>
                <span className="ip-text">{active.info.meta.subject || '（未设置）'}</span>
              </li>
              <li className="ip-row">
                <span className="ip-host">关键词</span>
                <span className="ip-text">{active.info.meta.keywords || '（未设置）'}</span>
              </li>
              <li className="ip-row">
                <span className="ip-host">生成工具</span>
                <span className="ip-text">
                  {[active.info.producer, active.info.creator].filter(Boolean).join(' · ') ||
                    '（未知）'}
                </span>
              </li>
              <li className="ip-row">
                <span className="ip-host">创建时间</span>
                <span className="ip-text">{active.info.created || '（未知）'}</span>
              </li>
              <li className="ip-row">
                <span className="ip-host">修改时间</span>
                <span className="ip-text">{active.info.modified || '（未知）'}</span>
              </li>
            </ul>

            <h3 className="group-title">页面尺寸</h3>
            <ul className="ip-list ip-table">
              {visiblePages.map((page) => (
                <li className="ip-row" key={page.index}>
                  <span className="ip-host">第 {page.index + 1} 页</span>
                  <span className="ip-text">
                    {formatPageSize(page.width, page.height, page.rotation)}
                  </span>
                  <span className="ip-meta">
                    {Math.round(page.width)} × {Math.round(page.height)} pt
                    {page.rotation === 0 ? '' : ` · 旋转 ${page.rotation}°`}
                  </span>
                </li>
              ))}
            </ul>
            {active.info.pages.length > PAGE_LIST_LIMIT && (
              <div className="toolbar">
                <button
                  type="button"
                  className="btn btn-small"
                  onClick={() => setShowAllPages((value) => !value)}
                >
                  {showAllPages
                    ? `只显示前 ${PAGE_LIST_LIMIT} 页`
                    : `显示全部 ${active.info.pages.length} 页`}
                </button>
              </div>
            )}
          </section>

          <section className="ip-card">
            <h2 className="ip-title">删除、重排、旋转页面</h2>
            <p className="ip-note">
              点页面卡片选中，再用下面的按钮旋转、移动或删除；也可以用卡片下面的箭头单独挪一页。调整完点"导出当前页面"下载，导出不会改动上面已载入的文件。
            </p>
            <div className="toolbar">
              <button type="button" className="btn btn-small" onClick={selectAll}>
                全选
              </button>
              <button
                type="button"
                className="btn btn-small"
                onClick={() => setSelected([])}
                disabled={selected.length === 0}
              >
                取消选择
              </button>
              <button type="button" className="btn btn-small" onClick={invertSelection}>
                反选
              </button>
              <button
                type="button"
                className="btn btn-small"
                onClick={() => rotate(90)}
                disabled={selected.length === 0}
              >
                旋转 90°
              </button>
              <button
                type="button"
                className="btn btn-small"
                onClick={() => rotate(180)}
                disabled={selected.length === 0}
              >
                旋转 180°
              </button>
              <button
                type="button"
                className="btn btn-small"
                onClick={() => rotate(270)}
                disabled={selected.length === 0}
              >
                旋转 270°
              </button>
              <button
                type="button"
                className="btn btn-small"
                onClick={() => move(-1)}
                disabled={selected.length === 0}
              >
                左移
              </button>
              <button
                type="button"
                className="btn btn-small"
                onClick={() => move(1)}
                disabled={selected.length === 0}
              >
                右移
              </button>
              <button
                type="button"
                className="btn btn-small btn-danger"
                onClick={removeSelected}
                disabled={selected.length === 0}
              >
                删除所选
              </button>
              <button
                type="button"
                className="btn btn-small"
                onClick={resetPlan}
                disabled={!changed}
              >
                还原
              </button>
            </div>

            <ul className={styles.pageGrid}>
              {plan.map((item, index) => {
                const page = active.info.pages[item.source];
                const chosen = selected.includes(index);
                return (
                  <li key={`${item.source}-${index}`}>
                    <button
                      type="button"
                      className={chosen ? `${styles.pageCard} ${styles.isOn}` : styles.pageCard}
                      aria-pressed={chosen}
                      onClick={() => toggle(index)}
                    >
                      <span className={styles.pageIndex}>第 {index + 1} 页</span>
                      <span className={styles.pageMeta}>原第 {item.source + 1} 页</span>
                      <span className={styles.pageMeta}>
                        {formatPageSize(page.width, page.height, item.rotation)}
                      </span>
                      {item.rotation !== 0 && (
                        <span className={styles.pageRotation}>旋转 {item.rotation}°</span>
                      )}
                    </button>
                    <div className={styles.pageMoves}>
                      <button
                        type="button"
                        className="btn btn-small"
                        onClick={() => moveOne(index, -1)}
                        disabled={index === 0}
                        aria-label={`把第 ${index + 1} 页左移`}
                      >
                        ◀
                      </button>
                      <button
                        type="button"
                        className="btn btn-small"
                        onClick={() => moveOne(index, 1)}
                        disabled={index === plan.length - 1}
                        aria-label={`把第 ${index + 1} 页右移`}
                      >
                        ▶
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>

            <div className="toolbar">
              <button
                type="button"
                className="btn btn-primary"
                onClick={exportPlan}
                disabled={busy || plan.length === 0}
              >
                导出当前页面
              </button>
              <span className="field-hint">
                共 {plan.length} 页，已选 {selected.length} 页{changed ? '，顺序或旋转已调整' : ''}。
              </span>
            </div>
          </section>

          <section className="ip-card">
            <h2 className="ip-title">按页码拆分</h2>
            <div className="form-grid">
              <label className="field-block">
                拆分方式
                <select
                  value={splitMode}
                  onChange={(event) => setSplitMode(event.target.value as SplitMode)}
                >
                  <option value="range">按页码范围，每段一个文件</option>
                  <option value="every">每 N 页一个文件</option>
                  <option value="single">每页一个文件</option>
                </select>
              </label>
              {splitMode === 'range' && (
                <label className="field-block">
                  页码范围
                  <input
                    value={splitRange}
                    onChange={(event) => setSplitRange(event.target.value)}
                    placeholder="例如 1-3, 4-6, 8"
                    spellCheck={false}
                  />
                  <span className="field-hint">
                    每一段导出一个 PDF；这个文件共 {active.info.pageCount} 页。
                  </span>
                </label>
              )}
              {splitMode === 'every' && (
                <label className="field-block">
                  每份页数
                  <input
                    value={splitEvery}
                    onChange={(event) => setSplitEvery(event.target.value)}
                    inputMode="numeric"
                    spellCheck={false}
                  />
                  <span className="field-hint">最后一页不足一份时单独成文件。</span>
                </label>
              )}
            </div>
            <div className="toolbar">
              <button type="button" className="btn btn-primary" onClick={split} disabled={busy}>
                拆分并下载
              </button>
              <span className="field-hint">拆出多个文件时自动打包成 zip。</span>
            </div>
          </section>

          <section className="ip-card">
            <h2 className="ip-title">加文字水印</h2>
            <div className="form-grid">
              <label className="field-block field-wide">
                水印文字
                <input
                  value={markText}
                  onChange={(event) => setMarkText(event.target.value)}
                  placeholder="例如：仅供参考"
                  spellCheck={false}
                />
                <span className="field-hint">
                  PDF 内置字体只支持拉丁字符，中文水印需要嵌入字体文件，本工具没有内置字体。
                </span>
              </label>
              <label className="field-block">
                字体
                <select
                  value={markFont}
                  onChange={(event) => setMarkFont(event.target.value as WatermarkFont)}
                >
                  {FONT_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field-block">
                位置
                <select
                  value={markPosition}
                  onChange={(event) => setMarkPosition(event.target.value as WatermarkPosition)}
                >
                  {POSITION_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field-block">
                字号（pt）
                <input
                  value={markSize}
                  onChange={(event) => setMarkSize(event.target.value)}
                  inputMode="decimal"
                  spellCheck={false}
                />
              </label>
              <label className="field-block">
                透明度（%）
                <input
                  value={markOpacity}
                  onChange={(event) => setMarkOpacity(event.target.value)}
                  inputMode="decimal"
                  spellCheck={false}
                />
              </label>
              <label className="field-block">
                角度（度，逆时针）
                <input
                  value={markAngle}
                  onChange={(event) => setMarkAngle(event.target.value)}
                  inputMode="decimal"
                  spellCheck={false}
                />
              </label>
              <label className="field-block">
                页面范围
                <input
                  value={markRange}
                  onChange={(event) => setMarkRange(event.target.value)}
                  placeholder="留空表示全部页面"
                  spellCheck={false}
                />
                <span className="field-hint">可以写成 1-3, 5 这样的形式。</span>
              </label>
            </div>
            <div className="toolbar">
              <button type="button" className="btn btn-primary" onClick={watermark} disabled={busy}>
                加水印并下载
              </button>
              <span className="field-hint">水印为黑色半透明文字，位置按页面旋转后的视觉效果计算。</span>
            </div>
          </section>

          <section className="ip-card">
            <h2 className="ip-title">元数据</h2>
            <div className="form-grid">
              <label className="field-block">
                标题
                <input
                  value={meta.title}
                  onChange={(event) => setMeta({ ...meta, title: event.target.value })}
                  spellCheck={false}
                />
              </label>
              <label className="field-block">
                作者
                <input
                  value={meta.author}
                  onChange={(event) => setMeta({ ...meta, author: event.target.value })}
                  spellCheck={false}
                />
              </label>
              <label className="field-block">
                主题
                <input
                  value={meta.subject}
                  onChange={(event) => setMeta({ ...meta, subject: event.target.value })}
                  spellCheck={false}
                />
              </label>
              <label className="field-block">
                关键词
                <input
                  value={meta.keywords}
                  onChange={(event) => setMeta({ ...meta, keywords: event.target.value })}
                  spellCheck={false}
                />
                <span className="field-hint">多个关键词用空格或逗号隔开。</span>
              </label>
            </div>
            <div className="toolbar">
              <button type="button" className="btn btn-primary" onClick={saveMeta} disabled={busy}>
                写入元数据并下载
              </button>
              <span className="field-hint">下载的是新文件，原文件不会被改动。</span>
            </div>
          </section>
        </>
      )}

      <p className="ip-note">
        本页面不做"PDF 转图片"：把页面渲染成图片需要完整的 PDF 渲染引擎（字体、色彩空间、渐变与透明度等），浏览器端没有可靠的纯前端方案。带密码或权限限制的加密 PDF 也无法处理，请先用阅读器解除保护。
      </p>
    </Layout>
  );
}
