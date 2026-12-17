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

export const codecTool: Tool = {
  path: '/codec',
  title: '编码与哈希',
  summary: 'Base64、URL、哈希、HMAC、JWT、AES-GCM 与进制转换'
};

export const textTool: Tool = {
  path: '/text',
  title: '文本处理',
  summary: '正则测试、文本对比、整理、命名转换与 Markdown 预览'
};

export const convertTool: Tool = {
  path: '/convert',
  title: '格式转换',
  summary: 'CSV、YAML、TOML、INI 与 JSON 互转，SQL 格式化与代码压缩'
};

export const generatorTool: Tool = {
  path: '/generator',
  title: '生成器',
  summary: 'UUID、随机密码、二维码、.gitignore、Cron、Chmod 与速查表'
};

export const keysTool: Tool = {
  path: '/keys',
  title: '密钥与证书',
  summary: 'TOTP、密钥对生成、证书解析与 PGP'
};

export const clockTool: Tool = {
  path: '/clock',
  title: '时区与计时',
  summary: '世界时钟、时区换算、日期差与计时'
};

export const imageTool: Tool = {
  path: '/image',
  title: '图片工具',
  summary: '压缩转换、裁剪旋转、水印、九宫格、ICO 与 EXIF'
};

export const colorTool: Tool = {
  path: '/color',
  title: '颜色工具',
  summary: '颜色转换、对比度、调色板、渐变与取色'
};

export const pdfTool: Tool = {
  path: '/pdf',
  title: 'PDF 工具',
  summary: '合并、拆分、页面编辑、水印与元数据'
};

export const fileTool: Tool = {
  path: '/file',
  title: '文件工具',
  summary: '十六进制查看、文件哈希与 Office 预览'
};

export const gifTool: Tool = {
  path: '/gif',
  title: 'GIF 合成',
  summary: '图片序列合成 GIF，视频逐帧转 GIF'
};

export const audioTool: Tool = {
  path: '/audio',
  title: '音频处理',
  summary: '裁剪、淡入淡出、增益并导出 WAV'
};

export const captureTool: Tool = {
  path: '/capture',
  title: '录制与拍照',
  summary: '屏幕录制、录音与拍照'
};

export const hardwareTool: Tool = {
  path: '/hardware',
  title: '硬件调试',
  summary: '串口、USB、蓝牙与 MIDI 调试'
};

export const fakeScreenTool: Tool = {
  path: '/fake-screen',
  title: '假装更新 / 蓝屏',
  summary: '全屏伪装系统更新或蓝屏画面，文字、二维码和颜色可调'
};

export const tools: Tool[] = [
  jsonTool,
  xmlTool,
  codecTool,
  textTool,
  convertTool,
  generatorTool,
  keysTool,
  timeTool,
  clockTool,
  ipTool,
  mailTool,
  iconTool,
  pixelTool,
  svgTool,
  imageTool,
  colorTool,
  pdfTool,
  fileTool,
  gifTool,
  audioTool,
  captureTool,
  hardwareTool,
  fakeScreenTool,
  tweetTool,
  transferTool,
  shellTool,
  apiTool
];
