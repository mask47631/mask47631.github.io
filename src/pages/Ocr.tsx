import { useEffect, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import Layout from '../components/Layout';
import { usePageTitle } from '../hooks/usePageTitle';
import { copyText } from '../lib/clipboard';
import {
  describeOcrError,
  downloadText,
  isImageFile,
  OCR_LANGUAGES,
  OcrError,
  recognizeImage,
  stopOcr,
  textFileName,
  tidyCjkSpacing,
  type OcrLanguageCode,
  type OcrProgress
} from '../lib/ocr';
import styles from './Ocr.module.css';

type Message = { text: string; kind: '' | 'ok' | 'error' };

type LoadedImage = {
  file: File;
  url: string;
  name: string;
};

const EMPTY: Message = { text: '', kind: '' };

const DEFAULT_LANGUAGES: OcrLanguageCode[] = ['chi_sim', 'eng'];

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

export default function Ocr() {
  usePageTitle('离线 OCR');

  const [image, setImage] = useState<LoadedImage | null>(null);
  const [langs, setLangs] = useState<OcrLanguageCode[]>(DEFAULT_LANGUAGES);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<OcrProgress | null>(null);
  const [text, setText] = useState('');
  const [confidence, setConfidence] = useState<number | null>(null);
  const [elapsed, setElapsed] = useState<number | null>(null);
  const [message, setMessage] = useState<Message>(EMPTY);
  const [dragOver, setDragOver] = useState(false);

  const controller = useRef<AbortController | null>(null);
  const imageUrl = useRef('');
  // 粘贴事件用的是挂载时的回调，这里用 ref 读最新的状态
  const busy = useRef(false);

  // 离开页面时取消识别、销毁 worker，并释放预览地址
  useEffect(() => {
    return () => {
      controller.current?.abort();
      stopOcr();
      if (imageUrl.current) URL.revokeObjectURL(imageUrl.current);
    };
  }, []);

  function useFile(file: File | undefined): void {
    if (!file) return;
    if (busy.current) {
      setMessage({ text: '正在识别，请先取消再更换图片。', kind: '' });
      return;
    }
    if (!isImageFile(file)) {
      setMessage({ text: '请选择图片文件（PNG、JPEG、WebP 等）。', kind: 'error' });
      return;
    }
    const url = URL.createObjectURL(file);
    if (imageUrl.current) URL.revokeObjectURL(imageUrl.current);
    imageUrl.current = url;
    const name = file.name || '剪贴板图片';
    setImage({ file, url, name });
    setText('');
    setConfidence(null);
    setElapsed(null);
    setMessage({ text: `已载入 ${name}。`, kind: 'ok' });
  }

  // 在页面任意位置粘贴剪贴板里的图片
  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      const items = event.clipboardData?.items;
      if (!items) return;
      for (let index = 0; index < items.length; index += 1) {
        const item = items[index];
        if (item.kind !== 'file' || !item.type.startsWith('image/')) continue;
        const file = item.getAsFile();
        if (file) {
          event.preventDefault();
          useFile(file);
        }
        return;
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, []);

  function handleFileChange(event: ChangeEvent<HTMLInputElement>): void {
    const file = event.target.files?.[0];
    // 清空选择，重复导入同一张图片时也能触发
    event.target.value = '';
    useFile(file);
  }

  function handleDragOver(event: DragEvent<HTMLLabelElement>): void {
    event.preventDefault();
    setDragOver(true);
  }

  function handleDrop(event: DragEvent<HTMLLabelElement>): void {
    event.preventDefault();
    setDragOver(false);
    useFile(event.dataTransfer.files[0]);
  }

  /** 语言按固定顺序排列，顺序不同会影响识别时的主语言 */
  function toggleLanguage(code: OcrLanguageCode): void {
    setLangs((current) =>
      OCR_LANGUAGES.filter(
        (language) => language.code === code || current.includes(language.code)
      ).map((language) => language.code)
    );
  }

  async function run(): Promise<void> {
    if (!image) {
      setMessage({ text: '请先选择、拖入或粘贴一张图片。', kind: 'error' });
      return;
    }
    if (langs.length === 0) {
      setMessage({ text: '请至少选择一种识别语言。', kind: 'error' });
      return;
    }
    controller.current?.abort();
    const current = new AbortController();
    controller.current = current;
    busy.current = true;
    setRunning(true);
    setProgress({ stage: 'loading', label: '正在准备识别引擎', percent: 0 });
    setMessage(EMPTY);

    try {
      const result = await recognizeImage(image.file, langs, {
        onProgress: (value) => {
          if (!current.signal.aborted) setProgress(value);
        },
        signal: current.signal
      });
      if (current.signal.aborted) return;
      setText(tidyCjkSpacing(result.text));
      setConfidence(result.confidence);
      setElapsed(result.elapsedMs);
      setMessage(
        result.text.trim()
          ? { text: '识别完成，可以直接修改下面的文字。', kind: 'ok' }
          : {
              text: '识别完成，但没有识别出文字。可以换一张更清晰的图片，或检查语言选择是否合适。',
              kind: ''
            }
      );
    } catch (cause) {
      const canceled = cause instanceof OcrError && cause.kind === 'canceled';
      setMessage({ text: describeOcrError(cause), kind: canceled ? '' : 'error' });
    } finally {
      if (controller.current === current) controller.current = null;
      busy.current = false;
      setRunning(false);
      setProgress(null);
    }
  }

  function clear(): void {
    if (imageUrl.current) {
      URL.revokeObjectURL(imageUrl.current);
      imageUrl.current = '';
    }
    setImage(null);
    setText('');
    setConfidence(null);
    setElapsed(null);
    setMessage(EMPTY);
  }

  async function copy(): Promise<void> {
    if (!text) {
      setMessage({ text: '没有可复制的文字。', kind: 'error' });
      return;
    }
    try {
      await copyText(text);
      setMessage({ text: '已复制到剪贴板。', kind: 'ok' });
    } catch {
      setMessage({ text: '复制失败，请手动选中文字复制。', kind: 'error' });
    }
  }

  function download(): void {
    if (!text) {
      setMessage({ text: '没有可下载的文字。', kind: 'error' });
      return;
    }
    const fileName = textFileName(image?.name ?? 'ocr');
    downloadText(text, fileName);
    setMessage({ text: `已开始下载 ${fileName}。`, kind: 'ok' });
  }

  return (
    <Layout>
      <h1 className="page-title">离线 OCR</h1>
      <p className="lead">
        上传、拖入或粘贴一张图片，在浏览器本地识别其中的文字。识别在本地 WebAssembly 中完成，图片不会上传。
      </p>
      <p className="command-note">
        首次使用需要联网：识别引擎（WebAssembly 核心）、worker 脚本和语言包都从公共 CDN（jsDelivr）下载，之后由浏览器缓存（语言包存在浏览器的
        IndexedDB 里），再次识别可以离线。下载的只是程序和数据，不包括你的图片。
      </p>

      <label
        className={dragOver ? `upload ${styles.drag}` : 'upload'}
        onDragOver={handleDragOver}
        onDragLeave={() => setDragOver(false)}
        onDrop={handleDrop}
      >
        <input type="file" accept="image/*" onChange={handleFileChange} disabled={running} />
        <span className="upload-title">点击选择图片，或把图片拖到这里</span>
        <span className="upload-hint">
          {image ? image.name : '也可以直接粘贴剪贴板里的截图（Ctrl+V 或 ⌘+V）'}
        </span>
      </label>

      <h2 className="group-title">识别语言（可多选）</h2>
      <div className="toolbar">
        {OCR_LANGUAGES.map((language) => {
          const on = langs.includes(language.code);
          return (
            <button
              key={language.code}
              type="button"
              className={on ? 'btn is-on' : 'btn'}
              aria-pressed={on}
              disabled={running}
              onClick={() => toggleLanguage(language.code)}
            >
              {language.label}
            </button>
          );
        })}
      </div>
      <p className="field-hint">
        语言越多，下载和识别越慢，只选需要的即可。中文语言包较大，首次下载需要一些时间。
      </p>

      <div className="toolbar">
        <button type="button" className="btn btn-primary" onClick={() => void run()} disabled={running}>
          {running ? '正在识别…' : '开始识别'}
        </button>
        <button type="button" className="btn" onClick={() => controller.current?.abort()} disabled={!running}>
          取消
        </button>
        <button type="button" className="btn" onClick={clear} disabled={running || (!image && !text)}>
          清空
        </button>
      </div>

      {running && progress && (
        <>
          <progress className={styles.progress} value={progress.percent} max={100} />
          <p className="status" role="status" aria-live="polite">
            {progress.label}… {progress.percent}%
          </p>
        </>
      )}

      <Status message={message} />

      <div className="panes">
        {image && (
          <section>
            <span className="pane-label">图片</span>
            <img className={styles.preview} src={image.url} alt={`待识别的图片：${image.name}`} />
          </section>
        )}

        <section>
          <label className="pane-label" htmlFor="ocr-text">
            识别结果（可编辑）
          </label>
          <textarea
            id="ocr-text"
            value={text}
            spellCheck={false}
            placeholder="识别出的文字会显示在这里，可以直接修改"
            onChange={(event) => setText(event.target.value)}
          />
          <p className="field-hint">
            {confidence === null
              ? '平均置信度：识别后显示'
              : `平均置信度 ${confidence.toFixed(1)}%（0 到 100，越高越可信）`}
            {elapsed !== null && ` · 用时 ${(elapsed / 1000).toFixed(1)} 秒`}
            {text !== '' && ' · 已去掉汉字之间的多余空格'}
          </p>
          <div className="toolbar">
            <button type="button" className="btn" onClick={() => void copy()} disabled={!text}>
              复制
            </button>
            <button type="button" className="btn" onClick={download} disabled={!text}>
              下载 txt
            </button>
          </div>
        </section>
      </div>
    </Layout>
  );
}
