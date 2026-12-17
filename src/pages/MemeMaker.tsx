import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type PointerEvent
} from 'react';
import Layout from '../components/Layout';
import { usePageTitle } from '../hooks/usePageTitle';
import { downloadBlob, fileBaseName, formatBytes } from '../lib/image';
import {
  canvasToPng,
  clampPercent,
  copyPngToClipboard,
  createDraft,
  FONTS,
  hitTestLayouts,
  LIMITS,
  MAX_SIDE,
  prepareSource,
  renderMeme,
  resetStyle,
  validateDraft,
  type FieldErrors,
  type MemeDraft,
  type MemeSource,
  type NumericField,
  type TextLayout
} from '../lib/meme';
import { loadImage } from '../lib/pixel';
import styles from './MemeMaker.module.css';

type Message = { text: string; kind: '' | 'ok' | 'error' };

/** 正在拖动的那段文字，以及落手时的信息 */
type Drag = {
  id: string;
  /** 落手时指针所在的图片坐标 */
  startX: number;
  startY: number;
  /** 落手时文字的位置百分比 */
  originX: number;
  originY: number;
};

const EMPTY: Message = { text: '', kind: '' };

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

/** 段落按钮上的简短说明 */
function summarize(text: string): string {
  const first = text.split('\n')[0].trim();
  if (first === '') return '（空）';
  return first.length > 10 ? `${first.slice(0, 10)}…` : first;
}

function NumberField({
  label,
  hint,
  field,
  value,
  error,
  onChange
}: {
  label: string;
  hint: string;
  field: NumericField;
  value: string;
  error: string | undefined;
  onChange: (next: string) => void;
}) {
  const { min, max } = LIMITS[field];
  return (
    <label className="field-block">
      {label}
      <input
        type="number"
        min={min}
        max={max}
        step="any"
        inputMode="decimal"
        value={value}
        aria-invalid={error ? true : undefined}
        onChange={(event) => onChange(event.target.value)}
      />
      {error ? (
        <span className="field-error">{error}</span>
      ) : (
        <span className="field-hint">{hint}</span>
      )}
    </label>
  );
}

export default function MemeMaker() {
  usePageTitle('表情包生成器');

  const [source, setSource] = useState<MemeSource | null>(null);
  const [fileName, setFileName] = useState('');
  const [drafts, setDrafts] = useState<MemeDraft[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [layouts, setLayouts] = useState<TextLayout[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message>(EMPTY);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dragRef = useRef<Drag | null>(null);
  const idRef = useRef(0);
  // 连续选图时，只认最后一次的结果
  const loadToken = useRef(0);

  const results = useMemo(() => drafts.map((draft) => validateDraft(draft)), [drafts]);
  const texts = useMemo(
    () => results.flatMap((result) => (result.text ? [result.text] : [])),
    [results]
  );

  const selectedIndex = drafts.findIndex((draft) => draft.id === selectedId);
  const selected = selectedIndex >= 0 ? drafts[selectedIndex] : null;
  const selectedErrors: FieldErrors = selectedIndex >= 0 ? results[selectedIndex].errors : {};

  const problems: string[] = [];
  results.forEach((result, index) => {
    const messages = Object.values(result.errors).filter((item): item is string =>
      Boolean(item)
    );
    if (messages.length > 0) {
      problems.push(`第 ${index + 1} 段：${messages.join('、')}`);
    }
  });

  const canExport = source !== null && !busy && problems.length === 0;

  // 参数、图片或文字变化后，按原图分辨率重画
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !source) return;
    try {
      setLayouts(renderMeme(canvas, source, texts));
    } catch (cause) {
      setMessage({ text: errorText(cause, '绘制失败，请换一张图片试试'), kind: 'error' });
    }
  }, [source, texts]);

  // 粘贴剪贴板里的图片
  useEffect(() => {
    function handlePaste(event: ClipboardEvent) {
      const data = event.clipboardData;
      if (!data) return;
      for (let index = 0; index < data.items.length; index += 1) {
        const item = data.items[index];
        if (item.kind === 'file' && item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) {
            event.preventDefault();
            void select(file);
          }
          return;
        }
      }
      // 正在输入框里粘贴文字时不打扰
      const target = event.target;
      if (target instanceof HTMLElement && target.closest('input, textarea')) return;
      if (data.files.length > 0) {
        setMessage({ text: '剪贴板里的不是图片，请复制一张图片后再粘贴。', kind: 'error' });
      }
    }
    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, []);

  function newId(): string {
    idRef.current += 1;
    return `meme-${idRef.current}`;
  }

  async function select(next: File | undefined | null) {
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
      const prepared = prepareSource(image);
      if (token !== loadToken.current) return;
      setSource(prepared);
      setFileName(next.name);
      dragRef.current = null;
      setMessage(
        prepared.scaled
          ? {
              text: `图片边长超过 ${MAX_SIDE} 像素，已等比缩小到 ${prepared.width}×${prepared.height}（原图 ${prepared.originalWidth}×${prepared.originalHeight}）后再处理。`,
              kind: ''
            }
          : {
              text: `已载入 ${next.name}（${prepared.width}×${prepared.height}）。`,
              kind: 'ok'
            }
      );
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

  function updateDraft(id: string, patch: Partial<MemeDraft>) {
    setDrafts((items) =>
      items.map((item) => (item.id === id ? { ...item, ...patch } : item))
    );
  }

  function addSegment() {
    const draft = createDraft(newId());
    setDrafts((items) => [...items, draft]);
    setSelectedId(draft.id);
    setMessage({ text: '已添加一段文字，填上内容后就会画到图片上。', kind: 'ok' });
  }

  function addClassic() {
    const top = createDraft(newId(), { text: '上文字', y: '12' });
    const bottom = createDraft(newId(), { text: '下文字', y: '88' });
    setDrafts((items) => [...items, top, bottom]);
    setSelectedId(top.id);
    setMessage({ text: '已添加「上文字」「下文字」两段，位置在顶部和底部居中。', kind: 'ok' });
  }

  function duplicate(targetId: string) {
    const index = drafts.findIndex((item) => item.id === targetId);
    if (index < 0) return;
    const original = drafts[index];
    const y = Number(original.y);
    const id = newId();
    const copy = createDraft(id, {
      ...original,
      id,
      y: Number.isFinite(y) ? String(clampPercent(y + 5)) : original.y
    });
    const next = drafts.slice();
    next.splice(index + 1, 0, copy);
    setDrafts(next);
    setSelectedId(copy.id);
    setMessage({ text: `已复制第 ${index + 1} 段，副本略微下移方便区分。`, kind: 'ok' });
  }

  function remove(id: string) {
    const index = drafts.findIndex((item) => item.id === id);
    setDrafts((items) => items.filter((item) => item.id !== id));
    if (id === selectedId) {
      const next = drafts[index + 1] ?? drafts[index - 1];
      setSelectedId(next ? next.id : '');
    }
    setMessage({ text: '已删除这段文字。', kind: '' });
  }

  function clearTexts() {
    if (drafts.length === 0) {
      setMessage({ text: '现在没有任何文字。', kind: '' });
      return;
    }
    setDrafts([]);
    setSelectedId('');
    setMessage({ text: '已清空所有文字。', kind: 'ok' });
  }

  function resetSelected() {
    if (!selected) return;
    updateDraft(selected.id, resetStyle(selected));
    setMessage({ text: '这一段已恢复默认样式，文字内容和位置不变。', kind: 'ok' });
  }

  function resetAll() {
    if (drafts.length === 0) {
      setMessage({ text: '还没有文字可以恢复默认样式。', kind: 'error' });
      return;
    }
    setDrafts((items) => items.map((item) => resetStyle(item)));
    setMessage({ text: '所有文字已恢复默认样式，文字内容和位置不变。', kind: 'ok' });
  }

  /** 屏幕坐标换算成图片坐标 */
  function imagePoint(event: PointerEvent<HTMLCanvasElement>): { x: number; y: number } | null {
    const canvas = canvasRef.current;
    if (!canvas || !source) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    return {
      x: ((event.clientX - rect.left) / rect.width) * source.width,
      y: ((event.clientY - rect.top) / rect.height) * source.height
    };
  }

  function handlePointerDown(event: PointerEvent<HTMLCanvasElement>) {
    if (event.button !== 0) return;
    const point = imagePoint(event);
    if (!point || !source) return;
    const hit = hitTestLayouts(layouts, point.x, point.y);
    if (!hit) return;
    const draft = drafts.find((item) => item.id === hit.id);
    if (!draft) return;
    const originX = Number(draft.x);
    const originY = Number(draft.y);
    if (!Number.isFinite(originX) || !Number.isFinite(originY)) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = { id: hit.id, startX: point.x, startY: point.y, originX, originY };
    setSelectedId(hit.id);
  }

  function handlePointerMove(event: PointerEvent<HTMLCanvasElement>) {
    const drag = dragRef.current;
    const point = imagePoint(event);
    if (!drag || !point || !source) return;
    updateDraft(drag.id, {
      x: String(clampPercent(drag.originX + ((point.x - drag.startX) / source.width) * 100)),
      y: String(clampPercent(drag.originY + ((point.y - drag.startY) / source.height) * 100))
    });
  }

  function handlePointerUp() {
    dragRef.current = null;
  }

  async function download() {
    const canvas = canvasRef.current;
    if (!canvas || !source) return;
    try {
      const blob = await canvasToPng(canvas);
      const name = `${fileBaseName(fileName)}-meme.png`;
      downloadBlob(blob, name);
      setMessage({
        text: `已开始下载 ${name}（${source.width}×${source.height}，${formatBytes(blob.size)}）。`,
        kind: 'ok'
      });
    } catch (cause) {
      setMessage({ text: errorText(cause, '导出失败，请重试'), kind: 'error' });
    }
  }

  async function copy() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    try {
      await copyPngToClipboard(canvas);
      setMessage({ text: '已复制到剪贴板，可以直接粘贴到聊天窗口。', kind: 'ok' });
    } catch (cause) {
      setMessage({ text: errorText(cause, '复制失败，请改用「下载 PNG」。'), kind: 'error' });
    }
  }

  const selectedLayout = selected
    ? layouts.find((layout) => layout.id === selected.id) ?? null
    : null;

  return (
    <Layout wide>
      <h1 className="page-title">表情包生成器</h1>
      <p className="lead">
        给图片加上多段文字，做成表情包。图片只在浏览器本地用 Canvas 处理，不会上传；刷新页面后一切清空。
      </p>

      <label className="upload" onDragOver={(event) => event.preventDefault()} onDrop={handleDrop}>
        <input type="file" accept="image/*" onChange={handleChange} />
        <span className="upload-title">点击选择图片，或拖到这里，也可以直接粘贴</span>
        <span className="upload-hint">
          {source
            ? `${fileName}（原始尺寸 ${source.originalWidth}×${source.originalHeight}）`
            : '支持 PNG、JPEG、WebP 等常见格式；复制图片后按 Ctrl+V / ⌘+V 也能载入'}
        </span>
      </label>

      <Status message={message} />

      {!source ? (
        <p className="status">请先选择一张图片，上面的功能才会出现。</p>
      ) : (
        <>
          <div className="toolbar">
            <button type="button" className="btn" onClick={addSegment}>
              添加文字
            </button>
            <button type="button" className="btn" onClick={addClassic}>
              添加上下文字
            </button>
            <button type="button" className="btn" onClick={clearTexts} disabled={drafts.length === 0}>
              清空所有文字
            </button>
            <button type="button" className="btn" onClick={resetAll} disabled={drafts.length === 0}>
              恢复默认样式
            </button>
            <button type="button" className="btn btn-primary" onClick={() => void download()} disabled={!canExport}>
              下载 PNG
            </button>
            <button type="button" className="btn" onClick={() => void copy()} disabled={!canExport}>
              复制到剪贴板
            </button>
          </div>

          {problems.length > 0 && (
            <p className="status error">
              {problems.join('；')}修正后才能导出。
            </p>
          )}

          <div className={styles.work}>
            <div>
              <span className="pane-label">预览</span>
              <div className={styles.stage}>
                <canvas
                  ref={canvasRef}
                  className={styles.canvas}
                  aria-label={`表情包预览，${source.width}×${source.height}`}
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerCancel={handlePointerUp}
                />
                {selectedLayout && (
                  <span
                    className={styles.selection}
                    style={{
                      left: `${(selectedLayout.cx / source.width) * 100}%`,
                      top: `${(selectedLayout.cy / source.height) * 100}%`,
                      width: `${(selectedLayout.width / source.width) * 100}%`,
                      height: `${(selectedLayout.height / source.height) * 100}%`,
                      transform: `translate(-50%, -50%) rotate(${selectedLayout.rotate}deg)`
                    }}
                  />
                )}
              </div>
              <p className="field-hint">
                按 {source.width}×{source.height} 绘制，屏幕上缩小显示，导出就是这个尺寸。在预览上按住文字拖动可以调整位置，点一下可以选中并编辑。
              </p>
            </div>

            <div>
              <span className="pane-label">文字段落</span>
              {drafts.length === 0 ? (
                <p className="status">还没有文字，点上面的「添加文字」或「添加上下文字」。</p>
              ) : (
                <div className={styles.segments}>
                  {drafts.map((draft, index) => (
                    <button
                      key={draft.id}
                      type="button"
                      className={draft.id === selectedId ? 'btn btn-small is-on' : 'btn btn-small'}
                      aria-pressed={draft.id === selectedId}
                      onClick={() => setSelectedId(draft.id)}
                    >
                      第 {index + 1} 段 · {summarize(draft.text)}
                    </button>
                  ))}
                </div>
              )}

              {selected && (
                <section className="time-card">
                  <h2 className="time-title">第 {selectedIndex + 1} 段文字</h2>
                  <div className="form-grid">
                    <label className="field-block field-wide">
                      内容（可多行）
                      <textarea
                        value={selected.text}
                        placeholder="留空则不绘制"
                        onChange={(event) => updateDraft(selected.id, { text: event.target.value })}
                      />
                    </label>

                    <label className="field-block">
                      字体
                      <select
                        value={selected.fontId}
                        onChange={(event) => updateDraft(selected.id, { fontId: event.target.value })}
                      >
                        {FONTS.map((font) => (
                          <option key={font.id} value={font.id}>
                            {font.label}
                          </option>
                        ))}
                      </select>
                      <span className="field-hint">都是系统字体，没装时会自动回退</span>
                    </label>

                    <NumberField
                      label="字号（%）"
                      hint={`图片短边的百分比，${LIMITS.size.min} 到 ${LIMITS.size.max}`}
                      field="size"
                      value={selected.size}
                      error={selectedErrors.size}
                      onChange={(next) => updateDraft(selected.id, { size: next })}
                    />

                    <label className="field-block">
                      颜色
                      <span className="color-row">
                        <input
                          type="color"
                          value={selected.color}
                          onChange={(event) => updateDraft(selected.id, { color: event.target.value })}
                        />
                        <span>{selected.color}</span>
                      </span>
                    </label>

                    <label className="field-block">
                      描边颜色
                      <span className="color-row">
                        <input
                          type="color"
                          value={selected.stroke}
                          onChange={(event) => updateDraft(selected.id, { stroke: event.target.value })}
                        />
                        <span>{selected.stroke}</span>
                      </span>
                    </label>

                    <NumberField
                      label="描边宽度（%）"
                      hint={`字号的百分比，${LIMITS.strokeWidth.min} 到 ${LIMITS.strokeWidth.max}，0 表示不描边`}
                      field="strokeWidth"
                      value={selected.strokeWidth}
                      error={selectedErrors.strokeWidth}
                      onChange={(next) => updateDraft(selected.id, { strokeWidth: next })}
                    />

                    <NumberField
                      label="旋转角度（°）"
                      hint={`${LIMITS.rotate.min} 到 ${LIMITS.rotate.max}，正数顺时针`}
                      field="rotate"
                      value={selected.rotate}
                      error={selectedErrors.rotate}
                      onChange={(next) => updateDraft(selected.id, { rotate: next })}
                    />

                    <NumberField
                      label="不透明度（%）"
                      hint={`${LIMITS.opacity.min} 到 ${LIMITS.opacity.max}`}
                      field="opacity"
                      value={selected.opacity}
                      error={selectedErrors.opacity}
                      onChange={(next) => updateDraft(selected.id, { opacity: next })}
                    />

                    <NumberField
                      label="最大宽度（%）"
                      hint={`图片宽度的百分比，${LIMITS.maxWidth.min} 到 ${LIMITS.maxWidth.max}，超出自动换行`}
                      field="maxWidth"
                      value={selected.maxWidth}
                      error={selectedErrors.maxWidth}
                      onChange={(next) => updateDraft(selected.id, { maxWidth: next })}
                    />

                    <NumberField
                      label="位置 X（%）"
                      hint="文字块中心，占图片宽度的百分比"
                      field="x"
                      value={selected.x}
                      error={selectedErrors.x}
                      onChange={(next) => updateDraft(selected.id, { x: next })}
                    />

                    <NumberField
                      label="位置 Y（%）"
                      hint="文字块中心，占图片高度的百分比"
                      field="y"
                      value={selected.y}
                      error={selectedErrors.y}
                      onChange={(next) => updateDraft(selected.id, { y: next })}
                    />
                  </div>

                  <div className="toolbar">
                    <button type="button" className="btn btn-small" onClick={() => duplicate(selected.id)}>
                      复制这一段
                    </button>
                    <button type="button" className="btn btn-small" onClick={resetSelected}>
                      恢复默认样式
                    </button>
                    <button
                      type="button"
                      className="btn btn-small btn-danger"
                      onClick={() => remove(selected.id)}
                    >
                      删除这一段
                    </button>
                  </div>
                </section>
              )}
            </div>
          </div>
        </>
      )}
    </Layout>
  );
}
