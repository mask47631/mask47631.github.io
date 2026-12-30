import { useMemo, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import Layout from '../components/Layout';
import { usePageTitle } from '../hooks/usePageTitle';
import { copyText } from '../lib/clipboard';
import {
  CalcError,
  calculateBmi,
  calculateLoan,
  evaluateExpression,
  formatCalcNumber,
  parseNumberInput,
  type LoanMethod
} from '../lib/calc';
import styles from './Calc.module.css';

type Tab = 'expr' | 'loan' | 'bmi';

const TABS: { id: Tab; label: string }[] = [
  { id: 'expr', label: '表达式计算' },
  { id: 'loan', label: '贷款计算' },
  { id: 'bmi', label: 'BMI' }
];

const EXAMPLES = [
  'sqrt(2)',
  'sin(30)',
  '2^10',
  '(1 + 2) * 3',
  '5!',
  '100 * 15%',
  'ln(e^2)'
];

function formatMoney(value: number): string {
  if (!Number.isFinite(value)) return '—';
  return `¥${value.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatMoneyPlain(value: number): string {
  if (!Number.isFinite(value)) return '—';
  return value.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function messageOf(cause: unknown, fallback: string): string {
  return cause instanceof CalcError || cause instanceof Error ? cause.message : fallback;
}

function ExpressionPanel() {
  const [input, setInput] = useState('');
  const [degrees, setDegrees] = useState(true);
  const [result, setResult] = useState<{ expr: string; text: string } | null>(null);
  const [error, setError] = useState('');
  const [history, setHistory] = useState<Array<{ expr: string; text: string }>>([]);
  const [copied, setCopied] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const timer = useRef<number | null>(null);

  function calculate(source: string) {
    const expr = source.trim();
    if (expr === '') {
      setError('请输入算式。');
      setResult(null);
      return;
    }
    try {
      const value = evaluateExpression(expr, degrees);
      const text = formatCalcNumber(value);
      setResult({ expr, text });
      setError('');
      setHistory((current) => {
        const next = [{ expr, text }, ...current.filter((item) => item.expr !== expr)];
        return next.slice(0, 20);
      });
    } catch (cause) {
      setError(messageOf(cause, '计算失败。'));
      setResult(null);
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter') {
      event.preventDefault();
      calculate(input);
    }
  }

  async function copyResult() {
    if (!result) return;
    let ok = true;
    try {
      await copyText(result.text);
    } catch {
      ok = false;
    }
    setCopied(ok);
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopied(false), 1500);
  }

  return (
    <section className="time-card">
      <h2 className="time-title">表达式计算</h2>
      <div className="form-grid">
        <label className="field-block field-wide">
          算式
          <input
            ref={inputRef}
            value={input}
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={onKeyDown}
            placeholder="例如 (1 + 2) * 3、sqrt(2)、sin(30)"
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
          />
          <span className="field-hint">
            支持 + - * / ^ % !、括号、pi / e 常量，以及 sin、cos、tan、asin、acos、atan、sqrt、cbrt、ln、log、log2、exp、abs、round、min、max、pow 等函数。百分号表示除以 100，例如 200 * 15% = 30。
          </span>
        </label>
      </div>

      <div className="toolbar">
        <button type="button" className="btn btn-primary" onClick={() => calculate(input)}>
          计算
        </button>
        <button
          type="button"
          className={degrees ? 'btn btn-small is-on' : 'btn btn-small'}
          aria-pressed={degrees}
          onClick={() => setDegrees(true)}
        >
          角度制
        </button>
        <button
          type="button"
          className={!degrees ? 'btn btn-small is-on' : 'btn btn-small'}
          aria-pressed={!degrees}
          onClick={() => setDegrees(false)}
        >
          弧度制
        </button>
        <button
          type="button"
          className="btn"
          onClick={() => {
            setInput('');
            setResult(null);
            setError('');
            inputRef.current?.focus();
          }}
        >
          清空
        </button>
        <button type="button" className="btn" onClick={() => void copyResult()} disabled={!result}>
          {copied ? '已复制' : '复制结果'}
        </button>
      </div>

      {error !== '' ? (
        <p className="status error" role="status">
          {error}
        </p>
      ) : result ? (
        <div className={styles.result}>
          <p className={styles.resultExpr}>{result.expr} =</p>
          <p className={styles.resultValue}>{result.text}</p>
        </div>
      ) : (
        <p className="status">输入算式后按回车或点击计算。</p>
      )}

      <h3 className="group-title">常用示例</h3>
      <div className="toolbar">
        {EXAMPLES.map((example) => (
          <button
            key={example}
            type="button"
            className="btn btn-small"
            onClick={() => {
              setInput(example);
              calculate(example);
            }}
          >
            {example}
          </button>
        ))}
      </div>

      {history.length > 0 && (
        <>
          <h3 className="group-title">历史记录</h3>
          <ul className={styles.history}>
            {history.map((item, index) => (
              <li className={styles.historyRow} key={`${item.expr}-${index}`}>
                <button
                  type="button"
                  className={styles.historyExpr}
                  title="点击填回输入框"
                  onClick={() => {
                    setInput(item.expr);
                    inputRef.current?.focus();
                  }}
                >
                  {item.expr}
                </button>
                <code className={styles.historyValue}>= {item.text}</code>
              </li>
            ))}
          </ul>
        </>
      )}
      <p className="ip-note">只用浏览器本地计算，不会上传算式；历史记录刷新后清空。</p>
    </section>
  );
}

function LoanPanel() {
  const [amountText, setAmountText] = useState('100');
  const [rateText, setRateText] = useState('3.5');
  const [yearsText, setYearsText] = useState('30');
  const [method, setMethod] = useState<LoanMethod>('equal-payment');

  const amountWan = parseNumberInput(amountText);
  const rate = parseNumberInput(rateText);
  const years = parseNumberInput(yearsText);

  const computed = useMemo(() => {
    if (amountWan === null || rate === null || years === null) {
      return { result: null, error: '请填写有效的贷款金额、年利率和期限。' };
    }
    if (!Number.isInteger(years)) {
      return { result: null, error: '贷款期限请输入整数年。' };
    }
    try {
      return {
        result: calculateLoan(amountWan * 10000, rate, years * 12, method),
        error: ''
      };
    } catch (cause) {
      return { result: null, error: messageOf(cause, '计算失败。') };
    }
  }, [amountWan, rate, years, method]);

  const result = computed.result;
  const isEqualPayment = method === 'equal-payment';

  return (
    <>
      <section className="time-card">
        <h2 className="time-title">贷款计算</h2>
        <div className="form-grid">
          <label className="field-block">
            贷款金额（万元）
            <input
              value={amountText}
              onChange={(event) => setAmountText(event.target.value)}
              inputMode="decimal"
              spellCheck={false}
            />
          </label>
          <label className="field-block">
            年利率（%）
            <input
              value={rateText}
              onChange={(event) => setRateText(event.target.value)}
              inputMode="decimal"
              spellCheck={false}
            />
            <span className="field-hint">按固定年利率计算，例如 3.5 表示 3.5%。</span>
          </label>
          <label className="field-block">
            贷款期限（年）
            <input
              value={yearsText}
              onChange={(event) => setYearsText(event.target.value)}
              inputMode="numeric"
              spellCheck={false}
            />
            <span className="field-hint">按整数年计算，1–50 年。</span>
          </label>
        </div>

        <div className="toolbar" role="group" aria-label="还款方式">
          <button
            type="button"
            className={isEqualPayment ? 'btn btn-small is-on' : 'btn btn-small'}
            aria-pressed={isEqualPayment}
            onClick={() => setMethod('equal-payment')}
          >
            等额本息
          </button>
          <button
            type="button"
            className={!isEqualPayment ? 'btn btn-small is-on' : 'btn btn-small'}
            aria-pressed={!isEqualPayment}
            onClick={() => setMethod('equal-principal')}
          >
            等额本金
          </button>
        </div>

        {result === null ? (
          <p className="status error" role="status">
            {computed.error}
          </p>
        ) : (
          <>
            <div className={styles.result}>
              {isEqualPayment ? (
                <>
                  <p className={styles.resultLabel}>每月月供</p>
                  <p className={styles.resultValue}>{formatMoney(result.firstPayment)}</p>
                </>
              ) : (
                <>
                  <p className={styles.resultLabel}>首月月供</p>
                  <p className={styles.resultValue}>{formatMoney(result.firstPayment)}</p>
                  <p className={styles.resultMeta}>
                    末月月供 {formatMoney(result.lastPayment)}，每月递减{' '}
                    {formatMoney((result.principal / result.months) * (result.annualRatePct / 100 / 12))}
                  </p>
                </>
              )}
            </div>

            <ul className={styles.stats}>
              <li>
                <span>总利息</span>
                <code>{formatMoney(result.totalInterest)}</code>
              </li>
              <li>
                <span>总还款</span>
                <code>{formatMoney(result.totalPayment)}</code>
              </li>
              <li>
                <span>利息占比</span>
                <code>{((result.totalInterest / result.totalPayment) * 100).toFixed(2)}%</code>
              </li>
              <li>
                <span>期数</span>
                <code>{result.months} 期（{result.months / 12} 年）</code>
              </li>
            </ul>
          </>
        )}
      </section>

      {result && (
        <section className="time-card">
          <h2 className="time-title">
            还款计划（按年汇总）
            <span className={styles.note}>金额单位：元</span>
          </h2>
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>年份</th>
                  <th>年还款</th>
                  <th>年还本金</th>
                  <th>年还利息</th>
                  <th>年末剩余</th>
                </tr>
              </thead>
              <tbody>
                {result.schedule.map((row) => (
                  <tr key={row.year}>
                    <td>第 {row.year} 年</td>
                    <td>{formatMoneyPlain(row.payment)}</td>
                    <td>{formatMoneyPlain(row.principal)}</td>
                    <td>{formatMoneyPlain(row.interest)}</td>
                    <td>{formatMoneyPlain(row.remaining)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="ip-note">
            按固定利率、按月计息估算，结果仅供参考；实际还款以银行合同为准。等额本息每月月供相同，等额本金每月本金相同、月供逐月递减。
          </p>
        </section>
      )}
    </>
  );
}

function BmiPanel() {
  const [heightText, setHeightText] = useState('170');
  const [weightText, setWeightText] = useState('65');
  const height = parseNumberInput(heightText);
  const weight = parseNumberInput(weightText);

  const computed = useMemo(() => {
    if (height === null || weight === null) {
      return { result: null, error: '请填写有效的身高和体重。' };
    }
    try {
      return { result: calculateBmi(height, weight), error: '' };
    } catch (cause) {
      return { result: null, error: messageOf(cause, '计算失败。') };
    }
  }, [height, weight]);

  const result = computed.result;

  return (
    <section className="time-card">
      <h2 className="time-title">BMI 身体质量指数</h2>
      <div className="form-grid">
        <label className="field-block">
          身高（厘米）
          <input
            value={heightText}
            onChange={(event) => setHeightText(event.target.value)}
            inputMode="decimal"
            spellCheck={false}
          />
        </label>
        <label className="field-block">
          体重（公斤）
          <input
            value={weightText}
            onChange={(event) => setWeightText(event.target.value)}
            inputMode="decimal"
            spellCheck={false}
          />
        </label>
      </div>

      {result === null ? (
        <p className="status error" role="status">
          {computed.error}
        </p>
      ) : (
        <>
          <div className={styles.result}>
            <p className={styles.resultLabel}>BMI</p>
            <p className={styles.resultValue}>
              {result.bmi.toFixed(1)}
              <span className={styles.bmiTag}>{result.category}</span>
            </p>
            <p className={styles.resultMeta}>
              按中国成人标准：18.5 以下偏瘦，18.5–23.9 正常，24–27.9 超重，28 及以上肥胖。
            </p>
            <p className={styles.resultMeta}>
              该身高对应的正常体重范围约为 {result.minWeight.toFixed(1)}–{result.maxWeight.toFixed(1)} 公斤。
            </p>
          </div>

          <div className={styles.bmiScale} aria-hidden="true">
            <span className={styles.bmiZoneLow}>偏瘦</span>
            <span className={styles.bmiZoneNormal}>正常</span>
            <span className={styles.bmiZoneHigh}>超重</span>
            <span className={styles.bmiZoneObese}>肥胖</span>
            <span
              className={styles.bmiMark}
              style={{ left: `${Math.min(100, Math.max(0, ((result.bmi - 15) / 20) * 100))}%` }}
            />
          </div>
        </>
      )}
      <p className="ip-note">
        BMI 只按身高体重估算，不区分肌肉与脂肪；孕妇、儿童和运动员不适用。数据只在浏览器本地计算。
      </p>
    </section>
  );
}

export default function Calc() {
  usePageTitle('计算器');

  const [tab, setTab] = useState<Tab>('expr');

  return (
    <Layout>
      <h1 className="page-title">计算器</h1>
      <p className="lead">
        表达式计算、贷款（等额本息 / 等额本金）与 BMI 计算，全部在浏览器本地完成。
      </p>

      <div className="toolbar">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            className={tab === item.id ? 'btn is-on' : 'btn'}
            aria-pressed={tab === item.id}
            onClick={() => setTab(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* 各面板保持挂载，切换标签时不丢失已填写的内容 */}
      <div hidden={tab !== 'expr'}>
        <ExpressionPanel />
      </div>
      <div hidden={tab !== 'loan'}>
        <LoanPanel />
      </div>
      <div hidden={tab !== 'bmi'}>
        <BmiPanel />
      </div>
    </Layout>
  );
}
