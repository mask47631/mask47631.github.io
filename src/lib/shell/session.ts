import { Terminal, type ITheme } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { SearchAddon } from '@xterm/addon-search';
import { WebLinksAddon } from '@xterm/addon-web-links';
import '@xterm/xterm/css/xterm.css';
import { copyText } from '../clipboard';
import { Emitter } from './emitter';
import { GatewayClient, type PromptEvent } from './gateway';
import { newId } from './storage';
import type { ConnectParams, HostKeyInfo, ServerInfo, ShellSettings, TerminalTheme } from './types';

export type SessionStatus = 'connecting' | 'connected' | 'disconnected';

/** 给界面看的会话状态 */
export type SessionView = {
  id: string;
  serverId: string;
  title: string;
  address: string;
  status: SessionStatus;
  /** 连接失败或断开的原因 */
  message: string;
  /** 服务器没有给终端，只能用 SFTP */
  hasShell: boolean;
};

export type Snapshot = { sessions: SessionView[]; activeId: string | null };

type SessionEvents = {
  change: void;
  'auth-prompt': {
    session: ShellSession;
    prompt: PromptEvent;
    /** 回答提示；传 null 表示取消，会话随之断开 */
    respond: (answers: string[] | null) => void;
  };
  'host-key': { session: ShellSession; info: HostKeyInfo; respond: (accept: boolean) => void };
  /** 网关拒绝了这个连接用的令牌，需要用户重新提供 */
  'token-required': { session: ShellSession };
};

const DARK_COLORS = {
  black: '#2e3436',
  red: '#cc0000',
  green: '#4e9a06',
  yellow: '#c4a000',
  blue: '#3465a4',
  magenta: '#75507b',
  cyan: '#06989a',
  white: '#d3d7cf',
  brightBlack: '#555753',
  brightRed: '#ef2929',
  brightGreen: '#8ae234',
  brightYellow: '#fce94f',
  brightBlue: '#729fcf',
  brightMagenta: '#ad7fa8',
  brightCyan: '#34e2e2',
  brightWhite: '#eeeeec'
};

const LIGHT_COLORS = {
  black: '#1f2328',
  red: '#b3261e',
  green: '#1b5e20',
  yellow: '#8a6d00',
  blue: '#1a4f9c',
  magenta: '#7a3e8f',
  cyan: '#0b6e75',
  white: '#6b7280',
  brightBlack: '#4b5563',
  brightRed: '#d33a30',
  brightGreen: '#2e7d32',
  brightYellow: '#a07c00',
  brightBlue: '#2f6fd0',
  brightMagenta: '#9a55b3',
  brightCyan: '#178a93',
  brightWhite: '#374151'
};

const THEMES: Record<TerminalTheme, ITheme> = {
  dark: { background: '#1e1e1e', foreground: '#e6e6e6', cursor: '#e6e6e6', selectionBackground: '#3a5f8a', ...DARK_COLORS },
  light: { background: '#ffffff', foreground: '#1f2328', cursor: '#1f2328', selectionBackground: '#b4d5fe', ...LIGHT_COLORS }
};

const FONT_FAMILY = 'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", "Courier New", monospace';

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** 一个标签页：xterm 终端加一条到网关的连接 */
export class ShellSession {
  readonly id = newId();
  /** 终端自己的容器；由页面挂到可见的节点上，终端只打开一次 */
  readonly container = document.createElement('div');
  readonly term: Terminal;
  status: SessionStatus = 'connecting';
  message = '';
  hasShell = true;
  client: GatewayClient | null = null;

  private readonly events = new Emitter<SessionEvents>();
  private readonly fit = new FitAddon();
  private readonly search = new SearchAddon();
  private opened = false;
  private host: HTMLElement | null = null;
  private connecting = false;
  private disposed = false;

  constructor(
    readonly server: ServerInfo,
    private readonly params: ConnectParams,
    private token: string,
    private readonly url: string,
    settings: ShellSettings
  ) {
    this.term = new Terminal({
      fontFamily: FONT_FAMILY,
      fontSize: settings.fontSize,
      scrollback: settings.scrollback,
      theme: THEMES[settings.theme],
      cursorBlink: true,
      macOptionIsMeta: true
    });
    this.term.loadAddon(this.fit);
    this.term.loadAddon(this.search);
    this.term.loadAddon(new WebLinksAddon((_event, uri) => window.open(uri, '_blank', 'noopener,noreferrer')));
    this.term.onData((data) => this.client?.send(data));
    this.term.onBinary((data) => this.client?.sendBinary(Uint8Array.from(data, (char) => char.charCodeAt(0))));
    this.term.onResize(({ cols, rows }) => this.client?.resize(cols, rows));
    this.term.attachCustomKeyEventHandler((event) => this.handleKey(event));
  }

  on<K extends keyof SessionEvents>(type: K, handler: (payload: SessionEvents[K]) => void): () => void {
    return this.events.on(type, handler);
  }

  /** 挂到页面的容器上（传 null 摘下）；第一次挂载时打开终端并开始连接 */
  attach(host: HTMLElement | null): void {
    if (this.disposed) return;
    if (!host) {
      this.container.remove();
      this.host = null;
      return;
    }
    if (this.container.parentElement !== host) host.appendChild(this.container);
    this.host = host;
    if (!this.opened) {
      this.term.open(this.container);
      this.opened = true;
    }
    this.fitToHost();
    if (this.status === 'connecting' && !this.client) void this.connect();
  }

  /** 切换到前台时，等页面把容器显示出来后再适配尺寸并聚焦 */
  setActive(active: boolean): void {
    if (!active) return;
    window.requestAnimationFrame(() => {
      if (this.disposed) return;
      this.fitToHost();
      this.term.focus();
    });
  }

  /** 按容器大小调整终端行列；容器不可见时不做 */
  fitToHost(): void {
    if (!this.opened || !this.host || this.host.clientWidth === 0 || this.host.clientHeight === 0) return;
    try {
      this.fit.fit();
    } catch {
      // 容器还没布局好，等下一次尺寸变化
    }
  }

  reconnect(): void {
    if (this.client || this.connecting || this.disposed) return;
    this.writeNotice('正在重新连接…');
    void this.connect();
  }

  /** 换用新的网关令牌，下次连接或重连时生效 */
  updateToken(token: string): void {
    this.token = token;
  }

  disconnect(): void {
    this.client?.close();
  }

  /** 把文字送进终端；execute 为 true 时相当于按了回车 */
  sendText(text: string, execute: boolean): boolean {
    if (!this.client?.connected || !this.hasShell) return false;
    this.term.focus();
    this.client.send(execute ? text + '\r' : text);
    return true;
  }

  async copySelection(): Promise<boolean> {
    const text = this.term.getSelection();
    if (!text) return false;
    try {
      await copyText(text);
      return true;
    } catch {
      return false;
    }
  }

  async paste(): Promise<boolean> {
    try {
      const text = await navigator.clipboard.readText();
      if (text) this.term.paste(text);
      return true;
    } catch {
      return false;
    }
  }

  clear(): void {
    this.term.clear();
  }

  selectAll(): void {
    this.term.selectAll();
  }

  findNext(text: string): boolean {
    return text ? this.search.findNext(text, { incremental: true }) : false;
  }

  findPrevious(text: string): boolean {
    return text ? this.search.findPrevious(text) : false;
  }

  clearSearch(): void {
    this.search.clearDecorations();
  }

  applySettings(settings: ShellSettings): void {
    this.term.options.fontSize = settings.fontSize;
    this.term.options.scrollback = settings.scrollback;
    this.term.options.theme = THEMES[settings.theme];
    this.fitToHost();
  }

  /** 把终端里现有的内容导出成纯文本 */
  exportLog(): string {
    const buffer = this.term.buffer.active;
    const lines: string[] = [];
    for (let i = 0; i < buffer.length; i++) lines.push(buffer.getLine(i)?.translateToString(true) ?? '');
    return lines.join('\n');
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.client?.close();
    this.client = null;
    this.term.dispose();
    this.container.remove();
  }

  private async connect(): Promise<void> {
    if (this.connecting || this.disposed) return;
    this.connecting = true;
    this.status = 'connecting';
    this.message = '';
    this.events.emit('change');

    // 终端已经显示出来时，按实际尺寸申请伪终端
    if (this.opened) {
      this.params.cols = this.term.cols;
      this.params.rows = this.term.rows;
    }

    const client = new GatewayClient(this.url);
    this.client = client;
    client.on('output', (data) => this.term.write(data));
    client.on('shell-error', (message) => this.writeNotice(message));
    client.on('error', (message) => this.writeNotice(message));
    client.on('close', (info) => {
      if (this.client !== client) return;
      this.client = null;
      this.status = 'disconnected';
      this.message = info.message;
      this.events.emit('change');
      // 4001 是网关拒绝令牌；页面据此弹出令牌输入框
      if (info.code === 4001) this.events.emit('token-required', { session: this });
    });
    client.on('auth-prompt', (prompt) =>
      this.events.emit('auth-prompt', {
        session: this,
        prompt,
        respond: (answers) => {
          if (answers) client.answerAuth(answers);
          else this.disconnect();
        }
      })
    );
    client.on('host-key', (info) =>
      this.events.emit('host-key', {
        session: this,
        info,
        respond: (accept) => client.answerHostKey(accept)
      })
    );

    try {
      const info = await client.open(this.params, this.token);
      if (this.disposed || this.client !== client) return;
      this.hasShell = info.shell;
      this.status = 'connected';
      this.message = '';
      this.events.emit('change');
      this.fitToHost();
      this.term.focus();
    } catch (err) {
      if (this.disposed || this.client !== client) return;
      this.client = null;
      this.status = 'disconnected';
      this.message = errorText(err);
      this.events.emit('change');
    } finally {
      this.connecting = false;
    }
  }

  // 提示文字来自服务器，先去掉控制字符再写进终端
  private writeNotice(message: string): void {
    this.term.writeln(`\r\n\x1b[33m${message.replace(/[\x00-\x1f\x7f]/g, ' ')}\x1b[0m`);
  }

  // Ctrl+Shift+C 和 Cmd+C 复制选中的内容；粘贴由 xterm 自己处理粘贴事件
  private handleKey(event: KeyboardEvent): boolean {
    if (event.type !== 'keydown' || event.key.toLowerCase() !== 'c') return true;
    const control = event.ctrlKey && event.shiftKey && !event.metaKey;
    const command = event.metaKey && !event.ctrlKey;
    if (!control && !command) return true;
    void this.copySelection();
    return false;
  }
}

/** 管理所有会话；界面通过 useSyncExternalStore 订阅它的快照 */
export class SessionManager {
  private readonly sessions: ShellSession[] = [];
  private activeId: string | null = null;
  private snapshot: Snapshot = { sessions: [], activeId: null };
  private readonly listeners = new Set<() => void>();
  private readonly events = new Emitter<SessionEvents>();
  private settings: ShellSettings;

  constructor(settings: ShellSettings) {
    this.settings = settings;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): Snapshot => this.snapshot;

  on<K extends keyof SessionEvents>(type: K, handler: (payload: SessionEvents[K]) => void): () => void {
    return this.events.on(type, handler);
  }

  get(id: string): ShellSession | null {
    return this.sessions.find((session) => session.id === id) ?? null;
  }

  getActive(): ShellSession | null {
    return this.activeId === null ? null : this.get(this.activeId);
  }

  /** 新建会话并切换过去 */
  open(server: ServerInfo, params: ConnectParams, token: string, url: string): ShellSession {
    const session = new ShellSession(server, params, token, url, this.settings);
    session.on('change', () => this.refresh());
    session.on('auth-prompt', (payload) => this.events.emit('auth-prompt', payload));
    session.on('host-key', (payload) => this.events.emit('host-key', payload));
    session.on('token-required', (payload) => this.events.emit('token-required', payload));
    this.sessions.push(session);
    this.activate(session.id);
    return session;
  }

  activate(id: string): void {
    const target = this.get(id);
    if (!target) return;
    this.activeId = id;
    for (const session of this.sessions) session.setActive(session === target);
    this.refresh();
  }

  close(id: string): void {
    const index = this.sessions.findIndex((session) => session.id === id);
    if (index < 0) return;
    const [session] = this.sessions.splice(index, 1);
    session.dispose();
    if (this.activeId === id) {
      const next = this.sessions[index] ?? this.sessions[index - 1] ?? null;
      this.activeId = next ? next.id : null;
      if (next) next.setActive(true);
    }
    this.refresh();
  }

  applySettings(settings: ShellSettings): void {
    this.settings = settings;
    for (const session of this.sessions) session.applySettings(settings);
  }

  dispose(): void {
    for (const session of this.sessions) session.dispose();
    this.sessions.length = 0;
    this.activeId = null;
    this.refresh();
  }

  private refresh(): void {
    this.snapshot = {
      sessions: this.sessions.map((session) => ({
        id: session.id,
        serverId: session.server.id,
        title: session.server.name,
        address: `${session.server.username}@${session.server.host}:${session.server.port}`,
        status: session.status,
        message: session.message,
        hasShell: session.hasShell
      })),
      activeId: this.activeId
    };
    for (const listener of [...this.listeners]) listener();
  }
}
