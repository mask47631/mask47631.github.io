// WebRTC 收集到的候选地址：本地地址，以及经 STUN 服务器看到的公网地址

export type RtcCandidate = {
  /** host 本地地址；srflx 经 STUN 看到的公网地址；relay 经中继服务器转发 */
  type: 'host' | 'srflx' | 'relay';
  address: string;
  port: number;
  protocol: string;
  /** 浏览器用 mDNS 主机名隐藏了真实内网 IP */
  mdns: boolean;
};

const STUN_SERVERS: RTCIceServer[] = [{ urls: 'stun:stun.cloudflare.com:3478' }];
const GATHER_TIMEOUT = 5000;

// candidate:<foundation> <component> <protocol> <priority> <address> <port> typ <type> ...
const CANDIDATE = /^candidate:\S+ \d+ (\S+) \d+ (\S+) (\d+) typ (\S+)/;

// 公网地址排最前，其次本地地址
const ORDER: Record<RtcCandidate['type'], number> = { srflx: 0, host: 1, relay: 2 };

function parse(line: string): RtcCandidate | null {
  const match = CANDIDATE.exec(line.trim());
  if (!match) return null;

  const [, protocol, address, port, type] = match;
  // 没有对端时不会出现 prflx，解析不到就跳过
  if (type !== 'host' && type !== 'srflx' && type !== 'relay') return null;

  return {
    type,
    address,
    port: Number(port),
    protocol: protocol.toLowerCase(),
    mdns: address.endsWith('.local')
  };
}

/** 收集本机的候选地址；收集完成、5 秒超时或被中断时结束 */
export function gatherCandidates(signal: AbortSignal): Promise<RtcCandidate[]> {
  if (typeof RTCPeerConnection === 'undefined') {
    return Promise.reject(new Error('当前浏览器不支持 WebRTC'));
  }

  return new Promise((resolve, reject) => {
    const pc = new RTCPeerConnection({ iceServers: STUN_SERVERS });
    const found = new Map<string, RtcCandidate>();
    let done = false;

    const finish = (error?: Error) => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
      pc.onicecandidate = null;
      pc.onicegatheringstatechange = null;
      pc.close();
      if (error) reject(error);
      else resolve([...found.values()].sort((a, b) => ORDER[a.type] - ORDER[b.type]));
    };
    const onAbort = () => finish(new Error('检测已取消'));
    const timer = window.setTimeout(() => finish(), GATHER_TIMEOUT);

    pc.onicecandidate = (event) => {
      // 候选地址为空表示收集结束
      if (!event.candidate) {
        finish();
        return;
      }
      const candidate = parse(event.candidate.candidate);
      if (candidate) found.set(`${candidate.type} ${candidate.address}:${candidate.port}`, candidate);
    };
    pc.onicegatheringstatechange = () => {
      if (pc.iceGatheringState === 'complete') finish();
    };
    signal.addEventListener('abort', onAbort);

    // 需要有数据通道或媒体轨道，浏览器才会开始收集候选地址
    pc.createDataChannel('probe');
    pc.createOffer()
      .then((offer) => pc.setLocalDescription(offer))
      .catch(() => finish(new Error('无法启动 WebRTC 探测')));
  });
}
