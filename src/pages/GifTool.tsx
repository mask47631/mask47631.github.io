import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import Layout from '../components/Layout';
import { usePageTitle } from '../hooks/usePageTitle';
import {
  baseName,
  downloadBlob,
  encodeGif,
  formatBytes,
  frameFromSource,
  grabVideoFrames,
  LARGE_VIDEO_BYTES,
  loadImageFile,
  MAX_FRAMES,
  MAX_IMAGE_BYTES,
  MAX_IMAGE_FRAMES,
  MAX_SIDE,
  MAX_DELAY_MS,
  MAX_TOTAL_PIXELS,
  MAX_VIDEO_SECONDS,
  MIN_DELAY_MS,
  MIN_SIDE,
  openVideo,
  planOutputSize,
  planVideoGrab,
  toNumber,
  totalPixels,
  type OpenedVideo,
  type RgbaFrame,
  type SizeMode
} from '../lib/gif';
import styles from './GifTool.module.css';

type Message = { text: string; kind: '' | 'ok' | 'error' };

/** 已读入内存的一张图片，附带列表里用的编号和延时 */
type ImageItem = {
  id: string;
  name: string;
  size: number;
  image: HTMLImageElement;
  /** 缩略图用的对象地址，删除或清空时要释放 */
  url: string;
  width: number;
  height: number;
  delayMs: number;
};

/** 生成好的 GIF */
type Output = {
  url: string;
  blob: Blob;
  size: number;
  width: number;
  height: number;
  frames: number;
  durationMs: number;
};

type VideoMeta = {
  name: string;
  size: number;
  duration: number;
  width: number;
  height: number;
};

const EMPTY: Message = { text: '', kind: '' };

const SIZE_MODES: Array<{ value: SizeMode; label: string }> = [
  { value: 'fit', label: '保持原比例（留空处透明）' },
  { value: 'square', label: '统一裁成正方形' }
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

/** 秒数显示成两位小数 */
function seconds(value: number): string {
  return `${value.toFixed(2)} 秒`;
}

/** 给列表里的图片编号 */
let itemCounter = 0;

export default function GifTool() {
  usePageTitle('GIF 合成');

  // ---- 图片序列 ----
  const [items, setItems] = useState<ImageItem[]>([]);
  const [uniformDelay, setUniformDelay] = useState('100');
  const [loading, setLoading] = useState(false);
  const [imageMessage, setImageMessage] = useState<Message>(EMPTY);
  const [imageOutput, setImageOutput] = useState<Output | null>(null);
  const [imageWorking, setImageWorking] = useState(false);

  // ---- 视频转 GIF ----
  const [videoMeta, setVideoMeta] = useState<VideoMeta | null>(null);
  const [videoStart, setVideoStart] = useState('0');
  const [videoEnd, setVideoEnd] = useState('');
  const [videoFps, setVideoFps] = useState('10');
  const [videoProgress, setVideoProgress] = useState('');
  const [videoMessage, setVideoMessage] = useState<Message>(EMPTY);
  const [videoOutput, setVideoOutput] = useState<Output | null>(null);
  const [videoWorking, setVideoWorking] = useState(false);

  // ---- 共用参数 ----
  const [side, setSide] = useState('320');
  const [mode, setMode] = useState<SizeMode>('fit');
  const [noUpscale, setNoUpscale] = useState(true);
  const [loop, setLoop] = useState('0');

  // 连续选文件时只认最后一次的结果
  const loadToken = useRef(0);
  const openedVideo = useRef<OpenedVideo | null>(null);
  // 缩略图的对象地址，删除、清空和卸载时统一释放
  const ownedUrls = useRef(new Set<string>());

  // 预览地址用完即释放
  useEffect(() => {
    return () => {
      if (imageOutput) URL.revokeObjectURL(imageOutput.url);
    };
  }, [imageOutput]);

  useEffect(() => {
    return () => {
      if (videoOutput) URL.revokeObjectURL(videoOutput.url);
    };
  }, [videoOutput]);

  useEffect(() => {
    const urls = ownedUrls.current;
    return () => {
      urls.forEach((url) => URL.revokeObjectURL(url));
      urls.clear();
      // 载入的视频也要在卸载时释放
      openedVideo.current?.close();
      openedVideo.current = null;
    };
  }, []);

  function closeVideo() {
    openedVideo.current?.close();
    openedVideo.current = null;
  }

  function setOutput(
    setter: (value: Output | null) => void,
    bytes: Uint8Array,
    frames: number,
    durationMs: number,
    width: number,
    height: number
  ) {
    const blob = new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'image/gif' });
    // 旧预览地址由上面的 effect 在替换后释放
    setter({
      url: URL.createObjectURL(blob),
      blob,
      size: blob.size,
      width,
      height,
      frames,
      durationMs
    });
  }

  /** 校验共用参数：边长与循环次数 */
  function checkCommon(): { side: number; loop: number } | null {
    const sideValue = toNumber(side);
    if (sideValue === null || sideValue < MIN_SIDE || sideValue > MAX_SIDE) {
      return null;
    }
    const loopValue = toNumber(loop);
    if (loopValue === null || loopValue < 0 || loopValue > 65535 || !Number.isInteger(loopValue)) {
      return null;
    }
    return { side: Math.round(sideValue), loop: loopValue };
  }

  // ---------------- 图片序列 ----------------

  async function addImages(files: FileList | null) {
    if (!files || files.length === 0) return;
    const picked = Array.from(files);
    const token = loadToken.current + 1;
    loadToken.current = token;
    setLoading(true);
    setImageMessage({ text: `正在读取 ${picked.length} 张图片…`, kind: '' });
    const loaded: ImageItem[] = [];
    const skipped: string[] = [];
    let room = MAX_IMAGE_FRAMES - items.length;
    for (const file of picked) {
      if (room <= 0) {
        skipped.push(`最多 ${MAX_IMAGE_FRAMES} 帧，其余图片没有读入`);
        break;
      }
      if (file.size > MAX_IMAGE_BYTES) {
        skipped.push(`${file.name} 超过 ${formatBytes(MAX_IMAGE_BYTES)}，没有读入`);
        continue;
      }
      if (!file.type.startsWith('image/')) {
        skipped.push(`${file.name} 不是图片`);
        continue;
      }
      try {
        const { image, url } = await loadImageFile(file);
        if (token !== loadToken.current) {
          // 期间又选了一批或已清空：这一批全部作废
          URL.revokeObjectURL(url);
          loaded.forEach((item) => {
            URL.revokeObjectURL(item.url);
            ownedUrls.current.delete(item.url);
          });
          return;
        }
        ownedUrls.current.add(url);
        itemCounter += 1;
        const delay = toNumber(uniformDelay);
        loaded.push({
          id: `img-${itemCounter}`,
          name: file.name,
          size: file.size,
          image,
          url,
          width: image.naturalWidth,
          height: image.naturalHeight,
          delayMs: delay !== null && delay >= MIN_DELAY_MS ? Math.round(delay) : 100
        });
        room -= 1;
      } catch (cause) {
        skipped.push(`${file.name}：${errorText(cause, '无法读取')}`);
      }
    }
    if (token !== loadToken.current) return;
    setLoading(false);
    if (loaded.length === 0) {
      setImageMessage({
        text: skipped.length > 0 ? skipped.join('；') : '没有读到可用的图片',
        kind: 'error'
      });
      return;
    }
    setItems((current) => [...current, ...loaded]);
    setImageMessage({
      text:
        `已加入 ${loaded.length} 张图片，共 ${items.length + loaded.length} 帧` +
        (skipped.length > 0 ? `。${skipped.join('；')}` : '。'),
      kind: skipped.length > 0 ? '' : 'ok'
    });
  }

  function handleImageChange(event: ChangeEvent<HTMLInputElement>) {
    const files = event.target.files;
    void addImages(files);
    // 清空后可以重复选同一批文件
    event.target.value = '';
  }

  function sortByName() {
    setItems((current) =>
      [...current].sort((a, b) =>
        a.name.localeCompare(b.name, 'zh-Hans-CN', { numeric: true, sensitivity: 'base' })
      )
    );
    setImageMessage({ text: '已按文件名排序。', kind: '' });
  }

  function move(id: string, delta: number) {
    setItems((current) => {
      const index = current.findIndex((item) => item.id === id);
      const target = index + delta;
      if (index < 0 || target < 0 || target >= current.length) return current;
      const next = [...current];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      return next;
    });
  }

  function removeItem(id: string) {
    const target = items.find((item) => item.id === id);
    if (target) {
      URL.revokeObjectURL(target.url);
      ownedUrls.current.delete(target.url);
    }
    setItems((current) => current.filter((item) => item.id !== id));
  }

  function clearImages() {
    loadToken.current += 1;
    ownedUrls.current.forEach((url) => URL.revokeObjectURL(url));
    ownedUrls.current.clear();
    setItems([]);
    setLoading(false);
    setImageOutput(null);
    setImageMessage({ text: '已清空，请重新选择图片。', kind: '' });
  }

  function applyUniformDelay() {
    const value = toNumber(uniformDelay);
    if (value === null || value < MIN_DELAY_MS || value > MAX_DELAY_MS) {
      setImageMessage({
        text: `统一延时要在 ${MIN_DELAY_MS} 到 ${MAX_DELAY_MS} 毫秒之间`,
        kind: 'error'
      });
      return;
    }
    const delayMs = Math.round(value);
    setItems((current) => current.map((item) => ({ ...item, delayMs })));
    setImageMessage({ text: `已把全部帧的延时设为 ${delayMs} 毫秒。`, kind: 'ok' });
  }

  function changeItemDelay(id: string, text: string) {
    const value = toNumber(text);
    setItems((current) =>
      current.map((item) =>
        item.id === id ? { ...item, delayMs: value === null ? 0 : Math.round(value) } : item
      )
    );
  }

  async function buildFromImages() {
    if (items.length === 0) {
      setImageMessage({ text: '请先选择至少一张图片。', kind: 'error' });
      return;
    }
    const common = checkCommon();
    if (!common) {
      setImageMessage({
        text: `输出边长要在 ${MIN_SIDE} 到 ${MAX_SIDE} 像素之间，循环次数要是不小于 0 的整数。`,
        kind: 'error'
      });
      return;
    }
    const badIndex = items.findIndex(
      (item) => item.delayMs < MIN_DELAY_MS || item.delayMs > MAX_DELAY_MS
    );
    if (badIndex >= 0) {
      setImageMessage({
        text: `第 ${badIndex + 1} 帧的延时要在 ${MIN_DELAY_MS} 到 ${MAX_DELAY_MS} 毫秒之间。`,
        kind: 'error'
      });
      return;
    }
    const target = planOutputSize(items, common.side, mode, noUpscale);
    if (totalPixels(items.length, target.width, target.height) > MAX_TOTAL_PIXELS) {
      setImageMessage({
        text: `${items.length} 帧 × ${target.width}×${target.height} 超过 ${MAX_TOTAL_PIXELS / 1_000_000} 百万像素，请减小边长或减少帧数。`,
        kind: 'error'
      });
      return;
    }

    setImageWorking(true);
    setImageMessage({ text: '正在量化并编码 GIF…', kind: '' });
    // 先让出一次主线程，上面的提示才画得出来
    await new Promise<void>((resolve) => window.setTimeout(resolve, 30));
    try {
      const frames: RgbaFrame[] = items.map((item) =>
        frameFromSource(item.image, item.width, item.height, target, mode, item.delayMs)
      );
      const bytes = encodeGif(frames, common.loop);
      const durationMs = items.reduce((sum, item) => sum + item.delayMs, 0);
      setOutput(setImageOutput, bytes, items.length, durationMs, target.width, target.height);
      setImageMessage({
        text: `已生成 ${items.length} 帧、${target.width}×${target.height} 的 GIF（${formatBytes(bytes.length)}）。`,
        kind: 'ok'
      });
    } catch (cause) {
      setImageOutput(null);
      setImageMessage({ text: errorText(cause, '生成失败，请重试'), kind: 'error' });
    } finally {
      setImageWorking(false);
    }
  }

  function downloadOutput(output: Output | null, name: string, setter: (value: Message) => void) {
    if (!output) return;
    const filename = `${baseName(name)}.gif`;
    downloadBlob(output.blob, filename);
    setter({ text: `已开始下载 ${filename}。`, kind: 'ok' });
  }

  // ---------------- 视频转 GIF ----------------

  async function selectVideo(file: File | undefined) {
    if (!file) return;
    closeVideo();
    setVideoOutput(null);
    setVideoProgress('');
    if (!file.type.startsWith('video/')) {
      setVideoMeta(null);
      setVideoMessage({ text: '这不是视频文件，请选择浏览器能播放的视频。', kind: 'error' });
      return;
    }
    setVideoWorking(true);
    setVideoMessage({ text: '正在读取视频信息…', kind: '' });
    try {
      const opened = await openVideo(file);
      openedVideo.current = opened;
      setVideoMeta({
        name: file.name,
        size: file.size,
        duration: opened.duration,
        width: opened.width,
        height: opened.height
      });
      setVideoStart('0');
      // 向下取到百分之一秒，保证不会比实际时长长
      setVideoEnd(String(Math.floor(Math.min(opened.duration, MAX_VIDEO_SECONDS) * 100) / 100));
      const notes: string[] = [];
      if (file.size > LARGE_VIDEO_BYTES) {
        notes.push(`文件有 ${formatBytes(file.size)}，读取会比较慢`);
      }
      if (opened.duration > MAX_VIDEO_SECONDS) {
        notes.push(`视频长 ${seconds(opened.duration)}，一次最多处理 ${MAX_VIDEO_SECONDS} 秒`);
      }
      setVideoMessage({
        text:
          `已载入 ${file.name}（${opened.width}×${opened.height}，${seconds(opened.duration)}）。` +
          (notes.length > 0 ? `注意：${notes.join('；')}。` : ''),
        kind: notes.length > 0 ? '' : 'ok'
      });
    } catch (cause) {
      setVideoMeta(null);
      setVideoMessage({ text: errorText(cause, '视频无法读取'), kind: 'error' });
    } finally {
      setVideoWorking(false);
    }
  }

  function handleVideoChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    void selectVideo(file);
  }

  function clearVideo() {
    closeVideo();
    setVideoMeta(null);
    setVideoOutput(null);
    setVideoProgress('');
    setVideoMessage({ text: '已清空，请重新选择视频。', kind: '' });
  }

  async function buildFromVideo() {
    const opened = openedVideo.current;
    if (!opened || !videoMeta) {
      setVideoMessage({ text: '请先选择视频。', kind: 'error' });
      return;
    }
    const common = checkCommon();
    if (!common) {
      setVideoMessage({
        text: `输出边长要在 ${MIN_SIDE} 到 ${MAX_SIDE} 像素之间，循环次数要是不小于 0 的整数。`,
        kind: 'error'
      });
      return;
    }
    const start = toNumber(videoStart);
    const end = toNumber(videoEnd);
    const fps = toNumber(videoFps);
    if (start === null || end === null || fps === null) {
      setVideoMessage({ text: '请填写有效的开始时间、结束时间和帧率。', kind: 'error' });
      return;
    }
    const planned = planVideoGrab(opened.duration, start, end, fps);
    if (!planned.ok) {
      setVideoMessage({ text: planned.error, kind: 'error' });
      return;
    }
    const target = planOutputSize(
      [{ width: opened.width, height: opened.height }],
      common.side,
      mode,
      noUpscale
    );
    if (totalPixels(planned.plan.frameCount, target.width, target.height) > MAX_TOTAL_PIXELS) {
      setVideoMessage({
        text: `${planned.plan.frameCount} 帧 × ${target.width}×${target.height} 超过 ${MAX_TOTAL_PIXELS / 1_000_000} 百万像素，请减小边长或帧率。`,
        kind: 'error'
      });
      return;
    }

    setVideoWorking(true);
    setVideoOutput(null);
    setVideoProgress(`正在抓取第 0 / ${planned.plan.frameCount} 帧…`);
    setVideoMessage({
      text: planned.note !== '' ? `开始抓帧。${planned.note}。` : '开始抓帧…',
      kind: ''
    });
    try {
      const frames = await grabVideoFrames(opened, planned.plan, target, mode, (done, total) => {
        setVideoProgress(`正在抓取第 ${done} / ${total} 帧…`);
      });
      setVideoProgress('正在量化并编码 GIF…');
      await new Promise<void>((resolve) => window.setTimeout(resolve, 30));
      const bytes = encodeGif(frames, common.loop);
      const durationMs = planned.plan.frameCount * planned.plan.delayMs;
      setOutput(
        setVideoOutput,
        bytes,
        planned.plan.frameCount,
        durationMs,
        target.width,
        target.height
      );
      setVideoProgress('');
      setVideoMessage({
        text: `已生成 ${planned.plan.frameCount} 帧、${target.width}×${target.height} 的 GIF（${formatBytes(bytes.length)}）。`,
        kind: 'ok'
      });
    } catch (cause) {
      setVideoOutput(null);
      setVideoProgress('');
      setVideoMessage({ text: errorText(cause, '抓帧失败，请换一个视频试试'), kind: 'error' });
    } finally {
      setVideoWorking(false);
    }
  }

  const totalDuration = useMemo(
    () => items.reduce((sum, item) => sum + item.delayMs, 0),
    [items]
  );

  return (
    <Layout wide>
      <h1 className="page-title">GIF 合成</h1>
      <p className="lead">
        把多张图片合成 GIF，或把视频的一小段转成 GIF。GIF 编码器就在这个页面里实现（LZW 压缩、256
        色调色板、透明色），图片和视频只在浏览器本地处理，不会上传；刷新页面后一切清空。
      </p>

      <section className="time-card">
        <h2 className="time-title">输出设置（两个功能共用）</h2>
        <div className="form-grid">
          <label className="field-block">
            输出边长（像素）
            <input
              type="number"
              min={MIN_SIDE}
              max={MAX_SIDE}
              step={1}
              inputMode="numeric"
              value={side}
              onChange={(event) => setSide(event.target.value)}
            />
            <span className="field-hint">
              {MIN_SIDE} 到 {MAX_SIDE}；边长越长、帧数越多，文件越大
            </span>
          </label>
          <label className="field-block">
            尺寸方式
            <select value={mode} onChange={(event) => setMode(event.target.value as SizeMode)}>
              {SIZE_MODES.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
          <label className="field-block">
            循环次数
            <input
              type="number"
              min={0}
              max={65535}
              step={1}
              inputMode="numeric"
              value={loop}
              onChange={(event) => setLoop(event.target.value)}
            />
            <span className="field-hint">0 表示无限循环，n 表示总共播放 n 遍</span>
          </label>
        </div>

        <div className={styles.checks}>
          <label className={styles.check}>
            <input
              type="checkbox"
              checked={noUpscale}
              onChange={(event) => setNoUpscale(event.target.checked)}
            />
            不放大（素材比输出边长小时保持原尺寸）
          </label>
        </div>
      </section>

      <section className="time-card">
        <h2 className="time-title">图片序列合成</h2>

        <label className="upload">
          <input type="file" accept="image/*" multiple onChange={handleImageChange} />
          <span className="upload-title">点击选择图片，可一次多选</span>
          <span className="upload-hint">
            支持 PNG、JPEG、WebP 等常见格式，最多 {MAX_IMAGE_FRAMES} 帧，单张不超过{' '}
            {formatBytes(MAX_IMAGE_BYTES)}
          </span>
        </label>

        <div className="toolbar">
          <button
            type="button"
            className="btn"
            onClick={sortByName}
            disabled={items.length < 2 || loading}
          >
            按文件名排序
          </button>
          <button
            type="button"
            className="btn btn-danger"
            onClick={clearImages}
            disabled={items.length === 0 || imageWorking}
          >
            清空
          </button>
        </div>

        <Status message={imageMessage} />

        {items.length > 0 && (
          <>
            <ol className={styles.frames}>
              {items.map((item, index) => (
                <li className={styles.frame} key={item.id}>
                  <span className={styles.frameIndex}>{index + 1}</span>
                  <img
                    className={styles.thumb}
                    src={item.url}
                    alt={item.name}
                    width={56}
                    height={56}
                  />
                  <span className={styles.frameMeta}>
                    <span className={styles.frameName}>{item.name}</span>
                    <span className={styles.frameInfo}>
                      {item.width}×{item.height} · {formatBytes(item.size)}
                    </span>
                  </span>
                  <label className={styles.frameDelay}>
                    <span className={styles.frameDelayLabel}>延时</span>
                    <input
                      type="number"
                      min={MIN_DELAY_MS}
                      max={MAX_DELAY_MS}
                      step={10}
                      inputMode="numeric"
                      value={item.delayMs === 0 ? '' : item.delayMs}
                      placeholder="毫秒"
                      onChange={(event) => changeItemDelay(item.id, event.target.value)}
                    />
                  </label>
                  <span className={styles.frameMoves}>
                    <button
                      type="button"
                      className="btn btn-small"
                      onClick={() => move(item.id, -1)}
                      disabled={index === 0}
                      aria-label={`上移第 ${index + 1} 帧`}
                    >
                      上移
                    </button>
                    <button
                      type="button"
                      className="btn btn-small"
                      onClick={() => move(item.id, 1)}
                      disabled={index === items.length - 1}
                      aria-label={`下移第 ${index + 1} 帧`}
                    >
                      下移
                    </button>
                    <button
                      type="button"
                      className="btn btn-small btn-danger"
                      onClick={() => removeItem(item.id)}
                      aria-label={`删除第 ${index + 1} 帧`}
                    >
                      删除
                    </button>
                  </span>
                </li>
              ))}
            </ol>
            <p className="field-hint">
              共 {items.length} 帧，总时长约 {seconds(totalDuration / 1000)}。延时留空或小于{' '}
              {MIN_DELAY_MS} 毫秒的帧会在生成时提示；GIF 的延时精度是 10 毫秒，低于 20
              毫秒时多数浏览器会按 100 毫秒播放。
            </p>
          </>
        )}

        <div className="toolbar">
          <label className="field">
            统一延时（毫秒）
            <input
              className={styles.numberInput}
              type="number"
              min={MIN_DELAY_MS}
              max={MAX_DELAY_MS}
              step={10}
              inputMode="numeric"
              value={uniformDelay}
              onChange={(event) => setUniformDelay(event.target.value)}
            />
          </label>
          <button
            type="button"
            className="btn"
            onClick={applyUniformDelay}
            disabled={items.length === 0}
          >
            应用到全部帧
          </button>
        </div>

        <div className="toolbar">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => void buildFromImages()}
            disabled={items.length === 0 || imageWorking || loading}
          >
            {imageWorking ? '正在生成…' : '生成 GIF'}
          </button>
          <button
            type="button"
            className="btn"
            onClick={() =>
              downloadOutput(imageOutput, items[0]?.name ?? 'animation', setImageMessage)
            }
            disabled={!imageOutput || imageWorking}
          >
            下载 GIF
          </button>
        </div>

        {imageOutput && (
          <div className={styles.preview}>
            <img src={imageOutput.url} alt="生成的 GIF 预览" />
            <StatRow label="帧数" value={`${imageOutput.frames} 帧`} />
            <StatRow label="尺寸" value={`${imageOutput.width}×${imageOutput.height}`} />
            <StatRow label="文件大小" value={formatBytes(imageOutput.size)} />
            <StatRow label="总时长" value={seconds(imageOutput.durationMs / 1000)} />
          </div>
        )}
      </section>

      <section className="time-card">
        <h2 className="time-title">视频转 GIF</h2>
        <p className="command-note">
          这是逐帧抓取：把播放器依次定位到片段里的每个时间点，定位完成后再画到画布上，
          不是实时录屏。所以不会漏帧，但比播放一遍要慢；声音不会保留。
        </p>

        <label className="upload">
          <input type="file" accept="video/*" onChange={handleVideoChange} />
          <span className="upload-title">点击选择视频</span>
          <span className="upload-hint">
            浏览器能播放的格式（MP4、WebM 等）；最多 {MAX_FRAMES} 帧、{MAX_VIDEO_SECONDS} 秒
          </span>
        </label>

        {videoMeta && (
          <div className="toolbar">
            <button
              type="button"
              className="btn btn-danger"
              onClick={clearVideo}
              disabled={videoWorking}
            >
              清空
            </button>
          </div>
        )}

        <Status message={videoMessage} />
        {videoProgress !== '' && <p className="status">{videoProgress}</p>}

        {videoMeta && (
          <div className={styles.videoInfo}>
            <StatRow label="视频" value={videoMeta.name} />
            <StatRow
              label="尺寸"
              value={`${videoMeta.width}×${videoMeta.height} · ${formatBytes(videoMeta.size)}`}
            />
            <StatRow label="时长" value={seconds(videoMeta.duration)} />
          </div>
        )}

        <div className="form-grid">
          <label className="field-block">
            开始时间（秒）
            <input
              type="number"
              min={0}
              step={0.1}
              inputMode="decimal"
              value={videoStart}
              onChange={(event) => setVideoStart(event.target.value)}
            />
          </label>
          <label className="field-block">
            结束时间（秒）
            <input
              type="number"
              min={0}
              step={0.1}
              inputMode="decimal"
              value={videoEnd}
              onChange={(event) => setVideoEnd(event.target.value)}
            />
            <span className="field-hint">最多处理 {MAX_VIDEO_SECONDS} 秒</span>
          </label>
          <label className="field-block">
            帧率（帧/秒）
            <input
              type="number"
              min={1}
              max={50}
              step={1}
              inputMode="numeric"
              value={videoFps}
              onChange={(event) => setVideoFps(event.target.value)}
            />
            <span className="field-hint">帧数超过 {MAX_FRAMES} 时会自动降到 {MAX_FRAMES} 帧</span>
          </label>
        </div>

        <div className="toolbar">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => void buildFromVideo()}
            disabled={!videoMeta || videoWorking}
          >
            {videoWorking ? '正在处理…' : '抓帧并生成 GIF'}
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => downloadOutput(videoOutput, videoMeta?.name ?? 'video', setVideoMessage)}
            disabled={!videoOutput || videoWorking}
          >
            下载 GIF
          </button>
        </div>

        {videoOutput && (
          <div className={styles.preview}>
            <img src={videoOutput.url} alt="生成的 GIF 预览" />
            <StatRow label="帧数" value={`${videoOutput.frames} 帧`} />
            <StatRow label="尺寸" value={`${videoOutput.width}×${videoOutput.height}`} />
            <StatRow label="文件大小" value={formatBytes(videoOutput.size)} />
            <StatRow label="总时长" value={seconds(videoOutput.durationMs / 1000)} />
          </div>
        )}
      </section>

      <p className="ip-note">
        GIF 最多 256 种颜色，照片类画面会有色带；全片共用一张调色板，带透明通道的图片会保留一个透明色
        （半透明按透明处理）。视频转 GIF 只是把片段里的画面取出来，音量、字幕轨道都不会保留。
      </p>
    </Layout>
  );
}
