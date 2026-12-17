import { useEffect, useRef, useState } from 'react';
import Layout from '../components/Layout';
import { usePageTitle } from '../hooks/usePageTitle';
import {
  buildFileName,
  canvasToBlob,
  describeMediaError,
  downloadBlob,
  extensionForMime,
  formatBytes,
  formatDuration,
  grabFrame,
  listCameras,
  mediaErrorName,
  mediaSupport,
  mixAudioTracks,
  pickRecorderFormat,
  readLevel,
  stopStream,
  unsupportedText,
  type AudioMixer,
  type CameraDevice,
  type CaptureKind,
  type MediaSupport,
  type PhotoFormat
} from '../lib/capture';
import styles from './Capture.module.css';

type Message = { text: string; kind: '' | 'ok' | 'error' };

/** 录制进行到哪一步 */
type Phase = 'idle' | 'starting' | 'recording' | 'stopping';

/** 一段录好的音视频 */
type Clip = {
  url: string;
  blob: Blob;
  fileName: string;
  duration: number;
  mimeType: string;
};

/** 一张拍好的照片 */
type Photo = {
  url: string;
  blob: Blob;
  fileName: string;
  width: number;
  height: number;
};

const EMPTY: Message = { text: '', kind: '' };

const PHOTO_FORMATS: Array<{ id: PhotoFormat; label: string; extension: string }> = [
  { id: 'image/png', label: 'PNG', extension: 'png' },
  { id: 'image/jpeg', label: 'JPEG', extension: 'jpg' }
];

function Status({ message }: { message: Message }) {
  return (
    <p
      className={message.kind ? `status ${message.kind}` : 'status'}
      role="status"
      aria-live="polite"
    >
      {message.text}
    </p>
  );
}

/** 把录到的分片合成一个可预览、可下载的片段；没有内容时返回 null */
function makeClip(
  chunks: BlobPart[],
  mimeType: string,
  prefix: string,
  duration: number
): Clip | null {
  const blob = new Blob(chunks, { type: mimeType });
  if (blob.size === 0) return null;
  return {
    url: URL.createObjectURL(blob),
    blob,
    fileName: buildFileName(prefix, extensionForMime(mimeType)),
    duration,
    mimeType
  };
}

function clipDone(clip: Clip | null): Message {
  if (!clip) return { text: '没有录到内容，可能是共享或录音一开始就结束了。', kind: 'error' };
  return {
    text: `录制完成：时长 ${formatDuration(clip.duration)}，大小 ${formatBytes(clip.blob.size)}。`,
    kind: 'ok'
  };
}

export default function Capture() {
  usePageTitle('录制与拍照');

  const [support] = useState<MediaSupport>(mediaSupport);
  const mounted = useRef(true);

  // 屏幕录制
  const [screenPhase, setScreenPhase] = useState<Phase>('idle');
  const [screenElapsed, setScreenElapsed] = useState(0);
  const [screenMessage, setScreenMessage] = useState<Message>(EMPTY);
  const [screenClip, setScreenClip] = useState<Clip | null>(null);
  const [withMic, setWithMic] = useState(false);
  const screenRecorder = useRef<MediaRecorder | null>(null);
  const screenStreams = useRef<MediaStream[]>([]);
  const screenMixer = useRef<AudioMixer | null>(null);
  const screenTimer = useRef(0);
  const screenStartedAt = useRef(0);
  const screenUrl = useRef('');

  // 录音
  const [audioPhase, setAudioPhase] = useState<Phase>('idle');
  const [audioElapsed, setAudioElapsed] = useState(0);
  const [audioMessage, setAudioMessage] = useState<Message>(EMPTY);
  const [audioClip, setAudioClip] = useState<Clip | null>(null);
  const audioRecorder = useRef<MediaRecorder | null>(null);
  const audioStream = useRef<MediaStream | null>(null);
  const audioContext = useRef<AudioContext | null>(null);
  const audioFrame = useRef(0);
  const audioTimer = useRef(0);
  const audioStartedAt = useRef(0);
  const audioUrl = useRef('');
  const meter = useRef<HTMLDivElement | null>(null);

  // 拍照
  const [cameraPhase, setCameraPhase] = useState<'idle' | 'starting' | 'on'>('idle');
  const [cameras, setCameras] = useState<CameraDevice[]>([]);
  const [cameraId, setCameraId] = useState('');
  const [mirror, setMirror] = useState(true);
  const [resolution, setResolution] = useState<{ width: number; height: number } | null>(null);
  const [photoFormat, setPhotoFormat] = useState<PhotoFormat>('image/png');
  const [photo, setPhoto] = useState<Photo | null>(null);
  const [cameraMessage, setCameraMessage] = useState<Message>(EMPTY);
  const video = useRef<HTMLVideoElement | null>(null);
  const cameraStream = useRef<MediaStream | null>(null);
  const photoUrl = useRef('');

  // 离开页面时停掉所有录制和媒体轨道，并释放预览地址
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      const screen = screenRecorder.current;
      if (screen && screen.state !== 'inactive') screen.stop();
      releaseScreen();
      const audio = audioRecorder.current;
      if (audio && audio.state !== 'inactive') audio.stop();
      releaseAudio();
      stopStream(cameraStream.current);
      cameraStream.current = null;
      for (const url of [screenUrl.current, audioUrl.current, photoUrl.current]) {
        if (url) URL.revokeObjectURL(url);
      }
    };
  }, []);

  /** 停掉录屏用到的流、混音和计时；只动 ref，不改界面状态 */
  function releaseScreen(): void {
    window.clearInterval(screenTimer.current);
    screenTimer.current = 0;
    for (const stream of screenStreams.current) stopStream(stream);
    screenStreams.current = [];
    screenMixer.current?.close();
    screenMixer.current = null;
    screenRecorder.current = null;
  }

  /** 停掉录音用到的流、音频上下文和音量动画；只动 ref，不改界面状态 */
  function releaseAudio(): void {
    window.cancelAnimationFrame(audioFrame.current);
    audioFrame.current = 0;
    window.clearInterval(audioTimer.current);
    audioTimer.current = 0;
    stopStream(audioStream.current);
    audioStream.current = null;
    void audioContext.current?.close();
    audioContext.current = null;
    audioRecorder.current = null;
    if (meter.current) meter.current.style.transform = 'scaleX(0)';
  }

  function unsupported(kind: CaptureKind): Message {
    return { text: unsupportedText(kind, support), kind: 'error' };
  }

  // ---------- 屏幕录制 ----------

  async function startScreen(): Promise<void> {
    if (!support.screen) {
      setScreenMessage(unsupported('screen'));
      return;
    }
    setScreenPhase('starting');
    setScreenMessage(EMPTY);

    const streams: MediaStream[] = [];
    // 流一拿到就登记到这个数组里，等待授权期间离开页面也能把它停掉
    screenStreams.current = streams;
    let mixer: AudioMixer | null = null;
    try {
      // audio: true 让浏览器在共享窗口里提供“共享系统音频”的选项；用户不勾选就没有音轨
      const display = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
      streams.push(display);
      if (!mounted.current) {
        stopStream(display);
        return;
      }
      const audioTracks = [...display.getAudioTracks()];
      if (withMic) {
        const mic = await navigator.mediaDevices.getUserMedia({ audio: true });
        streams.push(mic);
        if (!mounted.current) {
          stopStream(mic);
          return;
        }
        audioTracks.push(...mic.getAudioTracks());
      }
      // 系统声音和麦克风同时存在时先混成一路
      mixer = audioTracks.length > 1 ? mixAudioTracks(audioTracks) : null;
      const record = new MediaStream([
        ...display.getVideoTracks(),
        ...(mixer ? mixer.stream.getAudioTracks() : audioTracks)
      ]);
      const format = pickRecorderFormat('video', record.getAudioTracks().length > 0);
      const recorder = format
        ? new MediaRecorder(record, { mimeType: format.mimeType })
        : new MediaRecorder(record);

      const chunks: BlobPart[] = [];
      const startedAt = Date.now();
      let failed = false;
      recorder.ondataavailable = (event: BlobEvent) => {
        if (event.data.size > 0) chunks.push(event.data);
      };
      recorder.onerror = () => {
        failed = true;
        stopScreen();
      };
      recorder.onstop = () => {
        releaseScreen();
        if (!mounted.current) return;
        const mimeType = recorder.mimeType || format?.mimeType || 'video/webm';
        const clip = makeClip(chunks, mimeType, 'screen', Date.now() - startedAt);
        if (screenUrl.current) URL.revokeObjectURL(screenUrl.current);
        screenUrl.current = clip ? clip.url : '';
        setScreenClip(clip);
        setScreenPhase('idle');
        setScreenElapsed(0);
        setScreenMessage(
          failed ? { text: '录制过程中出错，已停止。', kind: 'error' } : clipDone(clip)
        );
      };
      // 用户在浏览器的共享条上点“停止共享”时，视频轨道结束，录制随之停止
      for (const track of display.getVideoTracks()) {
        track.addEventListener('ended', stopScreen, { once: true });
      }

      screenMixer.current = mixer;
      screenRecorder.current = recorder;
      screenStartedAt.current = startedAt;
      recorder.start(1000);
      screenTimer.current = window.setInterval(() => {
        setScreenElapsed(Date.now() - screenStartedAt.current);
      }, 250);
      setScreenElapsed(0);
      setScreenPhase('recording');
      setScreenMessage({ text: '正在录制…', kind: '' });
    } catch (cause) {
      for (const stream of streams) stopStream(stream);
      screenStreams.current = [];
      mixer?.close();
      setScreenPhase('idle');
      // 屏幕已经共享成功、卡在麦克风上时，按麦克风的错误提示
      setScreenMessage({
        text: describeMediaError(cause, streams.length > 0 ? 'audio' : 'screen'),
        kind: 'error'
      });
    }
  }

  function stopScreen(): void {
    const recorder = screenRecorder.current;
    if (!recorder || recorder.state === 'inactive') return;
    setScreenPhase('stopping');
    recorder.stop();
  }

  // ---------- 录音 ----------

  async function startAudio(): Promise<void> {
    if (!support.audio) {
      setAudioMessage(unsupported('audio'));
      return;
    }
    setAudioPhase('starting');
    setAudioMessage(EMPTY);

    let stream: MediaStream | null = null;
    let context: AudioContext | null = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!mounted.current) {
        stopStream(stream);
        return;
      }
      // 等待授权期间离开页面时也要能停掉这条流
      audioStream.current = stream;
      context = new AudioContext();
      // 只接到分析器，不接到扬声器，避免回放
      const source = context.createMediaStreamSource(stream);
      const analyser = context.createAnalyser();
      analyser.fftSize = 1024;
      source.connect(analyser);
      const samples = new Uint8Array(analyser.fftSize);

      const format = pickRecorderFormat('audio');
      const recorder = format
        ? new MediaRecorder(stream, { mimeType: format.mimeType })
        : new MediaRecorder(stream);
      const chunks: BlobPart[] = [];
      const startedAt = Date.now();
      let failed = false;
      recorder.ondataavailable = (event: BlobEvent) => {
        if (event.data.size > 0) chunks.push(event.data);
      };
      recorder.onerror = () => {
        failed = true;
        stopAudio();
      };
      recorder.onstop = () => {
        releaseAudio();
        if (!mounted.current) return;
        const mimeType = recorder.mimeType || format?.mimeType || 'audio/webm';
        const clip = makeClip(chunks, mimeType, 'audio', Date.now() - startedAt);
        if (audioUrl.current) URL.revokeObjectURL(audioUrl.current);
        audioUrl.current = clip ? clip.url : '';
        setAudioClip(clip);
        setAudioPhase('idle');
        setAudioElapsed(0);
        setAudioMessage(
          failed ? { text: '录音过程中出错，已停止。', kind: 'error' } : clipDone(clip)
        );
      };

      audioContext.current = context;
      audioRecorder.current = recorder;
      audioStartedAt.current = startedAt;
      recorder.start(1000);
      void context.resume().catch(() => undefined);

      const tick = () => {
        const bar = meter.current;
        if (bar) bar.style.transform = `scaleX(${readLevel(analyser, samples).toFixed(3)})`;
        audioFrame.current = window.requestAnimationFrame(tick);
      };
      audioFrame.current = window.requestAnimationFrame(tick);
      audioTimer.current = window.setInterval(() => {
        setAudioElapsed(Date.now() - audioStartedAt.current);
      }, 250);
      setAudioElapsed(0);
      setAudioPhase('recording');
      setAudioMessage({ text: '正在录音…', kind: '' });
    } catch (cause) {
      stopStream(stream);
      audioStream.current = null;
      void context?.close();
      setAudioPhase('idle');
      setAudioMessage({ text: describeMediaError(cause, 'audio'), kind: 'error' });
    }
  }

  function stopAudio(): void {
    const recorder = audioRecorder.current;
    if (!recorder || recorder.state === 'inactive') return;
    setAudioPhase('stopping');
    recorder.stop();
  }

  // ---------- 拍照 ----------

  function readResolution(): void {
    const element = video.current;
    if (!element) return;
    setResolution(
      element.videoWidth > 0 && element.videoHeight > 0
        ? { width: element.videoWidth, height: element.videoHeight }
        : null
    );
  }

  /** 打开摄像头；deviceId 为空时用默认摄像头 */
  async function openCamera(deviceId: string): Promise<void> {
    if (!support.camera) {
      setCameraMessage(unsupported('camera'));
      return;
    }
    setCameraPhase('starting');
    setCameraMessage(EMPTY);
    stopStream(cameraStream.current);
    cameraStream.current = null;

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: deviceId ? { deviceId: { exact: deviceId } } : true
      });
      if (!mounted.current) {
        stopStream(stream);
        return;
      }
      cameraStream.current = stream;
      setCameraPhase('on');

      const list = await listCameras().catch(() => [] as CameraDevice[]);
      if (!mounted.current) return;
      setCameras(list);
      // 以实际拿到的设备为准，切换摄像头后下拉框跟着变
      const actual = stream.getVideoTracks()[0]?.getSettings().deviceId;
      setCameraId(actual || deviceId);
    } catch (cause) {
      if (!mounted.current) return;
      setCameraPhase('idle');
      if (deviceId && mediaErrorName(cause) === 'OverconstrainedError') {
        setCameraMessage({ text: '所选摄像头不可用，已改用默认摄像头。', kind: '' });
        await openCamera('');
        return;
      }
      setCameraMessage({ text: describeMediaError(cause, 'camera'), kind: 'error' });
    }
  }

  function closeCamera(): void {
    stopStream(cameraStream.current);
    cameraStream.current = null;
    if (video.current) video.current.srcObject = null;
    setCameraPhase('idle');
    setResolution(null);
    setCameraMessage(EMPTY);
  }

  // 摄像头打开后把流接到画面上；切换摄像头时相位重新变为 on，也会重新接上
  useEffect(() => {
    if (cameraPhase !== 'on') return;
    const element = video.current;
    const stream = cameraStream.current;
    if (!element || !stream) return;
    if (element.srcObject !== stream) {
      element.srcObject = stream;
      void element.play().catch(() => undefined);
    }
    readResolution();
  }, [cameraPhase]);

  // 摄像头打开期间，插拔设备后刷新列表
  useEffect(() => {
    if (cameraPhase !== 'on') return;
    const devices: MediaDevices | undefined = navigator.mediaDevices;
    if (typeof devices?.addEventListener !== 'function') return;
    const refresh = () => {
      void listCameras()
        .then((list) => {
          if (mounted.current) setCameras(list);
        })
        .catch(() => undefined);
    };
    devices.addEventListener('devicechange', refresh);
    return () => devices.removeEventListener('devicechange', refresh);
  }, [cameraPhase]);

  async function takePhoto(): Promise<void> {
    const element = video.current;
    if (!element || element.videoWidth === 0 || element.videoHeight === 0) {
      setCameraMessage({ text: '摄像头画面还没准备好，请稍候再拍。', kind: 'error' });
      return;
    }
    const extension = PHOTO_FORMATS.find((item) => item.id === photoFormat)?.extension ?? 'png';
    try {
      const canvas = grabFrame(element, mirror);
      const blob = await canvasToBlob(
        canvas,
        photoFormat,
        photoFormat === 'image/jpeg' ? 0.92 : undefined
      );
      const url = URL.createObjectURL(blob);
      if (!mounted.current) {
        URL.revokeObjectURL(url);
        return;
      }
      if (photoUrl.current) URL.revokeObjectURL(photoUrl.current);
      photoUrl.current = url;
      setPhoto({
        url,
        blob,
        fileName: buildFileName('photo', extension),
        width: canvas.width,
        height: canvas.height
      });
      setCameraMessage({
        text: `已拍照：${canvas.width}×${canvas.height}，大小 ${formatBytes(blob.size)}。`,
        kind: 'ok'
      });
    } catch (cause) {
      setCameraMessage({ text: describeMediaError(cause, 'camera'), kind: 'error' });
    }
  }

  const screenBusy = screenPhase !== 'idle';
  const audioBusy = audioPhase !== 'idle';
  const cameraOn = cameraPhase === 'on';

  return (
    <Layout>
      <h1 className="page-title">录制与拍照</h1>
      <p className="lead">
        录屏、录音和拍照都在这台设备上完成：音视频只在本机处理，不上传、不保存，页面关闭后全部丢弃。
      </p>

      <section className="time-card">
        <h2 className="time-title">屏幕录制</h2>
        <p className="field-hint">
          点「开始录制」后，浏览器会让你选择要共享的屏幕、窗口或标签页。在共享窗口里勾选「共享系统音频」可以把系统声音一起录进去；结束时点「停止录制」，或在浏览器的共享条上点「停止共享」。
        </p>

        <div className="toolbar">
          <label className={`field ${styles.option}`}>
            <input
              type="checkbox"
              checked={withMic}
              disabled={screenBusy}
              onChange={(event) => setWithMic(event.target.checked)}
            />
            同时录麦克风
          </label>
        </div>

        <div className="toolbar">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => void startScreen()}
            disabled={screenBusy}
          >
            {screenPhase === 'starting' ? '正在等待共享…' : '开始录制'}
          </button>
          <button
            type="button"
            className="btn btn-danger"
            onClick={stopScreen}
            disabled={screenPhase !== 'recording'}
          >
            停止录制
          </button>
          {(screenPhase === 'recording' || screenPhase === 'stopping') && (
            <span className={styles.timer} role="timer">
              {formatDuration(screenElapsed)}
            </span>
          )}
        </div>

        <Status message={screenMessage} />

        {screenClip && (
          <>
            <video className={styles.stage} src={screenClip.url} controls playsInline />
            <div className="toolbar">
              <button
                type="button"
                className="btn"
                onClick={() => downloadBlob(screenClip.blob, screenClip.fileName)}
              >
                下载 {screenClip.fileName}
              </button>
            </div>
            <p className="field-hint">
              格式 {screenClip.mimeType || '未知'} · 时长 {formatDuration(screenClip.duration)} · 大小{' '}
              {formatBytes(screenClip.blob.size)}
            </p>
          </>
        )}
      </section>

      <section className="time-card">
        <h2 className="time-title">录音</h2>
        <p className="field-hint">录音需要允许访问麦克风。音量条显示当前的输入音量，音量太小说明离麦克风太远或被静音。</p>

        <div className="toolbar">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => void startAudio()}
            disabled={audioBusy}
          >
            {audioPhase === 'starting' ? '正在等待授权…' : '开始录音'}
          </button>
          <button
            type="button"
            className="btn btn-danger"
            onClick={stopAudio}
            disabled={audioPhase !== 'recording'}
          >
            停止录音
          </button>
          {(audioPhase === 'recording' || audioPhase === 'stopping') && (
            <span className={styles.timer} role="timer">
              {formatDuration(audioElapsed)}
            </span>
          )}
        </div>

        <div className={styles.meter} aria-hidden="true">
          <div className={styles['meter-fill']} ref={meter} />
        </div>

        <Status message={audioMessage} />

        {audioClip && (
          <>
            <audio className={styles.stage} src={audioClip.url} controls />
            <div className="toolbar">
              <button
                type="button"
                className="btn"
                onClick={() => downloadBlob(audioClip.blob, audioClip.fileName)}
              >
                下载 {audioClip.fileName}
              </button>
            </div>
            <p className="field-hint">
              格式 {audioClip.mimeType || '未知'} · 时长 {formatDuration(audioClip.duration)} · 大小{' '}
              {formatBytes(audioClip.blob.size)}
            </p>
          </>
        )}
      </section>

      <section className="time-card">
        <h2 className="time-title">拍照</h2>
        <p className="field-hint">
          拍照需要允许访问摄像头。照片按摄像头的实际分辨率导出；开启镜像时，预览和导出的照片都是左右翻转的。
        </p>

        <div className="toolbar">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => void openCamera(cameraId)}
            disabled={cameraPhase !== 'idle'}
          >
            {cameraPhase === 'starting' ? '正在打开摄像头…' : '打开摄像头'}
          </button>
          <button type="button" className="btn" onClick={closeCamera} disabled={cameraPhase === 'idle'}>
            关闭摄像头
          </button>
          <button
            type="button"
            className={mirror ? 'btn is-on' : 'btn'}
            aria-pressed={mirror}
            disabled={cameraPhase === 'idle'}
            onClick={() => setMirror((current) => !current)}
          >
            镜像
          </button>
        </div>

        {cameraPhase !== 'idle' && (
          <>
            <video
              className={mirror ? `${styles.stage} ${styles.mirror}` : styles.stage}
              ref={video}
              muted
              playsInline
              autoPlay
              onLoadedMetadata={readResolution}
              onResize={readResolution}
            />
            <div className="toolbar">
              {cameras.length > 0 && (
                <label className="field">
                  摄像头
                  <select
                    value={cameraId}
                    disabled={cameraPhase !== 'on'}
                    onChange={(event) => {
                      const id = event.target.value;
                      setCameraId(id);
                      void openCamera(id);
                    }}
                  >
                    {cameras.map((camera) => (
                      <option key={camera.id} value={camera.id}>
                        {camera.label}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {PHOTO_FORMATS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={photoFormat === item.id ? 'btn is-on' : 'btn'}
                  aria-pressed={photoFormat === item.id}
                  onClick={() => setPhotoFormat(item.id)}
                >
                  {item.label}
                </button>
              ))}
              <button type="button" className="btn btn-primary" onClick={() => void takePhoto()} disabled={!cameraOn}>
                拍照
              </button>
            </div>
            <p className="field-hint">
              {resolution
                ? `实际分辨率 ${resolution.width}×${resolution.height}`
                : '正在读取摄像头画面…'}
            </p>
          </>
        )}

        <Status message={cameraMessage} />

        {photo && (
          <>
            <img className={styles.stage} src={photo.url} alt="刚拍的照片" />
            <div className="toolbar">
              <button type="button" className="btn" onClick={() => downloadBlob(photo.blob, photo.fileName)}>
                下载 {photo.fileName}
              </button>
            </div>
            <p className="field-hint">
              {photo.width}×{photo.height} · 大小 {formatBytes(photo.blob.size)}
            </p>
          </>
        )}
      </section>
    </Layout>
  );
}
