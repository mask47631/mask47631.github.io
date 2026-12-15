import { useRef, useState } from 'react';
import { copyText } from '../lib/clipboard';
import type { Indent, TextTool, ToolAction } from '../lib/tool';

export type Status = {
  text: string;
  kind: '' | 'ok' | 'error';
};

const INDENT: Record<Indent, string> = {
  '2': '  ',
  '4': '    ',
  tab: '\t'
};

export function useTool(tool: TextTool) {
  const [input, setInput] = useState('');
  const [output, setOutput] = useState('');
  const [status, setStatus] = useState<Status>({ text: '', kind: '' });
  const [indent, setIndent] = useState<Indent>('2');
  const lastAction = useRef<ToolAction | null>(null);

  function run(action: ToolAction, text: string, indentValue: Indent): void {
    if (!text.trim()) {
      setOutput('');
      lastAction.current = null;
      setStatus({ text: tool.emptyMessage, kind: 'error' });
      return;
    }
    try {
      setOutput(tool.run(text, action, INDENT[indentValue]));
      lastAction.current = action;
      setStatus({ text: action === 'format' ? '已格式化。' : '已压缩。', kind: 'ok' });
    } catch (error) {
      setOutput('');
      lastAction.current = null;
      setStatus({ text: tool.describeError(text, error), kind: 'error' });
    }
  }

  return {
    input,
    output,
    status,
    indent,
    setInput,
    format: () => run('format', input, indent),
    minify: () => run('minify', input, indent),
    changeIndent(value: Indent) {
      setIndent(value);
      if (lastAction.current === 'format') run('format', input, value);
    },
    async copy() {
      if (!output) {
        setStatus({ text: '没有可复制的结果。', kind: 'error' });
        return;
      }
      try {
        await copyText(output);
        setStatus({ text: '已复制到剪贴板。', kind: 'ok' });
      } catch {
        setStatus({ text: '复制失败，请手动选择结果复制。', kind: 'error' });
      }
    },
    clear() {
      setInput('');
      setOutput('');
      lastAction.current = null;
      setStatus({ text: '', kind: '' });
    }
  };
}
