import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type MouseEvent
} from 'react';
import Layout from '../components/Layout';
import { usePageTitle } from '../hooks/usePageTitle';
import { copyText } from '../lib/clipboard';
import {
  cssVariableBlock,
  evaluateContrast,
  formatCssVariables,
  formatHsl,
  formatHsv,
  formatHwb,
  formatLab,
  formatLch,
  formatOklch,
  formatRgb,
  gradientCss,
  harmonyColors,
  lightnessRamp,
  parseColor,
  parseHex,
  parseHslFunc,
  parseHsvFunc,
  parseHwbFunc,
  parseLabFunc,
  parseLchFunc,
  parseOklchFunc,
  parseRgbFunc,
  pixelAt,
  quantize,
  readableTextColor,
  rgbToHex,
  rgbToHsl,
  rgbToHsv,
  rgbToHwb,
  rgbToLab,
  rgbToLch,
  rgbToOklch,
  roundTripError,
  saturationRamp,
  simulateVision,
  splitColorList,
  tailwindConfig,
  tailwindScale,
  type DominantColor,
  type HarmonyKind,
  type ParsedColor,
  type Rgb,
  type VisionKind
} from '../lib/color';
import { loadImage, readImage, type PixelSource } from '../lib/pixel';
import styles from './ColorTool.module.css';

type TabId = 'convert' | 'contrast' | 'palette' | 'gradient' | 'image' | 'vision';

const TABS: Array<{ id: TabId; label: string }> = [
  { id: 'convert', label: '颜色转换' },
  { id: 'contrast', label: '对比度' },
  { id: 'palette', label: '调色板' },
  { id: 'gradient', label: '渐变' },
  { id: 'image', label: '图片取色' },
  { id: 'vision', label: '色盲模拟' }
];

type CopyState = { id: string; ok: boolean } | null;
type CopyApi = { copyState: CopyState; copy: (id: string, value: string) => void };
type Message = { text: string; kind: '' | 'ok' | 'error' };

const COLOR_PLACEHOLDER = '#3b82f6、rgb(59 130 246)、hsl(217 91% 60%)、red';

function copyLabel(copyState: CopyState, id: string, idle = '复制'): string {
  if (copyState?.id !== id) return idle;
  return copyState.ok ? '已复制' : '复制失败';
}

/** 统一的复制状态：哪个按钮刚复制过、成功还是失败 */
function useCopy(): CopyApi {
  const [copyState, setCopyState] = useState<CopyState>(null);
  const timer = useRef<number | null>(null);

  const copy = useCallback((id: string, value: string) => {
    void (async () => {
      let ok = true;
      try {
        await copyText(value);
      } catch {
        ok = false;
      }
      setCopyState({ id, ok });
      if (timer.current !== null) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setCopyState(null), 1500);
    })();
  }, []);

  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    },
    []
  );

  return { copyState, copy };
}

/** 颜色输入：取色器 + 文本框，文本框里可以写各种颜色写法 */
function ColorField({
  id,
  label,
  value,
  onChange,
  hint
}: {
  id: string;
  label: string;
  value: string;
  onChange: (next: string) => void;
  hint?: string;
}) {
  const parsed = value.trim() === '' ? null : parseColor(value);
  return (
    <div className={styles.colorField}>
      <label className={styles.colorLabel} htmlFor={id}>
        {label}
      </label>
      <div className="color-row">
        <input
          type="color"
          value={parsed ? rgbToHex(parsed.rgb) : '#000000'}
          aria-label={`${label}取色器`}
          onChange={(event) => onChange(event.target.value)}
        />
        <input
          id={id}
          className={styles.colorText}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={COLOR_PLACEHOLDER}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
        />
      </div>
      {value.trim() !== '' && !parsed && (
        <span className="field-error">无法识别这个颜色，请检查写法。</span>
      )}
      {hint && <span className="field-hint">{hint}</span>}
    </div>
  );
}

/** 色块按钮：点一下复制 HEX */
function Swatch({
  id,
  rgb,
  label,
  copy,
  copyState
}: {
  id: string;
  rgb: Rgb;
  label?: string;
  copy: CopyApi['copy'];
  copyState: CopyState;
}) {
  const hex = rgbToHex(rgb);
  return (
    <button
      type="button"
      className={styles.swatch}
      style={{ background: hex, color: readableTextColor(rgb) }}
      onClick={() => copy(id, hex)}
      title={`复制 ${hex}`}
    >
      <span>{hex}</span>
      <span className={styles.swatchLabel}>
        {copyState?.id === id ? (copyState.ok ? '已复制' : '复制失败') : (label ?? '复制')}
      </span>
    </button>
  );
}

/* ---------- 颜色转换 ---------- */

type FormatRowSpec = {
  id: string;
  label: string;
  value: string;
  parse: (text: string) => ParsedColor | null;
};

/** 一行可编辑的格式；失焦或回车时才换算，避免输入到一半被改写 */
function FormatRow({
  row,
  onCommit,
  copy,
  copyState
}: {
  row: FormatRowSpec;
  onCommit: (rgb: Rgb) => void;
  copy: CopyApi['copy'];
  copyState: CopyState;
}) {
  const [draft, setDraft] = useState(row.value);
  const [error, setError] = useState('');
  const lastValue = useRef(row.value);

  // 颜色从别处变了（取色器、另一行）才同步输入框；失焦时不要清掉刚提示的错误
  useEffect(() => {
    if (lastValue.current === row.value) return;
    lastValue.current = row.value;
    setDraft(row.value);
    setError('');
  }, [row.value]);

  function commit(): void {
    if (draft.trim() === '') {
      setDraft(row.value);
      setError('');
      return;
    }
    const parsed = row.parse(draft);
    if (!parsed) {
      setError(`${row.label} 写法不对，已恢复原值。`);
      setDraft(row.value);
      return;
    }
    setError('');
    onCommit(parsed.rgb);
  }

  return (
    <div className="time-row">
      <span className="time-label">{row.label}</span>
      <input
        className={styles.colorText}
        value={draft}
        aria-label={`${row.label} 写法`}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            commit();
          } else if (event.key === 'Escape') {
            setDraft(row.value);
            setError('');
          }
        }}
      />
      <button type="button" className="btn btn-small" onClick={() => copy(row.id, draft)}>
        {copyLabel(copyState, row.id)}
      </button>
      {error && <span className={styles.rowNote}>{error}</span>}
    </div>
  );
}

function ConvertPanel({ copy, copyState }: CopyApi) {
  const [text, setText] = useState('#3b82f6');
  const parsed = text.trim() === '' ? null : parseColor(text);
  const rgb = parsed ? parsed.rgb : null;
  const alpha = parsed ? parsed.alpha : 1;

  const rows: FormatRowSpec[] = rgb
    ? [
        { id: 'hex', label: 'HEX', value: rgbToHex(rgb), parse: parseHex },
        { id: 'rgb', label: 'RGB', value: formatRgb(rgb, alpha), parse: parseRgbFunc },
        { id: 'hsl', label: 'HSL', value: formatHsl(rgbToHsl(rgb), alpha), parse: parseHslFunc },
        { id: 'hsv', label: 'HSV', value: formatHsv(rgbToHsv(rgb)), parse: parseHsvFunc },
        { id: 'hwb', label: 'HWB', value: formatHwb(rgbToHwb(rgb), alpha), parse: parseHwbFunc },
        { id: 'lab', label: 'LAB', value: formatLab(rgbToLab(rgb)), parse: parseLabFunc },
        { id: 'lch', label: 'LCH', value: formatLch(rgbToLch(rgb)), parse: parseLchFunc },
        { id: 'oklch', label: 'OKLCH', value: formatOklch(rgbToOklch(rgb)), parse: parseOklchFunc }
      ]
    : [];

  const error = rgb ? roundTripError(rgb) : 0;
  const variables = rgb ? formatCssVariables(rgb) : '';

  return (
    <>
      <section className="time-card">
        <h2 className="time-title">输入颜色</h2>
        <ColorField
          id="convert-color"
          label="颜色"
          value={text}
          onChange={setText}
          hint="支持 HEX、rgb()、hsl()、hwb()、lab()、lch()、oklch() 和 CSS 颜色名（如 red、rebeccapurple）。"
        />
        {text.trim() === '' && <p className="status">请输入一个颜色。</p>}
        {text.trim() !== '' && !rgb && (
          <p className="status error">无法识别这个颜色，请检查写法。</p>
        )}
      </section>

      {rgb && (
        <section className="time-card">
          <h2 className="time-title">各格式写法</h2>
          <div
            className={styles.preview}
            style={{ background: rgbToHex(rgb), color: readableTextColor(rgb) }}
          >
            <span className={styles.previewHex}>{rgbToHex(rgb)}</span>
            <span className={styles.previewNote}>
              {alpha < 1 ? `不透明度 ${Math.round(alpha * 100)}% · ` : ''}
              往返误差 {error < 0.01 ? '小于 0.01' : error.toFixed(2)}（RGB 通道）
            </span>
          </div>
          {rows.map((row) => (
            <FormatRow
              key={row.id}
              row={row}
              onCommit={(next) => setText(rgbToHex(next))}
              copy={copy}
              copyState={copyState}
            />
          ))}
          <div className="time-row">
            <span className="time-label">CSS 变量</span>
            <code className="time-value">{variables.replace('\n', ' ')}</code>
            <button type="button" className="btn btn-small" onClick={() => copy('css-var', variables)}>
              {copyLabel(copyState, 'css-var')}
            </button>
          </div>
          <p className="ip-note">
            改任意一行（失焦或按回车）会按该写法重新换算其他格式。LAB、LCH、OKLCH 都按 D65 白点计算，HSV 不是 CSS
            写法，只在这页里用。
          </p>
        </section>
      )}
    </>
  );
}

/* ---------- 对比度 ---------- */

function ContrastPanel() {
  const [foreground, setForeground] = useState('#1f2937');
  const [background, setBackground] = useState('#ffffff');
  const fg = parseColor(foreground);
  const bg = parseColor(background);
  const result = fg && bg ? evaluateContrast(fg.rgb, bg.rgb) : null;
  const missing = foreground.trim() === '' || background.trim() === '';

  const checks = result
    ? [
        { id: 'aa-normal', label: 'AA 正文（4.5:1）', pass: result.aaNormal },
        { id: 'aa-large', label: 'AA 大字（3:1）', pass: result.aaLarge },
        { id: 'aaa-normal', label: 'AAA 正文（7:1）', pass: result.aaaNormal },
        { id: 'aaa-large', label: 'AAA 大字（4.5:1）', pass: result.aaaLarge }
      ]
    : [];

  return (
    <>
      <section className="time-card">
        <h2 className="time-title">前景色与背景色</h2>
        <div className="form-grid">
          <ColorField id="contrast-fg" label="前景色（文字）" value={foreground} onChange={setForeground} />
          <ColorField id="contrast-bg" label="背景色" value={background} onChange={setBackground} />
        </div>
        <div className="toolbar">
          <button
            type="button"
            className="btn"
            onClick={() => {
              setForeground(background);
              setBackground(foreground);
            }}
          >
            交换前景与背景
          </button>
        </div>
        {missing && <p className="status">请填写前景色和背景色。</p>}
        {!missing && !result && <p className="status error">前景色和背景色都要是能识别的颜色。</p>}
      </section>

      {result && fg && bg && (
        <section className="time-card">
          <h2 className="time-title">对比度</h2>
          <div className={styles.ratio}>
            <span className={styles.ratioValue}>{result.ratio.toFixed(2)} : 1</span>
            <span className={styles.ratioNote}>WCAG 2.1 对比度</span>
          </div>
          <ul className="ip-tags">
            {checks.map((check) => (
              <li key={check.id} className={check.pass ? 'ip-tag is-on' : 'ip-tag is-hit'}>
                {check.label}：{check.pass ? '达标' : '未达标'}
              </li>
            ))}
          </ul>
          <div className="time-row">
            <span className="time-label">APCA</span>
            <code className="time-value">Lc {Math.round(result.apca)}</code>
            <span className="time-label">仅供参考</span>
          </div>
          <p className="ip-note">
            APCA 是更贴近实际观感的对比度模型，Lc 的绝对值越大越清晰：正文一般建议 60 以上，小字建议 75
            以上。它还没有写进 WCAG 标准，只作参考。
          </p>
          <div
            className={styles.contrastPreview}
            style={{ background: rgbToHex(bg.rgb), color: rgbToHex(fg.rgb) }}
          >
            <p className={styles.contrastLarge}>大字标题示例 Aa 123</p>
            <p className={styles.contrastBody}>
              正文示例：这段文字用前景色写在背景色上，用来观察实际效果。The quick brown fox jumps over the lazy
              dog.
            </p>
          </div>
        </section>
      )}
    </>
  );
}

/* ---------- 调色板 ---------- */

const SCHEMES: Array<{ id: HarmonyKind; title: string; note: string }> = [
  { id: 'complementary', title: '互补', note: '色相相差 180°' },
  { id: 'adjacent', title: '邻近', note: '色相相差 30°' },
  { id: 'triadic', title: '三角', note: '色相相差 120°' },
  { id: 'tetradic', title: '四角', note: '色相相差 90°' },
  { id: 'monochromatic', title: '单色', note: '同一色相，明度不同' },
  { id: 'analogous', title: '类比', note: '色相相差 30°，共 5 色' }
];

function PalettePanel({ copy, copyState }: CopyApi) {
  const [baseText, setBaseText] = useState('#3b82f6');
  const [prefix, setPrefix] = useState('brand');
  const parsed = baseText.trim() === '' ? null : parseColor(baseText);
  const base = parsed ? parsed.rgb : null;

  const groups = base
    ? [
        ...SCHEMES.map((scheme) => ({
          id: scheme.id,
          title: scheme.title,
          note: scheme.note,
          colors: harmonyColors(base, scheme.id)
        })),
        { id: 'lightness', title: '明度梯度', note: '色相与饱和度不变', colors: lightnessRamp(base) },
        { id: 'saturation', title: '饱和度梯度', note: '色相与明度不变', colors: saturationRamp(base) }
      ]
    : [];

  const scale = base ? tailwindScale(base) : [];
  const variableText = base
    ? cssVariableBlock([
        { name: prefix, rgb: base },
        ...groups.flatMap((group) =>
          group.colors.map((rgb, index) => ({ name: `${prefix}-${group.id}-${index + 1}`, rgb }))
        )
      ])
    : '';
  const tailwindText = base ? tailwindConfig(prefix, scale) : '';

  return (
    <>
      <section className="time-card">
        <h2 className="time-title">基色</h2>
        <ColorField id="palette-base" label="基色" value={baseText} onChange={setBaseText} />
        <label className="field">
          变量名前缀
          <input
            className={styles.colorText}
            value={prefix}
            onChange={(event) => setPrefix(event.target.value)}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
          />
        </label>
        {!base && baseText.trim() === '' && <p className="status">请输入一个基色。</p>}
        {!base && baseText.trim() !== '' && (
          <p className="status error">无法识别这个基色，请检查写法。</p>
        )}
      </section>

      {base &&
        groups.map((group) => (
          <section key={group.id}>
            <h3 className="group-title">
              {group.title}
              <span className={styles.schemeNote}> · {group.note}</span>
            </h3>
            <ul className={styles.swatches}>
              {group.colors.map((rgb, index) => (
                <li key={`${group.id}-${index}`}>
                  <Swatch
                    id={`${group.id}-${index}`}
                    rgb={rgb}
                    copy={copy}
                    copyState={copyState}
                  />
                </li>
              ))}
            </ul>
          </section>
        ))}

      {base && (
        <section>
          <h3 className="group-title">
            50–950 色阶
            <span className={styles.schemeNote}> · 按 OKLCH 亮度分档</span>
          </h3>
          <ul className={styles.swatches}>
            {scale.map((item) => (
              <li key={item.step}>
                <Swatch
                  id={`scale-${item.step}`}
                  rgb={item.rgb}
                  label={String(item.step)}
                  copy={copy}
                  copyState={copyState}
                />
              </li>
            ))}
          </ul>

          <div className="command">
            <div className="command-head">
              <h3 className="command-title">CSS 变量</h3>
              <button type="button" className="btn btn-small" onClick={() => copy('palette-vars', variableText)}>
                {copyLabel(copyState, 'palette-vars')}
              </button>
            </div>
            <pre className="command-code">
              <code>{variableText}</code>
            </pre>
          </div>

          <div className="command">
            <div className="command-head">
              <h3 className="command-title">Tailwind 风格色阶</h3>
              <button
                type="button"
                className="btn btn-small"
                onClick={() => copy('palette-tailwind', tailwindText)}
              >
                {copyLabel(copyState, 'palette-tailwind')}
              </button>
            </div>
            <pre className="command-code">
              <code>{tailwindText}</code>
            </pre>
          </div>
          <p className="ip-note">点色块复制 HEX。上面的方案都按 HSL 色相生成，色阶按 OKLCH 生成。</p>
        </section>
      )}
    </>
  );
}

/* ---------- 渐变 ---------- */

type Stop = { id: number; text: string; position: number };

const INITIAL_STOPS: Stop[] = [
  { id: 1, text: '#3b82f6', position: 0 },
  { id: 2, text: '#f97316', position: 100 }
];

function GradientPanel({ copy, copyState }: CopyApi) {
  const [type, setType] = useState<'linear' | 'radial'>('linear');
  const [angle, setAngle] = useState(90);
  const [shape, setShape] = useState<'circle' | 'ellipse'>('circle');
  const [stops, setStops] = useState<Stop[]>(INITIAL_STOPS);
  const nextId = useRef(3);

  function updateStop(id: number, patch: Partial<Stop>): void {
    setStops((current) => current.map((stop) => (stop.id === id ? { ...stop, ...patch } : stop)));
  }

  function addStop(): void {
    setStops((current) => {
      if (current.length >= 12) return current;
      // 插在当前最大的空档中间，颜色沿用前一个色标
      const sorted = [...current].sort((a, b) => a.position - b.position);
      let position = 50;
      let gap = -1;
      let previous = 0;
      for (const stop of sorted) {
        if (stop.position - previous > gap) {
          gap = stop.position - previous;
          position = Math.round((previous + stop.position) / 2);
        }
        previous = stop.position;
      }
      if (100 - previous > gap) position = Math.round((previous + 100) / 2);
      const before = [...sorted].reverse().find((stop) => stop.position <= position);
      const id = nextId.current;
      nextId.current += 1;
      return [...current, { id, text: before ? before.text : '#ffffff', position }];
    });
  }

  function removeStop(id: number): void {
    setStops((current) => (current.length <= 2 ? current : current.filter((stop) => stop.id !== id)));
  }

  function spreadStops(): void {
    setStops((current) =>
      current.map((stop, index) => ({
        ...stop,
        position: Math.round((index * 1000) / Math.max(1, current.length - 1)) / 10
      }))
    );
  }

  function reverseStops(): void {
    setStops((current) =>
      [...current].reverse().map((stop) => ({ ...stop, position: Math.round((100 - stop.position) * 10) / 10 }))
    );
  }

  const parsedStops: Array<{ rgb: Rgb; position: number }> = [];
  const invalidIndexes: number[] = [];
  stops.forEach((stop, index) => {
    const parsed = stop.text.trim() === '' ? null : parseColor(stop.text);
    if (parsed) parsedStops.push({ rgb: parsed.rgb, position: stop.position });
    else invalidIndexes.push(index + 1);
  });

  const css =
    parsedStops.length === stops.length && stops.length >= 2
      ? gradientCss(type, angle, shape, parsedStops)
      : null;
  const declaration = css ? `background: ${css};` : '';

  return (
    <>
      <section className="time-card">
        <h2 className="time-title">渐变设置</h2>
        <div className="toolbar">
          <button
            type="button"
            className={type === 'linear' ? 'btn is-on' : 'btn'}
            aria-pressed={type === 'linear'}
            onClick={() => setType('linear')}
          >
            线性
          </button>
          <button
            type="button"
            className={type === 'radial' ? 'btn is-on' : 'btn'}
            aria-pressed={type === 'radial'}
            onClick={() => setType('radial')}
          >
            径向
          </button>
        </div>

        {type === 'linear' ? (
          <label className={styles.colorField}>
            <span className={styles.colorLabel}>角度：{angle}°</span>
            <input
              className={styles.range}
              type="range"
              min={0}
              max={360}
              step={1}
              value={angle}
              onChange={(event) => setAngle(Number(event.target.value))}
            />
          </label>
        ) : (
          <label className={styles.colorField}>
            <span className={styles.colorLabel}>形状</span>
            <select value={shape} onChange={(event) => setShape(event.target.value as 'circle' | 'ellipse')}>
              <option value="circle">圆形</option>
              <option value="ellipse">椭圆</option>
            </select>
          </label>
        )}

        {stops.map((stop, index) => {
          const parsed = stop.text.trim() === '' ? null : parseColor(stop.text);
          return (
            <div className={styles.stopRow} key={stop.id}>
              <input
                type="color"
                value={parsed ? rgbToHex(parsed.rgb) : '#000000'}
                aria-label={`色标 ${index + 1} 取色器`}
                onChange={(event) => updateStop(stop.id, { text: event.target.value })}
              />
              <input
                className={styles.colorText}
                value={stop.text}
                aria-label={`色标 ${index + 1} 颜色`}
                placeholder={COLOR_PLACEHOLDER}
                spellCheck={false}
                autoCapitalize="off"
                autoCorrect="off"
                onChange={(event) => updateStop(stop.id, { text: event.target.value })}
              />
              <input
                className={`${styles.colorText} ${styles.stopPosition}`}
                type="number"
                min={0}
                max={100}
                step={1}
                value={stop.position}
                aria-label={`色标 ${index + 1} 位置（百分比）`}
                onChange={(event) => {
                  const value = Number(event.target.value);
                  if (event.target.value === '' || !Number.isFinite(value)) return;
                  updateStop(stop.id, { position: Math.min(100, Math.max(0, value)) });
                }}
              />
              <button
                type="button"
                className="btn btn-small btn-danger"
                disabled={stops.length <= 2}
                onClick={() => removeStop(stop.id)}
              >
                删除
              </button>
            </div>
          );
        })}

        <div className="toolbar">
          <button type="button" className="btn" onClick={addStop} disabled={stops.length >= 12}>
            添加色标
          </button>
          <button type="button" className="btn" onClick={spreadStops}>
            均匀分布
          </button>
          <button type="button" className="btn" onClick={reverseStops}>
            反转
          </button>
          <button type="button" className="btn" onClick={() => setStops(INITIAL_STOPS)}>
            重置
          </button>
        </div>

        {invalidIndexes.length > 0 && (
          <p className="status error">
            第 {invalidIndexes.join('、')} 个色标的颜色无法识别。
          </p>
        )}
        {stops.length < 2 && <p className="status error">至少需要两个色标。</p>}
      </section>

      <section className="time-card">
        <h2 className="time-title">预览与代码</h2>
        {css ? (
          <div className={styles.gradientPreview} style={{ background: css }} role="img" aria-label="渐变预览" />
        ) : (
          <p className="status">色标都填好后显示预览。</p>
        )}
        <div className="command">
          <div className="command-head">
            <h3 className="command-title">CSS</h3>
            <button
              type="button"
              className="btn btn-small"
              disabled={!declaration}
              onClick={() => copy('gradient-css', declaration)}
            >
              {copyLabel(copyState, 'gradient-css')}
            </button>
          </div>
          <pre className="command-code">
            <code>{declaration || '（色标无效，暂不生成代码）'}</code>
          </pre>
        </div>
        <p className="ip-note">最多 12 个色标，位置按百分比填写。</p>
      </section>
    </>
  );
}

/* ---------- 图片取色 ---------- */

type LoadedImage = PixelSource & { name: string };

const COLOR_COUNTS = [4, 6, 8, 12, 16];

function ImagePanel({ copy, copyState }: CopyApi) {
  const [source, setSource] = useState<LoadedImage | null>(null);
  const [message, setMessage] = useState<Message>({ text: '', kind: '' });
  const [count, setCount] = useState(8);
  const [picked, setPicked] = useState<Rgb | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const dominant: DominantColor[] = useMemo(
    () => (source ? quantize(source.data, count) : []),
    [source, count]
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context || !source) return;
    canvas.width = source.width;
    canvas.height = source.height;
    const imageData = context.createImageData(source.width, source.height);
    imageData.data.set(source.data);
    context.putImageData(imageData, 0, 0);
  }, [source]);

  async function load(file: File): Promise<void> {
    if (!file.type.startsWith('image/')) {
      setMessage({ text: '请选择图片文件（PNG、JPG、WebP、SVG 等）。', kind: 'error' });
      return;
    }
    try {
      const image = await loadImage(file);
      const read = readImage(image);
      setSource({ ...read, name: file.name });
      setPicked(null);
      setMessage({
        text: `已载入 ${file.name}（${read.imageWidth}×${read.imageHeight}）。点击图片任意位置取色。`,
        kind: 'ok'
      });
    } catch (cause) {
      setSource(null);
      setMessage({
        text: cause instanceof Error ? cause.message : '图片读取失败，请换一张试试。',
        kind: 'error'
      });
    }
  }

  function handleFileChange(event: ChangeEvent<HTMLInputElement>): void {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) void load(file);
  }

  function handleDrop(event: DragEvent<HTMLLabelElement>): void {
    event.preventDefault();
    const file = event.dataTransfer.files?.[0];
    if (file) void load(file);
  }

  function handleCanvasClick(event: MouseEvent<HTMLCanvasElement>): void {
    const canvas = canvasRef.current;
    if (!canvas || !source) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const x = Math.floor(((event.clientX - rect.left) / rect.width) * source.width);
    const y = Math.floor(((event.clientY - rect.top) / rect.height) * source.height);
    const color = pixelAt(source.data, source.width, source.height, x, y);
    if (!color) {
      setMessage({ text: '这里没有颜色可取（可能是透明区域）。', kind: '' });
      return;
    }
    setPicked(color);
    setMessage({ text: `已取色 ${rgbToHex(color)}。`, kind: 'ok' });
  }

  const downscaled = source !== null && (source.width !== source.imageWidth || source.height !== source.imageHeight);
  const allHex = dominant.map((item) => rgbToHex(item.rgb)).join(', ');

  return (
    <>
      <section className="time-card">
        <h2 className="time-title">选择图片</h2>
        <label className="upload" onDragOver={(event) => event.preventDefault()} onDrop={handleDrop}>
          <input type="file" accept="image/*" onChange={handleFileChange} />
          <span className="upload-title">点击选择图片，或拖到这里</span>
          <span className="upload-hint">图片只在浏览器本地读取，不会上传</span>
        </label>
        {message.text && (
          <p
            className={message.kind ? `status ${message.kind}` : 'status'}
            role="status"
            aria-live="polite"
          >
            {message.text}
          </p>
        )}
        {source && (
          <div className={styles.canvasWrap}>
            <canvas
              ref={canvasRef}
              className={styles.canvas}
              onClick={handleCanvasClick}
              aria-label="图片预览，点击取色"
            />
          </div>
        )}
        {source && downscaled && (
          <p className="ip-note">
            图片较大，已缩到 {source.width}×{source.height} 后取色。
          </p>
        )}
      </section>

      {picked && (
        <section className="time-card">
          <h2 className="time-title">取到的颜色</h2>
          <div className={styles.pickedRow}>
            <span className={styles.pickedSwatch} style={{ background: rgbToHex(picked) }} />
            <code className={styles.pickedValue}>{rgbToHex(picked)}</code>
            <span className={styles.pickedValue}>{formatRgb(picked)}</span>
            <button type="button" className="btn btn-small" onClick={() => copy('picked', rgbToHex(picked))}>
              {copyLabel(copyState, 'picked')}
            </button>
          </div>
        </section>
      )}

      {source && (
        <section className="time-card">
          <h2 className="time-title">主色</h2>
          <label className="field">
            提取数量
            <select value={count} onChange={(event) => setCount(Number(event.target.value))}>
              {COLOR_COUNTS.map((value) => (
                <option key={value} value={value}>
                  {value} 色
                </option>
              ))}
            </select>
          </label>
          {dominant.length === 0 ? (
            <p className="status error">这张图里没有不透明的像素，提取不到主色。</p>
          ) : (
            <>
              <ul className={styles.swatches}>
                {dominant.map((item, index) => (
                  <li key={`${rgbToHex(item.rgb)}-${index}`}>
                    <Swatch
                      id={`dominant-${index}`}
                      rgb={item.rgb}
                      label={`${(item.ratio * 100).toFixed(1)}%`}
                      copy={copy}
                      copyState={copyState}
                    />
                  </li>
                ))}
              </ul>
              <div className="toolbar" style={{ marginTop: '12px' }}>
                <button type="button" className="btn btn-small" onClick={() => copy('dominant-all', allHex)}>
                  {copyLabel(copyState, 'dominant-all', '复制全部 HEX')}
                </button>
              </div>
              <p className="ip-note">
                占比按不透明像素统计。先用中位切分分组，再用 k-means 迭代几轮，相近的颜色会合并。
              </p>
            </>
          )}
        </section>
      )}
    </>
  );
}

/* ---------- 色盲模拟 ---------- */

const VISION_COLUMNS: Array<{ id: VisionKind | 'normal'; label: string }> = [
  { id: 'normal', label: '原始' },
  { id: 'protanopia', label: '红色盲' },
  { id: 'deuteranopia', label: '绿色盲' },
  { id: 'tritanopia', label: '蓝色盲' }
];

function VisionPanel({ copy, copyState }: CopyApi) {
  const [text, setText] = useState('#3b82f6');
  const [listText, setListText] = useState('');

  const tokens = splitColorList(listText);
  const usingList = tokens.length > 0;
  const items = (usingList ? tokens : [text.trim()])
    .filter((token) => token !== '')
    .map((token) => ({ token, parsed: parseColor(token) }));
  const invalid = items.filter((item) => item.parsed === null);
  const rows = items.filter((item) => item.parsed !== null);

  return (
    <>
      <section className="time-card">
        <h2 className="time-title">要模拟的颜色</h2>
        <ColorField id="vision-color" label="颜色" value={text} onChange={setText} />
        <label className="field-block">
          调色板（可选，每行一个颜色）
          <textarea
            className={styles.visionText}
            value={listText}
            onChange={(event) => setListText(event.target.value)}
            placeholder={'#3b82f6\n#f97316\nrgb(16 185 129)'}
            spellCheck={false}
          />
          <span className="field-hint">填了调色板就按调色板模拟，上面的单个颜色不再参与。</span>
        </label>
        {items.length === 0 && <p className="status">请输入一个颜色，或在下面填调色板。</p>}
        {invalid.length > 0 && (
          <p className="status error">
            无法识别：{invalid.map((item) => item.token).join('、')}
          </p>
        )}
      </section>

      {rows.length > 0 && (
        <section className="time-card">
          <h2 className="time-title">模拟结果</h2>
          <div className={styles.visionGrid}>
            {VISION_COLUMNS.map((column) => (
              <span className={styles.visionHead} key={column.id}>
                {column.label}
              </span>
            ))}
            {rows.flatMap((item, rowIndex) =>
              VISION_COLUMNS.map((column) => {
                const rgb = item.parsed ? item.parsed.rgb : { r: 0, g: 0, b: 0 };
                const shown = column.id === 'normal' ? rgb : simulateVision(rgb, column.id);
                return (
                  <Swatch
                    key={`${rowIndex}-${column.id}`}
                    id={`vision-${rowIndex}-${column.id}`}
                    rgb={shown}
                    label={column.label}
                    copy={copy}
                    copyState={copyState}
                  />
                );
              })
            )}
          </div>
          <p className="ip-note">
            用常见的 Machado 转换矩阵在线性光下计算，只是近似预览：每个人看到的颜色不同，屏幕和光线也有影响，
            做设计时请配合实际校验。
          </p>
        </section>
      )}
    </>
  );
}

/* ---------- 页面 ---------- */

export default function ColorTool() {
  usePageTitle('颜色工具');

  const [tab, setTab] = useState<TabId>('convert');
  const { copyState, copy } = useCopy();

  return (
    <Layout>
      <h1 className="page-title">颜色工具</h1>
      <p className="lead">
        颜色转换、对比度检查、调色板、渐变、图片取色和色盲模拟。颜色与图片都只在浏览器本地处理，不会上传。
      </p>

      <div className={styles.seg} role="group" aria-label="功能切换">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            className={item.id === tab ? `${styles.segBtn} ${styles.segOn}` : styles.segBtn}
            aria-pressed={item.id === tab}
            onClick={() => setTab(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === 'convert' && <ConvertPanel copy={copy} copyState={copyState} />}
      {tab === 'contrast' && <ContrastPanel />}
      {tab === 'palette' && <PalettePanel copy={copy} copyState={copyState} />}
      {tab === 'gradient' && <GradientPanel copy={copy} copyState={copyState} />}
      {tab === 'image' && <ImagePanel copy={copy} copyState={copyState} />}
      {tab === 'vision' && <VisionPanel copy={copy} copyState={copyState} />}
    </Layout>
  );
}
