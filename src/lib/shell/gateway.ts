import { Emitter } from './emitter';
import type { AuthPrompt, ConnectParams, HostKeyInfo, ServerMessage } from './types';

// 二进制帧：标签 0 终端数据，1 上传分块，2 下载分块；带请求号的数据块在标签后跟 4 字节大端整数
const TAG_TERMINAL = 0;
const TAG_UPLOAD = 1;
const TAG_DOWNLOAD = 2;

const REQUEST_TIMEOUT = 60000;
const PING_INTERVAL = 20000;
const PONG_TIMEOUT = 10000;
// 收到网关的错误消息后，最多等这么久看它会不会关闭连接
const ERROR_CLOSE_WAIT = 5000;
const UPLOAD_CHUNK = 256 * 1024;
const SEND_HIGH_WATER = 4 * 1024 * 1024;
const SEND_LOW_WATER = 1024 * 1024;

export type PromptEvent = { name: string; instructions: string; prompts: AuthPrompt[] };

type Events = {
  /** 终端输出 */
  output: Uint8Array;
  'shell-error': string;
  'host-key': HostKeyInfo;
  'auth-prompt': PromptEvent;
  error: string;
  close: { code: number; message: string };
};

type PendingRequest = {
  resolve: (value: unknown) => void;
  reject: (reason: Error) => void;
  timer: number;
};

type PendingDownload = {
  name: string;
  size: number;
  received: number;
  chunks: Uint8Array<ArrayBuffer>[];
  onProgress?: (ratio: number) => void;
  resolve: (value: { name: string; blob: Blob }) => void;
  reject: (reason: Error) => void;
};

function describeClose(code: number): string {
  switch (code) {
    case 1006:
      return '连接中断';
    case 4000:
      return '网关长时间没有响应，连接已断开';
    case 4001:
      return '网关令牌不正确';
    case 4002:
      return '网关连接数已达上限';
    case 4003:
      return '网关不允许当前页面访问';
    case 4008:
      return '连接网关超时';
    case 4029:
      return '令牌错误次数过多，请稍后再试';
    default:
      return '连接已关闭';
  }
}

/** 一条到网关的 WebSocket 连接，对应一条 SSH 连接 */
export class GatewayClient {
  private ws: WebSocket | null = null;
  private readonly events = new Emitter<Events>();
  private readonly pending = new Map<number, PendingRequest>();
  private readonly downloads = new Map<number, PendingDownload>();
  private nextId = 1;
  private pingTimer = 0;
  private pongTimer = 0;
  private lastError = '';
  private closeMessage = '';

  constructor(private readonly url: string) {}

  on<K extends keyof Events>(type: K, handler: (payload: Events[K]) => void): () => void {
    return this.events.on(type, handler);
  }

  get connected(): boolean {
    return this.ws !== null && this.ws.readyState === WebSocket.OPEN;
  }

  /**
   * 连接网关并认证。主机密钥确认和键盘交互通过事件通知；
   * SSH 认证成功（收到 ready）后 resolve，失败或断开则 reject。
   */
  open(params: ConnectParams, token: string): Promise<{ shell: boolean }> {
    return new Promise((resolve, reject) => {
      let settled = false;
      let opened = false;
      let errorTimer = 0;
      const settle = (finish: () => void) => {
        if (settled) return;
        settled = true;
        finish();
      };

      let ws: WebSocket;
      try {
        ws = new WebSocket(this.url);
      } catch {
        reject(new Error('网关地址无效'));
        return;
      }
      this.ws = ws;
      this.lastError = '';
      this.closeMessage = '';
      ws.binaryType = 'arraybuffer';

      ws.onopen = () => {
        opened = true;
        this.sendJson({ type: 'connect', token, ...params });
        this.pingTimer = window.setInterval(() => this.ping(), PING_INTERVAL);
      };

      ws.onmessage = (event) => {
        if (typeof event.data !== 'string') {
          this.handleBinary(new Uint8Array(event.data as ArrayBuffer));
          return;
        }
        let message: ServerMessage;
        try {
          message = JSON.parse(event.data) as ServerMessage;
        } catch {
          return;
        }
        if (message.type === 'ready') {
          const shell = message.shell === true;
          settle(() => resolve({ shell }));
        } else if (message.type === 'error' && !settled) {
          // 网关发完错误就会关闭连接；等关闭事件再判失败，这样能拿到关闭码（令牌被拒是 4001）
          const text = message.message;
          window.clearTimeout(errorTimer);
          errorTimer = window.setTimeout(() => settle(() => reject(new Error(text))), ERROR_CLOSE_WAIT);
        }
        this.handleMessage(message);
      };

      ws.onclose = (event) => {
        window.clearTimeout(errorTimer);
        this.stopHeartbeat();
        if (this.ws === ws) this.ws = null;
        let reason = this.closeMessage || this.lastError || describeClose(event.code);
        if (!opened) reason = '无法连接网关，请确认网关已启动，地址和令牌正确';
        const error = new Error(reason);
        for (const request of this.pending.values()) {
          window.clearTimeout(request.timer);
          request.reject(error);
        }
        this.pending.clear();
        for (const download of this.downloads.values()) download.reject(error);
        this.downloads.clear();
        this.events.emit('close', { code: event.code, message: reason });
        settle(() => reject(error));
      };
    });
  }

  /** 发送终端输入 */
  send(data: string): void {
    this.sendFrame(TAG_TERMINAL, new TextEncoder().encode(data));
  }

  /** 发送终端的原始字节 */
  sendBinary(data: Uint8Array): void {
    this.sendFrame(TAG_TERMINAL, data);
  }

  resize(cols: number, rows: number): void {
    this.sendJson({ type: 'resize', cols, rows });
  }

  answerHostKey(accept: boolean): void {
    this.sendJson({ type: 'host-key', accept });
  }

  answerAuth(answers: string[]): void {
    this.sendJson({ type: 'auth-reply', answers });
  }

  /** 发起一次 SFTP 操作，返回网关的结果 */
  request<T>(action: string, params: Record<string, unknown> = {}, id = this.nextId++, timeout = REQUEST_TIMEOUT): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      if (!this.connected) {
        reject(new Error('连接已断开'));
        return;
      }
      const timer = window.setTimeout(() => {
        this.pending.delete(id);
        reject(new Error('请求超时'));
      }, timeout);
      this.pending.set(id, { resolve: resolve as (value: unknown) => void, reject, timer });
      this.sendJson({ type: 'sftp', id, action, ...params });
    });
  }

  /** 上传文件到远程路径 */
  async upload(path: string, file: Blob, onProgress?: (ratio: number) => void): Promise<void> {
    const id = this.nextId++;
    await this.request('upload', { path, size: file.size }, id);
    try {
      for (let offset = 0; offset < file.size; offset += UPLOAD_CHUNK) {
        if (!this.connected) throw new Error('连接已断开');
        const chunk = new Uint8Array(await file.slice(offset, offset + UPLOAD_CHUNK).arrayBuffer());
        this.sendFrame(TAG_UPLOAD, chunk, id);
        onProgress?.(Math.min(1, (offset + chunk.length) / file.size));
        await this.waitForDrain();
      }
      await this.request('upload-end', {}, id);
      onProgress?.(1);
    } catch (err) {
      this.sendJson({ type: 'sftp', id, action: 'upload-abort' });
      throw err;
    }
  }

  /** 下载远程文件 */
  download(path: string, onProgress?: (ratio: number) => void): Promise<{ name: string; blob: Blob }> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      if (!this.connected) {
        reject(new Error('连接已断开'));
        return;
      }
      this.downloads.set(id, { name: 'download', size: 0, received: 0, chunks: [], onProgress, resolve, reject });
      this.sendJson({ type: 'sftp', id, action: 'download', path });
    });
  }

  close(): void {
    this.sendJson({ type: 'disconnect' });
    this.ws?.close(1000);
  }

  private sendJson(message: unknown): void {
    if (this.connected) this.ws?.send(JSON.stringify(message));
  }

  private sendFrame(tag: number, payload: Uint8Array, id?: number): void {
    if (!this.connected) return;
    const header = id === undefined ? 1 : 5;
    const frame = new Uint8Array(header + payload.length);
    frame[0] = tag;
    if (id !== undefined) new DataView(frame.buffer).setUint32(1, id, false);
    frame.set(payload, header);
    this.ws?.send(frame);
  }

  // 发送缓冲过大时等一等，避免把整个文件一次塞进 WebSocket
  private async waitForDrain(): Promise<void> {
    const ws = this.ws;
    if (!ws || ws.bufferedAmount <= SEND_HIGH_WATER) return;
    while (ws.readyState === WebSocket.OPEN && ws.bufferedAmount > SEND_LOW_WATER) {
      await new Promise((resolve) => window.setTimeout(resolve, 20));
    }
  }

  private ping(): void {
    if (!this.connected) return;
    this.sendJson({ type: 'ping', t: Date.now() });
    window.clearTimeout(this.pongTimer);
    this.pongTimer = window.setTimeout(() => this.ws?.close(4000, 'heartbeat timeout'), PONG_TIMEOUT);
  }

  private stopHeartbeat(): void {
    window.clearInterval(this.pingTimer);
    window.clearTimeout(this.pongTimer);
  }

  private handleMessage(message: ServerMessage): void {
    switch (message.type) {
      case 'shell-error':
        this.events.emit('shell-error', message.message);
        break;
      case 'host-key':
        this.events.emit('host-key', {
          fingerprint: message.fingerprint,
          algo: message.algo,
          key: message.key
        });
        break;
      case 'auth-prompt':
        this.events.emit('auth-prompt', {
          name: message.name,
          instructions: message.instructions,
          prompts: Array.isArray(message.prompts) ? message.prompts : []
        });
        break;
      case 'error':
        this.lastError = message.message;
        this.events.emit('error', message.message);
        break;
      case 'close':
        this.closeMessage = message.message;
        break;
      case 'pong':
        window.clearTimeout(this.pongTimer);
        break;
      case 'sftp-result':
        this.handleResult(message);
        break;
      default:
        break;
    }
  }

  private handleBinary(frame: Uint8Array<ArrayBuffer>): void {
    if (frame.length < 1) return;
    if (frame[0] === TAG_TERMINAL) {
      this.events.emit('output', frame.subarray(1));
      return;
    }
    if (frame[0] === TAG_DOWNLOAD && frame.length >= 5) {
      const id = new DataView(frame.buffer, frame.byteOffset + 1, 4).getUint32(0, false);
      const download = this.downloads.get(id);
      if (!download) return;
      const chunk = frame.subarray(5);
      download.chunks.push(chunk);
      download.received += chunk.length;
      if (download.size > 0) download.onProgress?.(Math.min(1, download.received / download.size));
    }
  }

  private handleResult(message: Extract<ServerMessage, { type: 'sftp-result' }>): void {
    const download = this.downloads.get(message.id);
    if (download) {
      if (!message.ok) {
        this.downloads.delete(message.id);
        download.reject(new Error(message.error || '下载失败'));
        return;
      }
      const data = (message.data ?? {}) as { done?: boolean; name?: string; size?: number };
      if (data.done) {
        this.downloads.delete(message.id);
        download.resolve({ name: download.name, blob: new Blob(download.chunks) });
      } else {
        download.name = data.name || 'download';
        download.size = data.size || 0;
      }
      return;
    }
    const request = this.pending.get(message.id);
    if (!request) return;
    this.pending.delete(message.id);
    window.clearTimeout(request.timer);
    if (message.ok) request.resolve(message.data);
    else request.reject(new Error(message.error || '操作失败'));
  }
}
