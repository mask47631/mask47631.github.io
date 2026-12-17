import { useState, type ChangeEvent, type DragEvent } from 'react';
import Layout from '../components/Layout';
import { usePageTitle } from '../hooks/usePageTitle';
import { copyText } from '../lib/clipboard';
import {
  buildHexRows,
  compareExpected,
  computeHash,
  encodeSearchText,
  findAll,
  formatOffset,
  formatSize,
  HASH_KINDS,
  MAX_MATCHES,
  MAX_VIEW_BYTES,
  parseHexPattern,
  parseOffset,
  readFileBytes,
  readHead,
  BYTES_PER_ROW,
  ROWS_PER_PAGE,
  type HashEntry
} from '../lib/hex';
import {
  columnLabel,
  detectOfficeKind,
  docxToHtml,
  MAX_SHEET_COLS,
  MAX_SHEET_ROWS,
  readWorkbook,
  type DocxPreview,
  type OfficeKind,
  type WorkbookPreview
} from '../lib/office';
import styles from './FileTool.module.css';

type Message = { text: string; kind: '' | 'ok' | 'error' };

/** 每页显示的字节数 */
const PAGE_BYTES = ROWS_PER_PAGE * BYTES_PER_ROW;

const EMPTY_MESSAGE: Message = { text: '', kind: '' };

/** 文件选择框：点击选择或拖拽进来 */
function Upload({
  accept,
  title,
  hint,
  onFiles
}: {
  accept: string;
  title: string;
  hint: string;
  onFiles: (files: File[]) => void;
}) {
  function handleChange(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.currentTarget.files ?? []);
    // 清空选择框，这样同一个文件可以再选一次
    event.currentTarget.value = '';
    if (files.length > 0) onFiles(files);
  }

  function handleDrop(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    const files = Array.from(event.dataTransfer.files);
    if (files.length > 0) onFiles(files);
  }

  return (
    <label className="upload" onDragOver={(event) => event.preventDefault()} onDrop={handleDrop}>
      <input type="file" accept={accept} onChange={handleChange} />
      <span className="upload-title">{title}</span>
      <span className="upload-hint">{hint}</span>
    </label>
  );
}

function Status({ message }: { message: Message }) {
  return (
    <p
      className={message.kind ? `status ${message.kind}` : 'status'}
      role="status"
      aria-live="polite"
    >
      {message.text}
    </p>
  );
}

/** 十六进制查看器 */
function HexViewer() {
  const [name, setName] = useState('');
  const [totalSize, setTotalSize] = useState(0);
  const [bytes, setBytes] = useState<Uint8Array | null>(null);
  const [truncated, setTruncated] = useState(false);
  const [page, setPage] = useState(0);
  const [jumpText, setJumpText] = useState('');
  const [searchMode, setSearchMode] = useState<'hex' | 'text'>('hex');
  const [searchText, setSearchText] = useState('');
  const [matches, setMatches] = useState<number[]>([]);
  const [needleLength, setNeedleLength] = useState(0);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message>(EMPTY_MESSAGE);

  const length = bytes?.length ?? 0;
  const pageCount = Math.max(1, Math.ceil(length / PAGE_BYTES));
  const pageStart = page * PAGE_BYTES;
  const pageEnd = Math.min(pageStart + PAGE_BYTES, length);
  const rows = bytes ? buildHexRows(bytes, pageStart, pageEnd) : [];

  // 当前页里落在匹配范围内的字节
  const hitOffsets = new Set<number>();
  for (const start of matches) {
    if (start >= pageEnd || start + needleLength <= pageStart) continue;
    for (let i = Math.max(start, pageStart); i < Math.min(start + needleLength, pageEnd); i++) {
      hitOffsets.add(i);
    }
  }

  async function load(file: File) {
    setBusy(true);
    setName(file.name);
    setTotalSize(file.size);
    setMatches([]);
    setNeedleLength(0);
    setPage(0);
    setMessage({ text: '正在读取…', kind: '' });
    try {
      const head = await readHead(file);
      setBytes(head.bytes);
      setTruncated(head.truncated);
      if (head.bytes.length === 0) {
        setMessage({ text: '这个文件是空的（0 字节）。', kind: 'error' });
      } else if (head.truncated) {
        setMessage({
          text: `文件有 ${formatSize(file.size)}，这里只读取了前 ${formatSize(head.bytes.length)}，后面的内容看不到。`,
          kind: ''
        });
      } else {
        setMessage({ text: `已读取全部 ${formatSize(head.bytes.length)}。`, kind: 'ok' });
      }
    } catch {
      setBytes(null);
      setMessage({ text: '读取文件失败，请换一个文件试试。', kind: 'error' });
    } finally {
      setBusy(false);
    }
  }

  function jumpTo(offset: number) {
    setPage(Math.floor(offset / PAGE_BYTES));
  }

  function jump() {
    const offset = parseOffset(jumpText, length);
    if (offset === null) {
      setMessage({
        text: `请输入 0 到 ${Math.max(0, length - 1)} 之间的偏移，可以写十进制或 0x 开头的十六进制。`,
        kind: 'error'
      });
      return;
    }
    jumpTo(offset);
    setMessage({ text: `已跳到偏移 ${offset}（${formatOffset(offset)}）。`, kind: 'ok' });
  }

  function search() {
    if (!bytes) return;
    const needle =
      searchMode === 'hex' ? parseHexPattern(searchText) : encodeSearchText(searchText);
    if (searchText.trim() === '') {
      setMessage({ text: '请输入要搜索的内容。', kind: 'error' });
      return;
    }
    if (!needle || needle.length === 0) {
      setMessage({
        text: '十六进制要写成偶数位的形式，例如 4D 5A 或 4D5A。',
        kind: 'error'
      });
      return;
    }
    const hits = findAll(bytes, needle, MAX_MATCHES);
    setMatches(hits);
    setNeedleLength(needle.length);
    if (hits.length === 0) {
      setMessage({
        text: truncated ? '在已读取的前半部分里没有找到。' : '没有找到。',
        kind: ''
      });
      return;
    }
    jumpTo(hits[0]);
    const more = hits.length >= MAX_MATCHES ? `，只列出前 ${MAX_MATCHES} 处` : '';
    setMessage({
      text: `找到 ${hits.length} 处${more}${truncated ? '（只搜索了已读取的部分）' : ''}，已跳到第一处。`,
      kind: 'ok'
    });
  }

  return (
    <section className="ip-card">
      <h2 className="ip-title">十六进制查看器</h2>
      <p className="ip-note">
        每行 16 个字节，左边是偏移，中间是十六进制，右边是对应的 ASCII 字符。文件只在浏览器本地读取，超过{' '}
        {formatSize(MAX_VIEW_BYTES)} 的文件只读开头部分。
      </p>
      <Upload
        accept=""
        title="点击选择文件，或拖到这里"
        hint="任何类型的文件都可以"
        onFiles={(files) => void load(files[0])}
      />

      <Status message={message} />

      {bytes && bytes.length > 0 && (
        <>
          <div className="form-grid">
            <label className="field-block">
              跳转到偏移
              <input
                value={jumpText}
                onChange={(event) => setJumpText(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') jump();
                }}
                placeholder="例如 1024 或 0x400"
                spellCheck={false}
              />
            </label>
            <div className={`field-block ${styles.jumpButton}`}>
              <button type="button" className="btn" onClick={jump} disabled={busy}>
                跳转
              </button>
            </div>
            <label className="field-block">
              搜索方式
              <select
                value={searchMode}
                onChange={(event) => setSearchMode(event.target.value as 'hex' | 'text')}
              >
                <option value="hex">十六进制</option>
                <option value="text">文本（按 UTF-8）</option>
              </select>
            </label>
            <label className="field-block">
              搜索内容
              <input
                value={searchText}
                onChange={(event) => setSearchText(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') search();
                }}
                placeholder={searchMode === 'hex' ? '例如 4D 5A 90 00' : '例如 PDF'}
                spellCheck={false}
              />
            </label>
          </div>
          <div className="toolbar">
            <button type="button" className="btn" onClick={search} disabled={busy}>
              搜索
            </button>
            {matches.length > 0 && (
              <button
                type="button"
                className="btn"
                onClick={() => {
                  setMatches([]);
                  setNeedleLength(0);
                }}
              >
                清除高亮
              </button>
            )}
            <span className="field-hint">
              {name}（{formatSize(totalSize)}）
              {truncated ? `，只读取了前 ${formatSize(length)}` : ''}
            </span>
          </div>

          {matches.length > 0 && (
            <ul className={styles.matchList}>
              {matches.map((offset) => (
                <li key={offset}>
                  <button
                    type="button"
                    className="btn btn-small"
                    onClick={() => jumpTo(offset)}
                  >
                    {formatOffset(offset)}
                  </button>
                </li>
              ))}
            </ul>
          )}

          <div className="toolbar">
            <button
              type="button"
              className="btn btn-small"
              onClick={() => setPage(0)}
              disabled={page === 0}
            >
              开头
            </button>
            <button
              type="button"
              className="btn btn-small"
              onClick={() => setPage((value) => Math.max(0, value - 1))}
              disabled={page === 0}
            >
              上一页
            </button>
            <button
              type="button"
              className="btn btn-small"
              onClick={() => setPage((value) => Math.min(pageCount - 1, value + 1))}
              disabled={page >= pageCount - 1}
            >
              下一页
            </button>
            <button
              type="button"
              className="btn btn-small"
              onClick={() => setPage(pageCount - 1)}
              disabled={page >= pageCount - 1}
            >
              末尾
            </button>
            <span className="field-hint">
              第 {page + 1} / {pageCount} 页 · 偏移 {formatOffset(pageStart)} –{' '}
              {formatOffset(Math.max(pageStart, pageEnd - 1))}
            </span>
          </div>

          <div className={styles.hexView} role="region" aria-label="十六进制内容" tabIndex={0}>
            {rows.map((row) => (
              <div className={styles.hexRow} key={row.offset}>
                <span className={styles.hexOffset}>{formatOffset(row.offset)}</span>
                <span className={styles.hexBytes}>
                  {row.hex.map((cell, index) => (
                    <span
                      key={index}
                      className={
                        hitOffsets.has(row.offset + index)
                          ? `${styles.hexCell} ${styles.isHit}`
                          : styles.hexCell
                      }
                    >
                      {cell}
                    </span>
                  ))}
                </span>
                <span className={styles.hexAscii}>
                  {row.ascii.map((cell, index) => (
                    <span
                      key={index}
                      className={
                        hitOffsets.has(row.offset + index)
                          ? `${styles.asciiCell} ${styles.isHit}`
                          : styles.asciiCell
                      }
                    >
                      {cell}
                    </span>
                  ))}
                </span>
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

/** 文件哈希 */
function FileHash() {
  const [name, setName] = useState('');
  const [results, setResults] = useState<HashEntry[]>([]);
  const [progress, setProgress] = useState(0);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message>(EMPTY_MESSAGE);
  const [expected, setExpected] = useState('');
  const [copyState, setCopyState] = useState('');

  async function load(file: File) {
    if (busy) return;
    setBusy(true);
    setName(file.name);
    setResults([]);
    setProgress(0);
    setMessage({ text: '正在读取文件…', kind: '' });
    try {
      const bytes = await readFileBytes(file, (ratio) => setProgress(ratio));
      const entries: HashEntry[] = [];
      for (const kind of HASH_KINDS) {
        entries.push({
          kind: kind.kind,
          label: kind.label,
          value: await computeHash(kind.kind, bytes)
        });
      }
      setResults(entries);
      setMessage({
        text: `已算出 ${file.name}（${formatSize(file.size)}）的 ${entries.length} 种校验值。`,
        kind: 'ok'
      });
    } catch (cause) {
      setResults([]);
      setMessage({
        text: cause instanceof Error ? cause.message : '计算失败，请重试。',
        kind: 'error'
      });
    } finally {
      setBusy(false);
      setProgress(0);
    }
  }

  async function copy(id: string, value: string) {
    let ok = true;
    try {
      await copyText(value);
    } catch {
      ok = false;
    }
    setCopyState(ok ? `${id}-ok` : `${id}-error`);
    window.setTimeout(() => setCopyState(''), 1500);
  }

  const comparison = compareExpected(expected, results);

  return (
    <section className="ip-card">
      <h2 className="ip-title">文件哈希</h2>
      <p className="ip-note">
        SHA-1、SHA-256、SHA-512 用浏览器的 Web Crypto 计算，MD5 是本页面自行实现的，CRC32 为标准多项式。整个文件会分块读入内存，单个文件不超过 1 GB，读大文件时显示进度。
      </p>
      <Upload
        accept=""
        title="点击选择文件，或拖到这里"
        hint="算出 SHA-1、SHA-256、SHA-512、MD5 和 CRC32"
        onFiles={(files) => void load(files[0])}
      />

      {busy && (
        <progress className={styles.progress} max={1} value={progress} aria-label="读取进度" />
      )}
      <Status message={message} />

      {results.length > 0 && (
        <>
          <div className="time-card">
            <h3 className="time-title">{name}</h3>
            {results.map((entry) => (
              <div className="time-row" key={entry.kind}>
                <span className="time-label">{entry.label}</span>
                <code className="time-value">{entry.value}</code>
                <button
                  type="button"
                  className="btn btn-small"
                  onClick={() => void copy(entry.kind, entry.value)}
                >
                  {copyState === `${entry.kind}-ok`
                    ? '已复制'
                    : copyState === `${entry.kind}-error`
                      ? '复制失败'
                      : '复制'}
                </button>
              </div>
            ))}
          </div>

          <label className={`field-block ${styles.expected}`}>
            期望值（可选）
            <input
              value={expected}
              onChange={(event) => setExpected(event.target.value)}
              placeholder="粘贴别人给出的校验值，自动判断是哪一种算法"
              spellCheck={false}
            />
            <span className="field-hint">
              各种算法的长度互不相同，按长度就能判断是哪种算法；空格、冒号和连字符会被忽略。
            </span>
          </label>
          {comparison.state !== 'empty' && (
            <p
              className={
                comparison.state === 'match' ? 'status ok' : 'status error'
              }
              role="status"
            >
              {comparison.text}
            </p>
          )}

          <ul className="ip-list">
            {HASH_KINDS.map((kind) => (
              <li className="ip-row" key={kind.kind}>
                <span className="ip-host">{kind.label}</span>
                <span className="ip-text">{kind.note}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

/** Office 文档预览 */
function OfficePreview() {
  const [name, setName] = useState('');
  const [kind, setKind] = useState<OfficeKind>('unknown');
  const [docx, setDocx] = useState<DocxPreview | null>(null);
  const [book, setBook] = useState<WorkbookPreview | null>(null);
  const [sheetIndex, setSheetIndex] = useState(0);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message>(EMPTY_MESSAGE);

  async function load(file: File) {
    if (busy) return;
    const detected = detectOfficeKind(file.name);
    setName(file.name);
    setKind(detected);
    setDocx(null);
    setBook(null);
    setSheetIndex(0);
    if (detected === 'unknown') {
      setMessage({
        text: '暂不支持这种格式：docx 由 mammoth 解析，xlsx、xls、csv 等表格由 xlsx 解析，旧版 .doc 不支持。',
        kind: 'error'
      });
      return;
    }
    setBusy(true);
    setMessage({ text: '正在解析…', kind: '' });
    try {
      if (detected === 'docx') {
        const preview = await docxToHtml(file);
        setDocx(preview);
        const empty = preview.html.trim() === '';
        setMessage({
          text: empty
            ? '文档里没有可以显示的内容。'
            : `已转成 HTML 并消毒后显示${
                preview.messages.length > 0 ? `，转换时有 ${preview.messages.length} 条提示` : ''
              }。`,
          kind: empty ? '' : 'ok'
        });
      } else {
        const preview = await readWorkbook(file);
        setBook(preview);
        setMessage({
          text: `已读取 ${preview.sheets.length} 个工作表。`,
          kind: 'ok'
        });
      }
    } catch (cause) {
      setMessage({
        text: cause instanceof Error ? cause.message : '解析失败，请重试。',
        kind: 'error'
      });
    } finally {
      setBusy(false);
    }
  }

  const sheet = book?.sheets[sheetIndex] ?? null;
  const columnCount = sheet ? Math.min(sheet.totalCols, MAX_SHEET_COLS) : 0;

  return (
    <section className="ip-card">
      <h2 className="ip-title">Office 预览</h2>
      <p className="ip-note">
        docx 先由 mammoth 转成 HTML，再经 DOMPurify 消毒后显示，只保留标题、列表、表格、加粗等基本结构，版式不会和 Word 完全一致；表格由 xlsx 解析。格式支持以这两个库为准，文件只在浏览器本地处理。
      </p>
      <Upload
        accept=".docx,.xlsx,.xls,.xlsm,.xlsb,.csv,.ods"
        title="点击选择文档，或拖到这里"
        hint="支持 .docx、.xlsx、.xls、.xlsm、.xlsb、.ods、.csv"
        onFiles={(files) => void load(files[0])}
      />

      <Status message={message} />

      {kind === 'docx' && docx && docx.html.trim() !== '' && (
        <>
          <p className="ip-note">{name}</p>
          {/* 这里渲染的是 docxToHtml 里经 DOMPurify 消毒后的 HTML */}
          <div
            className={styles.docx}
            dangerouslySetInnerHTML={{ __html: docx.html }}
          />
          {docx.messages.length > 0 && (
            <ul className="ip-list">
              {docx.messages.slice(0, 20).map((text, index) => (
                <li className="ip-row" key={index}>
                  <span className="ip-detail">{text}</span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      {kind === 'sheet' && book && sheet && (
        <>
          <div className="toolbar">
            {book.sheets.map((item, index) => (
              <button
                type="button"
                key={item.name}
                className={index === sheetIndex ? 'btn btn-small is-on' : 'btn btn-small'}
                aria-pressed={index === sheetIndex}
                onClick={() => setSheetIndex(index)}
              >
                {item.name}
              </button>
            ))}
          </div>
          <p className="ip-note">
            {name} · {sheet.name}：共 {sheet.totalRows} 行、{sheet.totalCols} 列
            {sheet.truncated
              ? `，这里只显示前 ${Math.min(sheet.totalRows, MAX_SHEET_ROWS)} 行、前 ${columnCount} 列`
              : ''}
            {book.encoding ? `，按 ${book.encoding} 解码` : ''}。
          </p>
          {sheet.rows.length === 0 ? (
            <p className="ip-pending">这个工作表是空的。</p>
          ) : (
            <div className={styles.tableWrap} role="region" aria-label="表格内容" tabIndex={0}>
              <table className={styles.sheet}>
                <thead>
                  <tr>
                    <th className={styles.rowHead} />
                    {Array.from({ length: columnCount }, (_, index) => (
                      <th key={index}>{columnLabel(sheet.firstCol + index)}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {sheet.rows.map((row, rowIndex) => (
                    <tr key={rowIndex}>
                      <th className={styles.rowHead} scope="row">
                        {sheet.firstRow + rowIndex}
                      </th>
                      {row.slice(0, columnCount).map((cell, cellIndex) => (
                        <td key={cellIndex} title={cell.length > 30 ? cell : undefined}>
                          {cell}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  );
}

export default function FileTool() {
  usePageTitle('文件工具');

  return (
    <Layout wide>
      <h1 className="page-title">文件工具</h1>
      <p className="lead">
        十六进制查看、文件哈希校验、Office 文档预览。文件只在浏览器本地处理，不会上传到任何服务器。
      </p>

      <HexViewer />
      <FileHash />
      <OfficePreview />
    </Layout>
  );
}
