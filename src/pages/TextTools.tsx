import { useMemo, useState } from 'react';
import Layout from '../components/Layout';
import { usePageTitle } from '../hooks/usePageTitle';
import { copyText } from '../lib/clipboard';
import { diffLines } from '../lib/diff';
import { renderMarkdown } from '../lib/markdown';
import {
  COMMON_PATTERNS,
  NAME_STYLES,
  REGEX_FLAGS,
  convertName,
  replaceWithRegex,
  runRegex,
  textStats,
  tidyText,
  type CommonPattern,
  type LineEnding,
  type RegexFlag,
  type RegexMatch,
  type SortMode
} from '../lib/text';
import styles from './TextTools.module.css';

type TabId = 'regex' | 'diff' | 'tidy' | 'case' | 'markdown';

const TABS: ReadonlyArray<{ id: TabId; label: string }> = [
  { id: 'regex', label: '正则测试' },
  { id: 'diff', label: '文本对比' },
  { id: 'tidy', label: '文本整理' },
  { id: 'case', label: '命名转换' },
  { id: 'markdown', label: 'Markdown 预览' }
];

type CopyState = { id: string; ok: boolean } | null;

function useCopy(): { state: CopyState; copy: (id: string, value: string) => void } {
  const [state, setState] = useState<CopyState>(null);

  async function copy(id: string, value: string) {
    let ok = true;
    try {
      await copyText(value);
    } catch {
      ok = false;
    }
    setState({ id, ok });
    window.setTimeout(() => {
      setState((current) => (current?.id === id ? null : current));
    }, 1500);
  }

  return { state, copy };
}

function CopyButton({
  id,
  value,
  state,
  onCopy,
  label = '复制'
}: {
  id: string;
  value: string;
  state: CopyState;
  onCopy: (id: string, value: string) => void;
  label?: string;
}) {
  const current = state?.id === id ? state : null;
  return (
    <button
      type="button"
      className="btn btn-small"
      onClick={() => onCopy(id, value)}
      disabled={value === ''}
    >
      {current ? (current.ok ? '已复制' : '复制失败') : label}
    </button>
  );
}

function statusClass(kind: '' | 'ok' | 'error'): string {
  return kind ? `status ${kind}` : 'status';
}

/* ---------- 正则测试 ---------- */

const DEFAULT_FLAGS: Record<RegexFlag, boolean> = {
  g: true,
  i: false,
  m: false,
  s: false,
  u: false,
  y: false
};

function flagsFromText(flags: string): Record<RegexFlag, boolean> {
  const next = { ...DEFAULT_FLAGS };
  for (const item of REGEX_FLAGS) {
    if (flags.includes(item.flag)) next[item.flag] = true;
  }
  return next;
}

function groupValue(value: string | null): string {
  if (value === null) return '（未参与匹配）';
  if (value === '') return '（空字符串）';
  return value;
}

function MatchGroups({ match }: { match: RegexMatch }) {
  if (match.groups.length === 0 && match.named.length === 0) return null;
  return (
    <ul className={styles.groupList}>
      {match.groups.map((value, index) => (
        <li className={styles.groupItem} key={`g${index}`}>
          <span className={styles.groupName}>${index + 1}</span>
          <code className={styles.groupValue}>{groupValue(value)}</code>
        </li>
      ))}
      {match.named.map((group) => (
        <li className={styles.groupItem} key={`n${group.name}`}>
          <span className={styles.groupName}>{`<${group.name}>`}</span>
          <code className={styles.groupValue}>{groupValue(group.value)}</code>
        </li>
      ))}
    </ul>
  );
}

function RegexPanel() {
  const [pattern, setPattern] = useState('');
  const [flagOn, setFlagOn] = useState<Record<RegexFlag, boolean>>(DEFAULT_FLAGS);
  const [text, setText] = useState('');
  const [replacement, setReplacement] = useState('');
  const { state, copy } = useCopy();

  const flags = REGEX_FLAGS.filter((item) => flagOn[item.flag])
    .map((item) => item.flag)
    .join('');
  const result = useMemo(() => runRegex(pattern, flags, text), [pattern, flags, text]);
  const replaced = useMemo(
    () => (replacement === '' ? null : replaceWithRegex(pattern, flags, text, replacement)),
    [pattern, flags, text, replacement]
  );

  function toggleFlag(flag: RegexFlag) {
    setFlagOn((current) => ({ ...current, [flag]: !current[flag] }));
  }

  function applyPattern(item: CommonPattern) {
    setPattern(item.pattern);
    setFlagOn(flagsFromText(item.flags));
    // 不覆盖已经输入的测试文本
    if (text === '') setText(item.sample);
  }

  let status = { text: '', kind: '' as '' | 'ok' | 'error' };
  if (!result.ok) {
    status = { text: result.error, kind: 'error' };
  } else if (text === '') {
    status = { text: '请输入测试文本。', kind: '' };
  } else if (result.matches.length === 0) {
    status = { text: '没有匹配到内容。', kind: '' };
  } else {
    status = {
      text: `共匹配到 ${result.matches.length} 处${result.truncated ? '（数量过多，只显示前 2000 处）' : ''}。`,
      kind: 'ok'
    };
  }

  return (
    <>
      <h2 className="group-title">正则测试</h2>

      <label className="pane-label" htmlFor="regex-pattern">
        正则表达式
      </label>
      <input
        id="regex-pattern"
        className={styles.input}
        value={pattern}
        onChange={(event) => setPattern(event.target.value)}
        placeholder="例如 \d{4}-\d{2}-\d{2}"
        spellCheck={false}
        autoComplete="off"
      />

      <div className={`${styles.row} ${styles.gapTop}`} role="group" aria-label="正则标志">
        {REGEX_FLAGS.map((item) => (
          <button
            key={item.flag}
            type="button"
            className={flagOn[item.flag] ? 'btn btn-small is-on' : 'btn btn-small'}
            aria-pressed={flagOn[item.flag]}
            onClick={() => toggleFlag(item.flag)}
          >
            {item.label}
          </button>
        ))}
      </div>

      <p className={styles.hint}>
        常用正则速查：点击填入正则与标志，测试文本为空时会一并填入示例。嵌套量词等复杂正则可能导致页面卡顿。
      </p>
      <div className={styles.quick}>
        {COMMON_PATTERNS.map((item) => (
          <button
            key={item.id}
            type="button"
            className="btn btn-small"
            title={item.note}
            onClick={() => applyPattern(item)}
          >
            {item.name}
          </button>
        ))}
      </div>

      <label className="pane-label" htmlFor="regex-text">
        测试文本
      </label>
      <textarea
        id="regex-text"
        value={text}
        onChange={(event) => setText(event.target.value)}
        placeholder="在此粘贴要测试的文本"
        spellCheck={false}
      />

      <p className={statusClass(status.kind)} role="status" aria-live="polite">
        {status.text}
      </p>

      {result.ok && result.matches.length > 0 && (
        <>
          <h3 className="group-title">高亮结果</h3>
          <pre className={styles.highlight}>
            {result.segments.map((segment, index) =>
              segment.hit ? (
                <mark className={styles.mark} key={index}>
                  {segment.text}
                </mark>
              ) : (
                <span key={index}>{segment.text}</span>
              )
            )}
          </pre>

          <h3 className="group-title">匹配明细</h3>
          <ol className={styles.matchList}>
            {result.matches.map((match, index) => (
              <li className={styles.matchItem} key={index}>
                <div className={styles.matchHead}>
                  <span className={styles.matchIndex}>第 {index + 1} 个</span>
                  <span className={styles.matchPos}>
                    位置 {match.index}–{match.end}
                  </span>
                  <code className={styles.matchText}>
                    {match.text === '' ? '（零长度匹配）' : match.text}
                  </code>
                </div>
                <MatchGroups match={match} />
              </li>
            ))}
          </ol>
        </>
      )}

      <h3 className="group-title">替换预览</h3>
      <label className="pane-label" htmlFor="regex-replacement">
        替换为
      </label>
      <input
        id="regex-replacement"
        className={styles.input}
        value={replacement}
        onChange={(event) => setReplacement(event.target.value)}
        placeholder="支持 $1、$2、$<名字>、$&、$$"
        spellCheck={false}
        autoComplete="off"
      />
      {replaced === null && <p className="status">输入替换内容后显示替换结果。</p>}
      {replaced !== null && !replaced.ok && <p className="status error">{replaced.error}</p>}
      {replaced !== null && replaced.ok && (
        <>
          <textarea
            className={styles.gapTop}
            readOnly
            value={replaced.output}
            aria-label="替换结果"
          />
          <div className={`toolbar ${styles.gapTop}`}>
            <CopyButton id="regex-replace" value={replaced.output} state={state} onCopy={copy} />
          </div>
        </>
      )}
    </>
  );
}

/* ---------- 文本对比 ---------- */

function DiffPanel() {
  const [left, setLeft] = useState('');
  const [right, setRight] = useState('');
  const [ignoreTrailing, setIgnoreTrailing] = useState(false);
  const [ignoreCase, setIgnoreCase] = useState(false);

  const result = useMemo(
    () =>
      diffLines(left, right, {
        ignoreTrailingWhitespace: ignoreTrailing,
        ignoreCase
      }),
    [left, right, ignoreTrailing, ignoreCase]
  );

  let status = { text: '', kind: '' as '' | 'ok' | 'error' };
  if (left === '' && right === '') {
    status = { text: '请在左右两侧输入要对比的文本。', kind: '' };
  } else if (result.added === 0 && result.removed === 0) {
    status = { text: `两段文本完全相同，共 ${result.unchanged} 行。`, kind: 'ok' };
  } else {
    status = {
      text: `新增 ${result.added} 行，删除 ${result.removed} 行，未变化 ${result.unchanged} 行。`,
      kind: ''
    };
  }

  return (
    <>
      <h2 className="group-title">文本对比</h2>

      <div className="panes">
        <div>
          <label className="pane-label" htmlFor="diff-left">
            左侧文本
          </label>
          <textarea
            id="diff-left"
            value={left}
            onChange={(event) => setLeft(event.target.value)}
            placeholder="原始文本"
            spellCheck={false}
          />
        </div>
        <div>
          <label className="pane-label" htmlFor="diff-right">
            右侧文本
          </label>
          <textarea
            id="diff-right"
            value={right}
            onChange={(event) => setRight(event.target.value)}
            placeholder="修改后的文本"
            spellCheck={false}
          />
        </div>
      </div>

      <div className={`${styles.row} ${styles.gapTop}`}>
        <label className={`field ${styles.check}`}>
          <input
            type="checkbox"
            checked={ignoreTrailing}
            onChange={(event) => setIgnoreTrailing(event.target.checked)}
          />
          忽略行尾空白
        </label>
        <label className={`field ${styles.check}`}>
          <input
            type="checkbox"
            checked={ignoreCase}
            onChange={(event) => setIgnoreCase(event.target.checked)}
          />
          忽略大小写
        </label>
      </div>

      <p className={statusClass(status.kind)} role="status" aria-live="polite">
        {status.text}
      </p>

      {result.lines.length > 0 && (
        <>
          <p className={styles.hint}>
            “+” 为新增行，“-” 为删除行，其余为未变化的行；左侧两列数字是左右两侧的行号。
          </p>
          <ol className={styles.diffList}>
            {result.lines.map((line, index) => (
              <li
                className={
                  line.kind === 'add'
                    ? `${styles.diffRow} ${styles.isAdd}`
                    : line.kind === 'remove'
                      ? `${styles.diffRow} ${styles.isRemove}`
                      : styles.diffRow
                }
                key={index}
              >
                <span className={styles.diffSign}>
                  {line.kind === 'add' ? '+' : line.kind === 'remove' ? '-' : ' '}
                </span>
                <span className={styles.diffNo}>{line.left ?? ''}</span>
                <span className={styles.diffNo}>{line.right ?? ''}</span>
                <span className={styles.diffText}>{line.text}</span>
              </li>
            ))}
          </ol>
        </>
      )}

      {result.degraded && (
        <p className="ip-note">
          文本过长，已放弃逐行比较，结果按“左侧全部删除、右侧全部新增”列出。
        </p>
      )}
      {result.truncated && <p className="ip-note">结果行数过多，只显示前 5000 行。</p>}
    </>
  );
}

/* ---------- 文本整理 ---------- */

function TidyPanel() {
  const [text, setText] = useState('');
  const [trim, setTrim] = useState(false);
  const [removeEmpty, setRemoveEmpty] = useState(false);
  const [unique, setUnique] = useState(false);
  const [sort, setSort] = useState<SortMode>('none');
  const [prefix, setPrefix] = useState('');
  const [suffix, setSuffix] = useState('');
  const [numbering, setNumbering] = useState(false);
  const [eol, setEol] = useState<LineEnding>('keep');
  const { state, copy } = useCopy();

  const result = useMemo(
    () =>
      tidyText(text, {
        trim,
        removeEmpty,
        unique,
        sort,
        prefix,
        suffix,
        numbering,
        eol
      }),
    [text, trim, removeEmpty, unique, sort, prefix, suffix, numbering, eol]
  );
  const stats = useMemo(() => textStats(text), [text]);
  const resultLines = result === '' ? 0 : result.split(/\r\n|\r|\n/).length;

  const statItems = [
    { label: '字符数', value: stats.chars },
    { label: 'UTF-8 字节数', value: stats.bytes },
    { label: '行数', value: stats.lines },
    { label: '单词数', value: stats.words },
    { label: '中文字数', value: stats.chinese },
    { label: '唯一行数', value: stats.uniqueLines }
  ];

  return (
    <>
      <h2 className="group-title">文本整理</h2>

      <label className="pane-label" htmlFor="tidy-input">
        原始文本
      </label>
      <textarea
        id="tidy-input"
        value={text}
        onChange={(event) => setText(event.target.value)}
        placeholder="在此粘贴要整理的文本"
        spellCheck={false}
      />

      <h3 className="group-title">统计</h3>
      <ul className={styles.stats}>
        {statItems.map((item) => (
          <li className={styles.stat} key={item.label}>
            <span className={styles.statLabel}>{item.label}</span>
            <span className={styles.statValue}>{item.value}</span>
          </li>
        ))}
      </ul>
      <p className={styles.hint}>
        字符数按码点统计；单词数只统计由字母和数字组成的单词；行数按换行符切分，末尾换行后的空行也算一行。
      </p>

      <h3 className="group-title">整理方式</h3>
      <div className="form-grid">
        <label className="field-block">
          排序
          <select value={sort} onChange={(event) => setSort(event.target.value as SortMode)}>
            <option value="none">不排序</option>
            <option value="asc">升序</option>
            <option value="desc">降序</option>
            <option value="length">按长度</option>
            <option value="numeric">按数值</option>
          </select>
        </label>
        <label className="field-block">
          换行符
          <select value={eol} onChange={(event) => setEol(event.target.value as LineEnding)}>
            <option value="keep">保持原样</option>
            <option value="LF">LF（\n）</option>
            <option value="CRLF">CRLF（\r\n）</option>
          </select>
        </label>
        <label className="field-block">
          每行前缀
          <input
            value={prefix}
            onChange={(event) => setPrefix(event.target.value)}
            placeholder="例如 > "
            spellCheck={false}
          />
        </label>
        <label className="field-block">
          每行后缀
          <input
            value={suffix}
            onChange={(event) => setSuffix(event.target.value)}
            placeholder="例如 ;"
            spellCheck={false}
          />
        </label>
      </div>

      <div className={styles.row}>
        <label className={`field ${styles.check}`}>
          <input
            type="checkbox"
            checked={unique}
            onChange={(event) => setUnique(event.target.checked)}
          />
          按行去重
        </label>
        <label className={`field ${styles.check}`}>
          <input
            type="checkbox"
            checked={removeEmpty}
            onChange={(event) => setRemoveEmpty(event.target.checked)}
          />
          去空行
        </label>
        <label className={`field ${styles.check}`}>
          <input
            type="checkbox"
            checked={trim}
            onChange={(event) => setTrim(event.target.checked)}
          />
          去首尾空格
        </label>
        <label className={`field ${styles.check}`}>
          <input
            type="checkbox"
            checked={numbering}
            onChange={(event) => setNumbering(event.target.checked)}
          />
          加行号
        </label>
      </div>

      <p className={styles.hint}>
        处理顺序：去首尾空格 → 去空行 → 去重 → 排序 → 加前后缀 → 加行号 → 统一换行符。按数值排序时，没有数字的行排在后面。CRLF 换行在文本框里会显示成普通换行，复制结果时仍然保留。
      </p>

      <label className="pane-label" htmlFor="tidy-result">
        结果
      </label>
      <textarea id="tidy-result" readOnly value={result} />

      <p className="status" role="status" aria-live="polite">
        {text === '' ? '请输入要整理的文本。' : `结果共 ${resultLines} 行。`}
      </p>

      <div className="toolbar">
        <CopyButton id="tidy-result" value={result} state={state} onCopy={copy} />
        <button
          type="button"
          className="btn"
          onClick={() => setText(result)}
          disabled={result === '' || result === text}
        >
          用结果替换输入
        </button>
      </div>
    </>
  );
}

/* ---------- 命名风格转换 ---------- */

function CasePanel() {
  const [input, setInput] = useState('');
  const { state, copy } = useCopy();

  const results = useMemo(
    () =>
      NAME_STYLES.map((style) => ({
        id: style.id,
        label: style.label,
        value: convertName(input, style.id)
      })),
    [input]
  );

  return (
    <>
      <h2 className="group-title">命名风格转换</h2>

      <label className="pane-label" htmlFor="case-input">
        标识符（每行一个）
      </label>
      <textarea
        id="case-input"
        value={input}
        onChange={(event) => setInput(event.target.value)}
        placeholder={'user_name\nHTTPServer'}
        spellCheck={false}
      />

      {input.trim() === '' ? (
        <p className="status">请输入至少一个标识符。</p>
      ) : (
        results.map((item) => (
          <div className="command" key={item.id}>
            <div className="command-head">
              <h3 className="command-title">{item.label}</h3>
              <CopyButton
                id={`case-${item.id}`}
                value={item.value}
                state={state}
                onCopy={copy}
              />
            </div>
            <pre className="command-code">{item.value === '' ? '（没有可转换的内容）' : item.value}</pre>
          </div>
        ))
      )}
    </>
  );
}

/* ---------- Markdown 预览 ---------- */

function MarkdownPanel() {
  const [source, setSource] = useState('');
  const { state, copy } = useCopy();

  const result = useMemo(() => renderMarkdown(source), [source]);

  return (
    <>
      <h2 className="group-title">Markdown 预览</h2>

      <div className="panes">
        <div>
          <label className="pane-label" htmlFor="markdown-input">
            Markdown
          </label>
          <textarea
            id="markdown-input"
            value={source}
            onChange={(event) => setSource(event.target.value)}
            placeholder="# 标题&#10;&#10;在这里输入 Markdown"
            spellCheck={false}
          />
        </div>
        <div>
          <span className="pane-label">预览</span>
          {source.trim() === '' && <p className="status">在左侧输入 Markdown 后显示预览。</p>}
          {source.trim() !== '' && !result.ok && <p className="status error">{result.error}</p>}
          {source.trim() !== '' && result.ok && (
            // 这里的 html 是 DOMPurify 消毒后的结果（见 src/lib/markdown.ts），脚本不会执行
            <div className={styles.preview} dangerouslySetInnerHTML={{ __html: result.html }} />
          )}
        </div>
      </div>

      <div className={`toolbar ${styles.gapTop}`}>
        <CopyButton
          id="markdown-html"
          value={result.ok ? result.html : ''}
          state={state}
          onCopy={copy}
          label="复制 HTML"
        />
      </div>

      <p className="ip-note">
        预览已消毒，脚本不会执行；Markdown 里直接写的 HTML 也会先消毒再显示，复制的 HTML 同样是消毒后的结果。
      </p>
    </>
  );
}

/* ---------- 页面 ---------- */

export default function TextTools() {
  usePageTitle('文本处理');

  const [tab, setTab] = useState<TabId>('regex');

  return (
    <Layout>
      <h1 className="page-title">文本处理</h1>
      <p className="lead">
        正则测试、文本对比、文本整理、命名风格转换与 Markdown 预览。所有内容只在浏览器本地处理，不会上传到任何服务器。
      </p>

      <div className={styles.tabs}>
        <div className="api-seg" role="tablist" aria-label="文本处理功能">
          {TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              id={`tab-${item.id}`}
              aria-controls={`panel-${item.id}`}
              aria-selected={tab === item.id}
              className={tab === item.id ? 'is-on' : undefined}
              onClick={() => setTab(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      <section id="panel-regex" role="tabpanel" aria-labelledby="tab-regex" hidden={tab !== 'regex'}>
        <RegexPanel />
      </section>
      <section id="panel-diff" role="tabpanel" aria-labelledby="tab-diff" hidden={tab !== 'diff'}>
        <DiffPanel />
      </section>
      <section id="panel-tidy" role="tabpanel" aria-labelledby="tab-tidy" hidden={tab !== 'tidy'}>
        <TidyPanel />
      </section>
      <section id="panel-case" role="tabpanel" aria-labelledby="tab-case" hidden={tab !== 'case'}>
        <CasePanel />
      </section>
      <section
        id="panel-markdown"
        role="tabpanel"
        aria-labelledby="tab-markdown"
        hidden={tab !== 'markdown'}
      >
        <MarkdownPanel />
      </section>
    </Layout>
  );
}
