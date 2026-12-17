// mammoth 自带的 lib/index.d.ts 依赖 Node 的 Buffer 类型，浏览器端用不上，
// 这里只声明实际用到的浏览器端 API。运行时用动态 import() 加载。

declare module 'mammoth' {
  /** 浏览器端输入：文档的字节 */
  export interface MammothInput {
    arrayBuffer: ArrayBuffer;
  }

  /** 转换过程中的提示或错误 */
  export interface MammothMessage {
    type: 'warning' | 'error';
    message: string;
  }

  export interface MammothResult {
    /** 转换出的 HTML 或纯文本 */
    value: string;
    messages: MammothMessage[];
  }

  export interface MammothOptions {
    /** 自定义样式映射 */
    styleMap?: string | string[];
    includeDefaultStyleMap?: boolean;
    includeEmbeddedStyleMap?: boolean;
  }

  export interface Mammoth {
    convertToHtml(input: MammothInput, options?: MammothOptions): Promise<MammothResult>;
    extractRawText(input: MammothInput): Promise<MammothResult>;
  }

  const mammoth: Mammoth;

  export default mammoth;

  // 打包器可能把 CommonJS 模块平铺成命名导出，两种形态都声明
  export const convertToHtml: Mammoth['convertToHtml'];
  export const extractRawText: Mammoth['extractRawText'];
}
