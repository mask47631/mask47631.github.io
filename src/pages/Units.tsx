import { useMemo, useState } from 'react';
import Layout from '../components/Layout';
import { usePageTitle } from '../hooks/usePageTitle';
import { copyText } from '../lib/clipboard';
import {
  UNIT_CATEGORIES,
  convertUnit,
  findCategory,
  findUnit,
  formatUnitNumber,
  parseUnitValue
} from '../lib/units';
import styles from './Units.module.css';

type CopyState = { id: string; ok: boolean } | null;

export default function Units() {
  usePageTitle('单位换算');

  const [categoryId, setCategoryId] = useState('length');
  const [fromId, setFromId] = useState('m');
  const [toId, setToId] = useState('cm');
  const [valueText, setValueText] = useState('1');
  const [copyState, setCopyState] = useState<CopyState>(null);

  const category = useMemo(() => findCategory(categoryId), [categoryId]);
  const value = parseUnitValue(valueText);
  const from = findUnit(category, fromId);
  const to = findUnit(category, toId);

  const result = useMemo(() => {
    if (value === null) return null;
    try {
      return convertUnit(categoryId, fromId, toId, value);
    } catch {
      return null;
    }
  }, [categoryId, fromId, toId, value]);

  const rows = useMemo(() => {
    if (value === null) return [];
    return category.units.map((unit) => {
      let converted: number | null = null;
      try {
        converted = convertUnit(categoryId, fromId, unit.id, value);
      } catch {
        converted = null;
      }
      return { unit, text: converted === null ? '—' : formatUnitNumber(converted) };
    });
  }, [category, categoryId, fromId, value]);

  function changeCategory(nextId: string) {
    const next = findCategory(nextId);
    setCategoryId(nextId);
    const preferredFrom =
      next.units.find((unit) => unit.id === 'm' || unit.id === 'kg' || unit.id === 'l' || unit.id === 'c' || unit.id === 's') ??
      next.units[0];
    const preferredTo = next.units.find((unit) => unit.id !== preferredFrom.id) ?? next.units[0];
    setFromId(preferredFrom.id);
    setToId(preferredTo.id);
  }

  function swap() {
    setFromId(toId);
    setToId(fromId);
  }

  async function copy(id: string, text: string) {
    let ok = true;
    try {
      await copyText(text);
    } catch {
      ok = false;
    }
    setCopyState({ id, ok });
    window.setTimeout(() => {
      setCopyState((current) => (current?.id === id ? null : current));
    }, 1500);
  }

  function copyLabel(id: string, idle = '复制'): string {
    if (copyState?.id !== id) return idle;
    return copyState.ok ? '已复制' : '复制失败';
  }

  const resultText = result === null ? '' : formatUnitNumber(result);
  const rateText =
    value === 1 && result !== null
      ? `1 ${from.symbol} = ${formatUnitNumber(result)} ${to.symbol}`
      : result !== null
        ? `1 ${from.symbol} = ${formatUnitNumber(convertUnit(categoryId, fromId, toId, 1))} ${to.symbol}`
        : '';

  return (
    <Layout>
      <h1 className="page-title">单位换算</h1>
      <p className="lead">
        长度、质量、面积、体积、温度、速度、时间、数据存储、压力、功率、能量与角度之间的换算。数据只在浏览器本地计算。
      </p>

      <div className="toolbar" role="group" aria-label="换算类别">
        {UNIT_CATEGORIES.map((item) => (
          <button
            key={item.id}
            type="button"
            className={item.id === categoryId ? 'btn btn-small is-on' : 'btn btn-small'}
            aria-pressed={item.id === categoryId}
            onClick={() => changeCategory(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>

      <section className="time-card">
        <h2 className="time-title">换算</h2>
        <div className="form-grid">
          <label className="field-block field-wide">
            数值
            <input
              value={valueText}
              onChange={(event) => setValueText(event.target.value)}
              placeholder="输入要换算的数值，例如 1"
              inputMode="decimal"
              spellCheck={false}
            />
            {value === null && valueText.trim() !== '' && (
              <span className="field-error">请输入有效的数字，例如 12、3.5 或 1e3。</span>
            )}
          </label>

          <label className="field-block">
            从
            <select value={fromId} onChange={(event) => setFromId(event.target.value)}>
              {category.units.map((unit) => (
                <option key={unit.id} value={unit.id}>
                  {unit.name}（{unit.symbol}）
                </option>
              ))}
            </select>
          </label>

          <label className="field-block">
            到
            <select value={toId} onChange={(event) => setToId(event.target.value)}>
              {category.units.map((unit) => (
                <option key={unit.id} value={unit.id}>
                  {unit.name}（{unit.symbol}）
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="toolbar">
          <button type="button" className="btn" onClick={swap}>
            互换单位
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => void copy('result', resultText === '' ? '' : `${resultText} ${to.symbol}`)}
            disabled={result === null}
          >
            {copyLabel('result', '复制结果')}
          </button>
        </div>

        {value === null ? (
          <p className="status">输入数值后显示换算结果。</p>
        ) : (
          <div className={styles.result}>
            <p className={styles.resultLine}>
              <span className={styles.resultAmount}>
                {formatUnitNumber(value)} {from.symbol}
              </span>
              <span className={styles.resultArrow}>=</span>
              <span className={styles.resultValue}>
                {resultText} {to.symbol}
              </span>
            </p>
            <p className={styles.resultMeta}>{rateText}</p>
          </div>
        )}
      </section>

      <section className="time-card">
        <h2 className="time-title">
          {category.label}换算表
          <span className={styles.base}>基准单位：{category.base}</span>
        </h2>
        {value === null ? (
          <p className="status">输入数值后显示该类别下的全部单位。</p>
        ) : (
          <ul className={styles.list}>
            {rows.map(({ unit, text }) => (
              <li className={styles.row} key={unit.id}>
                <span className={styles.rowName}>
                  {unit.name}
                  <span className={styles.rowSymbol}>{unit.symbol}</span>
                </span>
                <code className={styles.rowValue}>
                  {text}
                  {text === '—' ? '' : ` ${unit.symbol}`}
                </code>
                <button
                  type="button"
                  className={`btn btn-small ${styles.rowBtn}`}
                  onClick={() => void copy(`row-${unit.id}`, `${text} ${unit.symbol}`)}
                  disabled={text === '—'}
                >
                  {copyLabel(`row-${unit.id}`)}
                </button>
              </li>
            ))}
          </ul>
        )}
        <p className="ip-note">
          时间里的月和年按 30 天、365 天计算；数据存储区分 1000 进制（kB、MB）与 1024 进制（KiB、MiB）。
        </p>
      </section>
    </Layout>
  );
}
