/**
 * Markdown 渲染：marked 解析后必须经过 DOMPurify 消毒，
 * 只有这里产出的字符串才允许交给 dangerouslySetInnerHTML。
 */
import DOMPurify from 'dompurify';
import { marked } from 'marked';

export type MarkdownResult = { ok: true; html: string } | { ok: false; error: string };

/**
 * 在 DOMPurify 默认白名单之外再禁掉几类标签与属性：
 * 表单控件可能遮挡页面，style 属性能改变页面外观，target 会打开新窗口。
 * 保留 input 是为了任务列表的复选框。
 */
const SANITIZE_CONFIG = {
  USE_PROFILES: { html: true },
  FORBID_TAGS: [
    'style',
    'script',
    'iframe',
    'object',
    'embed',
    'form',
    'button',
    'textarea',
    'select',
    'option',
    'base',
    'meta',
    'link'
  ],
  FORBID_ATTR: ['style', 'target'],
  ALLOW_DATA_ATTR: false
};

function errorText(cause: unknown): string {
  return cause instanceof Error ? cause.message : '解析失败';
}

/** 把 Markdown 转换成已消毒的 HTML 字符串 */
export function renderMarkdown(source: string): MarkdownResult {
  if (source.trim() === '') return { ok: true, html: '' };
  try {
    const raw = marked.parse(source, { async: false, gfm: true, breaks: true });
    return { ok: true, html: DOMPurify.sanitize(raw, SANITIZE_CONFIG) };
  } catch (cause) {
    return { ok: false, error: `Markdown 解析失败：${errorText(cause)}` };
  }
}
