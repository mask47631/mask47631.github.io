import { describeJsonError, formatJson, minifyJson } from './lib/json';
import type { Tool } from './lib/tool';
import { describeXmlError, formatXml, minifyXml } from './lib/xml';

export const jsonTool: Tool = {
  path: '/json',
  title: 'JSON 工具',
  summary: '格式化、压缩与校验 JSON',
  placeholder: '在此粘贴 JSON',
  emptyMessage: '请输入 JSON 内容。',
  run: (text, action, indent) =>
    action === 'format' ? formatJson(text, indent) : minifyJson(text),
  describeError: describeJsonError
};

export const xmlTool: Tool = {
  path: '/xml',
  title: 'XML 工具',
  summary: '格式化、压缩与校验 XML',
  placeholder: '在此粘贴 XML',
  emptyMessage: '请输入 XML 内容。',
  run: (text, action, indent) =>
    action === 'format' ? formatXml(text, indent) : minifyXml(text),
  describeError: describeXmlError
};

export const tools: Tool[] = [jsonTool, xmlTool];
