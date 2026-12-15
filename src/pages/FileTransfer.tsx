import { useEffect, useRef, useState } from 'react';
import Layout from '../components/Layout';
import { usePageTitle } from '../hooks/usePageTitle';
import { copyText } from '../lib/clipboard';
import {
  acceptAnswer,
  createReceiver,
  createSender,
  receiveFile,
  sendFile,
  waitForOpen,
  type FileHeader
} from '../lib/p2p';

const STUN_SERVERS: RTCIceServer[] = [{ urls: 'stun:stun.cloudflare.com:3478' }];

type Phase = 'idle' | 'code' | 'transfer' | 'done' | 'error';

function iceServers(stun: boolean): RTCIceServer[] {
  return stun ? STUN_SERVERS : [];
}

function errorText(cause: unknown, fallback: string): string {
  return cause instanceof Error ? cause.message : fallback;
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

function Sender({ stun }: { stun: boolean }) {
  const [file, setFile] = useState<File | null>(null);
  const [phase, setPhase] = useState<Phase>('idle');
  const [working, setWorking] = useState(false);
  const [offerCode, setOfferCode] = useState('');
  const [answer, setAnswer] = useState('');
  const [message, setMessage] = useState('');
  const [progress, setProgress] = useState(0);
  const [copied, setCopied] = useState(false);
  const connection = useRef<{ pc: RTCPeerConnection; channel: RTCDataChannel } | null>(null);

  useEffect(() => () => connection.current?.pc.close(), []);

  async function generate() {
    if (!file) return;
    setWorking(true);
    setMessage('正在生成连接码…');
    try {
      connection.current?.pc.close();
      const sender = await createSender(iceServers(stun));
      connection.current = sender;
      setOfferCode(sender.code);
      setAnswer('');
      setProgress(0);
      setPhase('code');
      setMessage('把连接码发给对方，再把对方发回的应答码粘贴到下面。');
    } catch (cause) {
      setPhase('error');
      setMessage(errorText(cause, '生成连接码失败'));
    } finally {
      setWorking(false);
    }
  }

  async function send() {
    const current = connection.current;
    if (!current || !file) return;
    setPhase('transfer');
    setMessage('正在连接…');
    try {
      await acceptAnswer(current.pc, answer);
      await waitForOpen(current.pc, current.channel);
      setProgress(0);
      setMessage('正在发送…');
      await sendFile(current.pc, current.channel, file, setProgress);
      setPhase('done');
      setMessage('发送完成。');
    } catch (cause) {
      setPhase('error');
      setMessage(errorText(cause, '发送失败'));
    }
  }

  async function copy() {
    try {
      await copyText(offerCode);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // 浏览器不允许复制时保持原样
    }
  }

  return (
    <section className="p2p-card">
      <h2 className="p2p-title">发送文件</h2>
      <input
        type="file"
        className="p2p-file"
        onChange={(event) => setFile(event.target.files?.[0] ?? null)}
      />
      {file && (
        <p className="p2p-file-info">
          {file.name}（{formatSize(file.size)}）
        </p>
      )}
      <button
        type="button"
        className="btn"
        onClick={generate}
        disabled={!file || working || phase === 'transfer'}
      >
        {working ? '正在生成…' : '生成连接码'}
      </button>

      {offerCode && (
        <>
          <label className="field-block">
            连接码
            <textarea className="p2p-code" value={offerCode} readOnly rows={3} />
          </label>
          <button type="button" className="btn" onClick={copy}>
            {copied ? '已复制' : '复制连接码'}
          </button>
          <label className="field-block">
            对方的应答码
            <textarea
              className="p2p-code"
              value={answer}
              onChange={(event) => setAnswer(event.target.value)}
              rows={3}
              placeholder="粘贴对方发回的应答码"
              spellCheck={false}
            />
          </label>
          <button
            type="button"
            className="btn btn-primary"
            onClick={send}
            disabled={!answer.trim() || phase === 'transfer' || phase === 'done'}
          >
            连接并发送
          </button>
        </>
      )}

      {phase === 'transfer' && <progress className="p2p-progress" max={1} value={progress} />}
      <p className="status" role="status" aria-live="polite">
        {message}
      </p>
    </section>
  );
}

function Receiver({ stun }: { stun: boolean }) {
  const [offer, setOffer] = useState('');
  const [phase, setPhase] = useState<Phase>('idle');
  const [working, setWorking] = useState(false);
  const [answerCode, setAnswerCode] = useState('');
  const [header, setHeader] = useState<FileHeader | null>(null);
  const [message, setMessage] = useState('');
  const [progress, setProgress] = useState(0);
  const [copied, setCopied] = useState(false);
  const connection = useRef<RTCPeerConnection | null>(null);
  const received = useRef<Blob | null>(null);

  useEffect(() => () => connection.current?.close(), []);

  async function respond() {
    setWorking(true);
    setHeader(null);
    received.current = null;
    setProgress(0);
    setMessage('正在生成应答码…');
    try {
      connection.current?.close();
      const receiver = await createReceiver(offer, iceServers(stun));
      connection.current = receiver.pc;
      setAnswerCode(receiver.code);
      setPhase('code');
      setMessage('把应答码发回给对方，对方连接后会自动开始传输。');
      const channel = await receiver.channel;
      setPhase('transfer');
      setMessage('已连接，等待对方发送文件…');
      const result = await receiveFile(channel, setHeader, setProgress);
      received.current = result.blob;
      setPhase('done');
      setMessage('接收完成。');
    } catch (cause) {
      setPhase('error');
      setMessage(errorText(cause, '接收失败'));
    } finally {
      setWorking(false);
    }
  }

  async function copy() {
    try {
      await copyText(answerCode);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // 浏览器不允许复制时保持原样
    }
  }

  function save() {
    const blob = received.current;
    if (!blob || !header) return;
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = header.name.replace(/[\\/:*?"<>|]/g, '_');
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <section className="p2p-card">
      <h2 className="p2p-title">接收文件</h2>
      <label className="field-block">
        对方的连接码
        <textarea
          className="p2p-code"
          value={offer}
          onChange={(event) => setOffer(event.target.value)}
          rows={3}
          placeholder="粘贴对方发来的连接码"
          spellCheck={false}
        />
      </label>
      <button
        type="button"
        className="btn"
        onClick={respond}
        disabled={!offer.trim() || working || phase === 'transfer'}
      >
        {working ? '正在生成…' : '生成应答码'}
      </button>

      {answerCode && (
        <>
          <label className="field-block">
            应答码
            <textarea className="p2p-code" value={answerCode} readOnly rows={3} />
          </label>
          <button type="button" className="btn" onClick={copy}>
            {copied ? '已复制' : '复制应答码'}
          </button>
        </>
      )}

      {header && (
        <p className="p2p-file-info">
          {header.name}（{formatSize(header.size)}）
          {phase === 'transfer' ? ` · ${Math.round(progress * 100)}%` : ''}
        </p>
      )}
      {phase === 'transfer' && <progress className="p2p-progress" max={1} value={progress} />}
      {phase === 'done' && (
        <button type="button" className="btn btn-primary" onClick={save}>
          保存文件
        </button>
      )}
      <p className="status" role="status" aria-live="polite">
        {message}
      </p>
    </section>
  );
}

export default function FileTransfer() {
  usePageTitle('文件互传');

  const [stun, setStun] = useState(false);

  return (
    <Layout>
      <h1 className="page-title">文件互传</h1>
      <p className="lead">
        两台设备都打开这个页面，互相粘贴一次连接码，文件就在设备之间直连传输并加密，不经过任何服务器。
      </p>

      <label className="p2p-option">
        <input
          type="checkbox"
          checked={stun}
          onChange={(event) => setStun(event.target.checked)}
        />
        跨网络传输（两台设备不在同一 Wi-Fi 时勾选）
      </label>
      <p className="field-hint p2p-note">
        勾选后使用 Cloudflare 的公共 STUN 服务探测公网地址，文件和连接码都不经过它；不勾选则不连接任何外部服务，只在同一局域网内可用。勾选或取消后需要重新生成连接码。
      </p>

      <Sender stun={stun} />
      <Receiver stun={stun} />
    </Layout>
  );
}
