import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import Layout from '../components/Layout';
import { usePageTitle } from '../hooks/usePageTitle';
import { copyText } from '../lib/clipboard';
import {
  BATCH_MAX,
  BATCH_MIN,
  buildCharset,
  CHARSET_FIELDS,
  DEFAULT_CHARSET,
  entropyBits,
  generateUuids,
  parseCount,
  randomString,
  strengthLabel,
  STRING_MAX_LENGTH,
  STRING_MIN_LENGTH,
  type CharsetOptions,
  type UuidVersion
} from '../lib/gen';
import {
  cameraErrorText,
  dataUrlToBlob,
  decodeImageFile,
  decodeVideoFrame,
  generateQr,
  QR_LEVELS,
  QR_MAX_MARGIN,
  QR_MAX_SIZE,
  QR_MIN_MARGIN,
  QR_MIN_SIZE,
  qrErrorText,
  validateQrOptions,
  type QrLevel,
  type QrOptions,
  type QrResult
} from '../lib/qr';
import { CRON_EXAMPLES, describeCron, formatRun, nextRuns, parseCron, timezoneText } from '../lib/cron';
import {
  CHMOD_PRESETS,
  DEFAULT_MODE,
  describeMode,
  parseOctal,
  parseSymbolic,
  PERM_BITS,
  PERM_GROUPS,
  SPECIAL_BITS,
  toCommand,
  toOctal,
  toSymbolic,
  type ChmodMode,
  type Perm,
  type PermKey
} from '../lib/chmod';
import { filterByQuery, HTTP_CLASSES, PORTS } from '../lib/reference';
import {
  buildGitignore,
  DEFAULT_TEMPLATE_IDS,
  GITIGNORE_GROUPS,
  GITIGNORE_TEMPLATES
} from '../lib/gitignore';
import styles from './Generator.module.css';

type TabId = 'random' | 'qr' | 'gitignore' | 'cron' | 'chmod' | 'reference';

const TABS: Array<{ id: TabId; label: string }> = [
  { id: 'random', label: '随机与唯一值' },
  { id: 'qr', label: '二维码' },
  { id: 'gitignore', label: '.gitignore' },
  { id: 'cron', label: 'Cron 表达式' },
  { id: 'chmod', label: 'Chmod' },
  { id: 'reference', label: '速查表' }
];

const CRON_MIN_COUNT = 1;
const CRON_MAX_COUNT = 20;

type CopyState = { id: string; ok: boolean } | null;

/** 复制并记录结果，1.5 秒后恢复按钮文字 */
function useCopy() {
  const [state, setState] = useState<CopyState>(null);
  const timer = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    },
    []
  );

  const copy = useCallback(async (id: string, value: string) => {
    let ok = true;
    try {
      await copyText(value);
    } catch {
      ok = false;
    }
    setState({ id, ok });
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setState(null), 1500);
  }, []);

  return { state, copy };
}

function copyLabel(state: CopyState, id: string, idle = '复制'): string {
  if (state?.id !== id) return idle;
  return state.ok ? '已复制' : '复制失败';
}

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

function downloadText(text: string, name: string): void {
  downloadBlob(new Blob([text], { type: 'text/plain;charset=utf-8' }), name);
}

/** 文本框里的非负整数，非法输入返回 NaN */
function parseIntField(text: string): number {
  const trimmed = text.trim();
  if (!/^\d+$/.test(trimmed)) return Number.NaN;
  return Number(trimmed);
}

function RandomPanel() {
  const { state, copy } = useCopy();
  const [version, setVersion] = useState<UuidVersion>('v4');
  const [countText, setCountText] = useState('1');
  const [uuids, setUuids] = useState<string[]>(() => generateUuids('v4', 1));

  const [lengthText, setLengthText] = useState('16');
  const [charset, setCharset] = useState<CharsetOptions>(DEFAULT_CHARSET);
  const [value, setValue] = useState('');

  const count = parseCount(countText, BATCH_MIN, BATCH_MAX);
  const chars = useMemo(() => buildCharset(charset), [charset]);
  const length = parseCount(lengthText, STRING_MIN_LENGTH, STRING_MAX_LENGTH);
  const bits = length === null ? 0 : entropyBits(length, chars.length);
  const uuidText = uuids.join('\n');

  function generate() {
    if (count === null) {
      setUuids([]);
      return;
    }
    setUuids(generateUuids(version, count));
  }

  function generateText() {
    if (length === null || chars.length === 0) {
      setValue('');
      return;
    }
    setValue(randomString(length, chars));
  }

  function toggle(key: keyof CharsetOptions) {
    setCharset((current) => ({ ...current, [key]: !current[key] }));
  }

  let info = '';
  let infoKind: '' | 'error' = '';
  if (length === null) {
    info = `长度请输入 ${STRING_MIN_LENGTH}–${STRING_MAX_LENGTH} 之间的整数。`;
    infoKind = 'error';
  } else if (chars.length === 0) {
    info = '请至少勾选一种字符集。';
    infoKind = 'error';
  } else {
    info = `字符集 ${chars.length} 个字符，长度 ${length}，熵约 ${bits.toFixed(1)} bit，强度：${strengthLabel(bits)}。`;
  }

  return (
    <>
      <section className="ip-card">
        <h2 className="ip-title">UUID</h2>
        <div className="toolbar" role="group" aria-label="UUID 版本">
          <button
            type="button"
            className={version === 'v4' ? 'btn btn-small is-on' : 'btn btn-small'}
            onClick={() => setVersion('v4')}
          >
            v4 随机
          </button>
          <button
            type="button"
            className={version === 'v7' ? 'btn btn-small is-on' : 'btn btn-small'}
            onClick={() => setVersion('v7')}
          >
            v7 时间有序
          </button>
        </div>

        <div className="form-grid">
          <label className="field-block">
            数量（{BATCH_MIN}–{BATCH_MAX}）
            <input
              value={countText}
              inputMode="numeric"
              spellCheck={false}
              onChange={(event) => setCountText(event.target.value)}
            />
            {count === null && (
              <span className="field-error">
                数量请输入 {BATCH_MIN}–{BATCH_MAX} 之间的整数。
              </span>
            )}
          </label>
        </div>

        <div className="toolbar">
          <button type="button" className="btn btn-primary" onClick={generate}>
            生成
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => void copy('uuids', uuidText)}
            disabled={uuids.length === 0}
          >
            {copyLabel(state, 'uuids', '复制全部')}
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => downloadText(uuidText, 'uuids.txt')}
            disabled={uuids.length === 0}
          >
            下载 .txt
          </button>
        </div>

        <textarea
          className={styles.list}
          readOnly
          value={uuidText}
          aria-label="UUID 列表"
          spellCheck={false}
        />
        <p className="ip-note">
          v4 是 128 位随机数。v7 的前 48 位是毫秒时间戳，同一毫秒内按序号递增，所以按生成顺序有序且不会重复，适合做数据库主键。
        </p>
      </section>

      <section className="ip-card">
        <h2 className="ip-title">随机字符串 / 密码</h2>
        <div className="form-grid">
          <label className="field-block">
            长度（{STRING_MIN_LENGTH}–{STRING_MAX_LENGTH}）
            <input
              value={lengthText}
              inputMode="numeric"
              spellCheck={false}
              onChange={(event) => setLengthText(event.target.value)}
            />
          </label>
        </div>

        <div className={styles.checkGrid}>
          {CHARSET_FIELDS.map((field) => (
            <label className={styles.check} key={field.key} title={field.hint}>
              <input
                type="checkbox"
                checked={charset[field.key]}
                onChange={() => toggle(field.key)}
              />
              <span>{field.label}</span>
            </label>
          ))}
        </div>

        <div className="toolbar">
          <button type="button" className="btn btn-primary" onClick={generateText}>
            生成
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => void copy('text', value)}
            disabled={value === ''}
          >
            {copyLabel(state, 'text')}
          </button>
        </div>

        {value !== '' && <p className={styles.value}>{value}</p>}
        <p className={infoKind ? `status ${infoKind}` : 'status'} role="status">
          {info}
        </p>
      </section>
    </>
  );
}

function QrPanel() {
  const { state, copy } = useCopy();
  const [text, setText] = useState('https://example.com');
  const [dark, setDark] = useState('#000000');
  const [light, setLight] = useState('#ffffff');
  const [level, setLevel] = useState<QrLevel>('M');
  const [marginText, setMarginText] = useState('4');
  const [sizeText, setSizeText] = useState('256');
  const [result, setResult] = useState<QrResult | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [decoded, setDecoded] = useState('');
  const [decodeError, setDecodeError] = useState('');
  const [decoding, setDecoding] = useState(false);
  const [camera, setCamera] = useState<'off' | 'starting' | 'on'>('off');
  const [cameraError, setCameraError] = useState('');
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const frameRef = useRef<number | null>(null);

  // 参数或内容变化后重新生成，参数非法时不生成
  useEffect(() => {
    const options: QrOptions = {
      text,
      level,
      margin: parseIntField(marginText),
      size: parseIntField(sizeText),
      dark,
      light
    };
    const problem = validateQrOptions(options);
    if (problem !== null) {
      setResult(null);
      setError(problem);
      return;
    }
    let cancelled = false;
    generateQr(options).then(
      (next) => {
        if (cancelled) return;
        setResult(next);
        setError('');
      },
      (cause: unknown) => {
        if (cancelled) return;
        setResult(null);
        setError(qrErrorText(cause));
      }
    );
    return () => {
      cancelled = true;
    };
  }, [text, level, marginText, sizeText, dark, light]);

  // 停止所有轨道并取消抽帧，组件卸载时也要执行
  function releaseCamera() {
    if (frameRef.current !== null) {
      window.cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    }
    const stream = streamRef.current;
    streamRef.current = null;
    if (stream) stream.getTracks().forEach((track) => track.stop());
    const video = videoRef.current;
    if (video) video.srcObject = null;
  }

  function stopCamera() {
    releaseCamera();
    setCamera('off');
  }

  function scan() {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || streamRef.current === null) return;
    let found: string | null = null;
    try {
      found = decodeVideoFrame(video, canvas);
    } catch {
      stopCamera();
      setCameraError('摄像头画面读取失败，请重试。');
      return;
    }
    if (found !== null && found !== '') {
      setDecoded(found);
      setDecodeError('');
      stopCamera();
      return;
    }
    frameRef.current = window.requestAnimationFrame(scan);
  }

  async function startCamera() {
    setCameraError('');
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      setCameraError('当前浏览器或环境不支持摄像头访问，需要在 HTTPS 或 localhost 下打开。');
      return;
    }
    setCamera('starting');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
        audio: false
      });
      const video = videoRef.current;
      if (!video) {
        stream.getTracks().forEach((track) => track.stop());
        setCamera('off');
        return;
      }
      streamRef.current = stream;
      video.srcObject = stream;
      await video.play();
      setCamera('on');
      scan();
    } catch (cause: unknown) {
      releaseCamera();
      setCamera('off');
      setCameraError(cameraErrorText(cause));
    }
  }

  useEffect(() => releaseCamera, []);

  async function handleFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    // 清空后可以重复选择同一张图片
    event.target.value = '';
    if (!file) return;
    setDecoding(true);
    setDecodeError('');
    try {
      setDecoded(await decodeImageFile(file));
    } catch (cause: unknown) {
      setDecoded('');
      setDecodeError(cause instanceof Error ? cause.message : '图片解析失败，请换一张图片试试。');
    } finally {
      setDecoding(false);
    }
  }

  function downloadPng() {
    if (!result) return;
    try {
      downloadBlob(dataUrlToBlob(result.png), 'qrcode.png');
      setNotice('已开始下载 qrcode.png。');
    } catch {
      setNotice('');
      setError('下载失败，请重试。');
    }
  }

  function downloadSvg() {
    if (!result) return;
    try {
      downloadBlob(new Blob([result.svg], { type: 'image/svg+xml' }), 'qrcode.svg');
      setNotice('已开始下载 qrcode.svg。');
    } catch {
      setNotice('');
      setError('下载失败，请重试。');
    }
  }

  const levelHint = QR_LEVELS.find((item) => item.value === level)?.hint ?? '';
  const size = parseIntField(sizeText);

  return (
    <>
      <section className="ip-card">
        <h2 className="ip-title">生成二维码</h2>
        <label className="field-block">
          内容
          <textarea
            value={text}
            placeholder="文本、网址、Wi-Fi 信息等"
            spellCheck={false}
            onChange={(event) => setText(event.target.value)}
          />
        </label>

        <div className="form-grid">
          <label className="field-block">
            前景色
            <span className="color-row">
              <input
                type="color"
                value={dark}
                onChange={(event) => setDark(event.target.value)}
              />
              <span className={styles.mono}>{dark}</span>
            </span>
          </label>
          <label className="field-block">
            背景色
            <span className="color-row">
              <input
                type="color"
                value={light}
                onChange={(event) => setLight(event.target.value)}
              />
              <span className={styles.mono}>{light}</span>
            </span>
          </label>
          <label className="field-block">
            纠错等级
            <select
              value={level}
              onChange={(event) => setLevel(event.target.value as QrLevel)}
            >
              {QR_LEVELS.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>
            <span className="field-hint">{levelHint}</span>
          </label>
          <label className="field-block">
            边距（{QR_MIN_MARGIN}–{QR_MAX_MARGIN} 个模块）
            <input
              value={marginText}
              inputMode="numeric"
              spellCheck={false}
              onChange={(event) => setMarginText(event.target.value)}
            />
          </label>
          <label className="field-block">
            尺寸（{QR_MIN_SIZE}–{QR_MAX_SIZE} 像素）
            <input
              value={sizeText}
              inputMode="numeric"
              spellCheck={false}
              onChange={(event) => setSizeText(event.target.value)}
            />
            <span className="field-hint">内容很长时，图案会变密，尺寸太小时可能扫不出来</span>
          </label>
        </div>

        {error !== '' && (
          <p className="status error" role="status">
            {error}
          </p>
        )}

        {error === '' && result && (
          <>
            <div className={styles.stage}>
              <img
                className={styles.preview}
                src={result.png}
                alt="二维码预览"
                width={Number.isNaN(size) ? undefined : size}
                height={Number.isNaN(size) ? undefined : size}
              />
            </div>
            <div className={`toolbar ${styles.actions}`}>
              <button type="button" className="btn btn-primary" onClick={downloadPng}>
                下载 PNG
              </button>
              <button type="button" className="btn" onClick={downloadSvg}>
                下载 SVG
              </button>
              <button type="button" className="btn" onClick={() => void copy('text', text)}>
                {copyLabel(state, 'text', '复制内容')}
              </button>
              <button type="button" className="btn" onClick={() => void copy('svg', result.svg)}>
                {copyLabel(state, 'svg', '复制 SVG 代码')}
              </button>
            </div>
            {notice !== '' && (
              <p className="status ok" role="status">
                {notice}
              </p>
            )}
            <div className="command">
              <div className="command-head">
                <h3 className="command-title">SVG 代码</h3>
              </div>
              <pre className={`command-code ${styles.code}`}>{result.svg}</pre>
            </div>
          </>
        )}
      </section>

      <section className="ip-card">
        <h2 className="ip-title">解析二维码</h2>
        <label className="upload">
          <input type="file" accept="image/*" onChange={handleFile} />
          <span className="upload-title">点击选择二维码图片</span>
          <span className="upload-hint">支持 PNG、JPG 等常见图片，识别只在本机完成</span>
        </label>

        <div className="toolbar">
          {camera === 'on' ? (
            <button type="button" className="btn btn-danger" onClick={stopCamera}>
              停止摄像头
            </button>
          ) : (
            <button
              type="button"
              className="btn"
              onClick={() => void startCamera()}
              disabled={camera === 'starting'}
            >
              {camera === 'starting' ? '正在开启…' : '用摄像头扫描'}
            </button>
          )}
          {decoded !== '' && (
            <button type="button" className="btn" onClick={() => setDecoded('')}>
              清空结果
            </button>
          )}
        </div>

        <video
          ref={videoRef}
          className={camera === 'on' ? styles.video : styles.hidden}
          playsInline
          muted
        />
        <canvas ref={canvasRef} className={styles.hidden} />

        {cameraError !== '' && (
          <p className="status error" role="status">
            {cameraError}
          </p>
        )}
        {camera === 'on' && <p className="status">把二维码对准摄像头，识别成功后会自动停止。</p>}
        {decoding && <p className="status">正在识别…</p>}
        {decodeError !== '' && (
          <p className="status error" role="status">
            {decodeError}
          </p>
        )}

        {decoded !== '' && (
          <>
            <label className="field-block">
              识别结果
              <textarea readOnly value={decoded} spellCheck={false} />
            </label>
            <div className={`toolbar ${styles.actions}`}>
              <button type="button" className="btn" onClick={() => void copy('decoded', decoded)}>
                {copyLabel(state, 'decoded')}
              </button>
            </div>
          </>
        )}
      </section>
    </>
  );
}

function GitignorePanel() {
  const { state, copy } = useCopy();
  const [selected, setSelected] = useState<string[]>(DEFAULT_TEMPLATE_IDS);
  const result = useMemo(() => buildGitignore(selected), [selected]);
  const groups = useMemo(
    () =>
      GITIGNORE_GROUPS.map((title) => ({
        title,
        templates: GITIGNORE_TEMPLATES.filter((template) => template.group === title)
      })),
    []
  );

  function toggle(id: string) {
    setSelected((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id]
    );
  }

  return (
    <section className="ip-card">
      <h2 className="ip-title">.gitignore 生成</h2>
      <p className={`ip-note ${styles.noteTop}`}>
        勾选语言与工具，重复的规则只保留一条。输出按勾选顺序排列，取反规则（如 !.env.example）保持在模板里原有的位置。
      </p>

      {groups.map((group) => (
        <div key={group.title}>
          <h3 className="group-title">{group.title}</h3>
          <div className={styles.checkGrid}>
            {group.templates.map((template) => (
              <label className={styles.check} key={template.id}>
                <input
                  type="checkbox"
                  checked={selected.includes(template.id)}
                  onChange={() => toggle(template.id)}
                />
                <span>{template.label}</span>
              </label>
            ))}
          </div>
        </div>
      ))}

      <div className="toolbar">
        <button
          type="button"
          className="btn btn-small"
          onClick={() => setSelected(GITIGNORE_TEMPLATES.map((template) => template.id))}
        >
          全选
        </button>
        <button type="button" className="btn btn-small" onClick={() => setSelected([])}>
          清空
        </button>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => void copy('gitignore', result.text)}
          disabled={result.text === ''}
        >
          {copyLabel(state, 'gitignore', '复制全部')}
        </button>
        <button
          type="button"
          className="btn"
          onClick={() => downloadText(result.text, '.gitignore')}
          disabled={result.text === ''}
        >
          下载 .gitignore
        </button>
      </div>

      <p className="status" role="status">
        {selected.length === 0
          ? '还没有勾选任何模板。'
          : `已选 ${selected.length} 个模板，共 ${result.count} 条规则` +
            (result.duplicates > 0 ? `，去掉 ${result.duplicates} 条重复。` : '。')}
      </p>

      <textarea
        className={`${styles.list} ${styles.tall}`}
        readOnly
        value={result.text}
        aria-label=".gitignore 内容"
        spellCheck={false}
      />
    </section>
  );
}

function CronPanel() {
  const { state: copyState, copy } = useCopy();
  const [expression, setExpression] = useState('0 9 * * *');
  const [countText, setCountText] = useState('5');
  const parsed = useMemo(() => parseCron(expression), [expression]);
  const description = useMemo(
    () => (parsed.ok ? describeCron(parsed.fields) : null),
    [parsed]
  );
  const count = parseCount(countText, CRON_MIN_COUNT, CRON_MAX_COUNT);
  const runs = useMemo(() => {
    if (!parsed.ok || count === null) return null;
    return nextRuns(parsed.fields, count, new Date());
  }, [parsed, count]);
  const zone = useMemo(() => timezoneText(), []);

  return (
    <section className="ip-card">
      <h2 className="ip-title">Cron 表达式</h2>
      <div className="form-grid">
        <label className="field-block field-wide">
          表达式（分 时 日 月 周）
          <input
            value={expression}
            spellCheck={false}
            placeholder="例如 0 9 * * 1-5"
            onChange={(event) => setExpression(event.target.value)}
          />
          <span className="field-hint">
            支持 *、范围（1-5）、列表（1,3,5）、步长（*/5、9-18/2）以及 JAN–DEC、SUN–SAT 写法
          </span>
        </label>
        <label className="field-block">
          列出未来几次（{CRON_MIN_COUNT}–{CRON_MAX_COUNT}）
          <input
            value={countText}
            inputMode="numeric"
            spellCheck={false}
            onChange={(event) => setCountText(event.target.value)}
          />
          {count === null && (
            <span className="field-error">
              次数请输入 {CRON_MIN_COUNT}–{CRON_MAX_COUNT} 之间的整数。
            </span>
          )}
        </label>
      </div>

      <h3 className="group-title">常用示例</h3>
      <div className="toolbar">
        {CRON_EXAMPLES.map((example) => (
          <button
            type="button"
            className="btn btn-small"
            key={example.expr}
            title={example.expr}
            onClick={() => setExpression(example.expr)}
          >
            {example.label}
          </button>
        ))}
      </div>

      {!parsed.ok && (
        <p className="status error" role="status">
          {parsed.error}
        </p>
      )}

      {parsed.ok && description && (
        <>
          <p className="status ok" role="status">
            {description.summary}
          </p>
          <ul className="ip-list">
            {description.details.map((detail) => (
              <li className="time-row" key={detail.label}>
                <span className="time-label">{detail.label}</span>
                <span className="time-value">
                  {detail.text}
                  <span className="field-hint">取值：{detail.values}</span>
                </span>
              </li>
            ))}
          </ul>
        </>
      )}

      {parsed.ok && runs && (
        <>
          <h3 className="group-title">未来 {runs.dates.length} 次执行时间（{zone}）</h3>
          {runs.dates.length === 0 ? (
            <p className="status error">未来 5 年内都没有匹配的时间，请检查日与月的组合。</p>
          ) : (
            <ul className="ip-list">
              {runs.dates.map((date, index) => (
                <li className="ip-row" key={date.getTime()}>
                  <code className="ip-value">{formatRun(date)}</code>
                  <span className="ip-meta">第 {index + 1} 次</span>
                  <button
                    type="button"
                    className="btn btn-small"
                    onClick={() => void copy(`cron-${index}`, formatRun(date))}
                  >
                    {copyLabel(copyState, `cron-${index}`)}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {runs.limited && runs.dates.length > 0 && count !== null && (
            <p className="ip-note">5 年内只找到 {runs.dates.length} 次，没有凑够 {count} 次。</p>
          )}
        </>
      )}

      <p className="ip-note">
        时间按浏览器所在时区计算。日和周同时被限定时按「或」匹配，例如 0 0 1 * 1 表示每月 1 日或每周一。
      </p>
    </section>
  );
}

function flipPerm(perm: Perm, key: PermKey): Perm {
  return {
    read: key === 'read' ? !perm.read : perm.read,
    write: key === 'write' ? !perm.write : perm.write,
    execute: key === 'execute' ? !perm.execute : perm.execute
  };
}

function ChmodPanel() {
  const { state, copy } = useCopy();
  const [mode, setMode] = useState<ChmodMode>(DEFAULT_MODE);
  const [octalText, setOctalText] = useState(() => toOctal(DEFAULT_MODE));
  const [symbolicText, setSymbolicText] = useState(() => toSymbolic(DEFAULT_MODE));
  const [octalError, setOctalError] = useState('');
  const [symbolicError, setSymbolicError] = useState('');

  /** 用一份权限同时刷新八进制与符号两个输入框 */
  function apply(next: ChmodMode) {
    setMode(next);
    setOctalText(toOctal(next));
    setSymbolicText(toSymbolic(next));
    setOctalError('');
    setSymbolicError('');
  }

  function onOctalChange(value: string) {
    setOctalText(value);
    const result = parseOctal(value);
    if (result.ok) {
      setMode(result.mode);
      setSymbolicText(toSymbolic(result.mode));
      setOctalError('');
      setSymbolicError('');
    } else {
      setOctalError(result.error);
    }
  }

  function onSymbolicChange(value: string) {
    setSymbolicText(value);
    const result = parseSymbolic(value);
    if (result.ok) {
      setMode(result.mode);
      setOctalText(toOctal(result.mode));
      setSymbolicError('');
      setOctalError('');
    } else {
      setSymbolicError(result.error);
    }
  }

  function togglePerm(group: 'user' | 'group' | 'other', key: PermKey) {
    apply({
      ...mode,
      user: group === 'user' ? flipPerm(mode.user, key) : mode.user,
      group: group === 'group' ? flipPerm(mode.group, key) : mode.group,
      other: group === 'other' ? flipPerm(mode.other, key) : mode.other
    });
  }

  function toggleSpecial(key: 'setuid' | 'setgid' | 'sticky') {
    apply({
      ...mode,
      setuid: key === 'setuid' ? !mode.setuid : mode.setuid,
      setgid: key === 'setgid' ? !mode.setgid : mode.setgid,
      sticky: key === 'sticky' ? !mode.sticky : mode.sticky
    });
  }

  const command = toCommand(mode);

  return (
    <section className="ip-card">
      <h2 className="ip-title">Chmod 计算器</h2>
      <div className="form-grid">
        <label className="field-block">
          八进制
          <input
            value={octalText}
            inputMode="numeric"
            spellCheck={false}
            onChange={(event) => onOctalChange(event.target.value)}
          />
          {octalError !== '' ? (
            <span className="field-error">{octalError}</span>
          ) : (
            <span className="field-hint">3 或 4 位数字，例如 755、4755</span>
          )}
        </label>
        <label className="field-block">
          符号
          <input
            value={symbolicText}
            spellCheck={false}
            onChange={(event) => onSymbolicChange(event.target.value)}
          />
          {symbolicError !== '' ? (
            <span className="field-error">{symbolicError}</span>
          ) : (
            <span className="field-hint">9 个字符，例如 rwxr-xr-x</span>
          )}
        </label>
      </div>

      <div className={styles.perm}>
        <span className={styles.permLabel} />
        {PERM_BITS.map((bit) => (
          <span className={styles.permLabel} key={bit.key}>
            {bit.label}（{bit.char}）
          </span>
        ))}
        {PERM_GROUPS.map((group) => (
          <Fragment key={group.key}>
            <span>{group.label}</span>
            {PERM_BITS.map((bit) => (
              <label className={styles.check} key={bit.key}>
                <input
                  type="checkbox"
                  checked={mode[group.key][bit.key]}
                  onChange={() => togglePerm(group.key, bit.key)}
                />
                <span className={styles.mono}>{bit.char}</span>
              </label>
            ))}
          </Fragment>
        ))}
      </div>

      <div className={styles.checkGrid}>
        {SPECIAL_BITS.map((bit) => (
          <label className={styles.check} key={bit.key} title={bit.hint}>
            <input
              type="checkbox"
              checked={mode[bit.key]}
              onChange={() => toggleSpecial(bit.key)}
            />
            <span>{bit.label}</span>
          </label>
        ))}
      </div>

      <p className="status" role="status">
        {describeMode(mode)}
      </p>

      <div className="command">
        <div className="command-head">
          <h3 className="command-title">命令</h3>
          <button type="button" className="btn btn-small" onClick={() => void copy('chmod', command)}>
            {copyLabel(state, 'chmod')}
          </button>
        </div>
        <pre className="command-code">{command}</pre>
      </div>

      <h3 className="group-title">常用权限</h3>
      <div className="toolbar">
        {CHMOD_PRESETS.map((preset) => (
          <button
            type="button"
            className="btn btn-small"
            key={preset.value}
            onClick={() => {
              const result = parseOctal(preset.value);
              if (result.ok) apply(result.mode);
            }}
          >
            {preset.value} {preset.label}
          </button>
        ))}
      </div>

      <p className="ip-note">
        八进制的每一位是读 4、写 2、执行 1 相加；设置了 setuid、setgid 或 sticky 时会变成 4 位。符号写法里执行位为 s / S 表示
        setuid 或 setgid，t / T 表示 sticky（小写表示同时有执行权限）。
      </p>
    </section>
  );
}

function ReferencePanel() {
  const [query, setQuery] = useState('');
  const classes = useMemo(
    () =>
      HTTP_CLASSES.map((item) => ({
        title: item.title,
        items: filterByQuery(item.items, query, (entry) => [entry.code, entry.name, entry.desc])
      })).filter((item) => item.items.length > 0),
    [query]
  );
  const ports = useMemo(
    () => filterByQuery(PORTS, query, (entry) => [entry.port, entry.proto, entry.service, entry.desc]),
    [query]
  );
  const total = classes.reduce((sum, item) => sum + item.items.length, 0) + ports.length;

  return (
    <>
      <section className="ip-card">
        <h2 className="ip-title">搜索</h2>
        <label className="field-block">
          关键词
          <input
            value={query}
            placeholder="例如 404、重定向、redis、udp"
            spellCheck={false}
            onChange={(event) => setQuery(event.target.value)}
          />
          <span className="field-hint">多个关键词用空格分隔，需要全部命中</span>
        </label>
        <div className={`toolbar ${styles.actions}`}>
          <button type="button" className="btn btn-small" onClick={() => setQuery('')} disabled={query === ''}>
            清空
          </button>
        </div>
        <p className="status" role="status">
          {query.trim() === '' ? `共 ${total} 项。` : `「${query.trim()}」匹配到 ${total} 项。`}
        </p>
      </section>

      {total === 0 && <p className="status error">没有匹配的条目，请换个关键词试试。</p>}

      {classes.map((item) => (
        <section className="ip-card" key={item.title}>
          <h2 className="ip-title">HTTP 状态码 · {item.title}</h2>
          <ul className="ip-list">
            {item.items.map((entry) => (
              <li className="ip-row" key={entry.code}>
                <span className="ip-host">
                  {entry.code} {entry.name}
                </span>
                <span className="ip-text">{entry.desc}</span>
              </li>
            ))}
          </ul>
        </section>
      ))}

      {ports.length > 0 && (
        <section className="ip-card">
          <h2 className="ip-title">常用端口号</h2>
          <ul className="ip-list">
            {ports.map((entry) => (
              <li className="ip-row" key={entry.port}>
                <code className="ip-value">{entry.port}</code>
                <span className="ip-meta">{entry.proto}</span>
                <span className="ip-text">
                  {entry.service}：{entry.desc}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

export default function Generator() {
  usePageTitle('生成器');

  const [tab, setTab] = useState<TabId>('random');

  return (
    <Layout>
      <h1 className="page-title">生成器</h1>
      <p className="lead">
        随机值用浏览器的加密随机数生成，二维码、.gitignore、Cron、权限换算与速查表都在浏览器本地完成，数据不会上传。
      </p>

      <div className={styles.tabs} role="group" aria-label="生成器功能">
        {TABS.map((item) => (
          <button
            type="button"
            key={item.id}
            className={tab === item.id ? 'btn btn-small is-on' : 'btn btn-small'}
            aria-pressed={tab === item.id}
            onClick={() => setTab(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === 'random' && <RandomPanel />}
      {tab === 'qr' && <QrPanel />}
      {tab === 'gitignore' && <GitignorePanel />}
      {tab === 'cron' && <CronPanel />}
      {tab === 'chmod' && <ChmodPanel />}
      {tab === 'reference' && <ReferencePanel />}
    </Layout>
  );
}
