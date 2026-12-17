import { useMemo, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import Layout from '../components/Layout';
import { usePageTitle } from '../hooks/usePageTitle';
import {
  CHARSET_PRESETS,
  DEFAULT_COLUMNS,
  DEFAULT_RATIO,
  MAX_BRIGHTNESS,
  MAX_COLUMNS,
  MAX_CONTRAST,
  MAX_FONT_SIZE,
  MAX_RATIO,
  MAX_SOURCE_SIDE,
  MAX_TEXT_SIZE,
  MIN_BRIGHTNESS,
  MIN_COLUMNS,
  MIN_CONTRAST,
  MIN_FONT_SIZE,
  MIN_RATIO,
  MIN_TEXT_SIZE,
  TEXT_FONTS,
  colorRuns,
  convert,
  measureCharWidth,
  renderPng,
  sourceFromImage,
  sourceFromText,
  validateOptions,
  type AsciiOptions,
  type AsciiResult,
  type AsciiSource
} from '../lib/ascii';
import { copyText } from '../lib/clipboard';
import { downloadBlob, fileBaseName, formatBytes } from '../lib/image';
import { loadImage } from '../lib/pixel';
import styles from './AsciiArt.module.css';

type Mode = 'image' | 'text';

type Message = { text: string; kind: '' | 'ok' | 'error' };

const EMPTY: Message = { text: '', kind: '' };
const CUSTOM_PRESET = 'custom';
const DEFAULT_TEXT = 'ASCII\n字符画';

function describe(cause: unknown, fallback: string): string {
  return cause instanceof Error && cause.message !== '' ? cause.message : fallback;
}

/** 空输入按非法处理，方便统一给提示 */
function toNumber(text: string): number {
  const trimmed = text.trim();
  return trimmed === '' ? Number.NaN : Number(trimmed);
}

export default function AsciiArt() {
  usePageTitle('ASCII 字符画');

  const [mode, setMode] = useState<Mode>('image');
  const [file, setFile] = useState<File | null>(null);
  const [imageSource, setImageSource] = useState<AsciiSource | null>(null);
  const [text, setText] = useState(DEFAULT_TEXT);
  const [fontId, setFontId] = useState(TEXT_FONTS[0].id);
  const [textSize, setTextSize] = useState('96');

  const [presetId, setPresetId] = useState(CHARSET_PRESETS[0].id);
  const [charset, setCharset] = useState(CHARSET_PRESETS[0].chars);
  const [columnsText, setColumnsText] = useState(String(DEFAULT_COLUMNS));
  const [contrastText, setContrastText] = useState('1');
  const [brightnessText, setBrightnessText] = useState('0');
  const [ratioText, setRatioText] = useState(String(DEFAULT_RATIO));
  const [invert, setInvert] = useState(false);
  const [color, setColor] = useState(false);
  const [fontSize, setFontSize] = useState(12);

  const [message, setMessage] = useState<Message>(EMPTY);
  const [busy, setBusy] = useState(false);

  // 连续选图时，只认最后一次的结果
  const loadToken = useRef(0);

  const font = TEXT_FONTS.find((item) => item.id === fontId) ?? TEXT_FONTS[0];

  const textSource = useMemo(() => {
    if (mode !== 'text') return { source: null, error: '' };
    try {
      return {
        source: sourceFromText(text, font.family, toNumber(textSize)),
        error: ''
      };
    } catch (cause) {
      return { source: null, error: describe(cause, '文字无法绘制，请检查输入') };
    }
  }, [mode, text, font.family, textSize]);

  const source = mode === 'image' ? imageSource : textSource.source;
  const sourceError = mode === 'image' ? '' : textSource.error;

  const options: AsciiOptions = {
    columns: toNumber(columnsText),
    contrast: toNumber(contrastText),
    brightness: toNumber(brightnessText),
    ratio: toNumber(ratioText),
    invert,
    charset
  };
  const optionError = validateOptions(options);

  const converted = useMemo<{ result: AsciiResult | null; error: string }>(() => {
    if (!source || optionError !== '') return { result: null, error: '' };
    try {
      return { result: convert(source, options), error: '' };
    } catch (cause) {
      return { result: null, error: describe(cause, '转换失败，请重试') };
    }
    // options 每次渲染都是新对象，这里按它的各个字段依赖
  }, [
    source,
    optionError,
    columnsText,
    contrastText,
    brightnessText,
    ratioText,
    invert,
    charset
  ]);

  const result = converted.result;

  const runs = useMemo(() => {
    if (!result || !color) return null;
    return colorRuns(result);
  }, [result, color]);

  // 预览的行高按字符格宽高比算，和转换时用的比例一致
  const lineHeight = useMemo(() => {
    const ratio = optionError === '' ? options.ratio : DEFAULT_RATIO;
    return measureCharWidth(fontSize) / ratio;
  }, [fontSize, optionError, ratioText]);

  async function select(next: File | undefined): Promise<void> {
    if (!next) return;
    if (!next.type.startsWith('image/')) {
      setMessage({ text: '这不是图片文件，请选择 PNG、JPEG、WebP 等图片。', kind: 'error' });
      return;
    }
    const token = loadToken.current + 1;
    loadToken.current = token;
    setBusy(true);
    setMessage({ text: '正在读取图片…', kind: '' });
    try {
      const image = await loadImage(next);
      if (token !== loadToken.current) return;
      const built = sourceFromImage(image);
      setFile(next);
      setImageSource(built);
      const shrunk = built.shrunk
        ? `图片边长超过 ${MAX_SOURCE_SIDE}，已先缩小到 ${built.width}×${built.height} 再转换。`
        : '';
      setMessage({
        text: `已载入 ${next.name}（${built.originalWidth}×${built.originalHeight}，${formatBytes(next.size)}）。${shrunk}`,
        kind: 'ok'
      });
    } catch (cause) {
      if (token !== loadToken.current) return;
      setMessage({ text: describe(cause, '图片无法读取，请换一张试试'), kind: 'error' });
    } finally {
      if (token === loadToken.current) setBusy(false);
    }
  }

  function handleFileChange(event: ChangeEvent<HTMLInputElement>): void {
    const next = event.target.files?.[0];
    // 清空选择，重复导入同一张图时也能触发
    event.target.value = '';
    void select(next);
  }

  function handleDrop(event: DragEvent<HTMLLabelElement>): void {
    event.preventDefault();
    void select(event.dataTransfer.files[0]);
  }

  function clearImage(): void {
    loadToken.current += 1;
    setFile(null);
    setImageSource(null);
    setBusy(false);
    setMessage({ text: '已清空，请重新选择图片。', kind: '' });
  }

  function choosePreset(id: string): void {
    const preset = CHARSET_PRESETS.find((item) => item.id === id);
    if (!preset) return;
    setPresetId(preset.id);
    setCharset(preset.chars);
  }

  function baseName(): string {
    if (mode === 'image' && file) return `${fileBaseName(file.name)}-ascii`;
    return 'ascii-text';
  }

  async function copy(): Promise<void> {
    if (!result) {
      setMessage({ text: '还没有可复制的字符画。', kind: 'error' });
      return;
    }
    try {
      await copyText(result.text);
      setMessage({ text: '已复制到剪贴板。', kind: 'ok' });
    } catch {
      setMessage({ text: '复制失败，请手动选中预览里的文字复制。', kind: 'error' });
    }
  }

  function downloadText(): void {
    if (!result) {
      setMessage({ text: '还没有可下载的字符画。', kind: 'error' });
      return;
    }
    const name = `${baseName()}.txt`;
    downloadBlob(new Blob([result.text], { type: 'text/plain;charset=utf-8' }), name);
    setMessage({ text: `已开始下载 ${name}。`, kind: 'ok' });
  }

  async function downloadPng(): Promise<void> {
    if (!result) {
      setMessage({ text: '还没有可下载的字符画。', kind: 'error' });
      return;
    }
    const name = `${baseName()}.png`;
    try {
      const blob = await renderPng(result, {
        fontSize,
        ratio: options.ratio,
        invert,
        color
      });
      downloadBlob(blob, name);
      setMessage({ text: `已开始下载 ${name}。`, kind: 'ok' });
    } catch (cause) {
      setMessage({ text: describe(cause, '导出失败，请重试'), kind: 'error' });
    }
  }

  return (
    <Layout wide>
      <h1 className="page-title">ASCII 字符画</h1>
      <p className="lead">
        把图片或一段文字转换成字符画，可调字符集、明暗和列数，支持彩色预览与导出。
        图片和文字只在浏览器本地处理，不会上传。
      </p>

      <div className="toolbar">
        <button
          type="button"
          className={mode === 'image' ? 'btn is-on' : 'btn'}
          aria-pressed={mode === 'image'}
          onClick={() => setMode('image')}
        >
          图片
        </button>
        <button
          type="button"
          className={mode === 'text' ? 'btn is-on' : 'btn'}
          aria-pressed={mode === 'text'}
          onClick={() => setMode('text')}
        >
          文字
        </button>
        {mode === 'image' && file && (
          <button type="button" className="btn btn-danger" onClick={clearImage} disabled={busy}>
            清空并换一张
          </button>
        )}
      </div>

      {mode === 'image' ? (
        <label className="upload" onDragOver={(event) => event.preventDefault()} onDrop={handleDrop}>
          <input type="file" accept="image/*" onChange={handleFileChange} />
          <span className="upload-title">点击选择图片，或拖到这里</span>
          <span className="upload-hint">
            {file && imageSource
              ? `${file.name}（${imageSource.originalWidth}×${imageSource.originalHeight}，${formatBytes(file.size)}）`
              : '支持 PNG、JPEG、WebP 等常见格式'}
          </span>
        </label>
      ) : (
        <div className="form-grid">
          <label className="field-block field-wide">
            要转换的文字
            <textarea
              value={text}
              spellCheck={false}
              placeholder="在此输入文字，可以换行"
              onChange={(event) => setText(event.target.value)}
            />
            <span className="field-hint">文字会先按下面的字体和字号画成位图，再走同一套转换。</span>
          </label>
          <label className="field-block">
            字体
            <select value={fontId} onChange={(event) => setFontId(event.target.value)}>
              {TEXT_FONTS.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
          <label className="field-block">
            字号（像素）
            <input
              type="number"
              min={MIN_TEXT_SIZE}
              max={MAX_TEXT_SIZE}
              inputMode="numeric"
              value={textSize}
              onChange={(event) => setTextSize(event.target.value)}
            />
            <span className="field-hint">
              {MIN_TEXT_SIZE} 到 {MAX_TEXT_SIZE}，越大笔画越细腻
            </span>
          </label>
        </div>
      )}

      <p
        className={message.kind ? `status ${message.kind}` : 'status'}
        role="status"
        aria-live="polite"
      >
        {message.text}
      </p>
      {sourceError !== '' && (
        <p className="status error" role="status">
          {sourceError}
        </p>
      )}
      {mode === 'text' && textSource.source?.shrunk && (
        <p className="status">
          文字位图超过 {MAX_SOURCE_SIDE}，已先缩小到 {textSource.source.width}×
          {textSource.source.height} 再转换；文字太长时可以调小字号。
        </p>
      )}

      <section className="time-card">
        <h2 className="time-title">字符集</h2>
        <div className="toolbar">
          {CHARSET_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              className={presetId === preset.id ? 'btn is-on' : 'btn'}
              aria-pressed={presetId === preset.id}
              onClick={() => choosePreset(preset.id)}
            >
              {preset.label}
            </button>
          ))}
          <button
            type="button"
            className={presetId === CUSTOM_PRESET ? 'btn is-on' : 'btn'}
            aria-pressed={presetId === CUSTOM_PRESET}
            onClick={() => setPresetId(CUSTOM_PRESET)}
          >
            自定义
          </button>
        </div>
        <label className="field-block">
          字符集（从暗到亮）
          <input
            className={styles.charset}
            type="text"
            value={charset}
            spellCheck={false}
            placeholder="例如 @%#*+=-:. "
            onChange={(event) => {
              setPresetId(CUSTOM_PRESET);
              setCharset(event.target.value);
            }}
          />
          <span className="field-hint">
            最左边对应最暗的地方，最右边对应最亮的地方；透明区域一律输出空格。字符数越多层次越细。
          </span>
        </label>
      </section>

      <section className="time-card">
        <h2 className="time-title">转换参数</h2>
        <div className="form-grid">
          <label className="field-block">
            输出列数
            <input
              type="number"
              min={MIN_COLUMNS}
              max={MAX_COLUMNS}
              step={1}
              inputMode="numeric"
              value={columnsText}
              onChange={(event) => setColumnsText(event.target.value)}
            />
            <span className="field-hint">
              {MIN_COLUMNS} 到 {MAX_COLUMNS}，列数越多细节越多
            </span>
          </label>
          <label className="field-block">
            对比度
            <input
              type="number"
              min={MIN_CONTRAST}
              max={MAX_CONTRAST}
              step={0.1}
              inputMode="decimal"
              value={contrastText}
              onChange={(event) => setContrastText(event.target.value)}
            />
            <span className="field-hint">
              {MIN_CONTRAST} 到 {MAX_CONTRAST}，越大明暗差别越明显
            </span>
          </label>
          <label className="field-block">
            亮度
            <input
              type="number"
              min={MIN_BRIGHTNESS}
              max={MAX_BRIGHTNESS}
              step={5}
              inputMode="numeric"
              value={brightnessText}
              onChange={(event) => setBrightnessText(event.target.value)}
            />
            <span className="field-hint">
              {MIN_BRIGHTNESS} 到 {MAX_BRIGHTNESS}，正数整体变亮
            </span>
          </label>
          <label className="field-block">
            字符格宽高比
            <input
              type="number"
              min={MIN_RATIO}
              max={MAX_RATIO}
              step={0.05}
              inputMode="decimal"
              value={ratioText}
              onChange={(event) => setRatioText(event.target.value)}
            />
            <span className="field-hint">
              {MIN_RATIO} 到 {MAX_RATIO}，等宽字体一般填 0.5 左右
            </span>
          </label>
        </div>
        <div className={styles.checks}>
          <label className={styles.check}>
            <input
              type="checkbox"
              checked={invert}
              onChange={(event) => setInvert(event.target.checked)}
            />
            反转明暗（深色背景用）
          </label>
          <label className={styles.check}>
            <input
              type="checkbox"
              checked={color}
              onChange={(event) => setColor(event.target.checked)}
            />
            彩色（按原图颜色着色）
          </label>
        </div>
        {optionError !== '' && (
          <p className="status error" role="status">
            {optionError}
          </p>
        )}
        {converted.error !== '' && (
          <p className="status error" role="status">
            {converted.error}
          </p>
        )}
      </section>

      <section className="time-card">
        <h2 className="time-title">预览与导出</h2>
        <div className="toolbar">
          <label className={`field-block ${styles.rangeField}`}>
            预览字号 {fontSize}px
            <input
              type="range"
              min={MIN_FONT_SIZE}
              max={MAX_FONT_SIZE}
              step={1}
              value={fontSize}
              onChange={(event) => setFontSize(Number(event.target.value))}
            />
          </label>
          <button type="button" className="btn" onClick={() => void copy()} disabled={!result}>
            复制文本
          </button>
          <button type="button" className="btn" onClick={downloadText} disabled={!result}>
            下载 .txt
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => void downloadPng()}
            disabled={!result}
          >
            下载 PNG
          </button>
        </div>
        <p className="field-hint">
          PNG 按当前预览字号导出，背景色随「反转明暗」自动选深色或浅色。
        </p>

        {result ? (
          <>
            <div className="time-row">
              <span className="time-label">行数</span>
              <code className="time-value">{result.rows}</code>
            </div>
            <div className="time-row">
              <span className="time-label">列数</span>
              <code className="time-value">{result.columns}</code>
            </div>
            <div className="time-row">
              <span className="time-label">字符数</span>
              <code className="time-value">
                {result.charCount}（其中非空格 {result.inkCount}）
              </code>
            </div>
            <div className={invert ? `${styles.stage} ${styles.dark}` : styles.stage}>
              <div
                className={styles.art}
                style={{ fontSize: `${fontSize}px`, lineHeight: `${lineHeight}px` }}
                role="img"
                aria-label="字符画预览"
              >
                {runs
                  ? runs.map((row, y) => (
                      <div key={y}>
                        {row.map((run, index) =>
                          run.color === '' ? (
                            <span key={index}>{run.text}</span>
                          ) : (
                            <span key={index} style={{ color: run.color }}>
                              {run.text}
                            </span>
                          )
                        )}
                      </div>
                    ))
                  : result.text}
              </div>
            </div>
          </>
        ) : (
          <p className="status">
            {mode === 'image' ? '请先选择一张图片。' : '请先输入要转换的文字。'}
          </p>
        )}
      </section>
    </Layout>
  );
}
