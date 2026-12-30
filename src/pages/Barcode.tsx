import { useEffect, useMemo, useRef, useState } from 'react';
import JsBarcode from 'jsbarcode';
import Layout from '../components/Layout';
import { usePageTitle } from '../hooks/usePageTitle';
import { copyText } from '../lib/clipboard';
import {
  BARCODE_FORMATS,
  normalizeBarcode,
  type BarcodeFormatId
} from '../lib/barcode';
import styles from './Barcode.module.css';

function downloadBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function Barcode() {
  usePageTitle('条形码生成');

  const [format, setFormat] = useState<BarcodeFormatId>('CODE128');
  const [text, setText] = useState('Mask47631-2026');
  const [width, setWidth] = useState(2);
  const [height, setHeight] = useState(100);
  const [showText, setShowText] = useState(true);
  const [fontSize, setFontSize] = useState(20);
  const [margin, setMargin] = useState(10);
  const [lineColor, setLineColor] = useState('#111111');
  const [background, setBackground] = useState('#ffffff');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const svgRef = useRef<SVGSVGElement>(null);
  const timer = useRef<number | null>(null);

  const current = useMemo(
    () => BARCODE_FORMATS.find((item) => item.id === format) ?? BARCODE_FORMATS[0],
    [format]
  );

  const normalized = useMemo(() => normalizeBarcode(format, text), [format, text]);

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    svg.innerHTML = '';
    if (!normalized.ok) {
      setError(normalized.error);
      return;
    }
    try {
      JsBarcode(svg, normalized.text, {
        format,
        width,
        height,
        displayValue: showText,
        fontSize,
        textMargin: 2,
        margin,
        background,
        lineColor,
        font: 'monospace',
        valid: (valid: boolean) => {
          if (!valid) setError('生成失败：内容不符合所选条码格式。');
        }
      });
      setError('');
    } catch (cause) {
      setError(
        cause instanceof Error ? `生成失败：${cause.message}` : '生成失败，请检查输入内容。'
      );
    }
  }, [format, normalized, width, height, showText, fontSize, margin, lineColor, background]);

  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    },
    []
  );

  function flash(message: string) {
    setNotice(message);
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setNotice(''), 2000);
  }

  function svgSource(): string {
    const svg = svgRef.current;
    if (!svg || !normalized.ok || error !== '') return '';
    const clone = svg.cloneNode(true) as SVGSVGElement;
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    return new XMLSerializer().serializeToString(clone);
  }

  function downloadSvg() {
    const source = svgSource();
    if (source === '' || !normalized.ok) {
      flash('目前没有可下载的条形码。');
      return;
    }
    downloadBlob(new Blob([`<?xml version="1.0" encoding="UTF-8"?>\n${source}`], { type: 'image/svg+xml' }), `${format}-${normalized.text}.svg`);
    flash('已开始下载 SVG。');
  }

  function downloadPng() {
    const source = svgSource();
    if (source === '' || !normalized.ok) {
      flash('目前没有可下载的条形码。');
      return;
    }
    const blob = new Blob([source], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const image = new Image();
    image.onload = () => {
      const svg = svgRef.current;
      const svgWidth = Number(svg?.getAttribute('width')) || image.naturalWidth || 300;
      const svgHeight = Number(svg?.getAttribute('height')) || image.naturalHeight || 100;
      const scale = 2;
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(svgWidth * scale));
      canvas.height = Math.max(1, Math.round(svgHeight * scale));
      const context = canvas.getContext('2d');
      if (!context) {
        URL.revokeObjectURL(url);
        flash('当前浏览器不支持导出 PNG。');
        return;
      }
      context.fillStyle = background;
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      canvas.toBlob((png) => {
        URL.revokeObjectURL(url);
        if (!png) {
          flash('导出 PNG 失败。');
          return;
        }
        downloadBlob(png, `${format}-${normalized.text}.png`);
        flash('已开始下载 PNG。');
      }, 'image/png');
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      flash('导出 PNG 失败。');
    };
    image.src = url;
  }

  async function copySvg() {
    const source = svgSource();
    if (source === '') {
      flash('目前没有可复制的条形码。');
      return;
    }
    try {
      await copyText(source);
      flash('已复制 SVG 代码。');
    } catch {
      flash('复制失败，请稍后重试。');
    }
  }

  function pickFormat(next: BarcodeFormatId) {
    setFormat(next);
    const item = BARCODE_FORMATS.find((formatItem) => formatItem.id === next);
    if (item) setText(item.example);
  }

  return (
    <Layout>
      <h1 className="page-title">条形码生成</h1>
      <p className="lead">
        生成 Code 128、Code 39、EAN-13、EAN-8、UPC-A 与 ITF-14 条形码，可导出 SVG 或 PNG。所有计算在浏览器本地完成，不会上传内容。
      </p>

      <section className="time-card">
        <h2 className="time-title">内容与格式</h2>
        <div className="form-grid">
          <label className="field-block">
            条码格式
            <select value={format} onChange={(event) => pickFormat(event.target.value as BarcodeFormatId)}>
              {BARCODE_FORMATS.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
            <span className="field-hint">{current.hint}</span>
          </label>

          <label className="field-block field-wide">
            内容
            <input
              value={text}
              onChange={(event) => setText(event.target.value)}
              placeholder={current.example}
              spellCheck={false}
              autoCapitalize="off"
              autoCorrect="off"
              inputMode={format === 'CODE128' || format === 'CODE39' ? 'text' : 'numeric'}
            />
            {normalized.ok && normalized.text !== text.trim() && (
              <span className="field-hint">实际编码内容：{normalized.text}</span>
            )}
            {!normalized.ok && text.trim() !== '' && (
              <span className="field-error">{normalized.error}</span>
            )}
          </label>
        </div>

        <h3 className="group-title">外观</h3>
        <div className="form-grid">
          <label className="field-block">
            条宽（{width} px）
            <input
              type="range"
              min={1}
              max={4}
              step={0.5}
              value={width}
              onChange={(event) => setWidth(Number(event.target.value))}
            />
          </label>
          <label className="field-block">
            高度（{height} px）
            <input
              type="range"
              min={40}
              max={220}
              step={10}
              value={height}
              onChange={(event) => setHeight(Number(event.target.value))}
            />
          </label>
          <label className="field-block">
            字号（{fontSize} px）
            <input
              type="range"
              min={10}
              max={36}
              step={2}
              value={fontSize}
              onChange={(event) => setFontSize(Number(event.target.value))}
              disabled={!showText}
            />
          </label>
          <label className="field-block">
            留白（{margin} px）
            <input
              type="range"
              min={0}
              max={40}
              step={2}
              value={margin}
              onChange={(event) => setMargin(Number(event.target.value))}
            />
          </label>
          <label className="field-block">
            条码颜色
            <input
              type="color"
              value={lineColor}
              style={{ height: 40, padding: 4 }}
              onChange={(event) => setLineColor(event.target.value)}
            />
          </label>
          <label className="field-block">
            背景颜色
            <input
              type="color"
              value={background}
              style={{ height: 40, padding: 4 }}
              onChange={(event) => setBackground(event.target.value)}
            />
          </label>
        </div>
        <label className={styles.check}>
          <input
            type="checkbox"
            checked={showText}
            onChange={(event) => setShowText(event.target.checked)}
          />
          在条码下方显示文字
        </label>
      </section>

      <section className="time-card">
        <h2 className="time-title">预览</h2>
        {!normalized.ok ? (
          <p className="status error" role="status">
            {text.trim() === '' ? '请输入要生成条码的内容。' : normalized.error}
          </p>
        ) : error !== '' ? (
          <p className="status error" role="status">
            {error}
          </p>
        ) : (
          <div className={styles.preview} style={{ background }}>
            <svg ref={svgRef} role="img" aria-label={`${current.label} 条形码：${text}`} />
          </div>
        )}

        <div className="toolbar">
          <button type="button" className="btn" onClick={downloadSvg} disabled={!normalized.ok || error !== ''}>
            下载 SVG
          </button>
          <button type="button" className="btn" onClick={downloadPng} disabled={!normalized.ok || error !== ''}>
            下载 PNG
          </button>
          <button type="button" className="btn" onClick={() => void copySvg()} disabled={!normalized.ok || error !== ''}>
            复制 SVG 代码
          </button>
        </div>
        {notice !== '' && (
          <p className="status ok" role="status">
            {notice}
          </p>
        )}
        <p className="ip-note">
          条码图形由 jsbarcode 在浏览器本地生成。EAN-13、EAN-8、UPC-A、ITF-14 填数据位会自动补校验位；填完整位数时会校验现有校验位。打印时保持足够留白，条宽建议不小于 2 px。
        </p>
      </section>
    </Layout>
  );
}
