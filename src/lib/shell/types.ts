/** 认证方式：密码、私钥、网关所在机器的 SSH 代理、键盘交互（连接时由服务器提问） */
export type AuthMethod = 'password' | 'key' | 'agent' | 'keyboard';

export type ServerInfo = {
  id: string;
  name: string;
  host: string;
  port: number;
  username: string;
  auth: AuthMethod;
  /** 分组名，留空表示不分组 */
  group: string;
  note: string;
  /** 终端类型，例如 xterm-256color */
  term: string;
  /** 连接成功后自动执行的命令 */
  startup: string;
  /** 是否把凭据加密后保存在本机 */
  remember: boolean;
};

/** 连接凭据：只在内存里，或用主密码加密后保存，不随服务器信息明文落盘 */
export type ServerSecret = {
  password?: string;
  privateKey?: string;
  passphrase?: string;
};

export type QuickCommand = {
  id: string;
  name: string;
  command: string;
  group: string;
};

export type TerminalTheme = 'dark' | 'light';

export type ShellSettings = {
  /** 网关的 WebSocket 地址；留空表示自动判断 */
  gatewayUrl: string;
  /** 网关访问令牌；留空时从同源的 /gateway-info.json 读取 */
  gatewayToken: string;
  fontSize: number;
  theme: TerminalTheme;
  /** 终端保留的历史行数 */
  scrollback: number;
  /** 点击常用命令时直接执行；关闭时只填入终端 */
  runOnClick: boolean;
  /** 连接时校验主机密钥 */
  verifyHostKey: boolean;
  /** SFTP 显示以点开头的隐藏文件 */
  showHidden: boolean;
};

export type KnownHost = {
  host: string;
  port: number;
  fingerprint: string;
  algo: string;
};

export type FileType = 'dir' | 'file' | 'link' | 'other';

export type FileEntry = {
  name: string;
  type: FileType;
  size: number;
  /** 修改时间，秒级时间戳 */
  mtime: number;
  mode: number;
  uid: number | null;
  gid: number | null;
  /** 符号链接指向的路径 */
  linkTarget?: string;
  /** 符号链接指向的是目录还是文件 */
  linkType?: FileType;
};

export type AuthPrompt = { prompt: string; echo: boolean };

export type HostKeyInfo = { fingerprint: string; algo: string; key: string };

export type ConnectParams = {
  host: string;
  port: number;
  username: string;
  password?: string;
  privateKey?: string;
  passphrase?: string;
  agent?: string;
  cols: number;
  rows: number;
  term: string;
  /** 已信任的主机密钥指纹；与服务器一致时不再询问 */
  hostKey?: string;
  verifyHostKey: boolean;
  startup?: string;
};

/** 网关发来的 JSON 消息 */
export type ServerMessage =
  | { type: 'ready'; shell: boolean }
  | { type: 'shell-error'; message: string }
  | { type: 'host-key'; fingerprint: string; algo: string; key: string }
  | { type: 'auth-prompt'; name: string; instructions: string; prompts: AuthPrompt[] }
  | { type: 'error'; message: string }
  | { type: 'close'; message: string }
  | { type: 'pong'; t: number }
  | { type: 'sftp-result'; id: number; ok: boolean; data?: unknown; error?: string };

export type SftpList = { path: string; entries: FileEntry[] };

export type SftpRead = { content: string; size: number; mode: number };
