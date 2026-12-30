import { useMemo, useRef, useState } from 'react';
import Layout from '../components/Layout';
import { usePageTitle } from '../hooks/usePageTitle';
import { useTool } from '../hooks/useTool';
import { copyText } from '../lib/clipboard';
import { JsonPathError, queryJsonPath, type JsonPathMatch } from '../lib/jsonpath';
import { validateJsonSchema, type SchemaIssue } from '../lib/jsonschema';
import { generateTypes, type TypeTarget } from '../lib/jsontypes';
import type { Indent } from '../lib/tool';
import { jsonTool } from '../tools';
import styles from './JsonTool.module.css';

type Tab = 'format' | 'path' | 'schema' | 'types';

const TABS: { id: Tab; label: string }[] = [
  { id: 'format', label: '格式化 / 压缩' },
  { id: 'path', label: 'JSONPath 查询' },
  { id: 'schema', label: 'Schema 校验' },
  { id: 'types', label: '类型生成' }
];

const PATH_SAMPLE_JSON = `{
  "store": {
    "book": [
      { "title": "深入理解计算机系统", "price": 8, "tags": ["计算机", "经典"] },
      { "title": "人类简史", "price": 12, "tags": ["历史"] }
    ],
    "bicycle": { "color": "red", "price": 20 }
  }
}`;

const PATH_SAMPLES: { label: string; path: string }[] = [
  { label: '低于 10 元的书名', path: '$.store.book[?(@.price < 10)].title' },
  { label: '全部价格', path: '$..price' },
  { label: '第一本书', path: '$.store.book[0]' },
  { label: '所有标签', path: '$.store.book[*].tags[*]' },
  { label: '带 bicycle 的节点', path: '$..bicycle' },
  { label: '全部值', path: '$..*' }
];

const SCHEMA_SAMPLE = `{
  "type": "object",
  "required": ["name", "age"],
  "properties": {
    "name": { "type": "string", "minLength": 1 },
    "age": { "type": "integer", "minimum": 0 },
    "email": { "type": "string", "format": "email" },
    "tags": { "type": "array", "items": { "type": "string" } }
  }
}`;

const SCHEMA_DATA_SAMPLE = `{
  "name": "张三",
  "age": 28,
  "email": "zhangsan@example.com",
  "tags": ["用户"]
}`;

const TYPES_SAMPLES: { label: string; text: string }[] = [
  {
    label: '嵌套对象',
    text: `{
  "id": 1001,
  "name": "张三",
  "active": true,
  "score": 95.5,
  "address": { "city": "上海", "zip": "200000" },
  "tags": ["admin", "dev"]
}`
  },
  {
    label: '数组与可选字段',
    text: `[
  { "id": 1, "title": "第一条", "publishedAt": "2026-01-01", "meta": { "views": 10 } },
  { "id": 2, "title": "第二条", "meta": { "views": 20, "likes": 3 } }
]`
  },
  {
    label: '混合类型',
    text: `{
  "value": null,
  "mixed": [1, "two", true],
  "nested": [[0, 1], [2, 3]]
}`
  }
];

function FormatPanel() {
  const { input, output, status, indent, setInput, format, minify, changeIndent, copy, clear } =
    useTool(jsonTool);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  return (
    <section className="time-card">
      <h2 className="time-title">格式化 / 压缩</h2>
      <div className="toolbar">
        <button type="button" className="btn btn-primary" onClick={format}>
          格式化
        </button>
        <button type="button" className="btn" onClick={minify}>
          压缩
        </button>
        <label className="field" htmlFor="json-indent">
          缩进
          <select
            id="json-indent"
            value={indent}
            onChange={(event) => changeIndent(event.target.value as Indent)}
          >
            <option value="2">2 空格</option>
            <option value="4">4 空格</option>
            <option value="tab">Tab</option>
          </select>
        </label>
        <button type="button" className="btn" onClick={() => void copy()}>
          复制结果
        </button>
        <button
          type="button"
          className="btn"
          onClick={() => {
            clear();
            inputRef.current?.focus();
          }}
        >
          清空
        </button>
      </div>
      <p className={status.kind ? `status ${status.kind}` : 'status'} role="status" aria-live="polite">
        {status.text}
      </p>
      <div className="panes">
        <section>
          <label className="pane-label" htmlFor="json-input">
            输入
          </label>
          <textarea
            id="json-input"
            ref={inputRef}
            value={input}
            onChange={(event) => setInput(event.target.value)}
            spellCheck={false}
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            placeholder={jsonTool.placeholder}
          />
        </section>
        <section>
          <label className="pane-label" htmlFor="json-output">
            结果
          </label>
          <textarea
            id="json-output"
            value={output}
            readOnly
            spellCheck={false}
            placeholder="结果会显示在这里"
          />
        </section>
      </div>
      <p className="ip-note">
        格式化用自写解析器重排，不经过 JSON.parse 重新序列化，超长整数不会丢精度；出错时会提示到第几行第几列。
      </p>
    </section>
  );
}

const MAX_SHOWN_MATCHES = 200;

function valuePreview(value: unknown): string {
  const text = JSON.stringify(value, null, 2);
  if (text === undefined) return String(value);
  return text.length > 1600 ? `${text.slice(0, 1600)}\n…（内容较长，已截断）` : text;
}

function PathPanel() {
  const [jsonText, setJsonText] = useState(PATH_SAMPLE_JSON);
  const [pathText, setPathText] = useState(PATH_SAMPLES[0].path);
  const [copied, setCopied] = useState('');

  const parsed = useMemo(() => {
    if (jsonText.trim() === '') return { value: undefined, error: '请先输入 JSON。' };
    try {
      return { value: JSON.parse(jsonText) as unknown, error: '' };
    } catch (cause) {
      return {
        value: undefined,
        error: `JSON 解析失败：${cause instanceof Error ? cause.message : '格式不正确'}`
      };
    }
  }, [jsonText]);

  const result = useMemo(() => {
    if (parsed.error !== '') return { matches: [] as JsonPathMatch[], error: parsed.error };
    try {
      return { matches: queryJsonPath(parsed.value, pathText), error: '' };
    } catch (cause) {
      return {
        matches: [] as JsonPathMatch[],
        error: cause instanceof JsonPathError || cause instanceof Error ? cause.message : '查询失败。'
      };
    }
  }, [parsed, pathText]);

  async function copy(id: string, text: string) {
    try {
      await copyText(text);
      setCopied(id);
      window.setTimeout(() => setCopied((current) => (current === id ? '' : current)), 1500);
    } catch {
      setCopied('');
    }
  }

  return (
    <section className="time-card">
      <h2 className="time-title">JSONPath 查询</h2>
      <div className="form-grid">
        <label className="field-block field-wide">
          JSONPath 表达式
          <input
            value={pathText}
            onChange={(event) => setPathText(event.target.value)}
            spellCheck={false}
            placeholder="例如 $.store.book[?(@.price < 10)].title"
          />
          <span className="field-hint">
            支持 $ 根、.key、['key']、[0]、[*]、[1:5:2]、['a','b']、.. 递归下降与 [?(@.字段 比较 值)] 过滤（&amp;&amp;、||、!、==、!=、&lt;、&lt;=、&gt;、&gt;=）。
          </span>
        </label>
      </div>

      <h3 className="group-title">常用示例</h3>
      <div className="toolbar">
        {PATH_SAMPLES.map((sample) => (
          <button
            key={sample.label}
            type="button"
            className="btn btn-small"
            onClick={() => setPathText(sample.path)}
          >
            {sample.label}
          </button>
        ))}
      </div>

      <div className="panes">
        <section>
          <label className="pane-label" htmlFor="path-json">
            JSON 输入
          </label>
          <textarea
            id="path-json"
            className={styles.code}
            value={jsonText}
            onChange={(event) => setJsonText(event.target.value)}
            spellCheck={false}
          />
        </section>
        <section>
          <span className="pane-label">查询结果</span>
          {result.error !== '' ? (
            <p className="status error" role="status">
              {result.error}
            </p>
          ) : result.matches.length === 0 ? (
            <p className="status">没有匹配到任何内容。</p>
          ) : (
            <>
              <p className="status ok" role="status">
                找到 {result.matches.length} 个结果
                {result.matches.length > MAX_SHOWN_MATCHES
                  ? `，下面只显示前 ${MAX_SHOWN_MATCHES} 个（复制按钮仍包含全部结果）`
                  : ''}
                。
              </p>
              <div className={styles.results}>
                {result.matches.slice(0, MAX_SHOWN_MATCHES).map((match, index) => (
                  <div className={styles.match} key={`${match.path}-${index}`}>
                    <div className={styles.matchHead}>
                      <code className={styles.matchPath}>{match.path}</code>
                      <button
                        type="button"
                        className="btn btn-small"
                        onClick={() => void copy(`match-${index}`, JSON.stringify(match.value, null, 2))}
                      >
                        {copied === `match-${index}` ? '已复制' : '复制值'}
                      </button>
                    </div>
                    <pre className={styles.value}>{valuePreview(match.value)}</pre>
                  </div>
                ))}
              </div>
            </>
          )}
        </section>
      </div>

      <div className="toolbar">
        <button
          type="button"
          className="btn"
          disabled={result.error !== '' || result.matches.length === 0}
          onClick={() => void copy('values', JSON.stringify(result.matches.map((m) => m.value), null, 2))}
        >
          {copied === 'values' ? '已复制' : '复制所有值（JSON 数组）'}
        </button>
        <button
          type="button"
          className="btn"
          disabled={result.error !== '' || result.matches.length === 0}
          onClick={() => void copy('paths', result.matches.map((m) => m.path).join('\n'))}
        >
          {copied === 'paths' ? '已复制' : '复制所有路径'}
        </button>
        <button type="button" className="btn" onClick={() => setJsonText(PATH_SAMPLE_JSON)}>
          恢复示例 JSON
        </button>
      </div>
      <p className="ip-note">
        查询使用 JSON.parse 解析，大整数可能丢失精度；需要保留原始字面量时请用「格式化 / 压缩」。过滤表达式里的 @ 表示当前元素，不支持 $ 根引用。
      </p>
    </section>
  );
}

function SchemaPanel() {
  const [schemaText, setSchemaText] = useState(SCHEMA_SAMPLE);
  const [dataText, setDataText] = useState(SCHEMA_DATA_SAMPLE);
  const [result, setResult] = useState<{
    ok: boolean;
    issues: SchemaIssue[];
    setupError: string;
    ran: boolean;
  } | null>(null);

  function run() {
    if (schemaText.trim() === '' || dataText.trim() === '') {
      setResult({ ok: false, issues: [], setupError: '请填写 Schema 和数据。', ran: true });
      return;
    }
    const outcome = validateJsonSchema(schemaText, dataText);
    if (outcome.ok) {
      setResult({ ok: true, issues: [], setupError: '', ran: true });
    } else {
      setResult({
        ok: false,
        issues: outcome.issues,
        setupError: outcome.setupError ?? '',
        ran: true
      });
    }
  }

  return (
    <section className="time-card">
      <h2 className="time-title">JSON Schema 校验</h2>
      <div className="panes">
        <section>
          <label className="pane-label" htmlFor="schema-text">
            Schema
          </label>
          <textarea
            id="schema-text"
            className={styles.code}
            value={schemaText}
            onChange={(event) => setSchemaText(event.target.value)}
            spellCheck={false}
          />
        </section>
        <section>
          <label className="pane-label" htmlFor="schema-data">
            待校验数据
          </label>
          <textarea
            id="schema-data"
            className={styles.code}
            value={dataText}
            onChange={(event) => setDataText(event.target.value)}
            spellCheck={false}
          />
        </section>
      </div>
      <div className="toolbar">
        <button type="button" className="btn btn-primary" onClick={run}>
          校验
        </button>
        <button
          type="button"
          className="btn"
          onClick={() => {
            setSchemaText(SCHEMA_SAMPLE);
            setDataText(SCHEMA_DATA_SAMPLE);
            setResult(null);
          }}
        >
          恢复示例
        </button>
        <button
          type="button"
          className="btn"
          onClick={() => {
            setSchemaText('');
            setDataText('');
            setResult(null);
          }}
        >
          清空
        </button>
      </div>

      {result === null ? (
        <p className="status">粘贴 Schema 和数据后点击校验。</p>
      ) : result.setupError !== '' ? (
        <p className="status error" role="status">
          {result.setupError}
        </p>
      ) : result.ok ? (
        <p className="status ok" role="status">
          校验通过：数据符合 Schema。
        </p>
      ) : (
        <>
          <p className="status error" role="status">
            校验未通过，共 {result.issues.length} 处不符合：
          </p>
          <ul className={styles.issues}>
            {result.issues.map((issue, index) => (
              <li className={styles.issue} key={`${issue.path}-${issue.keyword}-${index}`}>
                <code className={styles.issuePath}>{issue.path}</code>
                <span className={styles.issueMessage}>{issue.message}</span>
                <span className={styles.issueKeyword}>{issue.keyword}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      <p className="ip-note">
        使用 ajv 在浏览器本地校验，支持 draft-07 与 2019-09 / 2020-12（按 Schema 里的 $schema 自动选择），并启用 format 校验（例如 email、uri、date-time）。
      </p>
    </section>
  );
}

const TARGETS: { id: TypeTarget; label: string; note: string }[] = [
  { id: 'ts', label: 'TypeScript', note: 'interface + 可选字段，unknown 表示无法判断' },
  { id: 'go', label: 'Go', note: 'struct + json tag，整数 int64、小数 float64' },
  { id: 'rust', label: 'Rust', note: 'struct + serde 派生，字段自动转 snake_case' }
];

function TypesPanel() {
  const [jsonText, setJsonText] = useState(TYPES_SAMPLES[0].text);
  const [target, setTarget] = useState<TypeTarget>('ts');
  const [output, setOutput] = useState('');
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);

  function run(nextTarget: TypeTarget) {
    const trimmed = jsonText.trim();
    if (trimmed === '') {
      setError('请输入 JSON。');
      setOutput('');
      return;
    }
    const result = generateTypes(trimmed, nextTarget);
    if (result.ok) {
      setOutput(result.code);
      setError('');
    } else {
      setOutput('');
      setError(result.error);
    }
  }

  function pickTarget(next: TypeTarget) {
    setTarget(next);
    if (output !== '' || error !== '') run(next);
  }

  async function copy() {
    if (output === '') return;
    try {
      await copyText(output);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  }

  const active = TARGETS.find((item) => item.id === target) ?? TARGETS[0];

  return (
    <section className="time-card">
      <h2 className="time-title">JSON 转类型定义</h2>
      <div className="toolbar" role="group" aria-label="目标语言">
        {TARGETS.map((item) => (
          <button
            key={item.id}
            type="button"
            className={item.id === target ? 'btn btn-small is-on' : 'btn btn-small'}
            aria-pressed={item.id === target}
            onClick={() => pickTarget(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>
      <p className="status">{active.note}</p>

      <h3 className="group-title">示例</h3>
      <div className="toolbar">
        {TYPES_SAMPLES.map((sample) => (
          <button
            key={sample.label}
            type="button"
            className="btn btn-small"
            onClick={() => {
              setJsonText(sample.text);
              const result = generateTypes(sample.text, target);
              if (result.ok) {
                setOutput(result.code);
                setError('');
              }
            }}
          >
            {sample.label}
          </button>
        ))}
      </div>

      <div className="panes">
        <section>
          <label className="pane-label" htmlFor="types-json">
            示例 JSON
          </label>
          <textarea
            id="types-json"
            className={styles.code}
            value={jsonText}
            onChange={(event) => setJsonText(event.target.value)}
            spellCheck={false}
          />
        </section>
        <section>
          <label className="pane-label" htmlFor="types-output">
            {active.label} 类型定义
          </label>
          <textarea
            id="types-output"
            className={styles.code}
            value={output}
            readOnly
            spellCheck={false}
            placeholder="点击「生成类型」后显示结果"
          />
        </section>
      </div>

      <div className="toolbar">
        <button type="button" className="btn btn-primary" onClick={() => run(target)}>
          生成类型
        </button>
        <button type="button" className="btn" onClick={() => void copy()} disabled={output === ''}>
          {copied ? '已复制' : '复制结果'}
        </button>
      </div>
      {error !== '' && (
        <p className="status error" role="status">
          {error}
        </p>
      )}
      <p className="ip-note">
        数组会合并所有元素的字段，只在部分元素里出现的字段标为可选；null 与不同类型的值会生成联合类型（Go / Rust 用 interface{} 或 serde_json::Value 表示）。推断基于示例数据，生成后请按实际接口调整。
      </p>
    </section>
  );
}

export default function JsonTool() {
  usePageTitle('JSON 工具');

  const [tab, setTab] = useState<Tab>('format');

  return (
    <Layout wide>
      <h1 className="page-title">JSON 工具</h1>
      <p className="lead">
        格式化、压缩与校验 JSON，支持 JSONPath 查询、JSON Schema 校验，以及把示例 JSON 转成 TypeScript、Go、Rust 类型定义。数据只在浏览器本地处理。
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
      <div hidden={tab !== 'format'}>
        <FormatPanel />
      </div>
      <div hidden={tab !== 'path'}>
        <PathPanel />
      </div>
      <div hidden={tab !== 'schema'}>
        <SchemaPanel />
      </div>
      <div hidden={tab !== 'types'}>
        <TypesPanel />
      </div>
    </Layout>
  );
}
