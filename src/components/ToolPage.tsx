import { useRef } from 'react';
import { usePageTitle } from '../hooks/usePageTitle';
import { useTool } from '../hooks/useTool';
import type { Indent, TextTool } from '../lib/tool';
import Layout from './Layout';

export default function ToolPage({ tool }: { tool: TextTool }) {
  usePageTitle(tool.title);
  const { input, output, status, indent, setInput, format, minify, changeIndent, copy, clear } =
    useTool(tool);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  function handleClear() {
    clear();
    inputRef.current?.focus();
  }

  return (
    <Layout>
      <h1 className="page-title">{tool.title}</h1>
      <p className="lead">{tool.summary}，数据只在浏览器本地处理。</p>
      <div className="toolbar">
        <button type="button" className="btn btn-primary" onClick={format}>
          格式化
        </button>
        <button type="button" className="btn" onClick={minify}>
          压缩
        </button>
        <label className="field" htmlFor="indent">
          缩进
          <select
            id="indent"
            value={indent}
            onChange={(event) => changeIndent(event.target.value as Indent)}
          >
            <option value="2">2 空格</option>
            <option value="4">4 空格</option>
            <option value="tab">Tab</option>
          </select>
        </label>
        <button type="button" className="btn" onClick={copy}>
          复制结果
        </button>
        <button type="button" className="btn" onClick={handleClear}>
          清空
        </button>
      </div>
      <p
        className={status.kind ? `status ${status.kind}` : 'status'}
        role="status"
        aria-live="polite"
      >
        {status.text}
      </p>
      <div className="panes">
        <section>
          <label className="pane-label" htmlFor="input">
            输入
          </label>
          <textarea
            id="input"
            ref={inputRef}
            value={input}
            onChange={(event) => setInput(event.target.value)}
            spellCheck={false}
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            placeholder={tool.placeholder}
          />
        </section>
        <section>
          <label className="pane-label" htmlFor="output">
            结果
          </label>
          <textarea
            id="output"
            value={output}
            readOnly
            spellCheck={false}
            placeholder="结果会显示在这里"
          />
        </section>
      </div>
    </Layout>
  );
}
