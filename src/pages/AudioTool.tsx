import { useEffect, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import Layout from '../components/Layout';
import { usePageTitle } from '../hooks/usePageTitle';
import {
  baseName,
  decodeAudioFile,
  downloadBlob,
  encodeWav,
  formatBytes,
  formatDb,
  formatSeconds,
  LARGE_AUDIO_BYTES,
  LARGE_SAMPLE_COUNT,
  MAX_GAIN_DB,
  MIN_GAIN_DB,
  planAudio,
  processAudio,
  SAMPLE_RATES,
  statsOf,
  toAudioBuffer,
  wavByteLength,
  waveformPeaks,
  type AudioData,
  type AudioSettings
} from '../lib/audio';
import styles from './AudioTool.module.css';

type Message = { text: string; kind: '' | 'ok' | 'error' };

const EMPTY: Message = { text: '', kind: '' };

const DEFAULT_SETTINGS: AudioSettings = {
  trimStart: '0',
  trimEnd: '',
  fadeIn: '0',
  fadeOut: '0',
  gainDb: '0',
  normalize: false,
  mono: false,
  sampleRate: ''
};

const WAVE_HEIGHT = 120;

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

/** 峰值显示成数值加分贝 */
function peakText(peak: number, peakDb: number): string {
  return `${peak.toFixed(3)}（${formatDb(peakDb)}）`;
}

/** 在画布上画波形；颜色取全局的 CSS 变量，保持和页面一致 */
function drawWave(canvas: HTMLCanvasElement, data: AudioData | null): void {
  const context = canvas.getContext('2d');
  if (!context) return;
  const ratio = window.devicePixelRatio || 1;
  const width = Math.max(1, canvas.clientWidth);
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(WAVE_HEIGHT * ratio);
  context.setTransform(ratio, 0, 0, ratio, 0, 0);

  const root = getComputedStyle(document.documentElement);
  const surface = root.getPropertyValue('--surface').trim() || '#f7f7f7';
  const line = root.getPropertyValue('--line').trim() || '#dcdcdc';
  const ink = root.getPropertyValue('--fg').trim() || '#111111';

  context.fillStyle = surface;
  context.fillRect(0, 0, width, WAVE_HEIGHT);
  context.fillStyle = line;
  context.fillRect(0, Math.round(WAVE_HEIGHT / 2), width, 1);
  if (!data) return;

  // 每 2 个 CSS 像素一根竖条
  const buckets = Math.max(1, Math.floor(width / 2));
  const peaks = waveformPeaks(data, buckets);
  const half = WAVE_HEIGHT / 2 - 4;
  context.fillStyle = ink;
  for (let bucket = 0; bucket < buckets; bucket += 1) {
    // 超过满刻度的部分画满，提示会削波
    const value = Math.min(1, peaks[bucket]);
    const height = Math.max(1, value * half);
    context.fillRect(bucket * 2, WAVE_HEIGHT / 2 - height, 1, height * 2);
  }
}

export default function AudioTool() {
  usePageTitle('音频处理');

  const [file, setFile] = useState<File | null>(null);
  const [source, setSource] = useState<AudioData | null>(null);
  const [settings, setSettings] = useState<AudioSettings>(DEFAULT_SETTINGS);
  const [output, setOutput] = useState<AudioData | null>(null);
  const [outputError, setOutputError] = useState('');
  const [working, setWorking] = useState(false);
  const [decoding, setDecoding] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [message, setMessage] = useState<Message>(EMPTY);
  const [canvasWidth, setCanvasWidth] = useState(0);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const contextRef = useRef<AudioContext | null>(null);
  const nodeRef = useRef<AudioBufferSourceNode | null>(null);
  // 连续选文件时只认最后一次的结果
  const loadToken = useRef(0);

  function update(patch: Partial<AudioSettings>) {
    setSettings((current) => ({ ...current, ...patch }));
  }

  function stop() {
    const node = nodeRef.current;
    if (node) {
      node.onended = null;
      try {
        node.stop();
      } catch {
        // 已经停过了
      }
      node.disconnect();
      nodeRef.current = null;
    }
    setPlaying(false);
  }

  // 卸载时停掉试听并关闭音频上下文
  useEffect(() => {
    return () => {
      const node = nodeRef.current;
      if (node) {
        node.onended = null;
        try {
          node.stop();
        } catch {
          // 已经停过了
        }
        node.disconnect();
      }
      void contextRef.current?.close().catch(() => undefined);
      contextRef.current = null;
      nodeRef.current = null;
    };
  }, []);

  // 参数或音频变化后重新处理，停手 200 毫秒再开始，避免拖动数字时反复重算
  useEffect(() => {
    if (!source) return;
    const planned = planAudio(source, settings);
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
          const result = await processAudio(source, planned.plan);
          if (cancelled) return;
          setOutput(result);
        } catch (cause) {
          if (cancelled) return;
          setOutput(null);
          setOutputError(errorText(cause, '处理失败，请重试'));
        } finally {
          if (!cancelled) setWorking(false);
        }
      })();
    }, 200);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [source, settings]);

  // 处理结果换了就停掉正在播放的旧声音
  useEffect(() => {
    stop();
  }, [output]);

  // 画布要等载入音频之后才渲染，所以这里跟着 source 重新观察
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    setCanvasWidth(canvas.clientWidth);
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => setCanvasWidth(canvas.clientWidth));
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [source]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas) drawWave(canvas, output);
  }, [output, canvasWidth]);

  async function select(next: File | undefined) {
    if (!next) return;
    const token = loadToken.current + 1;
    loadToken.current = token;
    stop();
    setDecoding(true);
    setOutput(null);
    setOutputError('');
    setMessage({ text: '正在解码音频…', kind: '' });
    try {
      const decoded = await decodeAudioFile(next);
      if (token !== loadToken.current) return;
      const stats = statsOf(decoded);
      setFile(next);
      setSource(decoded);
      setSettings({
        ...DEFAULT_SETTINGS,
        // 向下取到毫秒，保证不会比实际时长长
        trimEnd: String(Math.floor(stats.duration * 1000) / 1000)
      });
      const notes: string[] = [];
      if (next.size > LARGE_AUDIO_BYTES) {
        notes.push(`文件有 ${formatBytes(next.size)}，解码后占用的内存更多`);
      }
      if (stats.duration * stats.sampleRate * stats.channels > LARGE_SAMPLE_COUNT) {
        notes.push('音频很长，处理时可能需要几秒');
      }
      setMessage({
        text:
          `已载入 ${next.name}（${formatSeconds(stats.duration)}，${stats.sampleRate} Hz，${stats.channels} 声道）。` +
          (notes.length > 0 ? `注意：${notes.join('；')}。` : ''),
        kind: notes.length > 0 ? '' : 'ok'
      });
    } catch (cause) {
      if (token !== loadToken.current) return;
      setFile(null);
      setSource(null);
      setMessage({ text: errorText(cause, '音频无法解码'), kind: 'error' });
    } finally {
      if (token === loadToken.current) setDecoding(false);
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
    stop();
    setFile(null);
    setSource(null);
    setOutput(null);
    setOutputError('');
    setSettings(DEFAULT_SETTINGS);
    setDecoding(false);
    setWorking(false);
    setMessage({ text: '已清空，请重新选择音频。', kind: '' });
  }

  async function play() {
    if (!output) return;
    stop();
    if (typeof AudioContext === 'undefined') {
      setMessage({ text: '浏览器不支持 Web Audio，无法试听。', kind: 'error' });
      return;
    }
    try {
      const context = contextRef.current ?? new AudioContext();
      contextRef.current = context;
      if (context.state === 'suspended') await context.resume();
      const node = context.createBufferSource();
      node.buffer = toAudioBuffer(output, context);
      node.connect(context.destination);
      node.onended = () => {
        nodeRef.current = null;
        setPlaying(false);
      };
      node.start();
      nodeRef.current = node;
      setPlaying(true);
    } catch (cause) {
      setMessage({ text: errorText(cause, '试听失败，请重试'), kind: 'error' });
    }
  }

  function exportWav() {
    if (!output || !file) return;
    try {
      const bytes = encodeWav(output);
      const blob = new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'audio/wav' });
      const name = `${baseName(file.name)}.wav`;
      downloadBlob(blob, name);
      setMessage({ text: `已开始下载 ${name}（${formatBytes(blob.size)}）。`, kind: 'ok' });
    } catch (cause) {
      setMessage({ text: errorText(cause, '导出失败，请重试'), kind: 'error' });
    }
  }

  const sourceStats = source ? statsOf(source) : null;
  const outputStats = output ? statsOf(output) : null;
  const clipped = outputStats !== null && outputStats.peak > 1;

  return (
    <Layout wide>
      <h1 className="page-title">音频处理</h1>
      <p className="lead">
        裁剪、淡入淡出、调音量、归一化、混成单声道、改采样率，并导出 WAV。
        音频只在浏览器本地处理，不会上传；刷新页面后一切清空。
      </p>

      <label className="upload" onDragOver={(event) => event.preventDefault()} onDrop={handleDrop}>
        <input type="file" accept="audio/*" onChange={handleChange} />
        <span className="upload-title">点击选择音频，或拖到这里</span>
        <span className="upload-hint">
          {file
            ? `${file.name}（${formatBytes(file.size)}）`
            : '支持浏览器能解码的格式：MP3、WAV、OGG、M4A、FLAC 等'}
        </span>
      </label>

      {file && (
        <div className="toolbar">
          <button type="button" className="btn btn-danger" onClick={clear} disabled={decoding}>
            清空并换一个
          </button>
        </div>
      )}

      <Status message={message} />

      {!source || !sourceStats ? (
        <p className="status">
          {decoding ? '正在解码…' : '请先选择一段音频，上面的功能才会出现。'}
        </p>
      ) : (
        <>
          <section className="time-card">
            <h2 className="time-title">原始音频</h2>
            <StatRow label="时长" value={formatSeconds(sourceStats.duration)} />
            <StatRow label="采样率" value={`${sourceStats.sampleRate} Hz`} />
            <StatRow label="声道数" value={String(sourceStats.channels)} />
            <StatRow
              label="峰值"
              value={peakText(sourceStats.peak, sourceStats.peakDb)}
            />
            <p className="field-hint">
              采样率是解码后的数值：浏览器会按当前音频设备的采样率解码，个别格式显示的采样率可能和文件里写的不一样。
            </p>
          </section>

          <section className="time-card">
            <h2 className="time-title">处理参数</h2>
            <div className="form-grid">
              <label className="field-block">
                裁剪开始（秒）
                <input
                  type="number"
                  min={0}
                  step={0.01}
                  inputMode="decimal"
                  value={settings.trimStart}
                  onChange={(event) => update({ trimStart: event.target.value })}
                />
              </label>
              <label className="field-block">
                裁剪结束（秒）
                <input
                  type="number"
                  min={0}
                  step={0.01}
                  inputMode="decimal"
                  value={settings.trimEnd}
                  onChange={(event) => update({ trimEnd: event.target.value })}
                />
                <span className="field-hint">最多到 {formatSeconds(sourceStats.duration)}</span>
              </label>
              <label className="field-block">
                淡入（秒）
                <input
                  type="number"
                  min={0}
                  step={0.05}
                  inputMode="decimal"
                  value={settings.fadeIn}
                  onChange={(event) => update({ fadeIn: event.target.value })}
                />
              </label>
              <label className="field-block">
                淡出（秒）
                <input
                  type="number"
                  min={0}
                  step={0.05}
                  inputMode="decimal"
                  value={settings.fadeOut}
                  onChange={(event) => update({ fadeOut: event.target.value })}
                />
              </label>
              <label className="field-block">
                音量增益（分贝）
                <input
                  type="number"
                  min={MIN_GAIN_DB}
                  max={MAX_GAIN_DB}
                  step={1}
                  inputMode="decimal"
                  value={settings.gainDb}
                  onChange={(event) => update({ gainDb: event.target.value })}
                />
                <span className="field-hint">
                  {MIN_GAIN_DB} 到 {MAX_GAIN_DB}；0 是不变，负数变小，-6 约等于减半
                </span>
              </label>
              <label className="field-block">
                输出采样率
                <select
                  value={settings.sampleRate}
                  onChange={(event) => update({ sampleRate: event.target.value })}
                >
                  <option value="">保持原样（{sourceStats.sampleRate} Hz）</option>
                  {SAMPLE_RATES.map((rate) => (
                    <option key={rate} value={String(rate)}>
                      {rate} Hz
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className={styles.checks}>
              <label className={styles.check}>
                <input
                  type="checkbox"
                  checked={settings.normalize}
                  onChange={(event) => update({ normalize: event.target.checked })}
                />
                归一化（把峰值拉到约 -1 dBFS）
              </label>
              <label className={styles.check}>
                <input
                  type="checkbox"
                  checked={settings.mono}
                  onChange={(event) => update({ mono: event.target.checked })}
                />
                混成单声道
              </label>
            </div>

            {outputError !== '' && (
              <p className="status error" role="status" aria-live="polite">
                {outputError}
              </p>
            )}
          </section>

          <section className="time-card">
            <h2 className="time-title">处理结果</h2>
            <canvas
              className={styles.wave}
              ref={canvasRef}
              height={WAVE_HEIGHT}
              aria-label="处理后的波形预览"
            />
            {working && <p className="status">正在处理…</p>}
            {outputStats && output ? (
              <>
                <StatRow label="时长" value={formatSeconds(outputStats.duration)} />
                <StatRow label="采样率" value={`${outputStats.sampleRate} Hz`} />
                <StatRow label="声道数" value={String(outputStats.channels)} />
                <StatRow label="峰值" value={peakText(outputStats.peak, outputStats.peakDb)} />
                <StatRow label="导出大小" value={formatBytes(wavByteLength(output))} />
                {clipped && (
                  <p className="field-error">
                    峰值超过了满刻度，导出 WAV 时超过的部分会被截断（削波）。可以减小增益，或勾选归一化。
                  </p>
                )}
              </>
            ) : (
              !working && outputError === '' && <p className="status">暂无处理结果。</p>
            )}

            <div className="toolbar">
              <button
                type="button"
                className="btn"
                onClick={() => void play()}
                disabled={!output || working}
              >
                {playing ? '重新播放' : '播放试听'}
              </button>
              <button type="button" className="btn" onClick={stop} disabled={!playing}>
                停止
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={exportWav}
                disabled={!output || working}
              >
                导出 WAV
              </button>
            </div>
          </section>

          <p className="ip-note">
            只导出 WAV：浏览器端没有可靠的内置 MP3 / AAC 编码器，所以这里统一导出 16 位 PCM 的 WAV
            （没有压缩，文件比 MP3 大）。需要别的格式时，可以用别的工具再转一次。
          </p>
        </>
      )}
    </Layout>
  );
}
