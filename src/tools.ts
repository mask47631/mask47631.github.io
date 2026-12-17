import { describeJsonError, formatJson, minifyJson } from './lib/json';
import type { TextTool, Tool } from './lib/tool';
import { describeXmlError, formatXml, minifyXml } from './lib/xml';

export const jsonTool: TextTool = {
  path: '/json',
  title: 'JSON 工具',
  summary: '格式化、压缩与校验 JSON',
  placeholder: '在此粘贴 JSON',
  emptyMessage: '请输入 JSON 内容。',
  run: (text, action, indent) =>
    action === 'format' ? formatJson(text, indent) : minifyJson(text),
  describeError: describeJsonError
};

export const xmlTool: TextTool = {
  path: '/xml',
  title: 'XML 工具',
  summary: '格式化、压缩与校验 XML',
  placeholder: '在此粘贴 XML',
  emptyMessage: '请输入 XML 内容。',
  run: (text, action, indent) =>
    action === 'format' ? formatXml(text, indent) : minifyXml(text),
  describeError: describeXmlError
};

export const mailTool: Tool = {
  path: '/mail',
  title: '邮箱服务器测试',
  summary: '填写 SMTP 信息，生成测试邮件命令'
};

export const iconTool: Tool = {
  path: '/app-icons',
  title: 'App 图标生成',
  summary: '上传图片，生成安卓和苹果应用图标并打包下载'
};

export const pixelTool: Tool = {
  path: '/pixel',
  title: '像素画',
  summary: '在网格上逐格作画，或上传图片自动像素化'
};

export const svgTool: Tool = {
  path: '/svg',
  title: 'SVG 工具',
  summary: '改颜色、调尺寸、整理代码并导出 SVG 或 PNG'
};

export const tweetTool: Tool = {
  path: '/tweet-media',
  title: '推文媒体下载',
  summary: '粘贴推文链接，下载其中的图片和视频'
};

export const transferTool: Tool = {
  path: '/p2p',
  title: '文件互传',
  summary: '两台设备点对点直传文件，不经过服务器'
};

export const timeTool: Tool = {
  path: '/timestamp',
  title: '时间戳工具',
  summary: '时间戳与日期时间互转'
};

export const ipTool: Tool = {
  path: '/ip',
  title: 'IP 检测',
  summary: '查询出口 IP、网络类型与风险标记，并对比各服务的结果'
};

export const shellTool: Tool = {
  path: '/shell',
  title: 'Web Shell',
  summary: '在浏览器里连接 SSH 服务器：终端、SFTP'
};

export const apiTool: Tool = {
  path: '/api',
  title: 'HTTP / WS 调试',
  summary: '发送 GET、POST 等请求和测试 WebSocket'
};

export const tools: Tool[] = [
  jsonTool,
  xmlTool,
  timeTool,
  ipTool,
  mailTool,
  iconTool,
  pixelTool,
  svgTool,
  tweetTool,
  transferTool,
  shellTool,
  apiTool
];
