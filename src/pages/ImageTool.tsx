import { useEffect, useMemo, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import Layout from '../components/Layout';
import { usePageTitle } from '../hooks/usePageTitle';
import { parseExif, type ExifResult } from '../lib/exif';
import { generateFavicons, ICO_SIZES } from '../lib/ico';
import {
  baseSize,
  cropOf,
  defaultSettings,
  describeCompression,
  downloadBlob,
  drawFullImage,
  drawWatermark,
  encodeCanvas,
  fileBaseName,
  FORMAT_EXTENSIONS,
  formatBytes,
  isImageFile,
  LARGE_SIDE,
  loadImage,
  packZip,
  parseIntStrict,
  planRender,
  renderBase,
  splitGrid,
  type ImageSettings,
  type OutputFormat,
  type WatermarkPosition
} from '../lib/image';
import styles from './ImageTool.module.css';

type Message = { text: string; kind: '' | 'ok' | 'error' };

type Output = { blob: Blob; url: string; width: number; height: number; size: number };

type Tile = { blob: Blob; url: string; name: string; width: number; height: number };

type FaviconPreview = { size: number; path: string; blob: Blob; url: string };

type FaviconState = { pngs: FaviconPreview[]; ico: Blob; icoBytes: number };

const EMPTY: Message = { text: '', kind: '' };

const POSITION_LABELS: Array<{ value: WatermarkPosition; label: string }> = [
  { value: 'tl', label: '左上' },
  { value: 'tc', label: '上中' },
  { value: 'tr', label: '右上' },
  { value: 'ml', label: '左中' },
  { value: 'mc', label: '正中' },
  { value: 'mr', label: '右中' },
  { value: 'bl', label: '左下' },
  { value: 'bc', label: '下中' },
  { value: 'br', label: '右下' },
  { value: 'tile', label: '平铺整张图' }
];

function errorText(cause: unknown, fallback: string): string {
  return cause instanceof Error && cause.message !== '' ? cause.message : fallback;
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

function StatRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="time-row">
      <span className="time-label">{label}</span>
      <code className="time-value">{value}</code>
    </div>
  );
}

export default function ImageTool() {
  usePageTitle('图片工具');

  const [file, setFile] = useState<File | null>(null);
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [sourceUrl, setSourceUrl] = useState('');
  const [exif, setExif] = useState<ExifResult | null>(null);
  const [settings, setSettings] = useState<ImageSettings | null>(null);
  const [output, setOutput] = useState<Output | null>(null);
  const [outputError, setOutputError] = useState('');
  const [working, setWorking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message>(EMPTY);

  const [gridCount, setGridCount] = useState(3);
  const [tiles, setTiles] = useState<Tile[]>([]);
  const [gridBusy, setGridBusy] = useState(false);
  const [gridMessage, setGridMessage] = useState<Message>(EMPTY);

  const [favicons, setFavicons] = useState<FaviconState | null>(null);
  const [icoBusy, setIcoBusy] = useState(false);
  const [icoMessage, setIcoMessage] = useState<Message>(EMPTY);

  const [exifMessage, setExifMessage] = useState<Message>(EMPTY);

  // 连续选图时，只认最后一次的结果
  const loadToken = useRef(0);

  function update(patch: Partial<ImageSettings>) {
    setSettings((current) => (current ? { ...current, ...patch } : current));
  }

  // 预览图用完即释放
  useEffect(() => {
    return () => {
      if (sourceUrl) URL.revokeObjectURL(sourceUrl);
    };
  }, [sourceUrl]);

  useEffect(() => {
    return () => {
      if (output) URL.revokeObjectURL(output.url);
    };
  }, [output]);

  useEffect(() => {
    return () => {
      tiles.forEach((tile) => URL.revokeObjectURL(tile.url));
    };
  }, [tiles]);

  useEffect(() => {
    return () => {
      favicons?.pngs.forEach((item) => URL.revokeObjectURL(item.url));
    };
  }, [favicons]);

  // 参数或图片变化后重新处理，停手 180 毫秒再开始，避免拖滑块时反复重算
  useEffect(() => {
    if (!image || !settings) return;
    const planned = planRender(image.naturalWidth, image.naturalHeight, settings);
    if (!planned.ok) {
      setOutput(null);
      setOutputError(planned.error);
      setWorking(false);
      return;
    }
    setOutputError('');
    setWorking(true);
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const base = renderBase(image, planned.plan);
          const final = planned.plan.watermark ? drawWatermark(base, planned.plan.watermark) : base;
          const blob = await encodeCanvas(final, settings.format, settings.quality);
          if (cancelled) return;
          setOutput({
            blob,
            url: URL.createObjectURL(blob),
            width: final.width,
            height: final.height,
            size: blob.size
          });
        } catch (cause) {
          if (cancelled) return;
          setOutput(null);
          setOutputError(errorText(cause, '处理失败，请换一张图片试试'));
        } finally {
          if (!cancelled) setWorking(false);
        }
      })();
    }, 180);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [image, settings]);

  async function select(next: File | undefined) {
    if (!next) return;
    if (!isImageFile(next)) {
      setMessage({ text: '这不是图片文件，请选择 PNG、JPEG、WebP 等图片。', kind: 'error' });
      return;
    }
    const token = loadToken.current + 1;
    loadToken.current = token;
    setBusy(true);
    setMessage({ text: '正在读取图片…', kind: '' });
    try {
      const loaded = await loadImage(next);
      if (token !== loadToken.current) return;
      if (!loaded.naturalWidth || !loaded.naturalHeight) {
        throw new Error('图片无法读取，请换一张试试');
      }
      const bytes = new Uint8Array(await next.arrayBuffer());
      if (token !== loadToken.current) return;
      setFile(next);
      setImage(loaded);
      setSourceUrl(URL.createObjectURL(next));
      setExif(parseExif(bytes));
      setSettings(defaultSettings(loaded.naturalWidth, loaded.naturalHeight));
      setTiles([]);
      setFavicons(null);
      setGridMessage(EMPTY);
      setIcoMessage(EMPTY);
      setExifMessage(EMPTY);
      setMessage({
        text: `已载入 ${next.name}（${loaded.naturalWidth}×${loaded.naturalHeight}，${formatBytes(next.size)}）。`,
        kind: 'ok'
      });
    } catch (cause) {
      if (token !== loadToken.current) return;
      setMessage({ text: errorText(cause, '图片无法读取，请换一张试试'), kind: 'error' });
    } finally {
      if (token === loadToken.current) setBusy(false);
    }
  }

  function handleChange(event: ChangeEvent<HTMLInputElement>) {
    const next = event.target.files?.[0];
    // 清空后可以重复选同一个文件
    event.target.value = '';
    void select(next);
  }

  function handleDrop(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    void select(event.dataTransfer.files[0]);
  }

  function clear() {
    loadToken.current += 1;
    setFile(null);
    setImage(null);
    setSourceUrl('');
    setExif(null);
    setSettings(null);
    setOutput(null);
    setOutputError('');
    setWorking(false);
    setBusy(false);
    setTiles([]);
    setFavicons(null);
    setGridMessage(EMPTY);
    setIcoMessage(EMPTY);
    setExifMessage(EMPTY);
    setMessage({ text: '已清空，请重新选择图片。', kind: '' });
  }

  /** 按当前参数重新画一遍：base 不含水印，final 是最终输出 */
  function currentCanvases(): { base: HTMLCanvasElement; final: HTMLCanvasElement } | null {
    if (!image || !settings) return null;
    const planned = planRender(image.naturalWidth, image.naturalHeight, settings);
    if (!planned.ok) {
      setOutputError(planned.error);
      setMessage({ text: planned.error, kind: 'error' });
      return null;
    }
    const base = renderBase(image, planned.plan);
    const final = planned.plan.watermark ? drawWatermark(base, planned.plan.watermark) : base;
    return { base, final };
  }

  const base = useMemo(() => {
    if (!image || !settings) return null;
    return baseSize(image.naturalWidth, image.naturalHeight, settings);
  }, [image, settings]);

  const crop = useMemo(() => {
    if (!image || !settings) return null;
    return cropOf(image.naturalWidth, image.naturalHeight, settings);
  }, [image, settings]);

  function changeWidth(text: string) {
    if (!image || !settings) {
      update({ width: text });
      return;
    }
    const patch: Partial<ImageSettings> = { width: text };
    const width = parseIntStrict(text);
    if (settings.lockRatio && width !== null && width > 0) {
      const from = baseSize(image.naturalWidth, image.naturalHeight, settings);
      patch.height = String(Math.max(1, Math.round((width * from.height) / from.width)));
    }
    update(patch);
  }

  function changeHeight(text: string) {
    if (!image || !settings) {
      update({ height: text });
      return;
    }
    const patch: Partial<ImageSettings> = { height: text };
    const height = parseIntStrict(text);
    if (settings.lockRatio && height !== null && height > 0) {
      const from = baseSize(image.naturalWidth, image.naturalHeight, settings);
      patch.width = String(Math.max(1, Math.round((height * from.width) / from.height)));
    }
    update(patch);
  }

  function resetTransform() {
    if (!image) return;
    update({
      rotate: 0,
      flipH: false,
      flipV: false,
      cropOn: false,
      cropX: '0',
      cropY: '0',
      cropWidth: String(image.naturalWidth),
      cropHeight: String(image.naturalHeight)
    });
  }

  function resetCrop() {
    if (!image) return;
    update({
      cropX: '0',
      cropY: '0',
      cropWidth: String(image.naturalWidth),
      cropHeight: String(image.naturalHeight)
    });
  }

  function downloadOutput() {
    if (!output || !file || !settings) return;
    const name = `${fileBaseName(file.name)}-${output.width}x${output.height}.${FORMAT_EXTENSIONS[settings.format]}`;
    downloadBlob(output.blob, name);
    setMessage({ text: `已开始下载 ${name}。`, kind: 'ok' });
  }

  async function makeGrid() {
    if (!file || !settings) return;
    setGridBusy(true);
    setGridMessage({ text: '正在切图…', kind: '' });
    try {
      const built = currentCanvases();
      if (!built) {
        setGridMessage({ text: '当前参数有误，请先修正上面的提示。', kind: 'error' });
        return;
      }
      const canvases = splitGrid(built.final, gridCount);
      const prefix = fileBaseName(file.name);
      const extension = FORMAT_EXTENSIONS[settings.format];
      const items: Tile[] = [];
      for (let index = 0; index < canvases.length; index += 1) {
        const canvas = canvases[index];
        const blob = await encodeCanvas(canvas, settings.format, settings.quality);
        const row = Math.floor(index / gridCount) + 1;
        const column = (index % gridCount) + 1;
        items.push({
          blob,
          url: URL.createObjectURL(blob),
          name: `${prefix}-${row}-${column}.${extension}`,
          width: canvas.width,
          height: canvas.height
        });
      }
      setTiles(items);
      setGridMessage({
        text: `已切成 ${items.length} 张，每张 ${items[0].width}×${items[0].height}。`,
        kind: 'ok'
      });
    } catch (cause) {
      setTiles([]);
      setGridMessage({ text: errorText(cause, '切图失败，请重试'), kind: 'error' });
    } finally {
      setGridBusy(false);
    }
  }

  async function downloadGrid() {
    if (!file || tiles.length === 0) return;
    try {
      const zip = await packZip(tiles.map((tile) => ({ path: tile.name, blob: tile.blob })));
      const name = `${fileBaseName(file.name)}-${gridCount}x${gridCount}.zip`;
      downloadBlob(zip, name);
      setGridMessage({ text: `已开始下载 ${name}。`, kind: 'ok' });
    } catch {
      setGridMessage({ text: '打包失败，请重试', kind: 'error' });
    }
  }

  async function makeFavicons() {
    if (!file) return;
    setIcoBusy(true);
    setIcoMessage({ text: '正在生成…', kind: '' });
    try {
      const built = currentCanvases();
      if (!built) {
        setIcoMessage({ text: '当前参数有误，请先修正上面的提示。', kind: 'error' });
        return;
      }
      const set = await generateFavicons(built.base);
      setFavicons({
        pngs: set.pngs.map((item) => ({ ...item, url: URL.createObjectURL(item.blob) })),
        ico: set.ico,
        icoBytes: set.icoBytes
      });
      setIcoMessage({
        text: `已生成 ${set.pngs.length} 个尺寸的 PNG 和一个 ${formatBytes(set.icoBytes)} 的 favicon.ico。`,
        kind: 'ok'
      });
    } catch (cause) {
      setFavicons(null);
      setIcoMessage({ text: errorText(cause, '生成失败，请重试'), kind: 'error' });
    } finally {
      setIcoBusy(false);
    }
  }

  async function downloadFaviconZip() {
    if (!file || !favicons) return;
    try {
      const zip = await packZip([
        ...favicons.pngs.map((item) => ({ path: item.path, blob: item.blob })),
        { path: 'favicon.ico', blob: favicons.ico }
      ]);
      const name = `${fileBaseName(file.name)}-favicon.zip`;
      downloadBlob(zip, name);
      setIcoMessage({ text: `已开始下载 ${name}。`, kind: 'ok' });
    } catch {
      setIcoMessage({ text: '打包失败，请重试', kind: 'error' });
    }
  }

  function downloadIco() {
    if (!file || !favicons) return;
    downloadBlob(favicons.ico, `${fileBaseName(file.name)}-favicon.ico`);
    setIcoMessage({ text: '已开始下载 favicon.ico。', kind: 'ok' });
  }

  /** 重新编码成 JPEG：浏览器不会带上原文件的 EXIF */
  async function stripExif() {
    if (!image || !file) return;
    setExifMessage({ text: '正在重新编码…', kind: '' });
    try {
      const blob = await encodeCanvas(drawFullImage(image), 'image/jpeg', 0.92);
      const name = `${fileBaseName(file.name)}-no-exif.jpg`;
      downloadBlob(blob, name);
      setExifMessage({
        text: `已开始下载 ${name}（${image.naturalWidth}×${image.naturalHeight}，${formatBytes(blob.size)}），EXIF 已去除。`,
        kind: 'ok'
      });
    } catch (cause) {
      setExifMessage({ text: errorText(cause, '重新编码失败，请重试'), kind: 'error' });
    }
  }

  const large = image !== null && Math.max(image.naturalWidth, image.naturalHeight) > LARGE_SIDE;
  const withQuality = settings !== null && settings.format !== 'image/png';

  return (
    <Layout wide>
      <h1 className="page-title">图片工具</h1>
      <p className="lead">
        压缩、转换格式、裁剪旋转、加水印、切九宫格、生成 ICO，并查看 JPEG 的 EXIF。
        所有处理都在浏览器本地用 Canvas 完成，图片不会上传；刷新页面后一切清空。
      </p>

      <label className="upload" onDragOver={(event) => event.preventDefault()} onDrop={handleDrop}>
        <input type="file" accept="image/*" onChange={handleChange} />
        <span className="upload-title">点击选择图片，或拖到这里</span>
        <span className="upload-hint">
          {file && image
            ? `${file.name}（${image.naturalWidth}×${image.naturalHeight}，${formatBytes(file.size)}）`
            : '支持 PNG、JPEG、WebP 等常见格式'}
        </span>
      </label>

      {file && (
        <div className="toolbar">
          <button type="button" className="btn btn-danger" onClick={clear} disabled={busy}>
            清空并换一张
          </button>
        </div>
      )}

      <Status message={message} />
      {large && image && (
        <p className="status">
          原图较大（{image.naturalWidth}×{image.naturalHeight}），处理时可能需要几秒并占用较多内存。
        </p>
      )}

      {!image || !settings || !file ? (
        <p className="status">请先选择一张图片，上面的功能才会出现。</p>
      ) : (
        <>
          <section className="time-card">
            <h2 className="time-title">压缩与格式转换</h2>
            <div className="work">
              <div>
                <div className="form-grid">
                  <label className="field-block">
                    输出格式
                    <select
                      value={settings.format}
                      onChange={(event) => update({ format: event.target.value as OutputFormat })}
                    >
                      <option value="image/png">PNG（无损，支持透明）</option>
                      <option value="image/jpeg">JPEG（体积小，不支持透明）</option>
                      <option value="image/webp">WebP（体积更小，支持透明）</option>
                    </select>
                  </label>

                  <label className={`field-block ${styles.rangeField}`}>
                    质量 {Math.round(settings.quality * 100)}%
                    <input
                      type="range"
                      min={0.1}
                      max={1}
                      step={0.01}
                      value={settings.quality}
                      disabled={!withQuality}
                      onChange={(event) => update({ quality: Number(event.target.value) })}
                    />
                    <span className="field-hint">
                      {withQuality ? '数值越低体积越小' : 'PNG 无损，不受质量影响'}
                    </span>
                  </label>

                  <label className="field-block">
                    缩放方式
                    <select
                      value={settings.sizeMode}
                      onChange={(event) =>
                        update({ sizeMode: event.target.value as ImageSettings['sizeMode'] })
                      }
                    >
                      <option value="percent">按百分比</option>
                      <option value="size">指定宽高</option>
                    </select>
                  </label>

                  {settings.sizeMode === 'percent' ? (
                    <label className={`field-block ${styles.rangeField}`}>
                      缩放 {settings.percent}%
                      <input
                        type="range"
                        min={1}
                        max={200}
                        step={1}
                        value={settings.percent}
                        onChange={(event) => update({ percent: Number(event.target.value) })}
                      />
                    </label>
                  ) : (
                    <>
                      <label className="field-block">
                        宽度（像素）
                        <input
                          type="number"
                          min={1}
                          inputMode="numeric"
                          value={settings.width}
                          onChange={(event) => changeWidth(event.target.value)}
                        />
                      </label>
                      <label className="field-block">
                        高度（像素）
                        <input
                          type="number"
                          min={1}
                          inputMode="numeric"
                          value={settings.height}
                          onChange={(event) => changeHeight(event.target.value)}
                        />
                      </label>
                    </>
                  )}
                </div>

                <div className={styles.checks}>
                  <label className={styles.check}>
                    <input
                      type="checkbox"
                      checked={settings.lockRatio}
                      onChange={(event) => update({ lockRatio: event.target.checked })}
                    />
                    锁定宽高比
                  </label>
                  <label className={styles.check}>
                    <input
                      type="checkbox"
                      checked={settings.noUpscale}
                      onChange={(event) => update({ noUpscale: event.target.checked })}
                    />
                    不放大（超过当前尺寸就按当前尺寸输出）
                  </label>
                </div>

                {base && (
                  <p className="field-hint">
                    裁剪、旋转后的基准尺寸是 {base.width}×{base.height}
                    {settings.sizeMode === 'size' && settings.lockRatio
                      ? '，改一边会自动换算另一边'
                      : ''}
                    。
                  </p>
                )}

                <StatRow
                  label="原始尺寸"
                  value={`${image.naturalWidth}×${image.naturalHeight}`}
                />
                <StatRow label="原始大小" value={formatBytes(file.size)} />
                <StatRow
                  label="输出尺寸"
                  value={output ? `${output.width}×${output.height}` : '—'}
                />
                <StatRow label="输出大小" value={output ? formatBytes(output.size) : '—'} />
                <StatRow
                  label="压缩比"
                  value={output ? describeCompression(file.size, output.size) : '—'}
                />

                <div className={`toolbar ${styles.actions}`}>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={downloadOutput}
                    disabled={!output}
                  >
                    下载图片
                  </button>
                  {working && <span className="field-hint">正在处理…</span>}
                </div>
              </div>

              <div>
                <span className="pane-label">预览</span>
                {output ? (
                  <div className={styles.preview}>
                    <img src={output.url} alt="处理结果预览" />
                  </div>
                ) : (
                  <p className="status">修正参数后这里会出现预览。</p>
                )}
                <p className="field-hint">
                  压缩比按原始文件大小计算。JPEG 没有透明通道，透明区域会填白；转换格式和缩放都会重新采样。
                </p>
              </div>
            </div>
            {outputError && <p className="status error">{outputError}</p>}
          </section>

          <section className="time-card">
            <h2 className="time-title">裁剪 / 旋转 / 翻转</h2>
            <div className="toolbar">
              <button
                type="button"
                className="btn"
                onClick={() => update({ rotate: (settings.rotate + 3) % 4 })}
              >
                逆时针 90°
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => update({ rotate: (settings.rotate + 1) % 4 })}
              >
                顺时针 90°
              </button>
              <button
                type="button"
                className={`btn${settings.flipH ? ' is-on' : ''}`}
                onClick={() => update({ flipH: !settings.flipH })}
              >
                水平翻转
              </button>
              <button
                type="button"
                className={`btn${settings.flipV ? ' is-on' : ''}`}
                onClick={() => update({ flipV: !settings.flipV })}
              >
                垂直翻转
              </button>
              <button type="button" className="btn btn-small" onClick={resetTransform}>
                重置
              </button>
            </div>
            <p className="field-hint">
              当前：旋转 {((settings.rotate % 4) + 4) % 4 * 90}°
              {settings.flipH ? '，已水平翻转' : ''}
              {settings.flipV ? '，已垂直翻转' : ''}。先裁剪，再旋转，最后翻转。
            </p>

            <div className={styles.checks}>
              <label className={styles.check}>
                <input
                  type="checkbox"
                  checked={settings.cropOn}
                  onChange={(event) => update({ cropOn: event.target.checked })}
                />
                启用裁剪
              </label>
            </div>

            {settings.cropOn && (
              <>
                <div className="form-grid">
                  <label className="field-block">
                    起点 x
                    <input
                      type="number"
                      min={0}
                      inputMode="numeric"
                      value={settings.cropX}
                      onChange={(event) => update({ cropX: event.target.value })}
                    />
                  </label>
                  <label className="field-block">
                    起点 y
                    <input
                      type="number"
                      min={0}
                      inputMode="numeric"
                      value={settings.cropY}
                      onChange={(event) => update({ cropY: event.target.value })}
                    />
                  </label>
                  <label className="field-block">
                    宽
                    <input
                      type="number"
                      min={1}
                      inputMode="numeric"
                      value={settings.cropWidth}
                      onChange={(event) => update({ cropWidth: event.target.value })}
                    />
                  </label>
                  <label className="field-block">
                    高
                    <input
                      type="number"
                      min={1}
                      inputMode="numeric"
                      value={settings.cropHeight}
                      onChange={(event) => update({ cropHeight: event.target.value })}
                    />
                  </label>
                </div>
                <div className="toolbar">
                  <button type="button" className="btn btn-small" onClick={resetCrop}>
                    裁剪框设为整张图
                  </button>
                  {crop && (
                    <span className="field-hint">
                      实际裁剪：x {crop.x}，y {crop.y}，{crop.width}×{crop.height}
                    </span>
                  )}
                </div>
                <span className="pane-label">原图与裁剪框</span>
                <div className={styles.cropStage}>
                  <img src={sourceUrl} alt="原图预览" />
                  {crop && (
                    <span
                      className={styles.cropBox}
                      style={{
                        left: `${(crop.x / image.naturalWidth) * 100}%`,
                        top: `${(crop.y / image.naturalHeight) * 100}%`,
                        width: `${(crop.width / image.naturalWidth) * 100}%`,
                        height: `${(crop.height / image.naturalHeight) * 100}%`
                      }}
                    />
                  )}
                </div>
                <p className="field-hint">
                  坐标和宽高按原图像素填写，超出图片的部分会自动收到图片范围内；改好后上面会自动更新预览。
                </p>
              </>
            )}
          </section>

          <section className="time-card">
            <h2 className="time-title">文字水印</h2>
            <div className={styles.checks}>
              <label className={styles.check}>
                <input
                  type="checkbox"
                  checked={settings.wmOn}
                  onChange={(event) => update({ wmOn: event.target.checked })}
                />
                添加文字水印
              </label>
            </div>
            {settings.wmOn && (
              <div className="form-grid">
                <label className="field-block field-wide">
                  水印内容
                  <input
                    type="text"
                    value={settings.wmText}
                    placeholder="例如：仅供参考"
                    onChange={(event) => update({ wmText: event.target.value })}
                  />
                </label>
                <label className="field-block">
                  字号（像素）
                  <input
                    type="number"
                    min={6}
                    max={512}
                    inputMode="numeric"
                    value={settings.wmSize}
                    onChange={(event) => update({ wmSize: event.target.value })}
                  />
                  <span className="field-hint">按输出图的像素算，缩小图片后水印会显得更大</span>
                </label>
                <label className="field-block">
                  颜色
                  <span className="color-row">
                    <input
                      type="color"
                      value={settings.wmColor}
                      onChange={(event) => update({ wmColor: event.target.value })}
                    />
                    <span>{settings.wmColor}</span>
                  </span>
                </label>
                <label className={`field-block ${styles.rangeField}`}>
                  透明度 {Math.round(settings.wmOpacity * 100)}%
                  <input
                    type="range"
                    min={0.05}
                    max={1}
                    step={0.05}
                    value={settings.wmOpacity}
                    onChange={(event) => update({ wmOpacity: Number(event.target.value) })}
                  />
                </label>
                <label className="field-block">
                  位置
                  <select
                    value={settings.wmPosition}
                    onChange={(event) =>
                      update({ wmPosition: event.target.value as WatermarkPosition })
                    }
                  >
                    {POSITION_LABELS.map((item) => (
                      <option key={item.value} value={item.value}>
                        {item.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className={`field-block ${styles.rangeField} field-wide`}>
                  旋转角度 {settings.wmAngle}°
                  <input
                    type="range"
                    min={-180}
                    max={180}
                    step={5}
                    value={settings.wmAngle}
                    onChange={(event) => update({ wmAngle: Number(event.target.value) })}
                  />
                </label>
              </div>
            )}
          </section>

          <section className="time-card">
            <h2 className="time-title">九宫格切图</h2>
            <p className="command-note">
              把当前处理结果（含水印）按网格切开，格式和质量沿用上面的输出设置。改过参数后需要重新生成。
            </p>
            <div className="toolbar">
              <label className="field">
                切分
                <select
                  value={gridCount}
                  onChange={(event) => setGridCount(Number(event.target.value))}
                >
                  <option value={3}>3×3（九宫格）</option>
                  <option value={2}>2×2（四宫格）</option>
                </select>
              </label>
              <button type="button" className="btn" onClick={() => void makeGrid()} disabled={gridBusy}>
                {gridBusy ? '正在切图…' : '生成'}
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void downloadGrid()}
                disabled={tiles.length === 0}
              >
                打包下载（ZIP）
              </button>
            </div>
            <Status message={gridMessage} />
            {tiles.length > 0 && (
              <ul className={styles.tiles}>
                {tiles.map((tile) => (
                  <li key={tile.name}>
                    <img src={tile.url} alt={tile.name} />
                    <span className={styles.tileName}>
                      {tile.name}（{tile.width}×{tile.height}，{formatBytes(tile.blob.size)}）
                    </span>
                    <button
                      type="button"
                      className="btn btn-small"
                      onClick={() => downloadBlob(tile.blob, tile.name)}
                    >
                      下载
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="time-card">
            <h2 className="time-title">ICO / favicon 生成</h2>
            <p className="command-note">
              输出 {ICO_SIZES.join(' / ')} 像素的 PNG 和一个内嵌全部尺寸的 favicon.ico。
              基于裁剪、旋转、缩放后的图（不含水印），等比缩放后居中，透明区域保留。
            </p>
            <div className="toolbar">
              <button
                type="button"
                className="btn"
                onClick={() => void makeFavicons()}
                disabled={icoBusy}
              >
                {icoBusy ? '正在生成…' : '生成'}
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void downloadFaviconZip()}
                disabled={!favicons}
              >
                打包下载（ZIP）
              </button>
              <button type="button" className="btn" onClick={downloadIco} disabled={!favicons}>
                只下载 .ico
              </button>
            </div>
            <Status message={icoMessage} />
            {favicons && (
              <ul className="icon-grid">
                {favicons.pngs.map((item) => (
                  <li key={item.path}>
                    <img src={item.url} alt="" width={64} height={64} />
                    <span className="icon-size">
                      {item.size}×{item.size}
                    </span>
                    <span className="icon-name">{item.path}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="time-card">
            <h2 className="time-title">EXIF 信息</h2>
            {exif && exif.status === 'ok' && exif.groups.length > 0 ? (
              exif.groups.map((group) => (
                <div key={group.title}>
                  <h3 className="group-title">{group.title}</h3>
                  <ul className="ip-list ip-table">
                    {group.rows.map((row) => (
                      <li className="ip-row" key={row.label}>
                        <span className="ip-host">{row.label}</span>
                        <code className="ip-value">{row.value}</code>
                      </li>
                    ))}
                  </ul>
                </div>
              ))
            ) : (
              <p className="status">{exif ? exif.message : '正在读取…'}</p>
            )}
            <p className="ip-note">
              只读取 JPEG 里 EXIF 的常见字段。浏览器显示图片时已按方向标记自动摆正，所以预览和输出不受方向字段影响。
            </p>
            <div className={`toolbar ${styles.actions}`}>
              <button type="button" className="btn" onClick={() => void stripExif()}>
                去除 EXIF 并下载
              </button>
            </div>
            <p className="ip-note">
              去除 EXIF 的做法是把原图按原始尺寸重新编码成 JPEG（质量 92%），浏览器不会带上原文件的 EXIF。
              重新编码会重采样像素并重新压缩，不是无损处理；需要无损时要用专门的命令行工具。
            </p>
            <Status message={exifMessage} />
          </section>
        </>
      )}
    </Layout>
  );
}
