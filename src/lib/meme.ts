/**
 * 表情包文字的校验、排版和绘制，不依赖 React。
 * 字号、位置、宽度都用「相对图片的百分比」保存，绘制时再换算成像素。
 */

/** 图片边长超过这个值就先等比缩小再处理 */
export const MAX_SIDE = 4096;

/** 各数值字段的取值范围 */
export const LIMITS = {
  /** 字号，占图片短边的百分比 */
  size: { min: 1, max: 60 },
  /** 描边宽度，占字号的百分比 */
  strokeWidth: { min: 0, max: 30 },
  /** 旋转角度，度 */
  rotate: { min: -180, max: 180 },
  /** 不透明度，百分比 */
  opacity: { min: 5, max: 100 },
  /** 水平位置，占图片宽度的百分比 */
  x: { min: 0, max: 100 },
  /** 垂直位置，占图片高度的百分比 */
  y: { min: 0, max: 100 },
  /** 最大宽度，占图片宽度的百分比 */
  maxWidth: { min: 10, max: 100 }
};

export type NumericField = keyof typeof LIMITS;

export const NUMERIC_FIELDS: NumericField[] = [
  'size',
  'strokeWidth',
  'rotate',
  'opacity',
  'x',
  'y',
  'maxWidth'
];

const FIELD_LABELS: Record<NumericField, string> = {
  size: '字号',
  strokeWidth: '描边宽度',
  rotate: '旋转角度',
  opacity: '不透明度',
  x: '位置 X',
  y: '位置 Y',
  maxWidth: '最大宽度'
};

export type MemeFont = {
  id: string;
  label: string;
  /** 带系统回退的 font-family */
  family: string;
  weight: number;
};

/** 系统字体，最后一项是通用回退字体 */
export const FONTS: MemeFont[] = [
  {
    id: 'bold',
    label: '粗黑体',
    family: '"PingFang SC", "Microsoft YaHei", "Heiti SC", "Noto Sans CJK SC", sans-serif',
    weight: 700
  },
  {
    id: 'sans',
    label: '常规黑体',
    family: '"PingFang SC", "Microsoft YaHei", "Heiti SC", "Noto Sans CJK SC", sans-serif',
    weight: 400
  },
  {
    id: 'song',
    label: '宋体',
    family: '"Songti SC", "SimSun", "Noto Serif CJK SC", serif',
    weight: 400
  },
  {
    id: 'kai',
    label: '楷体',
    family: '"Kaiti SC", "KaiTi", "STKaiti", serif',
    weight: 400
  },
  {
    id: 'mono',
    label: '等宽',
    family: 'ui-monospace, SFMono-Regular, Menlo, Consolas, "Courier New", monospace',
    weight: 400
  }
];

export const DEFAULT_FONT_ID = 'bold';

/** 经典样式：白字黑描边 */
export const DEFAULT_STYLE = {
  fontId: DEFAULT_FONT_ID,
  size: '12',
  color: '#ffffff',
  stroke: '#000000',
  strokeWidth: '8',
  rotate: '0',
  opacity: '100',
  maxWidth: '90'
};

export function fontOf(id: string): MemeFont {
  return FONTS.find((font) => font.id === id) ?? FONTS[0];
}

/** 界面里直接编辑的段落：数值字段存成文本，方便校验用户输入 */
export type MemeDraft = {
  id: string;
  text: string;
  fontId: string;
  size: string;
  color: string;
  stroke: string;
  strokeWidth: string;
  rotate: string;
  opacity: string;
  x: string;
  y: string;
  maxWidth: string;
};

/** 校验通过、可以直接绘制的段落 */
export type MemeText = {
  id: string;
  text: string;
  font: MemeFont;
  size: number;
  color: string;
  stroke: string;
  strokeWidth: number;
  rotate: number;
  opacity: number;
  x: number;
  y: number;
  maxWidth: number;
};

export type FieldErrors = Partial<Record<NumericField, string>>;

export type DraftResult = {
  /** 有任何一项不合法时为 null */
  text: MemeText | null;
  errors: FieldErrors;
};

const COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;

function normalizeColor(value: string, fallback: string): string {
  const trimmed = value.trim();
  return COLOR_PATTERN.test(trimmed) ? trimmed.toLowerCase() : fallback;
}

/** 新建一段文字，默认居中、经典样式 */
export function createDraft(id: string, patch: Partial<MemeDraft> = {}): MemeDraft {
  return {
    id,
    text: '',
    ...DEFAULT_STYLE,
    x: '50',
    y: '50',
    ...patch
  };
}

/** 恢复默认样式，文字内容和位置不动 */
export function resetStyle(draft: MemeDraft): MemeDraft {
  return { ...draft, ...DEFAULT_STYLE };
}

function parseField(field: NumericField, raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === '') return null;
  const value = Number(trimmed);
  const { min, max } = LIMITS[field];
  if (!Number.isFinite(value) || value < min || value > max) return null;
  return value;
}

/** 逐项校验；不合法时 errors 里给出对应的中文提示 */
export function validateDraft(draft: MemeDraft): DraftResult {
  const errors: FieldErrors = {};
  const values: Partial<Record<NumericField, number>> = {};
  for (const field of NUMERIC_FIELDS) {
    const value = parseField(field, draft[field]);
    if (value === null) {
      const { min, max } = LIMITS[field];
      errors[field] = `${FIELD_LABELS[field]}请填 ${min} 到 ${max} 之间的数字。`;
    } else {
      values[field] = value;
    }
  }
  if (Object.keys(errors).length > 0) return { text: null, errors };
  return {
    text: {
      id: draft.id,
      text: draft.text,
      font: fontOf(draft.fontId),
      size: values.size as number,
      color: normalizeColor(draft.color, DEFAULT_STYLE.color),
      stroke: normalizeColor(draft.stroke, DEFAULT_STYLE.stroke),
      strokeWidth: values.strokeWidth as number,
      rotate: values.rotate as number,
      opacity: values.opacity as number,
      x: values.x as number,
      y: values.y as number,
      maxWidth: values.maxWidth as number
    },
    errors
  };
}

/** 一段文字排好后的位置和大小，单位都是图片像素 */
export type TextLayout = {
  id: string;
  /** 文字块中心 */
  cx: number;
  cy: number;
  /** 未旋转时的块宽高 */
  width: number;
  height: number;
  fontSize: number;
  lineHeight: number;
  /** 描边像素宽度 */
  strokeWidth: number;
  /** 旋转角度，度 */
  rotate: number;
  lines: string[];
};

const LINE_HEIGHT = 1.2;
// 这些标点不能出现在行首
const NO_LINE_START = '，。！？；：、）」』”’》〉…—～·,.;:!?)';
// 这些标点不能出现在行尾
const NO_LINE_END = '（「『“‘《〈(';
// 连续的这些字符算一个整体，不在中间断开
const WORD_CHAR = /[A-Za-z0-9_'\-.@#%&+=]/;

export function fontString(font: MemeFont, fontSize: number): string {
  return `${font.weight} ${fontSize}px ${font.family}`;
}

/** 把一段拆成可换行的最小单位；比最大宽度还长的整体按字符拆开 */
function splitTokens(
  context: CanvasRenderingContext2D,
  paragraph: string,
  maxWidth: number
): string[] {
  const tokens: string[] = [];
  let word = '';
  const flush = (): void => {
    if (word !== '') {
      tokens.push(word);
      word = '';
    }
  };
  for (const char of Array.from(paragraph)) {
    if (WORD_CHAR.test(char)) {
      word += char;
      continue;
    }
    flush();
    tokens.push(char);
  }
  flush();

  const pieces: string[] = [];
  for (const token of tokens) {
    if (context.measureText(token).width <= maxWidth) {
      pieces.push(token);
      continue;
    }
    for (const char of Array.from(token)) pieces.push(char);
  }
  return pieces;
}

/** 按最大宽度自动换行，保留输入里的换行 */
function wrapText(
  context: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const normalized = text
    .replace(/\r\n?/g, '\n')
    .replace(/^\n+|\n+$/g, '');
  if (normalized === '') return [''];

  const lines: string[] = [];
  for (const paragraph of normalized.split('\n')) {
    if (paragraph === '') {
      lines.push('');
      continue;
    }
    let line = '';
    for (const token of splitTokens(context, paragraph, maxWidth)) {
      const isSpace = token.trim() === '';
      if (line === '') {
        line = isSpace ? '' : token;
        continue;
      }
      if (context.measureText(line + token).width <= maxWidth) {
        line += token;
        continue;
      }
      // 行尾的空格直接丢掉，不带到下一行
      if (isSpace) {
        lines.push(line.trimEnd());
        line = '';
        continue;
      }
      const last = Array.from(line).pop() ?? '';
      if (NO_LINE_START.includes(token.charAt(0)) || NO_LINE_END.includes(last)) {
        line += token;
        continue;
      }
      lines.push(line.trimEnd());
      line = token;
    }
    lines.push(line.trimEnd());
  }
  return lines;
}

/** 排版一段文字；内容为空或全是空白时返回 null（不绘制） */
export function layoutText(
  context: CanvasRenderingContext2D,
  text: MemeText,
  imageWidth: number,
  imageHeight: number
): TextLayout | null {
  if (text.text.trim() === '') return null;
  const shortSide = Math.min(imageWidth, imageHeight);
  const fontSize = Math.max(1, (text.size / 100) * shortSide);
  const maxWidth = Math.max(1, (text.maxWidth / 100) * imageWidth);

  context.save();
  context.font = fontString(text.font, fontSize);
  const lines = wrapText(context, text.text, maxWidth);
  let width = 0;
  for (const line of lines) {
    width = Math.max(width, context.measureText(line).width);
  }
  context.restore();

  const lineHeight = fontSize * LINE_HEIGHT;
  return {
    id: text.id,
    cx: (text.x / 100) * imageWidth,
    cy: (text.y / 100) * imageHeight,
    width,
    height: lines.length * lineHeight,
    fontSize,
    lineHeight,
    strokeWidth: (text.strokeWidth / 100) * fontSize,
    rotate: text.rotate,
    lines
  };
}

/** 先描边再填充，整块围绕中心旋转，文字块在位置上垂直居中 */
function paintText(
  context: CanvasRenderingContext2D,
  text: MemeText,
  layout: TextLayout
): void {
  context.save();
  context.translate(layout.cx, layout.cy);
  context.rotate((layout.rotate * Math.PI) / 180);
  context.globalAlpha = text.opacity / 100;
  context.font = fontString(text.font, layout.fontSize);
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.lineJoin = 'round';

  const top = -layout.height / 2 + layout.lineHeight / 2;
  if (layout.strokeWidth > 0) {
    context.strokeStyle = text.stroke;
    context.lineWidth = layout.strokeWidth;
    layout.lines.forEach((line, index) => {
      context.strokeText(line, 0, top + index * layout.lineHeight);
    });
  }
  context.fillStyle = text.color;
  layout.lines.forEach((line, index) => {
    context.fillText(line, 0, top + index * layout.lineHeight);
  });
  context.restore();
}

/** 依次绘制各段文字，返回实际画出来的排版结果（按绘制顺序） */
export function drawMemeTexts(
  context: CanvasRenderingContext2D,
  texts: MemeText[],
  imageWidth: number,
  imageHeight: number
): TextLayout[] {
  const layouts: TextLayout[] = [];
  for (const text of texts) {
    const layout = layoutText(context, text, imageWidth, imageHeight);
    if (!layout) continue;
    paintText(context, text, layout);
    layouts.push(layout);
  }
  return layouts;
}

export type MemeSource = {
  canvas: HTMLCanvasElement;
  /** 处理和导出的尺寸 */
  width: number;
  height: number;
  /** 文件里的原始尺寸 */
  originalWidth: number;
  originalHeight: number;
  /** 是否因为超过 MAX_SIDE 被缩小过 */
  scaled: boolean;
};

/** 把读入的图片画到工作画布上；边长超过 MAX_SIDE 先等比缩小 */
export function prepareSource(image: HTMLImageElement): MemeSource {
  const originalWidth = image.naturalWidth;
  const originalHeight = image.naturalHeight;
  if (!originalWidth || !originalHeight) {
    throw new Error('图片无法读取，请换一张试试');
  }
  const longest = Math.max(originalWidth, originalHeight);
  const ratio = longest > MAX_SIDE ? MAX_SIDE / longest : 1;
  const width = Math.max(1, Math.round(originalWidth * ratio));
  const height = Math.max(1, Math.round(originalHeight * ratio));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('浏览器不支持 Canvas');
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  context.drawImage(image, 0, 0, width, height);

  return { canvas, width, height, originalWidth, originalHeight, scaled: ratio < 1 };
}

/** 按原图分辨率重画整张表情包，返回各段文字的排版结果 */
export function renderMeme(
  target: HTMLCanvasElement,
  source: MemeSource,
  texts: MemeText[]
): TextLayout[] {
  const context = target.getContext('2d');
  if (!context) throw new Error('浏览器不支持 Canvas');
  if (target.width !== source.width) target.width = source.width;
  if (target.height !== source.height) target.height = source.height;
  context.clearRect(0, 0, source.width, source.height);
  context.drawImage(source.canvas, 0, 0);
  return drawMemeTexts(context, texts, source.width, source.height);
}

/** 找出坐标处最上层的文字段；没有命中返回 null */
export function hitTestLayouts(
  layouts: TextLayout[],
  x: number,
  y: number
): TextLayout | null {
  for (let index = layouts.length - 1; index >= 0; index -= 1) {
    const layout = layouts[index];
    const dx = x - layout.cx;
    const dy = y - layout.cy;
    const radians = (layout.rotate * Math.PI) / 180;
    // 换算到文字块未旋转时的本地坐标
    const localX = dx * Math.cos(radians) + dy * Math.sin(radians);
    const localY = -dx * Math.sin(radians) + dy * Math.cos(radians);
    const padding = Math.max(8, layout.fontSize * 0.15);
    if (
      Math.abs(localX) <= layout.width / 2 + padding &&
      Math.abs(localY) <= layout.height / 2 + padding
    ) {
      return layout;
    }
  }
  return null;
}

/** 把百分比限制在 0 到 100，保留一位小数 */
export function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 50;
  return Math.round(Math.min(100, Math.max(0, value)) * 10) / 10;
}

export function canvasToPng(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    try {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error('生成 PNG 失败，可能是图片尺寸过大'));
      }, 'image/png');
    } catch {
      reject(new Error('生成 PNG 失败，请重试'));
    }
  });
}

/**
 * 把画布写成 PNG 放进剪贴板。
 * 只有安全上下文（https 或 localhost）且浏览器支持时才能用，失败时抛出带中文说明的错误。
 */
export function copyPngToClipboard(canvas: HTMLCanvasElement): Promise<void> {
  if (!window.isSecureContext) {
    return Promise.reject(
      new Error('当前页面不是安全上下文，浏览器不允许写入剪贴板，请改用「下载 PNG」。')
    );
  }
  const clipboard = navigator.clipboard;
  if (!clipboard || typeof ClipboardItem === 'undefined') {
    return Promise.reject(
      new Error('当前浏览器不支持把图片复制到剪贴板，请改用「下载 PNG」。')
    );
  }
  // 先发起写入再等图片生成，避免部分浏览器因失去用户手势而拒绝
  const item = new ClipboardItem({ 'image/png': canvasToPng(canvas) });
  return clipboard.write([item]).catch(() => {
    throw new Error('复制失败，浏览器拒绝了写入剪贴板，请改用「下载 PNG」。');
  });
}
