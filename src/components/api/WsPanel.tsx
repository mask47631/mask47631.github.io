import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { formatJson } from '../../lib/json';
import { applyVariables } from '../../lib/api/request';
import { MAX_WS_MESSAGES, type WsConfig, type WsMessage, type WsStatus } from '../../lib/api/types';
import { normalizeWsUrl } from '../../lib/api/url';
import { WsClient } from '../../lib/api/websocket';
import { downloadBlob, formatSize } from '../../lib/shell/format';

const STATUS_TEXT: Record<WsStatus, string> = {
  idle: '未连接',
  connecting: '正在连接',
  open: '已连接',
  closing: '正在断开',
  retrying: '等待重连',
  closed: '已断开'
};

const DIR_LABELS: Record<WsMessage['dir'], string> = { in: '接收', out: '发送', sys: '系统' };

function clock(time: number): string {
  const date = new Date(time);
  const pad = (value: number) => String(value).padStart(2, '0');
  const ms = String(date.getMilliseconds()).padStart(3, '0');
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.${ms}`;
}

function messageText(message: WsMessage, pretty: boolean): string {
  if (!pretty || message.binary || message.dir === 'sys') return message.text;
  try {
    return formatJson(message.text, '  ');
  } catch {
    return message.text;
  }
}

type Props = {
  config: WsConfig;
  onChange: (config: WsConfig) => void;
  vars: Record<string, string>;
  /** 开始连接前调用，把请求存进列表；返回 false 表示不能连接 */
  onConnect: () => boolean;
};

export default function WsPanel({ config, onChange, vars, onConnect }: Props) {
  const clientRef = useRef<WsClient | null>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<WsStatus>('idle');
  const [detail, setDetail] = useState('');
  const [liveUrl, setLiveUrl] = useState('');
  const [messages, setMessages] = useState<WsMessage[]>([]);
  const [text, setText] = useState('');
  const [autoScroll, setAutoScroll] = useState(true);
  const [pretty, setPretty] = useState(true);

  useEffect(() => {
    const client = new WsClient({
      onStatus: (next, info) => {
        setStatus(next);
        setDetail(info);
        if (next === 'connecting' || next === 'open') setLiveUrl(info);
      },
      onMessage: (message) => setMessages((current) => [...current.slice(-(MAX_WS_MESSAGES - 1)), message])
    });
    clientRef.current = client;
    return () => {
      client.dispose();
      clientRef.current = null;
    };
  }, []);

  // 连接期间改心跳和重连设置，立即生效
  useEffect(() => {
    clientRef.current?.update(config, vars);
  }, [config, vars]);

  useEffect(() => {
    if (autoScroll && logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [messages, autoScroll]);

  const update = (patch: Partial<WsConfig>) => onChange({ ...config, ...patch });
  // 等待自动重连时也显示“断开”，点一下就能取消重连
  const active = status !== 'idle' && status !== 'closed';

  let target = '';
  try {
    target = normalizeWsUrl(applyVariables(config.url, vars));
  } catch {
    // 地址还没写完整
  }

  let statusText = STATUS_TEXT[status];
  if (status === 'connecting' || status === 'open') statusText += ` ${detail}`;
  else if ((status === 'closed' || status === 'retrying') && detail) statusText += `：${detail}`;

  function connect() {
    if (onConnect()) clientRef.current?.connect(config, vars);
  }

  function send() {
    if (!text || !clientRef.current?.send(text)) return;
    setText('');
  }

  function handleKey(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      send();
    }
  }

  function exportLog() {
    const lines = messages.map((message) => `[${clock(message.time)}] ${DIR_LABELS[message.dir]} ${message.text}`);
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    downloadBlob(new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' }), `ws-${stamp}.txt`);
  }

  return (
    <div className="api-ws">
      <form
        className="api-url-form"
        onSubmit={(event) => {
          event.preventDefault();
          connect();
        }}
      >
        <input
          className="api-url"
          value={config.url}
          onChange={(event) => update({ url: event.target.value })}
          placeholder="wss://example.com/ws 或 {{base}}/ws"
          aria-label="WebSocket 地址"
          spellCheck={false}
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
        />
        {active ? (
          <button type="button" className="btn btn-danger" onClick={() => clientRef.current?.close()}>
            断开
          </button>
        ) : (
          <button type="submit" className="btn btn-primary">
            连接
          </button>
        )}
      </form>

      <div className="api-ws-status">
        <span className={`api-dot is-${status}`} aria-hidden="true" />
        <span role="status">{statusText}</span>
      </div>
      {status === 'open' && target !== liveUrl && (
        <p className="api-hint is-error api-padded">
          当前连接的是 {liveUrl}，和上面填的地址不一样。要换地址请先断开再连接。
        </p>
      )}

      <details className="api-options">
        <summary>连接选项</summary>
        <div className="form-grid">
          <label className="field-block">
            子协议
            <input
              value={config.protocols}
              onChange={(event) => update({ protocols: event.target.value })}
              placeholder="用逗号分隔，例如 chat, superchat"
              spellCheck={false}
              autoComplete="off"
            />
          </label>
          <label className="field-block field-wide">
            连接后自动发送
            <textarea
              value={config.autoSend}
              onChange={(event) => update({ autoSend: event.target.value })}
              rows={2}
              spellCheck={false}
              placeholder="留空表示不发送"
            />
          </label>
          <label className="field-block">
            心跳间隔（秒）
            <input
              type="number"
              min={0}
              max={86400}
              value={config.heartbeat}
              onChange={(event) => update({ heartbeat: Math.max(0, Math.min(86400, Number(event.target.value) || 0)) })}
              inputMode="numeric"
            />
            <span className="field-hint">0 表示不发心跳</span>
          </label>
          <label className="field-block">
            心跳内容
            <input
              value={config.heartbeatText}
              onChange={(event) => update({ heartbeatText: event.target.value })}
              spellCheck={false}
              autoComplete="off"
            />
          </label>
          <label className="field-block">
            重连间隔（秒）
            <input
              type="number"
              min={1}
              max={3600}
              value={config.reconnectDelay}
              onChange={(event) => update({ reconnectDelay: Math.max(1, Math.min(3600, Number(event.target.value) || 1)) })}
              inputMode="numeric"
              disabled={!config.reconnect}
            />
          </label>
          <label className="field-block">
            重连次数上限
            <input
              type="number"
              min={0}
              max={1000}
              value={config.reconnectMax}
              onChange={(event) => update({ reconnectMax: Math.max(0, Math.min(1000, Number(event.target.value) || 0)) })}
              inputMode="numeric"
              disabled={!config.reconnect}
            />
            <span className="field-hint">自动重连达到这个次数后停止；0 表示一直重连</span>
          </label>
        </div>
        <label className="api-check api-padded">
          <input
            type="checkbox"
            checked={config.reconnect}
            onChange={(event) => update({ reconnect: event.target.checked })}
          />
          断开后自动重连
        </label>
        <p className="api-hint api-padded">
          浏览器不允许给 WebSocket 加自定义请求头，鉴权信息只能放在地址的查询参数或子协议里。
        </p>
      </details>

      <div className="api-bar">
        <button type="button" className="btn btn-small" onClick={() => setMessages([])} disabled={messages.length === 0}>
          清空记录
        </button>
        <button type="button" className="btn btn-small" onClick={exportLog} disabled={messages.length === 0}>
          导出记录
        </button>
        <label className="api-check">
          <input type="checkbox" checked={autoScroll} onChange={(event) => setAutoScroll(event.target.checked)} />
          自动滚动
        </label>
        <label className="api-check">
          <input type="checkbox" checked={pretty} onChange={(event) => setPretty(event.target.checked)} />
          格式化 JSON
        </label>
      </div>

      <div className="api-log" ref={logRef}>
        {messages.length === 0 ? (
          <p className="api-empty">连接后，收发的消息会显示在这里。</p>
        ) : (
          <ul className="api-log-list">
            {messages.map((message) => (
              <li className={`api-msg is-${message.dir}`} key={message.id}>
                <span className="api-msg-meta">
                  {clock(message.time)} · {DIR_LABELS[message.dir]}
                  {message.dir !== 'sys' && ` · ${formatSize(message.size)}`}
                  {message.binary && ' · 二进制'}
                </span>
                <pre className="api-msg-text">{messageText(message, pretty)}</pre>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="api-composer">
        <textarea
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={handleKey}
          spellCheck={false}
          placeholder={status === 'open' ? '要发送的消息，Ctrl + Enter 发送' : '连接后才能发送'}
          aria-label="要发送的消息"
        />
        <div className="api-row-actions">
          <button type="button" className="btn btn-primary" onClick={send} disabled={status !== 'open' || !text}>
            发送
          </button>
          <span className="api-hint">Ctrl / ⌘ + Enter 发送</span>
        </div>
      </div>
    </div>
  );
}
