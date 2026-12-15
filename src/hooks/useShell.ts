import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { messageOf } from '../lib/shell/format';
import { SessionManager, type ShellSession, type Snapshot } from '../lib/shell/session';
import {
  buildExport,
  clearConfig,
  DEFAULT_GATEWAY_URL,
  loadConfig,
  mergeConfig,
  newId,
  parseImport,
  saveCommands,
  saveKnownHosts,
  saveSecrets,
  saveServers,
  saveSettings,
  type ImportMode,
  type ShellConfig
} from '../lib/shell/storage';
import type {
  AuthPrompt,
  ConnectParams,
  HostKeyInfo,
  QuickCommand,
  ServerInfo,
  ServerSecret,
  ShellSettings
} from '../lib/shell/types';
import {
  changeVaultPassword,
  createVault,
  destroyVault,
  lockVault,
  openSecret,
  sealSecret,
  unlockVault,
  vaultExists,
  vaultSupported,
  vaultUnlocked,
  type Envelope
} from '../lib/shell/vault';

export type Notice = { text: string; kind: '' | 'ok' | 'error' };

export type MasterPrompt = {
  mode: 'create' | 'unlock';
  message: string;
  /** 提交主密码；成功返回 null，否则返回错误提示，弹窗保持打开 */
  submit: (password: string) => Promise<string | null>;
  cancel: () => void;
};

export type AuthPromptState = {
  sessionTitle: string;
  name: string;
  instructions: string;
  prompts: AuthPrompt[];
  respond: (answers: string[] | null) => void;
};

export type HostKeyPrompt = {
  host: string;
  port: number;
  info: HostKeyInfo;
  /** 之前记住的指纹；没有表示第一次连接 */
  known?: string;
  respond: (accept: boolean) => void;
};

export type ImportSummary = { servers: number; commands: number; credentials: number };

const EMPTY_SNAPSHOT: Snapshot = { sessions: [], activeId: null };
const noopSubscribe = () => () => {};
const emptySnapshot = () => EMPTY_SNAPSHOT;

/** Web Shell 的状态与操作：服务器、常用命令、设置、主密码、终端会话 */
export function useShell() {
  const [config, setConfig] = useState<ShellConfig>(loadConfig);
  const [manager, setManager] = useState<SessionManager | null>(null);
  const [vault, setVault] = useState(() => ({
    supported: vaultSupported(),
    exists: vaultExists(),
    unlocked: vaultUnlocked()
  }));
  const [masterPrompt, setMasterPrompt] = useState<MasterPrompt | null>(null);
  const [authPrompt, setAuthPrompt] = useState<AuthPromptState | null>(null);
  const [hostKeyPrompt, setHostKeyPrompt] = useState<HostKeyPrompt | null>(null);
  // 网关拒绝令牌时，记下是哪个会话需要重新提供令牌
  const [tokenPrompt, setTokenPrompt] = useState<ShellSession | null>(null);
  const [notice, setNotice] = useState<Notice>({ text: '', kind: '' });

  // 事件回调里要读最新的配置和会话管理器
  const configRef = useRef(config);
  configRef.current = config;
  const managerRef = useRef<SessionManager | null>(null);
  // 没有选择"记住"的凭据只放在内存里，本次打开页面期间有效
  const memorySecrets = useRef(new Map<string, ServerSecret>());
  // 正在进行的主密码询问
  const masterRef = useRef<Promise<boolean> | null>(null);

  useEffect(() => {
    const instance = new SessionManager(configRef.current.settings);
    managerRef.current = instance;
    setManager(instance);
    instance.on('auth-prompt', ({ session, prompt, respond }) => {
      setAuthPrompt({
        sessionTitle: session.server.name,
        name: prompt.name,
        instructions: prompt.instructions,
        prompts: prompt.prompts,
        respond: (answers) => {
          setAuthPrompt(null);
          respond(answers);
        }
      });
    });
    instance.on('host-key', ({ session, info, respond }) => {
      const { host, port } = session.server;
      const known = configRef.current.knownHosts.find((item) => item.host === host && item.port === port);
      if (known && known.fingerprint === info.fingerprint) {
        respond(true);
        return;
      }
      setHostKeyPrompt({
        host,
        port,
        info,
        known: known?.fingerprint,
        respond: (accept) => {
          setHostKeyPrompt(null);
          respond(accept);
        }
      });
    });
    instance.on('token-required', ({ session }) => setTokenPrompt(session));
    return () => {
      managerRef.current = null;
      instance.dispose();
    };
  }, []);

  // 成功提示过几秒自动消失，错误提示留到下一次操作
  useEffect(() => {
    if (notice.kind !== 'ok') return;
    const timer = window.setTimeout(() => setNotice({ text: '', kind: '' }), 4000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const snapshot = useSyncExternalStore(
    manager ? manager.subscribe : noopSubscribe,
    manager ? manager.getSnapshot : emptySnapshot
  );

  function showNotice(text: string, kind: Notice['kind'] = ''): void {
    setNotice({ text, kind });
  }

  function commit(next: ShellConfig, ...parts: Array<keyof ShellConfig>): boolean {
    setConfig(next);
    let ok = true;
    if (parts.includes('servers')) ok = saveServers(next.servers) && ok;
    if (parts.includes('secrets')) ok = saveSecrets(next.secrets) && ok;
    if (parts.includes('commands')) ok = saveCommands(next.commands) && ok;
    if (parts.includes('settings')) ok = saveSettings(next.settings) && ok;
    if (parts.includes('knownHosts')) ok = saveKnownHosts(next.knownHosts) && ok;
    if (!ok) showNotice('保存到浏览器失败，存储可能已满或被禁用。', 'error');
    return ok;
  }

  // ---------- 主密码 ----------

  function refreshVault(): void {
    setVault({ supported: vaultSupported(), exists: vaultExists(), unlocked: vaultUnlocked() });
  }

  function askMaster(mode: MasterPrompt['mode'], message: string): Promise<boolean> {
    // 已经弹过主密码输入框时，后来者等它的结果，不再弹第二个
    if (masterRef.current) return masterRef.current;
    const done = new Promise<boolean>((resolve) => {
      const finish = (ok: boolean) => {
        masterRef.current = null;
        setMasterPrompt(null);
        resolve(ok);
      };
      setMasterPrompt({
        mode,
        message,
        submit: async (password) => {
          try {
            if (mode === 'create') await createVault(password);
            else if (!(await unlockVault(password))) return '主密码不正确';
          } catch (err) {
            return messageOf(err);
          }
          refreshVault();
          finish(true);
          return null;
        },
        cancel: () => finish(false)
      });
    });
    masterRef.current = done;
    return done;
  }

  function askVault(message: string): Promise<boolean> {
    return askMaster(vaultExists() ? 'unlock' : 'create', message);
  }

  /** 需要主密码时向用户要：还没有就设置，有了但没解锁就解锁。成功返回 true */
  async function ensureVault(message: string): Promise<boolean> {
    if (!vaultSupported()) {
      showNotice('当前页面不是安全上下文（需要 HTTPS 或 localhost），无法加密保存凭据。', 'error');
      return false;
    }
    if (vaultUnlocked()) return true;
    return askVault(message);
  }

  function lock(): void {
    lockVault();
    // 锁定后，之前解开的凭据也不能再直接用，下次连接要重新输入主密码
    memorySecrets.current.clear();
    refreshVault();
  }

  /** 忘记主密码时重置：已保存的凭据全部作废，服务器信息保留 */
  function resetVault(): void {
    destroyVault();
    memorySecrets.current.clear();
    const current = configRef.current;
    commit(
      { ...current, secrets: {}, servers: current.servers.map((server) => ({ ...server, remember: false })) },
      'servers',
      'secrets'
    );
    refreshVault();
  }

  /** 修改主密码；成功返回 null，否则返回错误提示 */
  async function changeMaster(current: string, next: string): Promise<string | null> {
    if (!vaultExists()) return '还没有设置主密码';
    if (!(await unlockVault(current))) return '当前主密码不正确';
    try {
      const secrets = await changeVaultPassword(configRef.current.secrets, next);
      commit({ ...configRef.current, secrets }, 'secrets');
      refreshVault();
      return null;
    } catch (err) {
      return messageOf(err);
    }
  }

  // ---------- 服务器与凭据 ----------

  /** 读取某台服务器保存的凭据；没有保存或用户取消解锁时返回 null */
  async function loadSecret(server: ServerInfo): Promise<ServerSecret | null> {
    const cached = memorySecrets.current.get(server.id);
    if (cached) return cached;
    const envelope = configRef.current.secrets[server.id];
    if (!envelope) return null;
    if (!vaultUnlocked() && !(await askVault(`输入主密码，读取「${server.name}」的连接凭据`))) return null;
    try {
      const secret = await openSecret(envelope);
      memorySecrets.current.set(server.id, secret);
      return secret;
    } catch {
      showNotice('凭据解密失败，可以在设置里重置主密码后重新填写。', 'error');
      return null;
    }
  }

  /** 把凭据记在内存里，本次打开页面期间有效 */
  function keepSecret(server: ServerInfo, secret: ServerSecret): void {
    memorySecrets.current.set(server.id, secret);
  }

  /** 加密保存凭据，并把这台服务器标记为"记住凭据"。成功返回 true */
  async function saveSecret(server: ServerInfo, secret: ServerSecret): Promise<boolean> {
    if (!(await ensureVault(`设置主密码，用于加密保存「${server.name}」的连接凭据`))) return false;
    const current = configRef.current;
    const servers = current.servers.map((item) => (item.id === server.id ? { ...item, remember: true } : item));
    memorySecrets.current.set(server.id, secret);
    return commit({ ...current, servers, secrets: { ...current.secrets, [server.id]: await sealSecret(secret) } }, 'servers', 'secrets');
  }

  /**
   * 新增或修改服务器。secret 为 null 表示不改动已保存的凭据；
   * remember 为 false 时清除已保存的凭据。成功返回 true。
   */
  async function saveServer(server: ServerInfo, secret: ServerSecret | null, remember: boolean): Promise<boolean> {
    const current = configRef.current;
    const exists = current.servers.some((item) => item.id === server.id);
    const servers = exists
      ? current.servers.map((item) => (item.id === server.id ? server : item))
      : [...current.servers, server];
    const secrets = { ...current.secrets };
    if (remember && secret) {
      if (!(await ensureVault(`设置主密码，用于加密保存「${server.name}」的连接凭据`))) return false;
      secrets[server.id] = await sealSecret(secret);
      memorySecrets.current.set(server.id, secret);
    } else if (!remember) {
      delete secrets[server.id];
      memorySecrets.current.delete(server.id);
    }
    return commit({ ...current, servers, secrets }, 'servers', 'secrets');
  }

  function deleteServer(id: string): void {
    const current = configRef.current;
    const secrets = { ...current.secrets };
    delete secrets[id];
    memorySecrets.current.delete(id);
    commit({ ...current, servers: current.servers.filter((server) => server.id !== id), secrets }, 'servers', 'secrets');
  }

  // ---------- 网关与会话 ----------

  // 页面由网关托管时，令牌可以直接读到；其他页面跨源访问不到
  async function sameOriginToken(): Promise<string> {
    // GitHub Pages 只能托管静态文件，不可能跑网关，没必要去请求
    if (location.hostname.endsWith('.github.io')) return '';
    try {
      const response = await fetch(`${import.meta.env.BASE_URL}gateway-info.json`, { cache: 'no-store' });
      if (!response.ok) return '';
      const data = (await response.json()) as { token?: unknown };
      return typeof data.token === 'string' ? data.token : '';
    } catch {
      return '';
    }
  }

  /** 网关地址和令牌：设置里填了就用填的；否则页面由网关托管时用同源地址和它下发的令牌，其余用本机默认地址和设置里的令牌 */
  async function resolveGateway(): Promise<{ url: string; token: string }> {
    const { gatewayUrl, gatewayToken } = configRef.current.settings;
    if (gatewayUrl) return { url: gatewayUrl, token: gatewayToken || (await sameOriginToken()) };
    const token = await sameOriginToken();
    if (token) {
      return { url: `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`, token };
    }
    return { url: DEFAULT_GATEWAY_URL, token: gatewayToken };
  }

  /** 测试网关是否可达，返回给用户看的提示 */
  async function checkGateway(url: string): Promise<string> {
    try {
      const target = new URL(url);
      target.protocol = target.protocol === 'wss:' ? 'https:' : 'http:';
      target.pathname = '/health';
      target.search = '';
      target.hash = '';
      const response = await fetch(target, { cache: 'no-store' });
      if (!response.ok) return `网关返回了 ${response.status}`;
      const data = (await response.json()) as { ok?: unknown; name?: unknown };
      return data.ok === true && data.name === 'webshell-gateway' ? '网关运行正常。' : '这个地址不是 Web Shell 网关。';
    } catch {
      return '无法连接网关，请确认网关已启动、地址正确。';
    }
  }

  /** 用给定凭据连接服务器，打开一个新标签页 */
  async function openSession(server: ServerInfo, secret: ServerSecret): Promise<void> {
    const instance = managerRef.current;
    if (!instance) return;
    const { url, token } = await resolveGateway();
    const { settings, knownHosts } = configRef.current;
    const params: ConnectParams = {
      host: server.host,
      port: server.port,
      username: server.username,
      cols: 80,
      rows: 24,
      term: server.term,
      verifyHostKey: settings.verifyHostKey,
      startup: server.startup || undefined
    };
    if (secret.password) params.password = secret.password;
    if (secret.privateKey) {
      params.privateKey = secret.privateKey;
      if (secret.passphrase) params.passphrase = secret.passphrase;
    }
    if (server.auth === 'agent') params.agent = 'default';
    if (settings.verifyHostKey) {
      const known = knownHosts.find((item) => item.host === server.host && item.port === server.port);
      if (known) params.hostKey = known.fingerprint;
    }
    instance.open(server, params, token, url);
  }

  function answerAuth(answers: string[] | null): void {
    authPrompt?.respond(answers);
  }

  /** 接受主机密钥；remember 为 true 时记下来，下次不再询问 */
  function trustHost(remember: boolean): void {
    const prompt = hostKeyPrompt;
    if (!prompt) return;
    prompt.respond(true);
    if (!remember) return;
    const current = configRef.current;
    const entry = { host: prompt.host, port: prompt.port, fingerprint: prompt.info.fingerprint, algo: prompt.info.algo };
    const others = current.knownHosts.filter((item) => item.host !== entry.host || item.port !== entry.port);
    commit({ ...current, knownHosts: [...others, entry] }, 'knownHosts');
  }

  function rejectHost(): void {
    hostKeyPrompt?.respond(false);
  }

  /** 用户在令牌弹窗里提交或取消；提交后保存令牌，并让这个会话用新令牌重连 */
  function answerToken(token: string | null): void {
    const session = tokenPrompt;
    setTokenPrompt(null);
    if (!session || !token) return;
    updateSettings({ gatewayToken: token });
    session.updateToken(token);
    session.reconnect();
  }

  // ---------- 常用命令 ----------

  function addCommand(command: Omit<QuickCommand, 'id'>): void {
    const current = configRef.current;
    const item: QuickCommand = { ...command, id: newId() };
    commit({ ...current, commands: [...current.commands, item] }, 'commands');
  }

  function updateCommand(command: QuickCommand): void {
    const current = configRef.current;
    commit({ ...current, commands: current.commands.map((item) => (item.id === command.id ? command : item)) }, 'commands');
  }

  function deleteCommand(id: string): void {
    const current = configRef.current;
    commit({ ...current, commands: current.commands.filter((item) => item.id !== id) }, 'commands');
  }

  /** 在同一分组里上移或下移 */
  function moveCommand(id: string, delta: -1 | 1): void {
    const current = configRef.current;
    const commands = [...current.commands];
    const index = commands.findIndex((item) => item.id === id);
    if (index < 0) return;
    const group = commands[index].group;
    let target = index + delta;
    while (target >= 0 && target < commands.length && commands[target].group !== group) target += delta;
    if (target < 0 || target >= commands.length) return;
    [commands[index], commands[target]] = [commands[target], commands[index]];
    commit({ ...current, commands }, 'commands');
  }

  // ---------- 设置、导出与导入 ----------

  function updateSettings(patch: Partial<ShellSettings>): void {
    const current = configRef.current;
    const settings = { ...current.settings, ...patch };
    commit({ ...current, settings }, 'settings');
    managerRef.current?.applySettings(settings);
  }

  /** 生成导出内容；includeSecrets 为 true 时带上明文凭据。用户取消返回 null */
  async function exportConfig(includeSecrets: boolean): Promise<string | null> {
    const current = configRef.current;
    let credentials: Record<string, ServerSecret> | null = null;
    if (includeSecrets) {
      if (!(await ensureVault('输入主密码，导出已保存的连接凭据'))) return null;
      credentials = {};
      for (const [id, envelope] of Object.entries(current.secrets)) {
        try {
          credentials[id] = await openSecret(envelope);
        } catch {
          // 解不开的凭据不导出
        }
      }
    }
    return buildExport(current, credentials);
  }

  /** 导入配置；成功返回导入的条数，失败或取消返回 null */
  async function importConfig(text: string, mode: ImportMode): Promise<ImportSummary | null> {
    let imported;
    try {
      imported = parseImport(text);
    } catch (err) {
      showNotice(messageOf(err) + '。', 'error');
      return null;
    }
    const ids = Object.keys(imported.credentials);
    const sealed: Record<string, Envelope> = {};
    if (ids.length > 0) {
      if (!(await ensureVault('设置或输入主密码，用于加密导入的连接凭据'))) return null;
      for (const id of ids) {
        sealed[id] = await sealSecret(imported.credentials[id]);
        memorySecrets.current.set(id, imported.credentials[id]);
      }
    }
    const next = mergeConfig(configRef.current, imported, sealed, mode);
    if (!commit(next, 'servers', 'secrets', 'commands', 'settings', 'knownHosts')) return null;
    managerRef.current?.applySettings(next.settings);
    return { servers: imported.servers.length, commands: imported.commands.length, credentials: ids.length };
  }

  /** 清空所有配置，恢复到第一次打开时的状态 */
  function resetAll(): void {
    clearConfig();
    destroyVault();
    memorySecrets.current.clear();
    const fresh = loadConfig();
    setConfig(fresh);
    managerRef.current?.applySettings(fresh.settings);
    refreshVault();
  }

  return {
    servers: config.servers,
    commands: config.commands,
    settings: config.settings,
    hasSecret: (id: string) => config.secrets[id] !== undefined,
    vault,
    manager,
    snapshot,
    activeSession: manager ? manager.getActive() : null,
    masterPrompt,
    authPrompt,
    hostKeyPrompt,
    tokenPrompt,
    notice,
    showNotice,
    answerAuth,
    trustHost,
    rejectHost,
    answerToken,
    lock,
    resetVault,
    changeMaster,
    loadSecret,
    keepSecret,
    saveSecret,
    saveServer,
    deleteServer,
    openSession,
    checkGateway,
    addCommand,
    updateCommand,
    deleteCommand,
    moveCommand,
    updateSettings,
    exportConfig,
    importConfig,
    resetAll
  };
}
