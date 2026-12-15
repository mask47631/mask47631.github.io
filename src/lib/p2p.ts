import { deflateSync, inflateSync, strFromU8, strToU8 } from 'fflate';

export type CodeType = 'offer' | 'answer';

export type FileHeader = { name: string; size: number; mime: string };

const BUFFER_LIMIT = 4 * 1024 * 1024;
const ICE_TIMEOUT = 4000;
const CONNECT_TIMEOUT = 30000;
const UNKNOWN_CODE = '连接码无法识别，请检查是否复制完整';

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text: string): Uint8Array {
  const base64 = text.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

// 连接码 = 压缩后的 SDP（含已收集到的候选地址）
export function encodeCode(type: CodeType, sdp: string): string {
  return toBase64Url(deflateSync(strToU8(JSON.stringify({ t: type, s: sdp }))));
}

export function decodeCode(code: string): { type: CodeType; sdp: string } {
  let data: { t?: unknown; s?: unknown };
  try {
    data = JSON.parse(strFromU8(inflateSync(fromBase64Url(code))));
  } catch {
    throw new Error(UNKNOWN_CODE);
  }
  if ((data.t !== 'offer' && data.t !== 'answer') || typeof data.s !== 'string') {
    throw new Error(UNKNOWN_CODE);
  }
  return { type: data.t, sdp: data.s };
}

// 等候选地址收集完再生成连接码，这样对方粘贴一次就够了
function waitForIce(pc: RTCPeerConnection): Promise<void> {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      pc.removeEventListener('icegatheringstatechange', check);
      resolve();
    };
    const check = () => {
      if (pc.iceGatheringState === 'complete') finish();
    };
    const timer = setTimeout(finish, ICE_TIMEOUT);
    pc.addEventListener('icegatheringstatechange', check);
  });
}

function localSdp(pc: RTCPeerConnection): string {
  const description = pc.localDescription;
  if (!description) throw new Error('无法生成本地连接信息');
  return description.sdp;
}

export async function createSender(iceServers: RTCIceServer[]) {
  const pc = new RTCPeerConnection({ iceServers });
  const channel = pc.createDataChannel('file', { ordered: true });
  channel.binaryType = 'arraybuffer';
  await pc.setLocalDescription(await pc.createOffer());
  await waitForIce(pc);
  return { pc, channel, code: encodeCode('offer', localSdp(pc)) };
}

export async function createReceiver(offerCode: string, iceServers: RTCIceServer[]) {
  const offer = decodeCode(offerCode);
  if (offer.type !== 'offer') throw new Error('这不是连接码，请粘贴对方发来的连接码');

  const pc = new RTCPeerConnection({ iceServers });
  const channel = new Promise<RTCDataChannel>((resolve) => {
    pc.addEventListener('datachannel', (event) => {
      event.channel.binaryType = 'arraybuffer';
      resolve(event.channel);
    });
  });
  await pc.setRemoteDescription({ type: 'offer', sdp: offer.sdp });
  await pc.setLocalDescription(await pc.createAnswer());
  await waitForIce(pc);
  return { pc, code: encodeCode('answer', localSdp(pc)), channel };
}

export async function acceptAnswer(pc: RTCPeerConnection, answerCode: string): Promise<void> {
  const answer = decodeCode(answerCode);
  if (answer.type !== 'answer') throw new Error('这不是应答码，请粘贴对方发回的应答码');
  await pc.setRemoteDescription({ type: 'answer', sdp: answer.sdp });
}

export function waitForOpen(pc: RTCPeerConnection, channel: RTCDataChannel): Promise<void> {
  if (channel.readyState === 'open') return Promise.resolve();
  return new Promise((resolve, reject) => {
    const finish = (error?: Error) => {
      clearTimeout(timer);
      channel.removeEventListener('open', onOpen);
      pc.removeEventListener('connectionstatechange', onState);
      if (error) reject(error);
      else resolve();
    };
    const onOpen = () => finish();
    const onState = () => {
      const state = pc.connectionState;
      if (state === 'failed' || state === 'disconnected' || state === 'closed') {
        finish(new Error('连接失败，请确认两台设备在同一网络后重新生成连接码'));
      }
    };
    const timer = setTimeout(() => finish(new Error('连接超时')), CONNECT_TIMEOUT);
    channel.addEventListener('open', onOpen);
    pc.addEventListener('connectionstatechange', onState);
  });
}

// 发送缓冲过大时暂停，等缓冲降下来再继续
function waitForBuffer(channel: RTCDataChannel): Promise<void> {
  return new Promise((resolve, reject) => {
    const finish = (error?: Error) => {
      channel.removeEventListener('bufferedamountlow', onLow);
      channel.removeEventListener('close', onClose);
      if (error) reject(error);
      else resolve();
    };
    const onLow = () => finish();
    const onClose = () => finish(new Error('连接已断开'));
    channel.addEventListener('bufferedamountlow', onLow);
    channel.addEventListener('close', onClose);
  });
}

export async function sendFile(
  pc: RTCPeerConnection,
  channel: RTCDataChannel,
  file: File,
  onProgress: (ratio: number) => void
): Promise<void> {
  // 单条消息的大小上限各浏览器不同，保守取上限的一半
  const limit = pc.sctp?.maxMessageSize;
  const chunkSize =
    typeof limit === 'number' && limit > 0 ? Math.min(64 * 1024, Math.floor(limit / 2)) : 16 * 1024;
  channel.bufferedAmountLowThreshold = BUFFER_LIMIT / 2;

  channel.send(JSON.stringify({ type: 'file', name: file.name, size: file.size, mime: file.type }));
  let offset = 0;
  while (offset < file.size) {
    if (channel.readyState !== 'open') throw new Error('连接已断开');
    if (channel.bufferedAmount > BUFFER_LIMIT) await waitForBuffer(channel);
    const chunk = await file.slice(offset, offset + chunkSize).arrayBuffer();
    channel.send(chunk);
    offset += chunk.byteLength;
    onProgress(file.size ? offset / file.size : 1);
  }
  channel.send(JSON.stringify({ type: 'done' }));
}

export function receiveFile(
  channel: RTCDataChannel,
  onHeader: (header: FileHeader) => void,
  onProgress: (ratio: number) => void
): Promise<{ header: FileHeader; blob: Blob }> {
  return new Promise((resolve, reject) => {
    let header: FileHeader | null = null;
    const chunks: ArrayBuffer[] = [];
    let received = 0;

    function cleanup() {
      channel.onmessage = null;
      channel.onclose = null;
      channel.onerror = null;
    }

    function fail(reason: string) {
      cleanup();
      reject(new Error(reason));
    }

    channel.onmessage = (event) => {
      if (typeof event.data === 'string') {
        let message: { type?: unknown; name?: unknown; size?: unknown; mime?: unknown };
        try {
          message = JSON.parse(event.data);
        } catch {
          fail('收到的数据无法解析');
          return;
        }
        if (
          message.type === 'file' &&
          typeof message.name === 'string' &&
          typeof message.size === 'number'
        ) {
          header = {
            name: message.name,
            size: message.size,
            mime: typeof message.mime === 'string' ? message.mime : ''
          };
          onHeader(header);
        } else if (message.type === 'done') {
          const current = header;
          if (!current) {
            fail('没有收到文件信息');
            return;
          }
          if (received !== current.size) {
            fail('文件不完整');
            return;
          }
          cleanup();
          resolve({ header: current, blob: new Blob(chunks, { type: current.mime }) });
        }
      } else if (header) {
        const chunk = event.data as ArrayBuffer;
        chunks.push(chunk);
        received += chunk.byteLength;
        onProgress(header.size ? received / header.size : 1);
      }
    };
    channel.onclose = () => fail('连接已断开');
    channel.onerror = () => fail('传输出错');
  });
}
