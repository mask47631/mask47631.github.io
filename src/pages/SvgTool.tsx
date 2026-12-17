import { useEffect, useMemo, useState, type ChangeEvent, type DragEvent } from 'react';
import Layout from '../components/Layout';
import { usePageTitle } from '../hooks/usePageTitle';
import { copyText } from '../lib/clipboard';
import {
  buildSvg,
  keepAlpha,
  listColors,
  parseSvg,
  readSize,
  renderPng,
  toHex,
  type SvgColor,
  type SvgSize
} from '../lib/svg';
import { formatXml, minifyXml } from '../lib/xml';

type Message = { text: string; kind: '' | 'ok' | 'error' };

/** 输出代码的处理方式 */
type Output = 'raw' | 'format' | 'minify';

type Background = 'checker' | 'light' | 'dark';

type Parsed = {
  /** 解析失败时的提示，成功时为空 */
  error: string;
  colors: SvgColor[];
  size: SvgSize;
};

const DEFAULT_NAME = 'icon.svg';
const PNG_SCALES = [1, 2, 4, 8];
const BACKGROUNDS: Array<{ id: Background; label: string }> = [
  { id: 'checker', label: '透明' },
  { id: 'light', label: '白底' },
  { id: 'dark', label: '深色' }
];
const EMPTY: Parsed = { error: '', colors: [], size: { width: 0, height: 0 } };

const SAMPLE = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" width="120" height="120">
  <style>.ring { fill: none; stroke: #4f46e5; stroke-width: 8; }</style>
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#f97316"/>
      <stop offset="1" stop-color="#facc15"/>
    </linearGradient>
  </defs>
  <circle class="ring" cx="60" cy="60" r="46"/>
  <path d="M36 72 L60 34 L84 72 Z" fill="url(#g)"/>
  <circle cx="60" cy="64" r="8" fill="#22c55e"/>
</svg>
`;

function formatNumber(value: number): string {
  return String(Math.round(value * 100) / 100);
}

function describe(cause: unknown, fallback: string): string {
  return cause instanceof Error ? cause.message : fallback;
}

export default function SvgTool() {
  usePageTitle('SVG 工具');

  const [source, setSource] = useState('');
  const [name, setName] = useState(DEFAULT_NAME);
  // 归一化后的原颜色 → 新颜色
  const [colors, setColors] = useState<Record<string, string>>({});
  const [widthText, setWidthText] = useState('');
  const [heightText, setHeightText] = useState('');
  const [lockRatio, setLockRatio] = useState(true);
  const [uniform, setUniform] = useState('#111111');
  const [output, setOutput] = useState<Output>('raw');
  const [background, setBackground] = useState<Background>('checker');
  const [scale, setScale] = useState(1);
  const [preview, setPreview] = useState('');
  const [message, setMessage] = useState<Message>({ text: '', kind: '' });

  const parsed = useMemo<Parsed>(() => {
    if (!source.trim()) return EMPTY;
    try {
      const doc = parseSvg(source);
      return { error: '', colors: listColors(doc), size: readSize(doc) };
    } catch (cause) {
      return { ...EMPTY, error: describe(cause, 'SVG 无法解析') };
    }
  }, [source]);

  const width = Number(widthText);
  const height = Number(heightText);
  const sizeValid =
    widthText.trim() !== '' &&
    heightText.trim() !== '' &&
    Number.isFinite(width) &&
    Number.isFinite(height) &&
    width > 0 &&
    height > 0;
  const size: SvgSize | null = sizeValid ? { width, height } : null;
  const sizeInvalid = (widthText.trim() !== '' || heightText.trim() !== '') && !sizeValid;

  const result = useMemo(() => {
    if (parsed.error || !source.trim()) return '';
    let svg: string;
    try {
      svg = buildSvg(source, { colors, size: sizeValid ? { width, height } : null });
    } catch {
      return '';
    }
    if (output === 'raw') return svg;
    try {
      return output === 'format' ? formatXml(svg, '  ') : minifyXml(svg);
    } catch {
      return svg;
    }
  }, [source, parsed, colors, width, height, sizeValid, output]);

  // 换了 SVG（上传、粘贴、改代码）后，宽高回到文件本身的尺寸
  useEffect(() => {
    const { width: sourceWidth, height: sourceHeight } = parsed.size;
    setWidthText(sourceWidth > 0 ? String(sourceWidth) : '');
    setHeightText(sourceHeight > 0 ? String(sourceHeight) : '');
  }, [source]);

  // 预览用 <img> 加载，SVG 里的脚本不会执行；地址用完即释放
  useEffect(() => {
    if (!result) {
      setPreview('');
      return;
    }
    const url = URL.createObjectURL(new Blob([result], { type: 'image/svg+xml' }));
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [result]);

  function load(text: string, fileName: string, note: string): void {
    setSource(text);
    setName(fileName);
    setColors({});
    setMessage({ text: note, kind: 'ok' });
  }

  async function importFile(file: File | undefined): Promise<void> {
    if (!file) return;
    try {
      const text = await file.text();
      // 先校验，解析失败时保留当前内容
      parseSvg(text);
      load(text, file.name || DEFAULT_NAME, `已载入 ${file.name}。`);
    } catch (cause) {
      setMessage({ text: describe(cause, '文件无法读取'), kind: 'error' });
    }
  }

  function handleFileChange(event: ChangeEvent<HTMLInputElement>): void {
    const file = event.target.files?.[0];
    // 清空选择，重复导入同一个文件时也能触发
    event.target.value = '';
    void importFile(file);
  }

  function handleDrop(event: DragEvent<HTMLLabelElement>): void {
    event.preventDefault();
    void importFile(event.dataTransfer.files[0]);
  }

  function clear(): void {
    setSource('');
    setName(DEFAULT_NAME);
    setColors({});
    setMessage({ text: '', kind: '' });
  }

  /** 当前宽高比；输入框里不是有效数字时用文件本身的宽高比 */
  function ratio(): number {
    if (sizeValid) return width / height;
    const { width: sourceWidth, height: sourceHeight } = parsed.size;
    return sourceWidth > 0 && sourceHeight > 0 ? sourceWidth / sourceHeight : 0;
  }

  function changeWidth(text: string): void {
    setWidthText(text);
    const value = Number(text);
    const current = ratio();
    if (lockRatio && current > 0 && text.trim() !== '' && Number.isFinite(value) && value > 0) {
      setHeightText(formatNumber(value / current));
    }
  }

  function changeHeight(text: string): void {
    setHeightText(text);
    const value = Number(text);
    const current = ratio();
    if (lockRatio && current > 0 && text.trim() !== '' && Number.isFinite(value) && value > 0) {
      setWidthText(formatNumber(value * current));
    }
  }

  function resetSize(): void {
    const { width: sourceWidth, height: sourceHeight } = parsed.size;
    setWidthText(sourceWidth > 0 ? String(sourceWidth) : '');
    setHeightText(sourceHeight > 0 ? String(sourceHeight) : '');
  }

  function replaceColor(original: string, value: string): void {
    setColors((current) => ({ ...current, [original]: value }));
  }

  function resetColor(original: string): void {
    setColors((current) => {
      const next = { ...current };
      delete next[original];
      return next;
    });
  }

  function recolorAll(value: string): void {
    setColors(Object.fromEntries(parsed.colors.map((color) => [color.value, value])));
    setMessage({
      text:
        value === 'currentColor'
          ? `已把 ${parsed.colors.length} 种颜色改为 currentColor。`
          : `已把 ${parsed.colors.length} 种颜色统一成 ${value}。`,
      kind: 'ok'
    });
  }

  function save(blob: Blob, fileName: string): void {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const baseName = name.replace(/\.svg$/i, '') || 'icon';

  function downloadSvg(): void {
    if (!result) return;
    const fileName = /\.svg$/i.test(name) ? name : `${baseName}.svg`;
    save(new Blob([result], { type: 'image/svg+xml' }), fileName);
    setMessage({ text: `已开始下载 ${fileName}。`, kind: 'ok' });
  }

  async function downloadPng(): Promise<void> {
    if (!result || !size) return;
    try {
      const blob = await renderPng(result, size, scale);
      const fileName = `${baseName}.png`;
      save(blob, fileName);
      const pixels = `${Math.round(size.width * scale)}×${Math.round(size.height * scale)}`;
      setMessage({ text: `已开始下载 ${fileName}（${pixels}）。`, kind: 'ok' });
    } catch (cause) {
      setMessage({ text: describe(cause, '导出失败，请重试'), kind: 'error' });
    }
  }

  async function copy(): Promise<void> {
    if (!result) {
      setMessage({ text: '没有可复制的代码。', kind: 'error' });
      return;
    }
    try {
      await copyText(result);
      setMessage({ text: '已复制到剪贴板。', kind: 'ok' });
    } catch {
      setMessage({ text: '复制失败，请手动选择代码复制。', kind: 'error' });
    }
  }

  const hasColors = parsed.colors.length > 0;
  const usesCurrentColor = Object.values(colors).includes('currentColor');
  const bytes = result ? new Blob([result]).size : 0;

  return (
    <Layout>
      <h1 className="page-title">SVG 工具</h1>
      <p className="lead">
        粘贴或上传 SVG，改颜色、调尺寸、整理代码并导出。文件只在浏览器本地处理，不会上传。
      </p>

      <label className="upload" onDragOver={(event) => event.preventDefault()} onDrop={handleDrop}>
        <input type="file" accept=".svg,image/svg+xml" onChange={handleFileChange} />
        <span className="upload-title">点击选择 SVG 文件，或拖到这里</span>
        <span className="upload-hint">
          {source ? name : '也可以在下面的代码框里直接粘贴'}
        </span>
      </label>

      <div className="toolbar">
        <button type="button" className="btn" onClick={() => load(SAMPLE, 'sample.svg', '已载入示例。')}>
          载入示例
        </button>
        <button type="button" className="btn" onClick={clear} disabled={!source}>
          清空
        </button>
      </div>

      <label className="pane-label" htmlFor="svg-source">
        SVG 代码
      </label>
      <textarea
        id="svg-source"
        className="svg-source"
        value={source}
        placeholder="在此粘贴 <svg …> 代码"
        spellCheck={false}
        onChange={(event) => setSource(event.target.value)}
      />

      <p
        className={message.kind ? `status ${message.kind}` : 'status'}
        role="status"
        aria-live="polite"
      >
        {message.text}
      </p>
      {parsed.error && (
        <p className="status error" role="status">
          {parsed.error}
        </p>
      )}

      <section>
        <h2 className="group-title">预览</h2>
        <div className="toolbar">
          {BACKGROUNDS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={background === item.id ? 'btn is-on' : 'btn'}
              aria-pressed={background === item.id}
              onClick={() => setBackground(item.id)}
            >
              {item.label}
            </button>
          ))}
          <span className="field-hint">
            {size ? `显示尺寸 ${formatNumber(size.width)}×${formatNumber(size.height)}` : '尺寸未知'}
          </span>
        </div>
        <div className={`svg-stage is-${background}`}>
          {preview ? (
            <img src={preview} alt="SVG 预览" />
          ) : (
            <span className="svg-empty">还没有可预览的 SVG</span>
          )}
        </div>
      </section>

      <section>
        <h2 className="group-title">改色（{parsed.colors.length} 种颜色）</h2>
        {hasColors ? (
          <ul className="svg-colors">
            {parsed.colors.map((color) => {
              const replacement = colors[color.value];
              const picked = toHex(replacement ?? color.value) ?? '#000000';
              return (
                <li key={color.value} className="svg-color">
                  <span className="svg-swatch" style={{ background: color.value }} />
                  <span className="svg-color-value">
                    {color.value}
                    <span className="svg-color-count">×{color.count}</span>
                    {replacement !== undefined && replacement !== color.value && (
                      <span className="svg-color-next">→ {replacement}</span>
                    )}
                  </span>
                  <input
                    type="color"
                    value={picked}
                    aria-label={`把 ${color.value} 改成`}
                    onChange={(event) =>
                      replaceColor(color.value, keepAlpha(event.target.value, color.value))
                    }
                  />
                  <button
                    type="button"
                    className="btn btn-small"
                    disabled={replacement === undefined}
                    onClick={() => resetColor(color.value)}
                  >
                    还原
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="field-hint">
            {source.trim() ? '这个 SVG 里没有找到可以直接替换的颜色。' : '载入 SVG 后会列出里面的颜色。'}
          </p>
        )}

        <div className="toolbar">
          <label className="field">
            统一颜色
            <input type="color" value={uniform} onChange={(event) => setUniform(event.target.value)} />
          </label>
          <button type="button" className="btn" disabled={!hasColors} onClick={() => recolorAll(uniform)}>
            全部改成这个颜色
          </button>
          <button
            type="button"
            className="btn"
            disabled={!hasColors}
            onClick={() => recolorAll('currentColor')}
          >
            全部改为 currentColor
          </button>
          <button
            type="button"
            className="btn"
            disabled={Object.keys(colors).length === 0}
            onClick={() => setColors({})}
          >
            还原全部
          </button>
        </div>
        <p className="field-hint">
          颜色取自 fill、stroke、stop-color 等属性，以及 style 和 &lt;style&gt; 里的颜色；
          半透明的颜色改色后保留原来的透明度。
          {usesCurrentColor && ' 已改为 currentColor：单独打开时按黑色显示，嵌入页面后由 CSS 的 color 决定。'}
        </p>
      </section>

      <section>
        <h2 className="group-title">尺寸</h2>
        <div className="toolbar">
          <label className="field" htmlFor="svg-width">
            宽
            <input
              id="svg-width"
              className="svg-number"
              type="number"
              min={1}
              inputMode="decimal"
              value={widthText}
              onChange={(event) => changeWidth(event.target.value)}
            />
          </label>
          <label className="field" htmlFor="svg-height">
            高
            <input
              id="svg-height"
              className="svg-number"
              type="number"
              min={1}
              inputMode="decimal"
              value={heightText}
              onChange={(event) => changeHeight(event.target.value)}
            />
          </label>
          <label className="field">
            <input
              type="checkbox"
              checked={lockRatio}
              onChange={(event) => setLockRatio(event.target.checked)}
            />
            锁定比例
          </label>
          <button type="button" className="btn" onClick={resetSize}>
            还原尺寸
          </button>
        </div>
        {sizeInvalid && (
          <p className="field-error">宽高都要填大于 0 的数字，当前按文件原来的尺寸输出。</p>
        )}
        <p className="field-hint">只改显示尺寸，图形本身等比缩放，矢量图放大不会模糊。</p>
      </section>

      <section>
        <h2 className="group-title">导出</h2>
        <div className="toolbar">
          <label className="field" htmlFor="svg-output">
            代码
            <select
              id="svg-output"
              value={output}
              onChange={(event) => setOutput(event.target.value as Output)}
            >
              <option value="raw">保持原样</option>
              <option value="format">格式化</option>
              <option value="minify">压缩</option>
            </select>
          </label>
          <button type="button" className="btn" onClick={copy} disabled={!result}>
            复制代码
          </button>
          <button type="button" className="btn btn-primary" onClick={downloadSvg} disabled={!result}>
            下载 SVG
          </button>
          <label className="field" htmlFor="svg-scale">
            PNG
            <select
              id="svg-scale"
              value={scale}
              onChange={(event) => setScale(Number(event.target.value))}
            >
              {PNG_SCALES.map((item) => (
                <option key={item} value={item}>
                  {item} 倍
                </option>
              ))}
            </select>
          </label>
          <button type="button" className="btn" onClick={downloadPng} disabled={!result || !size}>
            下载 PNG
          </button>
        </div>
        <textarea
          className="svg-code"
          readOnly
          value={result}
          aria-label="处理后的 SVG 代码"
          placeholder="处理后的代码会显示在这里"
        />
        <p className="field-hint">
          {bytes > 0 ? `当前代码 ${bytes} 字节。` : ''}
          压缩会去掉标签之间的空白和换行，含 &lt;text&gt; 文字的 SVG 压缩后间距可能变化。
        </p>
      </section>
    </Layout>
  );
}
