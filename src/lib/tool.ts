export type ToolAction = 'format' | 'minify';

export type Indent = '2' | '4' | 'tab';

/** 导航页的分类，定义在 src/tools.ts 的 CATEGORIES 里 */
export type ToolCategory = 'text' | 'time' | 'web' | 'image' | 'file' | 'media' | 'system';

export type Tool = {
  /** 路由路径 */
  path: string;
  /** 工具名，同时是页面标题 */
  title: string;
  /** 一句话说明 */
  summary: string;
  /** 所属分类 */
  category: ToolCategory;
};

/** 文本进、文本出的工具 */
export type TextTool = Tool & {
  /** 输入框占位文字 */
  placeholder: string;
  /** 输入为空时的提示 */
  emptyMessage: string;
  /** 执行格式化或压缩，出错时抛出异常 */
  run: (text: string, action: ToolAction, indent: string) => string;
  /** 把异常转成给用户看的提示 */
  describeError: (text: string, error: unknown) => string;
};
