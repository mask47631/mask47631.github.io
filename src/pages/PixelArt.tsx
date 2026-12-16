import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type KeyboardEvent,
  type PointerEvent
} from 'react';
import Layout from '../components/Layout';
import { usePageTitle } from '../hooks/usePageTitle';
import {
  MAX_SIDE,
  PALETTE,
  blockRange,
  createPixels,
  drawPixels,
  exportPng,
  exportSvg,
  floodFill,
  lineCells,
  loadImage,
  pixelate,
  readImage,
  resizePixels,
  stamp,
  type PixelCanvas,
  type PixelSource
} from '../lib/pixel';

type PaintTool = 'pen' | 'eraser' | 'fill' | 'picker';

type Source = PixelSource & { name: string };

/** 一步可撤销的状态：画布尺寸、内容，以及导入的原图和像素大小 */
type Snapshot = PixelCanvas & { source: Source | null; block: number };

type Stroke = {
  /** 落笔前的画面 */
  before: string[];
  lastX: number;
  lastY: number;
  changed: boolean;
};

type Message = { text: string; kind: '' | 'ok' | 'error' };

const TOOLS: Array<{ id: PaintTool; label: string }> = [
  { id: 'pen', label: '画笔' },
  { id: 'eraser', label: '橡皮' },
  { id: 'fill', label: '填充' },
  { id: 'picker', label: '吸管' }
];

const PNG_NAME = 'pixel-art.png';
const SVG_NAME = 'pixel-art.svg';
const INITIAL_SIZE = 32;
// 单格在屏幕上最大多少像素
const MAX_CELL = 40;
// 画布在屏幕上最大边长
const MAX_STAGE = 640;
const MAX_BRUSH = 8;
const HISTORY_LIMIT = 50;
const EXPORT_SCALES = [1, 4, 8, 16];

export default function PixelArt() {
  usePageTitle('像素画');

  const [size, setSize] = useState({ width: INITIAL_SIZE, height: INITIAL_SIZE });
  const [tool, setTool] = useState<PaintTool>('pen');
  const [color, setColor] = useState(PALETTE[0]);
  const [brush, setBrush] = useState(1);
  const [showGrid, setShowGrid] = useState(true);
  const [scale, setScale] = useState(8);
  const [source, setSource] = useState<Source | null>(null);
  const [block, setBlock] = useState(1);
  const [widthText, setWidthText] = useState(String(INITIAL_SIZE));
  const [heightText, setHeightText] = useState(String(INITIAL_SIZE));
  const [message, setMessage] = useState<Message>({ text: '', kind: '' });
  const [history, setHistory] = useState<Snapshot[]>([]);
  const [future, setFuture] = useState<Snapshot[]>([]);
  const [version, setVersion] = useState(0);
  const [stageWidth, setStageWidth] = useState(MAX_STAGE);

  // 画面内容放在 ref 里，画的时候直接改，改完递增 version 触发重绘
  const pixelsRef = useRef<string[]>(createPixels(INITIAL_SIZE, INITIAL_SIZE));
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const strokeRef = useRef<Stroke | null>(null);
  // 连续拖动「像素大小」只算一步撤销
  const blockChainRef = useRef(false);

  // 单格边长按可用宽度和画布最大边长取整，画布始终完整显示在页面里
  const cell = Math.max(
    1,
    Math.min(
      MAX_CELL,
      Math.floor(Math.min(stageWidth, MAX_STAGE) / size.width),
      Math.floor(MAX_STAGE / size.height)
    )
  );
  const range = source ? blockRange(source.imageWidth, source.imageHeight) : null;

  // 画布尺寸被导入图片、撤销等改动后，同步输入框里的数字
  useEffect(() => {
    setWidthText(String(size.width));
    setHeightText(String(size.height));
  }, [size]);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const observer = new ResizeObserver((entries) => {
      const width = Math.floor(entries[0].contentRect.width);
      if (width > 0) setStageWidth(width);
    });
    observer.observe(stage);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context) return;
    canvas.width = size.width * cell;
    canvas.height = size.height * cell;
    drawPixels(context, pixelsRef.current, size.width, size.height, cell, {
      grid: showGrid,
      checker: true
    });
  }, [version, size, cell, showGrid]);

  function snapshot(): Snapshot {
    const pixels = pixelsRef.current.slice();
    return { width: size.width, height: size.height, pixels, source, block };
  }

  function apply(next: Snapshot): void {
    pixelsRef.current = next.pixels;
    setSize({ width: next.width, height: next.height });
    setSource(next.source);
    setBlock(next.block);
    setVersion((value) => value + 1);
  }

  /** 记一步撤销，再把画面换成 next */
  function commit(next: Snapshot): void {
    const before = snapshot();
    setHistory((items) => [...items.slice(-(HISTORY_LIMIT - 1)), before]);
    setFuture([]);
    blockChainRef.current = false;
    apply(next);
  }

  function undo(): void {
    const previous = history[history.length - 1];
    if (!previous) return;
    const current = snapshot();
    setHistory(history.slice(0, -1));
    setFuture([current, ...future]);
    blockChainRef.current = false;
    apply(previous);
    setMessage({ text: '已撤销。', kind: '' });
  }

  function redo(): void {
    const next = future[0];
    if (!next) return;
    const current = snapshot();
    setFuture(future.slice(1));
    setHistory([...history, current]);
    blockChainRef.current = false;
    apply(next);
    setMessage({ text: '已重做。', kind: '' });
  }

  function positionAt(event: PointerEvent<HTMLCanvasElement>): [number, number] | null {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const x = Math.floor(((event.clientX - rect.left) / rect.width) * size.width);
    const y = Math.floor(((event.clientY - rect.top) / rect.height) * size.height);
    if (x < 0 || y < 0 || x >= size.width || y >= size.height) return null;
    return [x, y];
  }

  function drawStroke(x: number, y: number): void {
    const stroke = strokeRef.current;
    if (!stroke) return;
    const paint = tool === 'eraser' ? '' : color;
    for (const [cx, cy] of lineCells(stroke.lastX, stroke.lastY, x, y)) {
      if (stamp(pixelsRef.current, size.width, size.height, cx, cy, brush, paint)) {
        stroke.changed = true;
      }
    }
    stroke.lastX = x;
    stroke.lastY = y;
    setVersion((value) => value + 1);
  }

  function handlePointerDown(event: PointerEvent<HTMLCanvasElement>): void {
    // 上一笔还没收笔（比如多点触控）时不另起一笔
    if (event.button !== 0 || strokeRef.current) return;
    const position = positionAt(event);
    if (!position) return;
    const [x, y] = position;

    if (tool === 'picker') {
      const picked = pixelsRef.current[y * size.width + x];
      if (picked) {
        setColor(picked);
        setMessage({ text: `已取色 ${picked}。`, kind: 'ok' });
      } else {
        setMessage({ text: '这一格是透明的，没有颜色可取。', kind: '' });
      }
      setTool('pen');
      return;
    }

    if (tool === 'fill') {
      const pixels = floodFill(pixelsRef.current, size.width, x, y, color);
      if (pixels === pixelsRef.current) return;
      commit({ width: size.width, height: size.height, pixels, source, block });
      return;
    }

    event.currentTarget.setPointerCapture(event.pointerId);
    strokeRef.current = { before: pixelsRef.current.slice(), lastX: x, lastY: y, changed: false };
    drawStroke(x, y);
  }

  function handlePointerMove(event: PointerEvent<HTMLCanvasElement>): void {
    const stroke = strokeRef.current;
    if (!stroke) return;
    const position = positionAt(event);
    if (!position) return;
    const [x, y] = position;
    if (x === stroke.lastX && y === stroke.lastY) return;
    drawStroke(x, y);
  }

  function handlePointerUp(): void {
    const stroke = strokeRef.current;
    strokeRef.current = null;
    if (!stroke || !stroke.changed) return;
    const before: Snapshot = {
      width: size.width,
      height: size.height,
      pixels: stroke.before,
      source,
      block
    };
    setHistory((items) => [...items.slice(-(HISTORY_LIMIT - 1)), before]);
    setFuture([]);
    blockChainRef.current = false;
  }

  function parseSide(text: string): number | null {
    const value = Number(text);
    if (!Number.isInteger(value) || value < 1 || value > MAX_SIDE) return null;
    return value;
  }

  function applySize(): void {
    const width = parseSide(widthText);
    const height = parseSide(heightText);
    if (width === null || height === null) {
      setMessage({ text: `画布边长请填 1 到 ${MAX_SIDE} 之间的整数。`, kind: 'error' });
      return;
    }
    if (width === size.width && height === size.height) {
      setMessage({ text: '画布尺寸没有变化。', kind: '' });
      return;
    }
    const pixels = resizePixels(pixelsRef.current, size.width, size.height, width, height);
    commit({ width, height, pixels, source, block });
    setMessage({ text: `画布已改为 ${width}×${height} 格。`, kind: 'ok' });
  }

  function handleSizeKey(event: KeyboardEvent<HTMLInputElement>): void {
    if (event.key === 'Enter') applySize();
  }

  function clearCanvas(): void {
    if (pixelsRef.current.every((pixel) => pixel === '')) {
      setMessage({ text: '画布已经是空的。', kind: '' });
      return;
    }
    const pixels = createPixels(size.width, size.height);
    commit({ width: size.width, height: size.height, pixels, source, block });
    setMessage({ text: '已清空画布。', kind: 'ok' });
  }

  async function importImage(file: File | undefined): Promise<void> {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setMessage({ text: '请选择图片文件', kind: 'error' });
      return;
    }
    try {
      const next = readImage(await loadImage(file));
      const nextBlock = blockRange(next.imageWidth, next.imageHeight).initial;
      const canvas = pixelate(next, nextBlock);
      commit({ ...canvas, source: { ...next, name: file.name }, block: nextBlock });
      setMessage({
        text: `已把 ${file.name} 像素化为 ${canvas.width}×${canvas.height} 格。`,
        kind: 'ok'
      });
    } catch (cause) {
      setMessage({
        text: cause instanceof Error ? cause.message : '图片无法读取，请换一张试试',
        kind: 'error'
      });
    }
  }

  function handleFileChange(event: ChangeEvent<HTMLInputElement>): void {
    const file = event.target.files?.[0];
    // 清空选择，重复导入同一张图时也能触发
    event.target.value = '';
    void importImage(file);
  }

  function handleDrop(event: DragEvent<HTMLLabelElement>): void {
    event.preventDefault();
    void importImage(event.dataTransfer.files[0]);
  }

  function changeBlock(nextBlock: number): void {
    if (!source) return;
    const next: Snapshot = { ...pixelate(source, nextBlock), source, block: nextBlock };
    if (blockChainRef.current) {
      apply(next);
      return;
    }
    commit(next);
    blockChainRef.current = true;
  }

  function endBlockChain(): void {
    blockChainRef.current = false;
  }

  function removeSource(): void {
    if (!source) return;
    const pixels = pixelsRef.current.slice();
    commit({ width: size.width, height: size.height, pixels, source: null, block });
    setMessage({ text: '已移除原图，画布尺寸可以手动修改了。', kind: 'ok' });
  }

  async function download(format: 'png' | 'svg'): Promise<void> {
    if (pixelsRef.current.every((pixel) => pixel === '')) {
      setMessage({ text: '画布还是空的，先画点什么或导入图片。', kind: 'error' });
      return;
    }
    const name = format === 'svg' ? SVG_NAME : PNG_NAME;
    try {
      const blob =
        format === 'svg'
          ? exportSvg(pixelsRef.current, size.width, size.height, scale)
          : await exportPng(pixelsRef.current, size.width, size.height, scale);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = name;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      const text =
        format === 'svg'
          ? `已开始下载 ${name}。`
          : `已开始下载 ${name}（${size.width * scale}×${size.height * scale}）。`;
      setMessage({ text, kind: 'ok' });
    } catch {
      setMessage({ text: '导出失败，请重试', kind: 'error' });
    }
  }

  return (
    <Layout>
      <h1 className="page-title">像素画</h1>
      <p className="lead">
        在网格上逐格作画，或上传图片自动像素化。图片只在浏览器本地处理，不会上传。
      </p>

      <div className="toolbar">
        {TOOLS.map((item) => (
          <button
            key={item.id}
            type="button"
            className={tool === item.id ? 'btn is-on' : 'btn'}
            aria-pressed={tool === item.id}
            onClick={() => setTool(item.id)}
          >
            {item.label}
          </button>
        ))}
        <label className="field pixel-color">
          颜色
          <input type="color" value={color} onChange={(event) => setColor(event.target.value)} />
          <span>{color}</span>
        </label>
        <label className="field">
          笔刷
          <input
            className="pixel-range"
            type="range"
            min={1}
            max={MAX_BRUSH}
            value={brush}
            onChange={(event) => setBrush(Number(event.target.value))}
          />
          <span>{brush} 格</span>
        </label>
      </div>

      <div className="pixel-palette">
        {PALETTE.map((swatch) => (
          <button
            key={swatch}
            type="button"
            className={color === swatch ? 'pixel-swatch is-on' : 'pixel-swatch'}
            style={{ background: swatch }}
            aria-label={`颜色 ${swatch}`}
            aria-pressed={color === swatch}
            title={swatch}
            onClick={() => setColor(swatch)}
          />
        ))}
      </div>

      <div className="toolbar">
        <button type="button" className="btn" onClick={undo} disabled={history.length === 0}>
          撤销
        </button>
        <button type="button" className="btn" onClick={redo} disabled={future.length === 0}>
          重做
        </button>
        <button type="button" className="btn" onClick={clearCanvas}>
          清空
        </button>
        <label className="field">
          <input
            type="checkbox"
            checked={showGrid}
            onChange={(event) => setShowGrid(event.target.checked)}
          />
          网格
        </label>
      </div>

      <div className="toolbar">
        {!source && (
          <>
            <label className="field" htmlFor="pixel-width">
              画布宽
              <input
                id="pixel-width"
                className="pixel-number"
                type="number"
                min={1}
                max={MAX_SIDE}
                inputMode="numeric"
                value={widthText}
                onChange={(event) => setWidthText(event.target.value)}
                onKeyDown={handleSizeKey}
              />
            </label>
            <label className="field" htmlFor="pixel-height">
              高
              <input
                id="pixel-height"
                className="pixel-number"
                type="number"
                min={1}
                max={MAX_SIDE}
                inputMode="numeric"
                value={heightText}
                onChange={(event) => setHeightText(event.target.value)}
                onKeyDown={handleSizeKey}
              />
            </label>
            <button type="button" className="btn" onClick={applySize}>
              应用尺寸
            </button>
          </>
        )}
        <label className="field" htmlFor="pixel-scale">
          导出
          <select
            id="pixel-scale"
            value={scale}
            onChange={(event) => setScale(Number(event.target.value))}
          >
            {EXPORT_SCALES.map((item) => (
              <option key={item} value={item}>
                {item} 倍
              </option>
            ))}
          </select>
        </label>
        <button type="button" className="btn btn-primary" onClick={() => download('png')}>
          下载 PNG
        </button>
        <button type="button" className="btn" onClick={() => download('svg')}>
          下载 SVG
        </button>
      </div>

      <p
        className={message.kind ? `status ${message.kind}` : 'status'}
        role="status"
        aria-live="polite"
      >
        {message.text}
      </p>

      <div className="pixel-stage" ref={stageRef}>
        <canvas
          ref={canvasRef}
          className="pixel-canvas"
          style={{ width: size.width * cell, height: size.height * cell }}
          aria-label={`像素画布，${size.width}×${size.height} 格`}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
        />
      </div>

      <section>
        <h2 className="group-title">图片像素化</h2>
        <label
          className="upload"
          onDragOver={(event) => event.preventDefault()}
          onDrop={handleDrop}
        >
          <input type="file" accept="image/*" onChange={handleFileChange} />
          <span className="upload-title">点击选择图片，或拖到这里</span>
          <span className="upload-hint">
            {source
              ? `${source.name}（${source.imageWidth}×${source.imageHeight}）`
              : '导入后按原图比例取样成像素画，可用「像素大小」调整粗细'}
          </span>
        </label>
        {source && range && (
          <div className="pixel-block">
            <label className="field" htmlFor="pixel-block">
              像素大小
              <input
                id="pixel-block"
                className="pixel-range"
                type="range"
                min={range.min}
                max={range.max}
                value={block}
                onChange={(event) => changeBlock(Number(event.target.value))}
                onPointerUp={endBlockChain}
                onKeyUp={endBlockChain}
                onBlur={endBlockChain}
              />
              <span>{block}</span>
            </label>
            <button type="button" className="btn" onClick={removeSource}>
              移除原图
            </button>
            <span className="field-hint">
              每个像素块取原图 {block}×{block} 像素的平均色，当前画布 {size.width}×{size.height} 格
            </span>
          </div>
        )}
      </section>
    </Layout>
  );
}
