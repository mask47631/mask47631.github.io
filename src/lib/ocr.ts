/**
 * 离线 OCR 的纯逻辑：懒加载 tesseract.js、管理识别 worker、进度与错误提示。
 * 不依赖 React，页面只负责界面和状态。
 *
 * tesseract.js 本身在这里被动态 import()，只有真正开始识别时才下载。
 * 识别引擎（WebAssembly）、worker 脚本和语言包由它从公共 CDN 拉取并缓存。
 */

/** 支持的语言，对应 tesseract 的语言包代码 */
export type OcrLanguageCode = 'chi_sim' | 'eng' | 'chi_tra' | 'jpn';

export type OcrLanguage = {
  code: OcrLanguageCode;
  label: string;
};

export const OCR_LANGUAGES: OcrLanguage[] = [
  { code: 'chi_sim', label: '简体中文' },
  { code: 'eng', label: '英文' },
  { code: 'chi_tra', label: '繁体中文' },
  { code: 'jpn', label: '日文' }
];

export type OcrStage = 'loading' | 'recognizing';

export type OcrProgress = {
  stage: OcrStage;
  label: string;
  /** 整体进度，0 到 100 */
  percent: number;
};

export type OcrResult = {
  text: string;
  /** 平均置信度，0 到 100 */
  confidence: number;
  elapsedMs: number;
};

export type RecognizeOptions = {
  onProgress?: (progress: OcrProgress) => void;
  /** 取消识别 */
  signal?: AbortSignal;
};

/** 识别失败的原因分类，页面按它决定提示的措辞 */
export type OcrErrorKind = 'canceled' | 'timeout' | 'unsupported' | 'failed';

export class OcrError extends Error {
  readonly kind: OcrErrorKind;

  constructor(kind: OcrErrorKind, message: string) {
    super(message);
    this.name = 'OcrError';
    this.kind = kind;
  }
}

type TesseractModule = typeof import('tesseract.js');
type OcrWorker = Awaited<ReturnType<TesseractModule['createWorker']>>;

/** worker 进度回调的消息，这里只用到这两个字段 */
type WorkerMessage = { status: string; progress: number };

/** 首次使用要下载引擎和语言包，给足时间；卡住太久就放弃，免得页面一直转圈 */
const CREATE_TIMEOUT = 240_000;
const RECOGNIZE_TIMEOUT = 300_000;

// worker 的进度和错误回调在创建时就固定了，这里用可替换的转发函数对应每次操作
let onMessage: ((message: WorkerMessage) => void) | null = null;
let onFailure: ((message: string) => void) | null = null;
let cached: { key: string; worker: OcrWorker } | null = null;
let busy = false;
// 每次 stopOcr 递增，用来让创建途中被放弃的 worker 及时销毁
let generation = 0;

// tesseract.js 的进度状态，按先后顺序映射成整体进度
const STAGES: Array<{
  status: string;
  stage: OcrStage;
  label: string;
  from: number;
  span: number;
}> = [
  {
    status: 'initializing tesseract',
    stage: 'loading',
    label: '正在加载识别引擎（WebAssembly）',
    from: 0,
    span: 10
  },
  {
    status: 'loading language traineddata',
    stage: 'loading',
    label: '正在下载或读取语言包',
    from: 10,
    span: 40
  },
  {
    status: 'initializing api',
    stage: 'loading',
    label: '正在初始化识别引擎',
    from: 50,
    span: 5
  },
  {
    status: 'recognizing text',
    stage: 'recognizing',
    label: '正在识别文字',
    from: 55,
    span: 45
  }
];

const IMAGE_NAME = /\.(png|jpe?g|gif|webp|bmp|avif|tiff?)$/i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isTesseractModule(value: unknown): value is TesseractModule {
  return isRecord(value) && typeof value.createWorker === 'function';
}

function errorText(cause: unknown): string {
  let text = '';
  if (typeof cause === 'string') text = cause;
  else if (cause instanceof Error) text = cause.message;
  else if (isRecord(cause) && typeof cause.message === 'string') text = cause.message;
  // worker 常把错误转成 "Error: xxx" 这样的字符串，去掉前缀更好读
  return text.replace(/^Error:\s*/, '');
}

/** 文件是不是图片；剪贴板里粘进来的图片有时没有文件名，按扩展名兜底 */
export function isImageFile(file: File): boolean {
  if (file.type) return file.type.startsWith('image/');
  return IMAGE_NAME.test(file.name);
}

/** 识别结果对应的 txt 文件名 */
export function textFileName(imageName: string): string {
  const base = imageName.replace(/\.[^./\\]+$/, '').trim();
  return `${base || 'ocr'}.txt`;
}

// 汉字、假名、谚文与全角标点；识别结果里这些字符之间多出来的空格都是噪声
const CJK = '\\u3000-\\u303f\\u3040-\\u30ff\\u3400-\\u4dbf\\u4e00-\\u9fff\\uac00-\\ud7af\\uf900-\\ufaff\\uff00-\\uffef';
const CJK_GAP = new RegExp(`([${CJK}])[ \\t\\u3000]+(?=[${CJK}])`, 'g');

/**
 * 去掉汉字之间的多余空格。中文、日文识别结果常在每个字之间都插一个空格，
 * 直接复制不好用；英文单词之间、以及汉字与英文之间的空格保持原样，换行也不动。
 */
export function tidyCjkSpacing(text: string): string {
  return text.replace(CJK_GAP, '$1');
}

/** 把异常转成给用户看的中文提示 */
export function describeOcrError(cause: unknown): string {
  if (cause instanceof OcrError) return cause.message;
  const message = errorText(cause);
  if (/network|fetch|importscripts|response code|404|403|cors|certificate|load failed/i.test(message)) {
    return '无法下载识别引擎或语言包：公共 CDN 不可达，或网络已断开。首次使用需要联网，下载完成后会由浏览器缓存。';
  }
  return message ? `识别失败：${message}` : '识别失败，请重试。';
}

/** 用 Blob + <a download> 下载文本，地址用完即释放 */
export function downloadText(text: string, fileName: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function toProgress(message: WorkerMessage): OcrProgress | null {
  const item = STAGES.find((stage) => stage.status === message.status);
  if (!item) return null;
  const ratio = Number.isFinite(message.progress)
    ? Math.min(1, Math.max(0, message.progress))
    : 0;
  return {
    stage: item.stage,
    label: item.label,
    percent: Math.round(item.from + item.span * ratio)
  };
}

async function loadModule(): Promise<TesseractModule> {
  if (typeof Worker !== 'function' || typeof WebAssembly !== 'object') {
    throw new OcrError('unsupported', '当前浏览器不支持 Web Worker 或 WebAssembly，无法在本机识别。');
  }
  let imported: unknown;
  try {
    imported = await import('tesseract.js');
  } catch {
    throw new OcrError('failed', '识别引擎脚本加载失败，请刷新页面后重试。');
  }
  // CommonJS 模块经打包工具转换后，导出可能挂在 default 上
  if (isTesseractModule(imported)) return imported;
  if (isRecord(imported) && isTesseractModule(imported.default)) return imported.default;
  throw new OcrError('failed', '识别引擎加载失败：没有找到 createWorker。');
}

type Deadline = {
  signal: AbortSignal;
  /** 被中止时对应的错误 */
  reason: () => OcrError;
  dispose: () => void;
};

/** 超时或外部取消都变成同一个 signal，这样一个监听就能处理两种情况 */
function startDeadline(
  signal: AbortSignal | undefined,
  timeoutMs: number,
  timeoutText: string
): Deadline {
  const controller = new AbortController();
  let timedOut = false;
  const timer = window.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const cancel = () => controller.abort();
  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener('abort', cancel);
  }
  return {
    signal: controller.signal,
    reason: () =>
      timedOut ? new OcrError('timeout', timeoutText) : new OcrError('canceled', '识别已取消。'),
    dispose: () => {
      window.clearTimeout(timer);
      signal?.removeEventListener('abort', cancel);
    }
  };
}

/**
 * 执行一次 worker 操作。
 * worker 自己的错误回调不会让 createWorker 的 Promise 失败（语言包下载失败时尤其如此），
 * 所以这里把错误回调、超时和取消都接到同一个 Promise 上；操作被放弃后迟到的结果交给 onLate。
 */
function runOperation<T>(
  start: () => Promise<T>,
  deadline: Deadline,
  onLate: (value: T) => void
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    // 开始之前就已经超时或被取消
    if (deadline.signal.aborted) {
      deadline.dispose();
      reject(deadline.reason());
      return;
    }
    let settled = false;
    const finish = (apply: () => void) => {
      if (settled) return;
      settled = true;
      deadline.dispose();
      onFailure = null;
      apply();
    };
    onFailure = (message) => finish(() => reject(new OcrError('failed', message)));
    deadline.signal.addEventListener(
      'abort',
      () => finish(() => reject(deadline.reason())),
      { once: true }
    );
    start().then(
      (value) => {
        if (settled) {
          onLate(value);
          return;
        }
        finish(() => resolve(value));
      },
      (cause: unknown) =>
        finish(() => reject(cause instanceof OcrError ? cause : new OcrError('failed', errorText(cause))))
    );
  });
}

async function discardWorker(): Promise<void> {
  const current = cached;
  cached = null;
  if (!current) return;
  try {
    await current.worker.terminate();
  } catch {
    // worker 已经结束，忽略
  }
}

/** 拿到语言组合对应的 worker；语言变了就销毁旧的重新创建 */
async function getWorker(langs: OcrLanguageCode[], deadline: Deadline): Promise<OcrWorker> {
  const key = langs.join('+');
  if (cached && cached.key === key) return cached.worker;
  if (cached) await discardWorker();

  const module = await loadModule();
  const mine = generation;
  const worker = await runOperation(
    () =>
      module.createWorker(langs, module.OEM.LSTM_ONLY, {
        logger: (message) => onMessage?.(message),
        errorHandler: (cause: unknown) => {
          onFailure?.(errorText(cause) || '识别引擎出错');
        }
      }),
    deadline,
    // 超时或取消之后才创建好的 worker 没人再用，直接销毁
    (late) => {
      void late.terminate();
    }
  );
  if (mine !== generation) {
    void worker.terminate();
    throw new OcrError('canceled', '识别已取消。');
  }
  cached = { key, worker };
  return worker;
}

/**
 * 识别一张图片。语言相同的多次识别复用同一个 worker，
 * 所以第二次开始不必再下载语言包。
 */
export async function recognizeImage(
  image: Blob,
  langs: OcrLanguageCode[],
  options: RecognizeOptions = {}
): Promise<OcrResult> {
  if (langs.length === 0) throw new OcrError('failed', '请至少选择一种识别语言。');
  if (busy) throw new OcrError('failed', '已有识别任务在进行中，请等它结束或先取消。');
  busy = true;
  const startedAt = Date.now();
  try {
    onMessage = (message) => {
      const progress = toProgress(message);
      if (progress) options.onProgress?.(progress);
    };

    const createDeadline = startDeadline(
      options.signal,
      CREATE_TIMEOUT,
      '加载识别引擎或下载语言包超时，请检查网络后重试。'
    );
    let worker: OcrWorker;
    try {
      worker = await getWorker(langs, createDeadline);
    } finally {
      createDeadline.dispose();
    }

    const recognizeDeadline = startDeadline(
      options.signal,
      RECOGNIZE_TIMEOUT,
      '识别超时，图片可能太大或设备太慢，请换一张小一些的图片重试。'
    );
    try {
      // 默认只返回文本，平均置信度随文本一起给出
      const { data } = await runOperation(
        () => worker.recognize(image),
        recognizeDeadline,
        () => undefined
      );
      return {
        text: typeof data.text === 'string' ? data.text : '',
        confidence:
          typeof data.confidence === 'number' && Number.isFinite(data.confidence)
            ? data.confidence
            : 0,
        elapsedMs: Date.now() - startedAt
      };
    } catch (cause) {
      // 出错、超时或取消之后 worker 状态不明，销毁掉下次重新创建
      await discardWorker();
      throw cause;
    } finally {
      recognizeDeadline.dispose();
    }
  } finally {
    busy = false;
    onMessage = null;
    onFailure = null;
  }
}

/** 离开页面时调用：销毁 worker，释放内存；进行中的任务由页面先取消 */
export function stopOcr(): void {
  generation += 1;
  void discardWorker();
}
