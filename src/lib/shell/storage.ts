import type { Envelope } from './vault';
import type { AuthMethod, KnownHost, QuickCommand, ServerInfo, ServerSecret, ShellSettings } from './types';

const KEYS = {
  servers: 'webshell.servers',
  secrets: 'webshell.secrets',
  commands: 'webshell.commands',
  settings: 'webshell.settings',
  hosts: 'webshell.hosts'
};

export const EXPORT_APP = 'mask47631-webshell';
export const EXPORT_VERSION = 1;
export const DEFAULT_GATEWAY_URL = 'ws://localhost:7788/ws';
export const DEFAULT_TERM = 'xterm-256color';

export type ShellConfig = {
  servers: ServerInfo[];
  /** 按服务器 id 保存的加密凭据 */
  secrets: Record<string, Envelope>;
  commands: QuickCommand[];
  settings: ShellSettings;
  knownHosts: KnownHost[];
};

/** 导入文件里解析出来的配置；凭据是明文，导入后要重新加密 */
export type ImportedConfig = {
  servers: ServerInfo[];
  credentials: Record<string, ServerSecret>;
  commands: QuickCommand[];
  settings: ShellSettings | null;
  knownHosts: KnownHost[];
};

export type ImportMode = 'merge' | 'replace';

export const DEFAULT_SETTINGS: ShellSettings = {
  gatewayUrl: '',
  gatewayToken: '',
  fontSize: 14,
  theme: 'dark',
  scrollback: 5000,
  runOnClick: true,
  verifyHostKey: true,
  showHidden: false
};

const AUTH_METHODS: AuthMethod[] = ['password', 'key', 'agent', 'keyboard'];

// [名称, 命令, 分组]
const DEFAULT_COMMANDS: Array<[string, string, string]> = [
  ['系统负载', 'uptime', '系统'],
  ['磁盘使用', 'df -h', '系统'],
  ['内存使用', 'free -m', '系统'],
  ['内核信息', 'uname -a', '系统'],
  ['失败的服务', 'systemctl --failed', '系统'],
  ['最近日志', 'journalctl -xe --no-pager | tail -50', '系统'],
  ['列出文件', 'ls -la', '文件'],
  ['目录大小', 'du -sh * | sort -h', '文件'],
  ['实时日志', 'tail -f /var/log/syslog', '文件'],
  ['内存占用最高的进程', 'ps aux --sort=-%mem | head -15', '进程'],
  ['实时监控', 'top', '进程'],
  ['监听端口', 'ss -tulnp', '进程'],
  ['运行中的容器', 'docker ps', 'Docker'],
  ['所有容器', 'docker ps -a', 'Docker'],
  ['镜像列表', 'docker images', 'Docker'],
  ['容器资源', 'docker stats --no-stream', 'Docker'],
  ['仓库状态', 'git status', 'Git'],
  ['最近提交', 'git log --oneline -10', 'Git']
];

// ---------- 读写本地存储 ----------

export function readJson<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? null : (JSON.parse(raw) as T);
  } catch {
    return null;
  }
}

export function writeJson(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function removeKey(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // 存储不可用时没有东西可删
  }
}

export function newId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}

// ---------- 校验：本地存储和导入文件里的数据都不可信 ----------

function str(value: unknown, max: number): string {
  return typeof value === 'string' ? value.slice(0, max) : '';
}

function int(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max ? value : fallback;
}

function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function normalizeTerm(value: unknown): string {
  const term = str(value, 64);
  return /^[A-Za-z0-9._-]+$/.test(term) ? term : DEFAULT_TERM;
}

export function isGatewayUrl(value: string): boolean {
  if (!/^wss?:\/\/\S+$/i.test(value)) return false;
  try {
    new URL(value);
    return true;
  } catch {
    return false;
  }
}

export function normalizeServer(value: unknown): ServerInfo | null {
  const raw = record(value);
  const host = str(raw.host, 255).trim();
  const username = str(raw.username, 128);
  if (!host || !username) return null;
  return {
    id: str(raw.id, 64) || newId(),
    name: str(raw.name, 64).trim() || host,
    host,
    port: int(raw.port, 1, 65535, 22),
    username,
    auth: AUTH_METHODS.includes(raw.auth as AuthMethod) ? (raw.auth as AuthMethod) : 'password',
    group: str(raw.group, 32).trim(),
    note: str(raw.note, 200),
    term: normalizeTerm(raw.term),
    startup: str(raw.startup, 4096),
    remember: bool(raw.remember, false)
  };
}

export function normalizeCommand(value: unknown): QuickCommand | null {
  const raw = record(value);
  const command = str(raw.command, 4096);
  if (!command.trim()) return null;
  return {
    id: str(raw.id, 64) || newId(),
    name: str(raw.name, 64).trim() || command.trim().slice(0, 32),
    command,
    group: str(raw.group, 32).trim()
  };
}

export function normalizeSettings(value: unknown): ShellSettings {
  const raw = record(value);
  const url = str(raw.gatewayUrl, 512).trim();
  return {
    gatewayUrl: isGatewayUrl(url) ? url : '',
    gatewayToken: str(raw.gatewayToken, 256).trim(),
    fontSize: int(raw.fontSize, 10, 28, DEFAULT_SETTINGS.fontSize),
    theme: raw.theme === 'light' ? 'light' : 'dark',
    scrollback: int(raw.scrollback, 0, 100000, DEFAULT_SETTINGS.scrollback),
    runOnClick: bool(raw.runOnClick, DEFAULT_SETTINGS.runOnClick),
    verifyHostKey: bool(raw.verifyHostKey, DEFAULT_SETTINGS.verifyHostKey),
    showHidden: bool(raw.showHidden, DEFAULT_SETTINGS.showHidden)
  };
}

function normalizeKnownHost(value: unknown): KnownHost | null {
  const raw = record(value);
  const host = str(raw.host, 255).trim();
  const fingerprint = str(raw.fingerprint, 128);
  if (!host || !fingerprint.startsWith('SHA256:')) return null;
  return { host, port: int(raw.port, 1, 65535, 22), fingerprint, algo: str(raw.algo, 64) };
}

function normalizeEnvelope(value: unknown): Envelope | null {
  const raw = record(value);
  const iv = str(raw.iv, 64);
  const data = str(raw.data, 1024 * 1024);
  return iv && data ? { iv, data } : null;
}

// id 重复的数据只保留第一条，避免列表里出现两个同名项
function uniqueById<T extends { id: string }>(items: T[]): T[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    if (seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });
}

function list<T>(value: unknown, normalize: (item: unknown) => T | null): T[] {
  if (!Array.isArray(value)) return [];
  return value.map(normalize).filter((item): item is T => item !== null);
}

// ---------- 加载与保存 ----------

export function loadServers(): ServerInfo[] {
  return uniqueById(list(readJson(KEYS.servers), normalizeServer));
}

export function saveServers(servers: ServerInfo[]): boolean {
  return writeJson(KEYS.servers, servers);
}

export function loadSecrets(): Record<string, Envelope> {
  const result: Record<string, Envelope> = {};
  for (const [id, value] of Object.entries(record(readJson(KEYS.secrets)))) {
    const envelope = normalizeEnvelope(value);
    if (envelope) result[id] = envelope;
  }
  return result;
}

export function saveSecrets(secrets: Record<string, Envelope>): boolean {
  return writeJson(KEYS.secrets, secrets);
}

export function loadCommands(): QuickCommand[] {
  const stored = readJson(KEYS.commands);
  if (stored === null) {
    // 第一次使用：给一份常用命令，之后用户怎么改都按他的来
    const commands = DEFAULT_COMMANDS.map(([name, command, group]) => ({ id: newId(), name, command, group }));
    saveCommands(commands);
    return commands;
  }
  return uniqueById(list(stored, normalizeCommand));
}

export function saveCommands(commands: QuickCommand[]): boolean {
  return writeJson(KEYS.commands, commands);
}

export function loadSettings(): ShellSettings {
  const stored = readJson(KEYS.settings);
  return stored === null ? DEFAULT_SETTINGS : normalizeSettings(stored);
}

export function saveSettings(settings: ShellSettings): boolean {
  return writeJson(KEYS.settings, settings);
}

export function loadKnownHosts(): KnownHost[] {
  const hosts = list(readJson(KEYS.hosts), normalizeKnownHost);
  // 同一台主机只留一条
  const seen = new Set<string>();
  return hosts.filter((host) => {
    const key = `${host.host}:${host.port}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function saveKnownHosts(hosts: KnownHost[]): boolean {
  return writeJson(KEYS.hosts, hosts);
}

export function loadConfig(): ShellConfig {
  return {
    servers: loadServers(),
    secrets: loadSecrets(),
    commands: loadCommands(),
    settings: loadSettings(),
    knownHosts: loadKnownHosts()
  };
}

export function clearConfig(): void {
  for (const key of Object.values(KEYS)) removeKey(key);
}

// ---------- 导出与导入 ----------

/** 生成导出文件的内容；credentials 为 null 表示不包含凭据 */
export function buildExport(config: ShellConfig, credentials: Record<string, ServerSecret> | null): string {
  const file: Record<string, unknown> = {
    app: EXPORT_APP,
    version: EXPORT_VERSION,
    exportedAt: new Date().toISOString(),
    servers: config.servers,
    commands: config.commands,
    settings: config.settings,
    knownHosts: config.knownHosts
  };
  if (credentials) file.credentials = credentials;
  return JSON.stringify(file, null, 2);
}

/** 解析导入文件；内容不对时抛出带中文说明的异常 */
export function parseImport(text: string): ImportedConfig {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('文件不是有效的 JSON');
  }
  const raw = record(data);
  if (raw.app !== EXPORT_APP) throw new Error('这不是 Web Shell 导出的配置文件');

  const servers = uniqueById(list(raw.servers, normalizeServer));
  const credentials: Record<string, ServerSecret> = {};
  const source = record(raw.credentials);
  for (const server of servers) {
    const item = record(source[server.id]);
    const secret: ServerSecret = {
      password: str(item.password, 4096) || undefined,
      privateKey: str(item.privateKey, 256 * 1024) || undefined,
      passphrase: str(item.passphrase, 4096) || undefined
    };
    if (secret.password || secret.privateKey) {
      credentials[server.id] = secret;
      server.remember = true;
    }
  }
  return {
    servers,
    credentials,
    commands: uniqueById(list(raw.commands, normalizeCommand)),
    settings: raw.settings === undefined ? null : normalizeSettings(raw.settings),
    knownHosts: list(raw.knownHosts, normalizeKnownHost)
  };
}

/**
 * 把导入的配置并入现有配置。sealed 是导入凭据用当前主密码重新加密后的结果。
 * merge：同 id 的服务器和命令被导入的覆盖，其余保留；replace：只保留导入的内容。
 */
export function mergeConfig(
  current: ShellConfig,
  imported: ImportedConfig,
  sealed: Record<string, Envelope>,
  mode: ImportMode
): ShellConfig {
  const mergeById = <T extends { id: string }>(base: T[], next: T[]): T[] => {
    const result = [...base];
    for (const item of next) {
      const index = result.findIndex((existing) => existing.id === item.id);
      if (index >= 0) result[index] = item;
      else result.push(item);
    }
    return result;
  };

  const servers = mode === 'replace' ? imported.servers : mergeById(current.servers, imported.servers);
  const serverIds = new Set(servers.map((server) => server.id));
  const secrets: Record<string, Envelope> = {};
  if (mode === 'merge') {
    for (const [id, envelope] of Object.entries(current.secrets)) {
      if (serverIds.has(id)) secrets[id] = envelope;
    }
  }
  for (const [id, envelope] of Object.entries(sealed)) {
    if (serverIds.has(id)) secrets[id] = envelope;
  }

  const knownHosts = [...current.knownHosts];
  for (const host of imported.knownHosts) {
    const index = knownHosts.findIndex((item) => item.host === host.host && item.port === host.port);
    if (index >= 0) knownHosts[index] = host;
    else knownHosts.push(host);
  }

  return {
    servers,
    secrets,
    commands: mode === 'replace' ? imported.commands : mergeById(current.commands, imported.commands),
    settings: mode === 'replace' && imported.settings ? imported.settings : current.settings,
    knownHosts
  };
}
