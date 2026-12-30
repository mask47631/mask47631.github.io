/**
 * 条形码格式定义与输入校验（生成由 jsbarcode 完成）。
 */

export type BarcodeFormatId = 'CODE128' | 'CODE39' | 'EAN13' | 'EAN8' | 'UPC' | 'ITF14';

export type BarcodeFormat = {
  id: BarcodeFormatId;
  label: string;
  hint: string;
  example: string;
};

export const BARCODE_FORMATS: BarcodeFormat[] = [
  {
    id: 'CODE128',
    label: 'Code 128',
    hint: '支持 ASCII 可见字符（字母、数字、符号），密度高，最通用',
    example: 'Mask47631-2026'
  },
  {
    id: 'CODE39',
    label: 'Code 39',
    hint: '支持 0-9、A-Z 和 - . 空格 $ / + %，会自动转成大写',
    example: 'CODE39-TEST'
  },
  {
    id: 'EAN13',
    label: 'EAN-13',
    hint: '商品条码：填 12 位数字自动补校验位，或填完整 13 位',
    example: '690123456789'
  },
  {
    id: 'EAN8',
    label: 'EAN-8',
    hint: '短商品条码：填 7 位数字自动补校验位，或填完整 8 位',
    example: '9638507'
  },
  {
    id: 'UPC',
    label: 'UPC-A',
    hint: '北美商品条码：填 11 位数字自动补校验位，或填完整 12 位',
    example: '03600029145'
  },
  {
    id: 'ITF14',
    label: 'ITF-14',
    hint: '物流外箱条码：填 13 位数字自动补校验位，或填完整 14 位',
    example: '1234567890123'
  }
];

/** 只依赖数字的格式规则 */
const NUMERIC_RULES: Record<
  'EAN13' | 'EAN8' | 'UPC' | 'ITF14',
  { label: string; dataLength: number; totalLength: number; weight3First: boolean }
> = {
  EAN13: { label: 'EAN-13', dataLength: 12, totalLength: 13, weight3First: false },
  EAN8: { label: 'EAN-8', dataLength: 7, totalLength: 8, weight3First: true },
  UPC: { label: 'UPC-A', dataLength: 11, totalLength: 12, weight3First: true },
  ITF14: { label: 'ITF-14', dataLength: 13, totalLength: 14, weight3First: true }
};

/** 计算模 10 校验位：weight3First 表示从左边第一位开始权重为 3 */
export function mod10CheckDigit(data: string, weight3First: boolean): number {
  let sum = 0;
  for (let i = 0; i < data.length; i += 1) {
    const weight = (i % 2 === 0) === weight3First ? 3 : 1;
    sum += Number(data[i]) * weight;
  }
  return (10 - (sum % 10)) % 10;
}

export type NormalizeResult = { ok: true; text: string } | { ok: false; error: string };

/** 规范化输入并校验；失败时返回中文提示 */
export function normalizeBarcode(format: BarcodeFormatId, raw: string): NormalizeResult {
  const text = raw.trim();
  if (text === '') return { ok: false, error: '请输入要生成条码的内容。' };

  if (format in NUMERIC_RULES) {
    const rule = NUMERIC_RULES[format as keyof typeof NUMERIC_RULES];
    if (!/^\d+$/.test(text)) {
      return { ok: false, error: `${rule.label} 只能填数字，请去掉字母、空格或符号。` };
    }
    if (text.length === rule.totalLength) {
      const expected = mod10CheckDigit(text.slice(0, rule.dataLength), rule.weight3First);
      if (Number(text[rule.dataLength]) !== expected) {
        return {
          ok: false,
          error: `${rule.label} 校验位不对：应为 ${expected}，当前是 ${text[rule.dataLength]}。填 ${rule.dataLength} 位数字会自动补校验位。`
        };
      }
      return { ok: true, text };
    }
    if (text.length === rule.dataLength) {
      return { ok: true, text: text + String(mod10CheckDigit(text, rule.weight3First)) };
    }
    return {
      ok: false,
      error: `${rule.label} 需要 ${rule.dataLength} 位或 ${rule.totalLength} 位数字，当前是 ${text.length} 位。`
    };
  }

  if (format === 'CODE39') {
    const upper = text.toUpperCase();
    if (!/^[0-9A-Z .\-$/+%]+$/.test(upper)) {
      return {
        ok: false,
        error: 'Code 39 只支持 0-9、A-Z、空格和 - . $ / + %，请检查输入。'
      };
    }
    return { ok: true, text: upper };
  }

  // Code 128
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    if (code < 32 || code > 126) {
      return { ok: false, error: 'Code 128 只支持 ASCII 可见字符，不能包含中文、全角符号或控制字符。' };
    }
  }
  return { ok: true, text };
}
