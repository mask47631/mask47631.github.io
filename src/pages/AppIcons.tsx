import { useEffect, useState, type ChangeEvent, type DragEvent } from 'react';
import Layout from '../components/Layout';
import { usePageTitle } from '../hooks/usePageTitle';
import { generateIcons, packZip, type IconFile, type IconResult } from '../lib/icons';

const ZIP_NAME = 'app-icons.zip';

type Preview = IconFile & { url: string };

type Message = { text: string; kind: '' | 'ok' | 'error' };

export default function AppIcons() {
  usePageTitle('App 图标生成');

  const [source, setSource] = useState<File | null>(null);
  const [background, setBackground] = useState('#ffffff');
  const [result, setResult] = useState<IconResult | null>(null);
  const [previews, setPreviews] = useState<Preview[]>([]);
  const [message, setMessage] = useState<Message>({ text: '', kind: '' });
  const [busy, setBusy] = useState(false);

  // 选图或改背景色后自动重新生成
  useEffect(() => {
    if (!source) return;
    let cancelled = false;
    setBusy(true);
    setMessage({ text: '正在生成…', kind: '' });
    generateIcons(source, background)
      .then((next) => {
        if (cancelled) return;
        setResult(next);
        setPreviews(next.files.map((file) => ({ ...file, url: URL.createObjectURL(file.blob) })));
        setMessage({ text: `已生成 ${next.files.length} 个图标。`, kind: 'ok' });
      })
      .catch((cause: unknown) => {
        if (cancelled) return;
        setResult(null);
        setPreviews([]);
        setMessage({
          text: cause instanceof Error ? cause.message : '生成失败，请换一张图片试试',
          kind: 'error'
        });
      })
      .finally(() => {
        if (!cancelled) setBusy(false);
      });
    return () => {
      cancelled = true;
    };
  }, [source, background]);

  // 预览图用完即释放
  useEffect(() => {
    return () => {
      previews.forEach((preview) => URL.revokeObjectURL(preview.url));
    };
  }, [previews]);

  function select(file: File | undefined) {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setMessage({ text: '请选择图片文件', kind: 'error' });
      return;
    }
    setSource(file);
  }

  function handleChange(event: ChangeEvent<HTMLInputElement>) {
    select(event.target.files?.[0]);
  }

  function handleDrop(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    select(event.dataTransfer.files[0]);
  }

  async function download() {
    if (!result) return;
    setBusy(true);
    setMessage({ text: '正在打包…', kind: '' });
    try {
      const url = URL.createObjectURL(await packZip(result));
      const link = document.createElement('a');
      link.href = url;
      link.download = ZIP_NAME;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setMessage({ text: `已开始下载 ${ZIP_NAME}。`, kind: 'ok' });
    } catch {
      setMessage({ text: '打包失败，请重试', kind: 'error' });
    } finally {
      setBusy(false);
    }
  }

  const groups: Array<{ name: string; files: Preview[] }> = [];
  for (const preview of previews) {
    const group = groups.find((item) => item.name === preview.group);
    if (group) group.files.push(preview);
    else groups.push({ name: preview.group, files: [preview] });
  }

  const small = result !== null && (result.width < 1024 || result.height < 1024);

  return (
    <Layout>
      <h1 className="page-title">App 图标生成</h1>
      <p className="lead">
        上传一张图片，自动缩放成安卓和苹果应用需要的图标，打包下载。图片只在浏览器本地处理，不会上传。
      </p>

      <label className="upload" onDragOver={(event) => event.preventDefault()} onDrop={handleDrop}>
        <input type="file" accept="image/*" onChange={handleChange} />
        <span className="upload-title">点击选择图片，或拖到这里</span>
        <span className="upload-hint">
          {result
            ? `${source?.name}（${result.width}×${result.height}）`
            : '建议使用不小于 1024×1024 的 PNG'}
        </span>
      </label>

      <div className="icon-options">
        <label className="field-block">
          背景色
          <span className="color-row">
            <input
              type="color"
              value={background}
              onChange={(event) => setBackground(event.target.value)}
            />
            <span>{background}</span>
          </span>
          <span className="field-hint">
            填充透明区域：iOS 图标不能透明，安卓自适应图标的背景层也用它
          </span>
        </label>
      </div>

      <p
        className={message.kind ? `status ${message.kind}` : 'status'}
        role="status"
        aria-live="polite"
      >
        {message.text}
      </p>
      {small && <p className="status">原图小于 1024×1024，放大后可能不够清晰。</p>}

      {result && (
        <button type="button" className="btn btn-primary" onClick={download} disabled={busy}>
          {busy ? '正在处理…' : '打包下载（ZIP）'}
        </button>
      )}

      {groups.map((group) => (
        <section key={group.name}>
          <h2 className="group-title">
            {group.name}（{group.files.length} 个）
          </h2>
          <ul className="icon-grid">
            {group.files.map((file) => (
              <li key={file.path}>
                <img src={file.url} alt="" width={64} height={64} />
                <span className="icon-size">
                  {file.size}×{file.size}
                </span>
                <span className="icon-name">{file.path.replace(/^(ios|android)\//, '')}</span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </Layout>
  );
}
