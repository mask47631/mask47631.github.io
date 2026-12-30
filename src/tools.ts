import { describeJsonError, formatJson, minifyJson } from './lib/json';
import type { TextTool, Tool, ToolCategory } from './lib/tool';
import { describeXmlError, formatXml, minifyXml } from './lib/xml';

/** 导航页分类，顺序就是首页从上到下的顺序 */
export const CATEGORIES: Array<{ id: ToolCategory; label: string }> = [
  { id: 'text', label: '文本与编码' },
  { id: 'time', label: '时间与换算' },
  { id: 'web', label: '网络与调试' },
  { id: 'image', label: '图片与设计' },
  { id: 'file', label: '文件与办公' },
  { id: 'media', label: '音视频' },
  { id: 'system', label: '系统与娱乐' }
];

export const jsonTool: TextTool = {
  path: '/json',
  title: 'JSON 工具',
  summary: '格式化、压缩、JSONPath 查询、Schema 校验与类型生成',
  category: 'text',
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
  category: 'text',
  placeholder: '在此粘贴 XML',
  emptyMessage: '请输入 XML 内容。',
  run: (text, action, indent) =>
    action === 'format' ? formatXml(text, indent) : minifyXml(text),
  describeError: describeXmlError
};

export const codecTool: Tool = {
  path: '/codec',
  title: '编码与哈希',
  summary: 'Base64、URL、哈希、HMAC、JWT、AES-GCM 与进制转换',
  category: 'text'
};

export const textTool: Tool = {
  path: '/text',
  title: '文本处理',
  summary: '正则测试、文本对比、整理、命名转换与 Markdown 预览',
  category: 'text'
};

export const convertTool: Tool = {
  path: '/convert',
  title: '格式转换',
  summary: 'CSV、YAML、TOML、INI 与 JSON 互转，SQL 格式化与代码压缩',
  category: 'text'
};

export const generatorTool: Tool = {
  path: '/generator',
  title: '生成器',
  summary: 'UUID、随机密码、二维码、.gitignore、Cron、Chmod 与速查表',
  category: 'text'
};

export const keysTool: Tool = {
  path: '/keys',
  title: '密钥与证书',
  summary: 'TOTP、密钥对生成、证书解析与 PGP',
  category: 'text'
};

export const unitsTool: Tool = {
  path: '/units',
  title: '单位换算',
  summary: '长度、质量、温度、数据存储等 12 类单位互转',
  category: 'time'
};

export const calcTool: Tool = {
  path: '/calc',
  title: '计算器',
  summary: '表达式计算、贷款（等额本息 / 等额本金）与 BMI',
  category: 'time'
};

export const timeTool: Tool = {
  path: '/timestamp',
  title: '时间戳工具',
  summary: '时间戳与日期时间互转',
  category: 'time'
};

export const clockTool: Tool = {
  path: '/clock',
  title: '时区与计时',
  summary: '世界时钟、时区换算、日期差与计时',
  category: 'time'
};

export const currencyTool: Tool = {
  path: '/currency',
  title: '汇率换算',
  summary: '按欧洲央行参考汇率换算货币，并查看最近走势',
  category: 'time'
};

export const ipTool: Tool = {
  path: '/ip',
  title: 'IP 检测',
  summary: '查询出口 IP、网络类型与风险标记，并对比各服务的结果',
  category: 'web'
};

export const speedTestTool: Tool = {
  path: '/speedtest',
  title: '网速测试',
  summary: '测量下载、上传速度、延迟与抖动',
  category: 'web'
};

export const mailTool: Tool = {
  path: '/mail',
  title: '邮箱服务器测试',
  summary: '填写 SMTP 信息，生成测试邮件命令',
  category: 'web'
};

export const apiTool: Tool = {
  path: '/api',
  title: 'HTTP / WS 调试',
  summary: '发送 GET、POST 等请求和测试 WebSocket',
  category: 'web'
};

export const tweetTool: Tool = {
  path: '/tweet-media',
  title: '推文媒体下载',
  summary: '粘贴推文链接，下载其中的图片和视频',
  category: 'web'
};

export const transferTool: Tool = {
  path: '/p2p',
  title: '文件互传',
  summary: '两台设备点对点直传文件，不经过服务器',
  category: 'web'
};

export const shellTool: Tool = {
  path: '/shell',
  title: 'Web Shell',
  summary: '在浏览器里连接 SSH 服务器：终端、SFTP',
  category: 'web'
};

export const barcodeTool: Tool = {
  path: '/barcode',
  title: '条形码生成',
  summary: 'Code 128、EAN-13、UPC-A 等条形码，导出 SVG / PNG',
  category: 'text'
};

export const iconTool: Tool = {
  path: '/app-icons',
  title: 'App 图标生成',
  summary: '上传图片，生成安卓和苹果应用图标并打包下载',
  category: 'image'
};

export const pixelTool: Tool = {
  path: '/pixel',
  title: '像素画',
  summary: '在网格上逐格作画，或上传图片自动像素化',
  category: 'image'
};

export const svgTool: Tool = {
  path: '/svg',
  title: 'SVG 工具',
  summary: '改颜色、调尺寸、整理代码并导出 SVG 或 PNG',
  category: 'image'
};

export const imageTool: Tool = {
  path: '/image',
  title: '图片工具',
  summary: '压缩转换、裁剪旋转、水印、九宫格、ICO 与 EXIF',
  category: 'image'
};

export const colorTool: Tool = {
  path: '/color',
  title: '颜色工具',
  summary: '颜色转换、对比度、调色板、渐变与取色',
  category: 'image'
};

export const asciiTool: Tool = {
  path: '/ascii',
  title: 'ASCII 字符画',
  summary: '把图片或文字转成字符画，可调字符集、明暗与颜色',
  category: 'image'
};

export const memeTool: Tool = {
  path: '/meme',
  title: '表情包生成器',
  summary: '给图片加字、调描边和位置，导出表情包',
  category: 'image'
};

export const pdfTool: Tool = {
  path: '/pdf',
  title: 'PDF 工具',
  summary: '合并、拆分、页面编辑、水印与元数据',
  category: 'file'
};

export const fileTool: Tool = {
  path: '/file',
  title: '文件工具',
  summary: '十六进制查看、文件哈希与 Office 预览',
  category: 'file'
};

export const gifTool: Tool = {
  path: '/gif',
  title: 'GIF 合成',
  summary: '图片序列合成 GIF，视频逐帧转 GIF',
  category: 'media'
};

export const audioTool: Tool = {
  path: '/audio',
  title: '音频处理',
  summary: '裁剪、淡入淡出、增益并导出 WAV',
  category: 'media'
};

export const captureTool: Tool = {
  path: '/capture',
  title: '录制与拍照',
  summary: '屏幕录制、录音与拍照',
  category: 'media'
};

export const deviceTestTool: Tool = {
  path: '/device-test',
  title: '设备与显示器测试',
  summary: '屏幕坏点与刷新率、键盘、手柄、左右声道与麦克风测试',
  category: 'system'
};

export const hardwareTool: Tool = {
  path: '/hardware',
  title: '硬件调试',
  summary: '串口、USB、蓝牙与 MIDI 调试',
  category: 'system'
};

export const fakeScreenTool: Tool = {
  path: '/fake-screen',
  title: '假装更新 / 蓝屏',
  summary: '全屏伪装系统更新或蓝屏画面，文字、二维码和颜色可调',
  category: 'system'
};

export const tools: Tool[] = [
  jsonTool,
  xmlTool,
  codecTool,
  textTool,
  convertTool,
  generatorTool,
  barcodeTool,
  keysTool,
  timeTool,
  unitsTool,
  calcTool,
  clockTool,
  currencyTool,
  ipTool,
  speedTestTool,
  mailTool,
  apiTool,
  tweetTool,
  transferTool,
  shellTool,
  iconTool,
  pixelTool,
  svgTool,
  imageTool,
  colorTool,
  asciiTool,
  memeTool,
  pdfTool,
  fileTool,
  gifTool,
  audioTool,
  captureTool,
  deviceTestTool,
  hardwareTool,
  fakeScreenTool
];
