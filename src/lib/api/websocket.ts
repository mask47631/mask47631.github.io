import { newId } from './kv';
import { applyVariables, hexPreview } from './request';
import { normalizeWsUrl } from './url';
import { MAX_WS_TEXT, type WsConfig, type WsMessage, type WsStatus } from './types';

export type WsHandlers = {
  /** 连接状态变化；detail 是地址或断开原因 */
  onStatus: (status: WsStatus, detail: string) => void;
  onMessage: (message: WsMessage) => void;
};

/** 连接时定下来的内容；之后的修改要重新连接才生效 */
type Session = {
  url: string;
  protocols: string[];
  autoSend: string;
};

const CLOSE_REASONS: Record<number, string> = {
  1000: '正常关闭',
  1001: '对方离开',
  1002: '协议错误',
  1003: '不支持的数据类型',
  1005: '没有收到关闭码',
  1006: '连接异常断开（服务器不可达、拒绝连接或被拦截）',
  1007: '数据格式不一致',
  1008: '违反服务器策略',
  1009: '消息过大',
  1010: '缺少扩展',
  1011: '服务器内部错误',
  1012: '服务重启',
  1013: '服务过载',
  1014: '网关超时',
  1015: 'TLS 握手失败'
};

function describeClose(event: CloseEvent): string {
  const reason = event.reason ? `，原因：${event.reason}` : '';
  const known = CLOSE_REASONS[event.code];
  return known ? `${known}（代码 ${event.code}）${reason}` : `连接已关闭（代码 ${event.code}）${reason}`;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function byteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

function systemMessage(text: string): WsMessage {
  return { id: newId(), dir: 'sys', text, time: Date.now(), size: 0, binary: false };
}

/**
 * 一个 WebSocket 连接：负责连接、发送、心跳和自动重连，消息和状态通过回调交给页面。
 * 浏览器不允许给 WebSocket 加自定义请求头，鉴权只能放在地址或子协议里。
 */
export class WsClient {
  private socket: WebSocket | null = null;
  private session: Session | null = null;
  /** 连接期间可以改的设置：心跳和自动重连 */
  private live: WsConfig | null = null;
  private vars: Record<string, string> = {};
  private heartbeatTimer = 0;
  private reconnectTimer = 0;
  /** 手动点“连接”以后自动重连了多少次 */
  private attempts = 0;
  /** 用户主动断开，或者出了重连也解决不了的错误 */
  private stopped = true;
  private readonly handlers: WsHandlers;

  constructor(handlers: WsHandlers) {
    this.handlers = handlers;
  }

  get isOpen(): boolean {
    return this.socket !== null && this.socket.readyState === WebSocket.OPEN;
  }

  /** 建立连接；地址不合法时直接报告失败 */
  connect(config: WsConfig, vars: Record<string, string> = {}): void {
    this.live = config;
    this.vars = vars;
    try {
      this.session = {
        url: normalizeWsUrl(applyVariables(config.url, vars)),
        protocols: config.protocols
          .split(',')
          .map((item) => item.trim())
          .filter(Boolean),
        autoSend: applyVariables(config.autoSend, vars)
      };
    } catch (error) {
      this.stopped = true;
      this.handlers.onStatus('closed', messageOf(error));
      return;
    }
    this.attempts = 0;
    this.stopped = false;
    this.open();
  }

  /** 连接期间改了心跳或重连设置时调用，立即生效；地址和子协议要重新连接才生效 */
  update(config: WsConfig, vars: Record<string, string> = {}): void {
    const previous = this.live;
    this.live = config;
    this.vars = vars;
    if (this.isOpen && (previous?.heartbeat !== config.heartbeat || previous.heartbeatText !== config.heartbeatText)) {
      this.startHeartbeat();
    }
  }

  /** 发送文本；没有连上时返回 false */
  send(text: string): boolean {
    const socket = this.socket;
    if (!socket || socket.readyState !== WebSocket.OPEN) return false;
    socket.send(text);
    this.handlers.onMessage({ id: newId(), dir: 'out', text, time: Date.now(), size: byteLength(text), binary: false });
    return true;
  }

  /** 主动断开，不会自动重连 */
  close(): void {
    this.stopped = true;
    this.clearTimers();
    const socket = this.socket;
    this.socket = null;
    if (!socket) {
      this.handlers.onStatus('closed', '已断开');
      return;
    }
    socket.onopen = null;
    socket.onmessage = null;
    socket.onerror = null;
    socket.onclose = (event: CloseEvent) => this.handlers.onStatus('closed', describeClose(event));
    if (socket.readyState === WebSocket.CLOSED) {
      this.handlers.onStatus('closed', '已断开');
    } else {
      this.handlers.onStatus('closing', '');
      socket.close(1000, '客户端断开');
    }
  }

  /** 页面卸载时调用：直接丢掉连接，不再触发回调 */
  dispose(): void {
    this.stopped = true;
    this.clearTimers();
    this.dropSocket();
  }

  private open(): void {
    this.clearTimers();
    this.dropSocket();
    const session = this.session;
    if (!session) return;

    this.handlers.onStatus('connecting', session.url);
    let socket: WebSocket;
    try {
      socket = session.protocols.length ? new WebSocket(session.url, session.protocols) : new WebSocket(session.url);
    } catch (error) {
      this.stopped = true;
      this.handlers.onStatus('closed', `无法创建连接：${messageOf(error)}`);
      return;
    }
    this.socket = socket;

    socket.onopen = () => {
      if (this.socket !== socket) return;
      this.handlers.onStatus('open', session.url);
      if (session.autoSend) this.send(session.autoSend);
      this.startHeartbeat();
    };
    socket.onmessage = (event: MessageEvent) => {
      if (this.socket !== socket) return;
      void this.receive(socket, event.data);
    };
    // 出错后浏览器会接着触发 close，原因统一在那里提示
    socket.onerror = null;
    socket.onclose = (event: CloseEvent) => {
      if (this.socket !== socket) return;
      this.socket = null;
      this.clearTimers();
      const reason = describeClose(event);
      this.handlers.onStatus('closed', reason);
      this.scheduleReconnect(reason);
    };
  }

  private startHeartbeat(): void {
    this.stopHeartbeat();
    const config = this.live;
    if (!config) return;
    const seconds = Math.floor(config.heartbeat);
    if (seconds <= 0) return;
    this.heartbeatTimer = window.setInterval(() => {
      const text = applyVariables(config.heartbeatText, this.vars);
      if (text) this.send(text);
    }, seconds * 1000);
  }

  private scheduleReconnect(reason: string): void {
    const config = this.live;
    if (this.stopped || !config || !config.reconnect) return;
    if (config.reconnectMax > 0 && this.attempts >= config.reconnectMax) {
      this.handlers.onMessage(systemMessage(`已经自动重连 ${config.reconnectMax} 次，停止重连。需要的话点“连接”重新开始。`));
      return;
    }
    this.attempts += 1;
    const delay = Math.max(1, Math.floor(config.reconnectDelay));
    this.handlers.onMessage(systemMessage(`连接已断开：${reason}。${delay} 秒后自动重连（第 ${this.attempts} 次）。`));
    this.handlers.onStatus('retrying', `${delay} 秒后进行第 ${this.attempts} 次重连`);
    this.reconnectTimer = window.setTimeout(() => this.open(), delay * 1000);
  }

  private async receive(socket: WebSocket, data: unknown): Promise<void> {
    let text: string;
    let size: number;
    let binary = false;
    if (typeof data === 'string') {
      text = data;
      size = byteLength(data);
    } else {
      const buffer = data instanceof Blob ? await data.arrayBuffer() : (data as ArrayBuffer);
      if (this.socket !== socket) return;
      const bytes = new Uint8Array(buffer);
      size = bytes.length;
      try {
        text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      } catch {
        binary = true;
        text = hexPreview(buffer);
      }
    }
    if (text.length > MAX_WS_TEXT) text = `${text.slice(0, MAX_WS_TEXT)}\n…（内容太长，已截断）`;
    this.handlers.onMessage({ id: newId(), dir: 'in', text, time: Date.now(), size, binary });
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer) window.clearInterval(this.heartbeatTimer);
    this.heartbeatTimer = 0;
  }

  private clearTimers(): void {
    this.stopHeartbeat();
    if (this.reconnectTimer) window.clearTimeout(this.reconnectTimer);
    this.reconnectTimer = 0;
  }

  /** 关掉旧连接并摘掉回调，避免它的事件干扰新连接 */
  private dropSocket(): void {
    const socket = this.socket;
    this.socket = null;
    if (!socket) return;
    socket.onopen = null;
    socket.onmessage = null;
    socket.onerror = null;
    socket.onclose = null;
    if (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING) socket.close(1000);
  }
}
