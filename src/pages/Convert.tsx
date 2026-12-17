import { useEffect, useMemo, useState } from 'react';
import Layout from '../components/Layout';
import { usePageTitle } from '../hooks/usePageTitle';
import { copyText } from '../lib/clipboard';
import {
  csvToJson,
  iniToJson,
  jsonToCsv,
  jsonToIni,
  jsonToToml,
  jsonToYaml,
  tomlToJson,
  yamlToJson,
  type ConvertResult,
  type CsvDelimiter,
  type CsvNested
} from '../lib/convert';
import { minifyCss, minifyHtml, minifyJsonText } from '../lib/minify';
import { formatSql, minifySql } from '../lib/sql';
import styles from './Convert.module.css';

type TabId = 'csv' | 'yaml' | 'toml' | 'ini' | 'sql' | 'minify';

/** toJson 表示「源格式 → JSON」，fromJson 表示「JSON → 源格式」 */
type Direction = 'toJson' | 'fromJson';
type SqlMode = 'format' | 'minify';
type MinifyKind = 'css' | 'html' | 'json';

type Outcome =
  | { kind: 'empty'; text: ''; notes: string[] }
  | { kind: 'ok'; text: string; notes: string[] }
  | { kind: 'error'; text: ''; notes: string[]; error: string };

const TABS: Array<{ id: TabId; label: string; source: string }> = [
  { id: 'csv', label: 'CSV ↔ JSON', source: 'CSV' },
  { id: 'yaml', label: 'YAML ↔ JSON', source: 'YAML' },
  { id: 'toml', label: 'TOML ↔ JSON', source: 'TOML' },
  { id: 'ini', label: 'INI ↔ JSON', source: 'INI' },
  { id: 'sql', label: 'SQL 格式化', source: 'SQL' },
  { id: 'minify', label: '代码压缩', source: '' }
];

const EMPTY_INPUTS: Record<TabId, string> = {
  csv: '',
  yaml: '',
  toml: '',
  ini: '',
  sql: '',
  minify: ''
};

const SAMPLES: Record<string, string> = {
  'csv-toJson': '姓名,年龄,城市\n"张三",28,"北京, 朝阳"\n李四,34,上海\n',
  'csv-fromJson':
    '[\n  { "姓名": "张三", "年龄": 28, "地址": { "城市": "北京", "区": "朝阳" } },\n  { "姓名": "李四", "年龄": 34, "地址": { "城市": "上海", "区": "浦东" } }\n]',
  'yaml-toJson': 'name: 工具箱\nitems:\n  - id: 1\n    title: 格式转换\n  - id: 2\n    title: 时间戳\n',
  'yaml-fromJson': '{\n  "name": "工具箱",\n  "items": [\n    { "id": 1, "title": "格式转换" }\n  ]\n}',
  'toml-toJson': 'title = "工具箱"\n\n[owner]\nname = "mask"\ntags = ["a", "b"]\n',
  'toml-fromJson': '{\n  "title": "工具箱",\n  "owner": { "name": "mask", "tags": ["a", "b"] }\n}',
  'ini-toJson': '; 顶层配置\nname = 工具箱\n\n[server]\nhost = 127.0.0.1\nport = 8080\n',
  'ini-fromJson': '{\n  "name": "工具箱",\n  "server": { "host": "127.0.0.1", "port": 8080 }\n}',
  'sql-format':
    "select u.id, u.name, count(o.id) as total from users u left join orders o on o.user_id = u.id where u.active = 1 and o.total > 100 group by u.id, u.name order by total desc limit 10;",
  'sql-minify':
    "select  u.id,\n       u.name\nfrom   users u\nwhere  u.name = 'a  b'  -- 备注\n  and  u.age > 18;",
  'minify-css': '.card {\n  color: #333; /* 文字颜色 */\n  background: url("a b.png") no-repeat;\n}\n',
  'minify-html':
    '<div class="card">\n  <!-- 注释 -->\n  <p>你好</p>\n  <pre>  这里  保留  </pre>\n</div>\n',
  'minify-json': '{\n  "name": "工具箱",\n  "items": [1, 2, 3]\n}'
};

const HINTS: Record<string, string> = {
  'csv-toJson': '按 RFC 4180 解析：支持引号、"" 转义和字段内的换行，首行作表头；所有值默认按字符串输出。',
  'csv-fromJson': 'JSON 数组的每一项是一行；嵌套对象可按点号展开成列，数组一律写成 JSON 字符串。',
  'yaml-toJson': '用 yaml 库解析，输出缩进 2 空格的 JSON；只支持单个文档。',
  'yaml-fromJson': 'JSON 转成 YAML，缩进 2 空格。',
  'toml-toJson': '用 smol-toml 解析；TOML 的日期时间在 JSON 里写成字符串。',
  'toml-fromJson': 'TOML 的顶层必须是对象；TOML 没有 null，转换时会忽略 null 值。',
  'ini-toJson':
    '支持 [节]、; 与 # 注释、带引号的值；重复的键取后出现的值，值一律按字符串输出。值以 ; 或 # 开头会被当成注释，想保留请加引号。',
  'ini-fromJson': '对象写成 [节]；INI 没有数组，数组会写成 JSON 字符串；不支持多行值。',
  'sql-format': '关键字统一大写，各子句另起一行；字符串与标识符里的内容原样保留，函数名不改大小写。',
  'sql-minify': '去掉注释、换行和多余空白，不改关键字大小写；字符串与标识符里的内容原样保留。',
  'minify-css': '去掉注释并折叠空白；字符串和 url() 里的内容原样保留。',
  'minify-html': '去掉注释；标签之间只含空白的文本，含换行的整段删除，其余留一个空格；pre / textarea / script / style 内部不动。',
  'minify-json': '压缩成一行，字符串与数字按原文输出。'
};

function modeKey(tab: TabId, dir: Direction, sqlMode: SqlMode, minifyKind: MinifyKind): string {
  if (tab === 'sql') return `sql-${sqlMode}`;
  if (tab === 'minify') return `minify-${minifyKind}`;
  return `${tab}-${dir}`;
}

function sourceName(tab: TabId, minifyKind: MinifyKind): string {
  if (tab === 'minify') return minifyKind.toUpperCase();
  const found = TABS.find((item) => item.id === tab);
  return found ? found.source : '';
}

function run(
  tab: TabId,
  dir: Direction,
  text: string,
  options: {
    inDelimiter: CsvDelimiter | 'auto';
    outDelimiter: CsvDelimiter;
    numbers: boolean;
    nested: CsvNested;
    sqlMode: SqlMode;
    minifyKind: MinifyKind;
  }
): ConvertResult {
  switch (tab) {
    case 'csv':
      return dir === 'toJson'
        ? csvToJson(text, { delimiter: options.inDelimiter, numbers: options.numbers })
        : jsonToCsv(text, { delimiter: options.outDelimiter, nested: options.nested });
    case 'yaml':
      return dir === 'toJson' ? yamlToJson(text) : jsonToYaml(text);
    case 'toml':
      return dir === 'toJson' ? tomlToJson(text) : jsonToToml(text);
    case 'ini':
      return dir === 'toJson' ? iniToJson(text) : jsonToIni(text);
    case 'sql':
      return {
        text: options.sqlMode === 'format' ? formatSql(text) : minifySql(text),
        notes: []
      };
    case 'minify':
      return {
        text:
          options.minifyKind === 'css'
            ? minifyCss(text)
            : options.minifyKind === 'html'
              ? minifyHtml(text)
              : minifyJsonText(text),
        notes: []
      };
  }
}

function outputFile(
  tab: TabId,
  dir: Direction,
  sqlMode: SqlMode,
  minifyKind: MinifyKind
): { name: string; mime: string } {
  if (tab === 'sql') {
    return { name: sqlMode === 'format' ? 'formatted.sql' : 'minified.sql', mime: 'text/plain' };
  }
  if (tab === 'minify') {
    if (minifyKind === 'css') return { name: 'min.css', mime: 'text/css' };
    if (minifyKind === 'html') return { name: 'min.html', mime: 'text/html' };
    return { name: 'min.json', mime: 'application/json' };
  }
  if (dir === 'toJson') return { name: 'converted.json', mime: 'application/json' };
  if (tab === 'csv') return { name: 'converted.csv', mime: 'text/csv' };
  if (tab === 'yaml') return { name: 'converted.yaml', mime: 'text/yaml' };
  if (tab === 'toml') return { name: 'converted.toml', mime: 'text/plain' };
  return { name: 'converted.ini', mime: 'text/plain' };
}

function errorText(error: unknown): string {
  return error instanceof Error && error.message ? error.message : '转换失败，请检查输入内容。';
}

export default function Convert() {
  usePageTitle('格式转换');

  const [tab, setTab] = useState<TabId>('csv');
  const [dir, setDir] = useState<Direction>('toJson');
  const [inputs, setInputs] = useState<Record<TabId, string>>(EMPTY_INPUTS);
  const [inDelimiter, setInDelimiter] = useState<CsvDelimiter | 'auto'>('auto');
  const [outDelimiter, setOutDelimiter] = useState<CsvDelimiter>(',');
  const [numbers, setNumbers] = useState(false);
  const [nested, setNested] = useState<CsvNested>('flatten');
  const [sqlMode, setSqlMode] = useState<SqlMode>('format');
  const [minifyKind, setMinifyKind] = useState<MinifyKind>('css');
  const [flash, setFlash] = useState<{ text: string; kind: 'ok' | 'error' } | null>(null);

  const input = inputs[tab];
  const isPair = tab === 'csv' || tab === 'yaml' || tab === 'toml' || tab === 'ini';
  const source = sourceName(tab, minifyKind);
  const key = modeKey(tab, dir, sqlMode, minifyKind);

  const outcome = useMemo<Outcome>(() => {
    if (input.trim() === '') return { kind: 'empty', text: '', notes: [] };
    try {
      const result = run(tab, dir, input, {
        inDelimiter,
        outDelimiter,
        numbers,
        nested,
        sqlMode,
        minifyKind
      });
      return { kind: 'ok', text: result.text, notes: result.notes };
    } catch (error) {
      return { kind: 'error', text: '', notes: [], error: errorText(error) };
    }
  }, [input, tab, dir, inDelimiter, outDelimiter, numbers, nested, sqlMode, minifyKind]);

  // 输入或选项一变，复制、下载的提示就过期了
  useEffect(() => {
    setFlash(null);
  }, [input, tab, dir, inDelimiter, outDelimiter, numbers, nested, sqlMode, minifyKind]);

  const hasOutput = outcome.kind === 'ok' && outcome.text !== '';

  function setInput(value: string): void {
    setInputs((previous) => ({ ...previous, [tab]: value }));
  }

  function switchDirection(next: Direction): void {
    if (next === dir) return;
    // 反向时把上一次的结果拿来当输入，方便来回改
    if (outcome.kind === 'ok' && outcome.text !== '') {
      setInputs((previous) => ({ ...previous, [tab]: outcome.text }));
    }
    setDir(next);
  }

  async function copy(): Promise<void> {
    if (!hasOutput) {
      setFlash({ text: '没有可复制的结果。', kind: 'error' });
      return;
    }
    try {
      await copyText(outcome.text);
      setFlash({ text: '已复制到剪贴板。', kind: 'ok' });
    } catch {
      setFlash({ text: '复制失败，请手动选中结果复制。', kind: 'error' });
    }
  }

  function download(): void {
    if (!hasOutput) {
      setFlash({ text: '没有可下载的结果。', kind: 'error' });
      return;
    }
    const file = outputFile(tab, dir, sqlMode, minifyKind);
    const blob = new Blob([outcome.text], { type: `${file.mime};charset=utf-8` });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = file.name;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
    setFlash({ text: `已下载 ${file.name}。`, kind: 'ok' });
  }

  let statusText = '';
  let statusKind: '' | 'ok' | 'error' = '';
  if (flash) {
    statusText = flash.text;
    statusKind = flash.kind;
  } else if (outcome.kind === 'empty') {
    statusText = `请输入或粘贴${source}内容，结果会显示在右边。`;
  } else if (outcome.kind === 'error') {
    statusText = outcome.error;
    statusKind = 'error';
  } else {
    if (tab === 'minify') statusText = '已压缩。';
    else if (tab === 'sql') statusText = sqlMode === 'format' ? '已格式化。' : '已压缩。';
    else statusText = '转换完成。';
    statusKind = 'ok';
  }

  const inputLabel = isPair && dir === 'fromJson' ? 'JSON' : source;
  const outputLabel = isPair
    ? dir === 'toJson'
      ? 'JSON'
      : source
    : tab === 'sql'
      ? sqlMode === 'format'
        ? '格式化结果'
        : '压缩结果'
      : '压缩结果';

  return (
    <Layout wide>
      <h1 className="page-title">格式转换</h1>
      <p className="lead">
        CSV、YAML、TOML、INI 与 JSON 互转，SQL 格式化，CSS / HTML / JSON 压缩。所有数据只在浏览器本地处理，不会上传。
      </p>

      <div className={styles.tabs} role="group" aria-label="转换类型">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={tab === item.id}
            className={tab === item.id ? 'btn btn-small is-on' : 'btn btn-small'}
            onClick={() => setTab(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className="toolbar">
        {isPair && (
          <div className={styles.seg} role="group" aria-label="转换方向">
            <button
              type="button"
              className={dir === 'toJson' ? `${styles.segBtn} ${styles.on}` : styles.segBtn}
              aria-pressed={dir === 'toJson'}
              onClick={() => switchDirection('toJson')}
            >
              {source} → JSON
            </button>
            <button
              type="button"
              className={dir === 'fromJson' ? `${styles.segBtn} ${styles.on}` : styles.segBtn}
              aria-pressed={dir === 'fromJson'}
              onClick={() => switchDirection('fromJson')}
            >
              JSON → {source}
            </button>
          </div>
        )}

        {tab === 'sql' && (
          <div className={styles.seg} role="group" aria-label="处理方式">
            <button
              type="button"
              className={sqlMode === 'format' ? `${styles.segBtn} ${styles.on}` : styles.segBtn}
              aria-pressed={sqlMode === 'format'}
              onClick={() => setSqlMode('format')}
            >
              格式化
            </button>
            <button
              type="button"
              className={sqlMode === 'minify' ? `${styles.segBtn} ${styles.on}` : styles.segBtn}
              aria-pressed={sqlMode === 'minify'}
              onClick={() => setSqlMode('minify')}
            >
              压缩
            </button>
          </div>
        )}

        {tab === 'minify' && (
          <div className={styles.seg} role="group" aria-label="代码类型">
            <button
              type="button"
              className={minifyKind === 'css' ? `${styles.segBtn} ${styles.on}` : styles.segBtn}
              aria-pressed={minifyKind === 'css'}
              onClick={() => setMinifyKind('css')}
            >
              CSS
            </button>
            <button
              type="button"
              className={minifyKind === 'html' ? `${styles.segBtn} ${styles.on}` : styles.segBtn}
              aria-pressed={minifyKind === 'html'}
              onClick={() => setMinifyKind('html')}
            >
              HTML
            </button>
            <button
              type="button"
              className={minifyKind === 'json' ? `${styles.segBtn} ${styles.on}` : styles.segBtn}
              aria-pressed={minifyKind === 'json'}
              onClick={() => setMinifyKind('json')}
            >
              JSON
            </button>
          </div>
        )}

        {tab === 'csv' && dir === 'toJson' && (
          <>
            <label className="field" htmlFor="csv-in-delimiter">
              分隔符
              <select
                id="csv-in-delimiter"
                value={inDelimiter}
                onChange={(event) => setInDelimiter(event.target.value as CsvDelimiter | 'auto')}
              >
                <option value="auto">自动识别</option>
                <option value=",">逗号</option>
                <option value=";">分号</option>
                <option value={'\t'}>制表符</option>
                <option value="|">竖线</option>
              </select>
            </label>
            <label className={styles.check}>
              <input
                type="checkbox"
                checked={numbers}
                onChange={(event) => setNumbers(event.target.checked)}
              />
              把纯数字转成数字
            </label>
          </>
        )}

        {tab === 'csv' && dir === 'fromJson' && (
          <>
            <label className="field" htmlFor="csv-out-delimiter">
              分隔符
              <select
                id="csv-out-delimiter"
                value={outDelimiter}
                onChange={(event) => setOutDelimiter(event.target.value as CsvDelimiter)}
              >
                <option value=",">逗号</option>
                <option value=";">分号</option>
                <option value={'\t'}>制表符</option>
                <option value="|">竖线</option>
              </select>
            </label>
            <label className="field" htmlFor="csv-nested">
              嵌套对象
              <select
                id="csv-nested"
                value={nested}
                onChange={(event) => setNested(event.target.value as CsvNested)}
              >
                <option value="flatten">按点号展开成列</option>
                <option value="json">写成 JSON 字符串</option>
              </select>
            </label>
          </>
        )}
      </div>

      <div className="toolbar">
        <button type="button" className="btn btn-primary" onClick={() => void copy()} disabled={!hasOutput}>
          复制结果
        </button>
        <button type="button" className="btn" onClick={download} disabled={!hasOutput}>
          下载文件
        </button>
        <button type="button" className="btn" onClick={() => setInput(SAMPLES[key] ?? '')}>
          填入示例
        </button>
        <button type="button" className="btn" onClick={() => setInput('')}>
          清空
        </button>
      </div>

      <p
        className={statusKind ? `status ${statusKind}` : 'status'}
        role="status"
        aria-live="polite"
      >
        {statusText}
      </p>

      {outcome.kind === 'ok' && outcome.notes.length > 0 && (
        <ul className={styles.notes}>
          {outcome.notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      )}

      <p className="field-hint">{HINTS[key]}</p>

      {tab === 'minify' && (
        <p className={styles.note}>
          不提供 JavaScript 压缩：浏览器端没有可靠的压缩器，压缩时很容易破坏代码。
        </p>
      )}

      <div className="panes">
        <section>
          <label className="pane-label" htmlFor="convert-input">
            {inputLabel}
          </label>
          <textarea
            id="convert-input"
            value={input}
            onChange={(event) => setInput(event.target.value)}
            spellCheck={false}
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            placeholder={`在此粘贴${inputLabel}内容`}
          />
        </section>
        <section>
          <label className="pane-label" htmlFor="convert-output">
            {outputLabel}
          </label>
          <textarea
            id="convert-output"
            value={outcome.text}
            readOnly
            spellCheck={false}
            placeholder="结果会显示在这里"
          />
        </section>
      </div>
    </Layout>
  );
}
