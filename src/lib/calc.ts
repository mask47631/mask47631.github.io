/**
 * 计算器相关纯逻辑：表达式求值（自写递归下降，不用 eval）、
 * 贷款计算与 BMI。全部在本地计算。
 */

export class CalcError extends Error {}

/* ---------- 数字解析与格式化 ---------- */

/** 解析用户输入的数字，允许千分位逗号、下划线与空格 */
export function parseNumberInput(text: string): number | null {
  const body = text.replace(/[\s_,]/g, '');
  if (body === '') return null;
  if (!/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(body)) return null;
  const value = Number(body);
  return Number.isFinite(value) ? value : null;
}

/** 结果展示：最多 12 位有效数字，消除 0.1+0.2 这类浮点噪声 */
export function formatCalcNumber(value: number): string {
  if (!Number.isFinite(value)) return '—';
  if (value === 0) return '0';
  const abs = Math.abs(value);
  if (abs >= 1e15 || abs < 1e-9) return value.toExponential(8);
  return String(Number.parseFloat(value.toPrecision(12)));
}

/* ---------- 表达式求值 ---------- */

type Token =
  | { kind: 'number'; value: number; pos: number }
  | { kind: 'ident'; value: string; pos: number }
  | { kind: 'op'; value: string; pos: number };

const OPERATORS = '+-*/^(),%!';

function tokenize(source: string): Token[] {
  const text = source.replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-').replace(/，/g, ',');
  const tokens: Token[] = [];
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      const match = /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/.exec(text.slice(i));
      if (!match) throw new CalcError(`第 ${i + 1} 个字符处的数字写法不对。`);
      tokens.push({ kind: 'number', value: Number(match[0]), pos: i });
      i += match[0].length;
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      const match = /^[A-Za-z_][A-Za-z0-9_]*/.exec(text.slice(i));
      if (!match) throw new CalcError(`第 ${i + 1} 个字符处无法识别。`);
      tokens.push({ kind: 'ident', value: match[0].toLowerCase(), pos: i });
      i += match[0].length;
      continue;
    }
    if (OPERATORS.includes(ch)) {
      tokens.push({ kind: 'op', value: ch, pos: i });
      i += 1;
      continue;
    }
    throw new CalcError(`第 ${i + 1} 个字符「${ch}」无法识别。`);
  }
  return tokens;
}

const CONSTANTS: Record<string, number> = {
  pi: Math.PI,
  e: Math.E,
  tau: Math.PI * 2,
  phi: (1 + Math.sqrt(5)) / 2
};

type FunctionDef = {
  minArgs: number;
  maxArgs: number;
  fn: (args: number[], degrees: boolean) => number;
};

function toRad(value: number, degrees: boolean): number {
  return degrees ? (value * Math.PI) / 180 : value;
}

function fromRad(value: number, degrees: boolean): number {
  return degrees ? (value * 180) / Math.PI : value;
}

const FUNCTIONS: Record<string, FunctionDef> = {
  sin: { minArgs: 1, maxArgs: 1, fn: ([x], deg) => Math.sin(toRad(x, deg)) },
  cos: { minArgs: 1, maxArgs: 1, fn: ([x], deg) => Math.cos(toRad(x, deg)) },
  tan: { minArgs: 1, maxArgs: 1, fn: ([x], deg) => Math.tan(toRad(x, deg)) },
  asin: { minArgs: 1, maxArgs: 1, fn: ([x], deg) => fromRad(Math.asin(x), deg) },
  acos: { minArgs: 1, maxArgs: 1, fn: ([x], deg) => fromRad(Math.acos(x), deg) },
  atan: { minArgs: 1, maxArgs: 1, fn: ([x], deg) => fromRad(Math.atan(x), deg) },
  atan2: { minArgs: 2, maxArgs: 2, fn: ([y, x], deg) => fromRad(Math.atan2(y, x), deg) },
  sinh: { minArgs: 1, maxArgs: 1, fn: ([x]) => Math.sinh(x) },
  cosh: { minArgs: 1, maxArgs: 1, fn: ([x]) => Math.cosh(x) },
  tanh: { minArgs: 1, maxArgs: 1, fn: ([x]) => Math.tanh(x) },
  sqrt: { minArgs: 1, maxArgs: 1, fn: ([x]) => Math.sqrt(x) },
  cbrt: { minArgs: 1, maxArgs: 1, fn: ([x]) => Math.cbrt(x) },
  abs: { minArgs: 1, maxArgs: 1, fn: ([x]) => Math.abs(x) },
  ln: { minArgs: 1, maxArgs: 1, fn: ([x]) => Math.log(x) },
  log: { minArgs: 1, maxArgs: 1, fn: ([x]) => Math.log10(x) },
  log10: { minArgs: 1, maxArgs: 1, fn: ([x]) => Math.log10(x) },
  log2: { minArgs: 1, maxArgs: 1, fn: ([x]) => Math.log2(x) },
  exp: { minArgs: 1, maxArgs: 1, fn: ([x]) => Math.exp(x) },
  floor: { minArgs: 1, maxArgs: 1, fn: ([x]) => Math.floor(x) },
  ceil: { minArgs: 1, maxArgs: 1, fn: ([x]) => Math.ceil(x) },
  round: { minArgs: 1, maxArgs: 1, fn: ([x]) => Math.round(x) },
  sign: { minArgs: 1, maxArgs: 1, fn: ([x]) => Math.sign(x) },
  min: { minArgs: 1, maxArgs: 8, fn: (args) => Math.min(...args) },
  max: { minArgs: 1, maxArgs: 8, fn: (args) => Math.max(...args) },
  pow: { minArgs: 2, maxArgs: 2, fn: ([x, y]) => Math.pow(x, y) }
};

function factorial(value: number): number {
  if (!Number.isInteger(value) || value < 0) {
    throw new CalcError('阶乘只支持非负整数。');
  }
  if (value > 170) throw new CalcError('阶乘结果太大（最多 170）。');
  let result = 1;
  for (let i = 2; i <= value; i += 1) result *= i;
  return result;
}

/** 计算表达式，支持 + - * / ^ % !、括号、常量与常用函数 */
export function evaluateExpression(source: string, degrees = false): number {
  const tokens = tokenize(source);
  if (tokens.length === 0) throw new CalcError('请输入算式。');
  let index = 0;

  function peek(): Token | undefined {
    return tokens[index];
  }

  function eatOp(value: string): boolean {
    const token = tokens[index];
    if (token && token.kind === 'op' && token.value === value) {
      index += 1;
      return true;
    }
    return false;
  }

  function expectOp(value: string): void {
    if (!eatOp(value)) {
      const token = tokens[index];
      const at = token ? `第 ${token.pos + 1} 个字符附近` : '算式末尾';
      throw new CalcError(`${at}缺少「${value}」。`);
    }
  }

  function parseExpression(): number {
    let value = parseTerm();
    for (;;) {
      if (eatOp('+')) value += parseTerm();
      else if (eatOp('-')) value -= parseTerm();
      else return value;
    }
  }

  function parseTerm(): number {
    let value = parseUnary();
    for (;;) {
      if (eatOp('*')) {
        value *= parseUnary();
      } else if (eatOp('/')) {
        const divisor = parseUnary();
        if (divisor === 0) throw new CalcError('不能除以 0。');
        value /= divisor;
      } else if (peek()?.kind === 'op' && peek()?.value === '(') {
        // 省略乘号：2(3+4)
        value *= parseUnary();
      } else {
        return value;
      }
    }
  }

  function parseUnary(): number {
    if (eatOp('+')) return parseUnary();
    if (eatOp('-')) return -parseUnary();
    return parsePower();
  }

  function parsePower(): number {
    const base = parsePostfix();
    if (eatOp('^')) {
      const exponent = parseUnary();
      const result = Math.pow(base, exponent);
      if (Number.isNaN(result)) throw new CalcError('幂运算结果无效。');
      return result;
    }
    return base;
  }

  function parsePostfix(): number {
    let value = parsePrimary();
    for (;;) {
      if (eatOp('%')) value /= 100;
      else if (eatOp('!')) value = factorial(value);
      else return value;
    }
  }

  function parsePrimary(): number {
    const token = tokens[index];
    if (!token) throw new CalcError('算式不完整。');
    if (token.kind === 'number') {
      index += 1;
      return token.value;
    }
    if (token.kind === 'op' && token.value === '(') {
      index += 1;
      const value = parseExpression();
      expectOp(')');
      return value;
    }
    if (token.kind === 'ident') {
      index += 1;
      const name = token.value;
      if (name in FUNCTIONS) {
        const def = FUNCTIONS[name];
        expectOp('(');
        const args: number[] = [];
        if (!eatOp(')')) {
          for (;;) {
            args.push(parseExpression());
            if (eatOp(',')) continue;
            expectOp(')');
            break;
          }
        }
        if (args.length < def.minArgs || args.length > def.maxArgs) {
          const range = def.minArgs === def.maxArgs ? `${def.minArgs}` : `${def.minArgs}–${def.maxArgs}`;
          throw new CalcError(`${name}() 需要 ${range} 个参数，当前是 ${args.length} 个。`);
        }
        const result = def.fn(args, degrees);
        if (!Number.isFinite(result)) throw new CalcError(`${name}() 的结果无效，请检查参数。`);
        return result;
      }
      if (name in CONSTANTS) return CONSTANTS[name];
      throw new CalcError(`未知的名称「${name}」。`);
    }
    throw new CalcError(`第 ${token.pos + 1} 个字符附近有无法解析的内容。`);
  }

  const result = parseExpression();
  if (index < tokens.length) {
    throw new CalcError(`第 ${tokens[index].pos + 1} 个字符附近有多余内容。`);
  }
  if (!Number.isFinite(result)) throw new CalcError('结果无效，请检查算式。');
  return result;
}

/* ---------- 贷款计算 ---------- */

export type LoanMethod = 'equal-payment' | 'equal-principal';

export type LoanYear = {
  /** 第几年，从 1 开始 */
  year: number;
  payment: number;
  principal: number;
  interest: number;
  /** 年末剩余本金 */
  remaining: number;
};

export type LoanResult = {
  method: LoanMethod;
  principal: number;
  months: number;
  annualRatePct: number;
  /** 等额本息是每月月供；等额本金是首月月供 */
  firstPayment: number;
  /** 等额本金的末月月供；等额本息与首月相同 */
  lastPayment: number;
  totalPayment: number;
  totalInterest: number;
  schedule: LoanYear[];
};

/** 贷款计算：principal 单位元，annualRatePct 为年利率百分数（例如 3.5），months 为总月数 */
export function calculateLoan(
  principal: number,
  annualRatePct: number,
  months: number,
  method: LoanMethod
): LoanResult {
  if (!Number.isFinite(principal) || principal <= 0) throw new CalcError('贷款金额必须大于 0。');
  if (!Number.isFinite(annualRatePct) || annualRatePct < 0) throw new CalcError('年利率不能为负数。');
  if (!Number.isInteger(months) || months < 1 || months > 600) {
    throw new CalcError('贷款期限请输入 1–600 之间的整数月。');
  }
  if (principal > 1e12) throw new CalcError('贷款金额太大。');

  const monthlyRate = annualRatePct / 100 / 12;
  const monthlyPrincipal = principal / months;

  let monthlyPayment = 0;
  if (method === 'equal-payment') {
    if (monthlyRate === 0) {
      monthlyPayment = monthlyPrincipal;
    } else {
      const factor = Math.pow(1 + monthlyRate, months);
      monthlyPayment = (principal * monthlyRate * factor) / (factor - 1);
    }
  }

  const schedule: LoanYear[] = [];
  let remaining = principal;
  let totalInterest = 0;
  let totalPayment = 0;
  let firstPayment = 0;
  let lastPayment = 0;

  for (let year = 1; year <= Math.ceil(months / 12); year += 1) {
    let yearPayment = 0;
    let yearPrincipal = 0;
    let yearInterest = 0;
    const monthCount = Math.min(12, months - (year - 1) * 12);
    for (let m = 0; m < monthCount; m += 1) {
      const interest = remaining * monthlyRate;
      let principalPart: number;
      let payment: number;
      if (method === 'equal-payment') {
        payment = monthlyPayment;
        principalPart = payment - interest;
        if (m === monthCount - 1 && year === Math.ceil(months / 12)) {
          // 最后一期把剩余本金还清，避免四舍五入留下零头
          principalPart = remaining;
          payment = principalPart + interest;
        }
      } else {
        const isLast = m === monthCount - 1 && year === Math.ceil(months / 12);
        principalPart = isLast ? remaining : Math.min(monthlyPrincipal, remaining);
        payment = principalPart + interest;
      }
      if (year === 1 && m === 0) firstPayment = payment;
      if (year === Math.ceil(months / 12) && m === monthCount - 1) lastPayment = payment;
      remaining = Math.max(0, remaining - principalPart);
      yearPayment += payment;
      yearPrincipal += principalPart;
      yearInterest += interest;
      totalPayment += payment;
      totalInterest += interest;
    }
    schedule.push({
      year,
      payment: yearPayment,
      principal: yearPrincipal,
      interest: yearInterest,
      remaining
    });
  }

  return {
    method,
    principal,
    months,
    annualRatePct,
    firstPayment,
    lastPayment,
    totalPayment,
    totalInterest,
    schedule
  };
}

/* ---------- BMI ---------- */

export type BmiCategory = '偏瘦' | '正常' | '超重' | '肥胖';

export type BmiResult = {
  bmi: number;
  category: BmiCategory;
  /** 该身高对应的正常体重下限 / 上限（kg） */
  minWeight: number;
  maxWeight: number;
};

/** 采用中国成人标准：<18.5 偏瘦，18.5–23.9 正常，24–27.9 超重，≥28 肥胖 */
export function calculateBmi(heightCm: number, weightKg: number): BmiResult {
  if (!Number.isFinite(heightCm) || heightCm < 50 || heightCm > 260) {
    throw new CalcError('身高请输入 50–260 之间的厘米数。');
  }
  if (!Number.isFinite(weightKg) || weightKg < 5 || weightKg > 500) {
    throw new CalcError('体重请输入 5–500 之间的公斤数。');
  }
  const meters = heightCm / 100;
  const bmi = weightKg / (meters * meters);
  let category: BmiCategory = '正常';
  if (bmi < 18.5) category = '偏瘦';
  else if (bmi < 24) category = '正常';
  else if (bmi < 28) category = '超重';
  else category = '肥胖';
  return {
    bmi,
    category,
    minWeight: 18.5 * meters * meters,
    maxWeight: 23.9 * meters * meters
  };
}
