import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Layout from '../components/Layout';
import { usePageTitle } from '../hooks/usePageTitle';
import {
  apiName,
  apiNote,
  BAUD_RATES,
  BLUETOOTH_SERVICE_PRESETS,
  buildUsbFilters,
  bulkEndpointsOf,
  bytesToHex,
  checkMidiMessage,
  describeCharacteristicProperties,
  describeError,
  describeMidiMessage,
  describeSerialPort,
  describeUsbDevice,
  detectSupport,
  downloadTextFile,
  encodeText,
  formatClock,
  hardwareNavigator,
  hex4,
  hexErrorText,
  listMidiInputs,
  listMidiOutputs,
  logFileName,
  logText,
  MAX_BAUD_RATE,
  MAX_LOG_ENTRIES,
  MAX_TRANSFER_BYTES,
  MIDI_PRESETS,
  parseBaudRate,
  parseEndpointNumber,
  parseHexBytes,
  parseTransferLength,
  parseUuidList,
  payloadText,
  pushCapped,
  shortUuid,
  usbDeviceLabel,
  usbEndpointTypeLabel,
  USB_VENDOR_PRESETS,
  uuidLabel,
  viewBytes,
  withNewline,
  type BluetoothDevice,
  type BluetoothRemoteGATTCharacteristic,
  type BluetoothRemoteGATTServer,
  type BluetoothRemoteGATTService,
  type BluetoothRequestDeviceOptions,
  type HardwareApi,
  type HardwareSupport,
  type LogEntry,
  type LogKind,
  type LogView,
  type MIDIAccess,
  type MIDIMessageEvent,
  type MIDIInput,
  type MidiPortView,
  type NewlineMode,
  type SerialFlowControl,
  type SerialParity,
  type SerialPort,
  type USBConnectionEvent,
  type USBDevice,
  type UsbDeviceInfo
} from '../lib/hardware';
import styles from './Hardware.module.css';

const PANELS = [
  { id: 'serial', label: '串口' },
  { id: 'usb', label: 'USB' },
  { id: 'bluetooth', label: '蓝牙' },
  { id: 'midi', label: 'MIDI' }
] as const;

type PanelId = (typeof PANELS)[number]['id'];

type Status = { text: string; kind: '' | 'ok' | 'error' };

const EMPTY_STATUS: Status = { text: '', kind: '' };

function StatusLine({ status }: { status: Status }) {
  if (status.text === '') return null;
  return (
    <p className={status.kind ? `status ${status.kind}` : 'status'} role="status" aria-live="polite">
      {status.text}
    </p>
  );
}

/** 接口不存在，或页面不在安全上下文时，说明原因并给出替代建议 */
function ApiNotice({ support, api }: { support: HardwareSupport; api: HardwareApi }) {
  return (
    <>
      {!support[api] && (
        <p className="status error">
          当前浏览器没有提供 {apiName(api)} 接口。{apiNote(api)}
        </p>
      )}
      {!support.secure && (
        <p className="status error">
          {apiName(api)} 只在安全上下文可用，请通过 HTTPS 或 localhost 打开本页面。
        </p>
      )}
    </>
  );
}

/** 收发日志：带时间戳，可切换 ASCII / HEX，可清空和导出 */
function LogPanel({
  entries,
  onClear,
  emptyText,
  exportName
}: {
  entries: LogEntry[];
  onClear: () => void;
  emptyText: string;
  exportName: string;
}) {
  const [view, setView] = useState<LogView>('ascii');
  const box = useRef<HTMLPreElement | null>(null);

  useEffect(() => {
    const node = box.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [entries]);

  function exportLog() {
    downloadTextFile(logFileName(exportName, Date.now()), logText(entries, view));
  }

  return (
    <section className="ip-card">
      <div className={styles.cardHead}>
        <h2 className="ip-title">收发日志</h2>
        <div className={styles.segmented} role="group" aria-label="日志显示方式">
          <button
            type="button"
            className={view === 'ascii' ? 'btn btn-small is-on' : 'btn btn-small'}
            aria-pressed={view === 'ascii'}
            onClick={() => setView('ascii')}
          >
            ASCII
          </button>
          <button
            type="button"
            className={view === 'hex' ? 'btn btn-small is-on' : 'btn btn-small'}
            aria-pressed={view === 'hex'}
            onClick={() => setView('hex')}
          >
            HEX
          </button>
        </div>
      </div>
      <div className="toolbar">
        <button type="button" className="btn btn-small" onClick={onClear} disabled={entries.length === 0}>
          清空
        </button>
        <button type="button" className="btn btn-small" onClick={exportLog} disabled={entries.length === 0}>
          导出为文本
        </button>
      </div>
      {entries.length === 0 ? (
        <p className="status">{emptyText}</p>
      ) : (
        <pre className={styles.log} ref={box} aria-label="收发日志">
          {entries.map((entry) => (
            <span
              key={entry.id}
              className={`${styles.logLine} ${
                entry.kind === 'rx' ? styles.logRx : entry.kind === 'tx' ? styles.logTx : styles.logInfo
              }`}
            >
              <span className={styles.logTime}>{formatClock(entry.time)}</span>
              <span className={styles.logDir}>
                {entry.kind === 'rx' ? 'RX' : entry.kind === 'tx' ? 'TX' : '提示'}
              </span>
              {entry.bytes === null ? entry.text : `${entry.text === '' ? '' : `${entry.text} `}${payloadText(entry.bytes, view)}`}
            </span>
          ))}
        </pre>
      )}
      <p className="ip-note">
        每条记录是一次收到的数据包或一次发送的数据。ASCII 只显示可打印字符，其余字节显示为点；日志最多保留{' '}
        {MAX_LOG_ENTRIES} 条，单条最多显示前 4096 字节。
      </p>
    </section>
  );
}

/* ---------- 串口 ---------- */

function SerialPanel({ support }: { support: HardwareSupport }) {
  const [baudText, setBaudText] = useState('115200');
  const [dataBits, setDataBits] = useState<7 | 8>(8);
  const [parity, setParity] = useState<SerialParity>('none');
  const [stopBits, setStopBits] = useState<1 | 2>(1);
  const [flowControl, setFlowControl] = useState<SerialFlowControl>('none');
  const [selected, setSelected] = useState<SerialPort | null>(null);
  const [portLabel, setPortLabel] = useState('');
  const [connected, setConnected] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<Status>(EMPTY_STATUS);
  const [entries, setEntries] = useState<LogEntry[]>([]);
  const [sendText, setSendText] = useState('');
  const [sendMode, setSendMode] = useState<'text' | 'hex'>('text');
  const [newline, setNewline] = useState<NewlineMode>('none');

  const portRef = useRef<SerialPort | null>(null);
  const readerRef = useRef<ReadableStreamDefaultReader<Uint8Array> | null>(null);
  const loopRef = useRef<Promise<void> | null>(null);
  const closingRef = useRef(false);
  const nextId = useRef(1);

  const append = useCallback((kind: LogKind, bytes: Uint8Array | null, text = '') => {
    const entry: LogEntry = { id: nextId.current++, time: Date.now(), kind, bytes, text };
    setEntries((previous) => pushCapped(previous, entry, MAX_LOG_ENTRIES));
  }, []);

  // 持续读取，直到端口关闭或读取出错；出错后端口需要重新打开
  const readLoop = useCallback(
    async (target: SerialPort) => {
      let failure: unknown = null;
      let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
      try {
        const readable = target.readable;
        if (!readable) throw new Error('端口没有可读的数据流。');
        reader = readable.getReader();
        readerRef.current = reader;
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          if (value && value.length > 0) append('rx', value);
        }
      } catch (cause) {
        failure = cause;
      } finally {
        try {
          reader?.releaseLock();
        } catch {
          // 端口已关闭或读取器已释放
        }
        readerRef.current = null;
      }
      if (closingRef.current) return;
      try {
        await target.close();
      } catch {
        // 设备可能已拔出
      }
      setConnected(false);
      append('info', null, '连接已断开');
      setStatus(
        failure === null
          ? { text: '设备已断开连接。', kind: 'error' }
          : { text: `读取中断：${describeError(failure)}`, kind: 'error' }
      );
    },
    [append]
  );

  useEffect(() => {
    if (!selected) return;
    const onDisconnect = () => {
      append('info', null, '设备已拔出');
      setConnected(false);
      setStatus({ text: '设备已拔出，连接已断开。', kind: 'error' });
    };
    selected.addEventListener('disconnect', onDisconnect);
    return () => selected.removeEventListener('disconnect', onDisconnect);
  }, [selected, append]);

  // 离开页面时断开并关闭端口
  useEffect(() => {
    return () => {
      closingRef.current = true;
      void (async () => {
        try {
          await readerRef.current?.cancel();
        } catch {
          // 读取已结束
        }
        try {
          await portRef.current?.close();
        } catch {
          // 设备可能已拔出
        }
      })();
    };
  }, []);

  const ready = support.secure && support.serial;

  async function pickPort() {
    const serial = hardwareNavigator().serial;
    if (!serial) return;
    setBusy(true);
    try {
      const chosen = await serial.requestPort();
      portRef.current = chosen;
      setSelected(chosen);
      setPortLabel(describeSerialPort(chosen.getInfo?.()));
      append('info', null, '已选择端口');
      setStatus({ text: '已选择端口，核对参数后点击连接。', kind: 'ok' });
    } catch (cause) {
      setStatus({ text: `选择端口失败：${describeError(cause)}`, kind: 'error' });
    } finally {
      setBusy(false);
    }
  }

  async function connect() {
    const target = portRef.current;
    if (!target) {
      setStatus({ text: '请先请求并选择一个端口。', kind: 'error' });
      return;
    }
    const baudRate = parseBaudRate(baudText);
    if (baudRate === null) {
      setStatus({ text: `波特率请输入 1 到 ${MAX_BAUD_RATE} 之间的整数。`, kind: 'error' });
      return;
    }
    setBusy(true);
    closingRef.current = false;
    try {
      await target.open({ baudRate, dataBits, stopBits, parity, flowControl });
      setConnected(true);
      append(
        'info',
        null,
        `已连接：${baudRate} 波特，${dataBits} 数据位，${
          parity === 'none' ? '无校验' : parity === 'even' ? '偶校验' : '奇校验'
        }，${stopBits} 停止位，${flowControl === 'none' ? '无流控' : '硬件流控'}`
      );
      setStatus({ text: '已连接，正在读取数据。', kind: 'ok' });
      loopRef.current = readLoop(target).catch(() => undefined);
    } catch (cause) {
      setStatus({ text: `打开端口失败：${describeError(cause)}`, kind: 'error' });
    } finally {
      setBusy(false);
    }
  }

  async function disconnect() {
    const target = portRef.current;
    if (!target) return;
    closingRef.current = true;
    setBusy(true);
    try {
      try {
        await readerRef.current?.cancel();
      } catch {
        // 读取已结束
      }
      try {
        await loopRef.current;
      } catch {
        // 读取循环已自行结束
      }
      await target.close();
      setConnected(false);
      append('info', null, '已断开连接');
      setStatus({ text: '已断开连接。', kind: 'ok' });
    } catch (cause) {
      setConnected(false);
      setStatus({ text: `断开失败：${describeError(cause)}`, kind: 'error' });
    } finally {
      setBusy(false);
    }
  }

  async function send() {
    const target = portRef.current;
    if (!target || !connected) {
      setStatus({ text: '请先连接端口。', kind: 'error' });
      return;
    }
    let bytes: Uint8Array;
    if (sendMode === 'hex') {
      const parsed = parseHexBytes(sendText);
      if (!parsed.ok) {
        setStatus({ text: hexErrorText(parsed.reason), kind: 'error' });
        return;
      }
      bytes = parsed.bytes;
    } else {
      if (sendText === '') {
        setStatus({ text: '请输入要发送的内容。', kind: 'error' });
        return;
      }
      bytes = withNewline(encodeText(sendText), newline);
    }
    if (bytes.length === 0) {
      setStatus({ text: '没有可发送的字节。', kind: 'error' });
      return;
    }
    setBusy(true);
    try {
      const writable = target.writable;
      if (!writable) throw new Error('端口不可写。');
      const writer = writable.getWriter();
      try {
        await writer.write(bytes);
      } finally {
        writer.releaseLock();
      }
      append('tx', bytes);
      setStatus({ text: `已发送 ${bytes.length} 字节。`, kind: 'ok' });
    } catch (cause) {
      setStatus({ text: `发送失败：${describeError(cause)}`, kind: 'error' });
    } finally {
      setBusy(false);
    }
  }

  if (!ready) return <ApiNotice support={support} api="serial" />;

  return (
    <>
      <StatusLine status={status} />

      <section className="ip-card">
        <h2 className="ip-title">连接参数</h2>
        <div className={styles.fields}>
          <label className="field-block">
            波特率
            <input
              value={baudText}
              list="hardware-baud-rates"
              inputMode="numeric"
              spellCheck={false}
              disabled={connected}
              onChange={(event) => setBaudText(event.target.value)}
            />
          </label>
          <label className="field-block">
            数据位
            <select
              value={dataBits}
              disabled={connected}
              onChange={(event) => setDataBits(Number(event.target.value) === 7 ? 7 : 8)}
            >
              <option value={8}>8</option>
              <option value={7}>7</option>
            </select>
          </label>
          <label className="field-block">
            校验位
            <select
              value={parity}
              disabled={connected}
              onChange={(event) => setParity(event.target.value as SerialParity)}
            >
              <option value="none">无</option>
              <option value="even">偶校验</option>
              <option value="odd">奇校验</option>
            </select>
          </label>
          <label className="field-block">
            停止位
            <select
              value={stopBits}
              disabled={connected}
              onChange={(event) => setStopBits(Number(event.target.value) === 2 ? 2 : 1)}
            >
              <option value={1}>1</option>
              <option value={2}>2</option>
            </select>
          </label>
          <label className="field-block">
            流控
            <select
              value={flowControl}
              disabled={connected}
              onChange={(event) => setFlowControl(event.target.value as SerialFlowControl)}
            >
              <option value="none">无</option>
              <option value="hardware">硬件流控</option>
            </select>
          </label>
        </div>
        <datalist id="hardware-baud-rates">
          {BAUD_RATES.map((rate) => (
            <option key={rate} value={rate} />
          ))}
        </datalist>
        <p className="field-hint">
          常用波特率可以直接选，也可以输入 1 到 {MAX_BAUD_RATE} 之间的任意整数。连接后参数不能修改。
        </p>
        <div className="toolbar">
          <button type="button" className="btn" onClick={() => void pickPort()} disabled={connected || busy}>
            请求端口
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => void connect()}
            disabled={selected === null || connected || busy}
          >
            连接
          </button>
          <button type="button" className="btn btn-danger" onClick={() => void disconnect()} disabled={!connected || busy}>
            断开
          </button>
        </div>
        <p className="ip-note">
          {selected === null
            ? '还没有选择端口。点击“请求端口”后，浏览器会弹出设备选择窗口。'
            : `已选择：${portLabel}`}
        </p>
      </section>

      <section className="ip-card">
        <h2 className="ip-title">发送</h2>
        <div className="toolbar">
          <div className={styles.segmented} role="group" aria-label="发送方式">
            <button
              type="button"
              className={sendMode === 'text' ? 'btn btn-small is-on' : 'btn btn-small'}
              aria-pressed={sendMode === 'text'}
              onClick={() => setSendMode('text')}
            >
              文本
            </button>
            <button
              type="button"
              className={sendMode === 'hex' ? 'btn btn-small is-on' : 'btn btn-small'}
              aria-pressed={sendMode === 'hex'}
              onClick={() => setSendMode('hex')}
            >
              十六进制
            </button>
          </div>
          {sendMode === 'text' && (
            <label className="field">
              换行
              <select value={newline} onChange={(event) => setNewline(event.target.value as NewlineMode)}>
                <option value="none">不追加</option>
                <option value="lf">LF（\n）</option>
                <option value="crlf">CRLF（\r\n）</option>
              </select>
            </label>
          )}
        </div>
        <label className="field-block">
          {sendMode === 'text' ? '文本（按 UTF-8 编码发送）' : '十六进制字节'}
          <textarea
            value={sendText}
            spellCheck={false}
            placeholder={sendMode === 'text' ? '输入要发送的文本' : '例如 41 42 0A 或 0x41,0x42'}
            onChange={(event) => setSendText(event.target.value)}
          />
        </label>
        <div className="toolbar">
          <button type="button" className="btn btn-primary" onClick={() => void send()} disabled={!connected || busy}>
            发送
          </button>
        </div>
      </section>

      <LogPanel
        entries={entries}
        onClear={() => setEntries([])}
        emptyText="连接并收发数据后，日志会显示在这里。"
        exportName="serial-log"
      />
    </>
  );
}

/* ---------- USB ---------- */

function claimedOf(device: USBDevice): number | null {
  return typeof device.claimedInterface === 'number' ? device.claimedInterface : null;
}

async function closeUsbDevice(device: USBDevice): Promise<void> {
  const claimed = claimedOf(device);
  try {
    if (claimed !== null) await device.releaseInterface(claimed);
  } catch {
    // 接口可能已经释放
  }
  try {
    await device.close();
  } catch {
    // 设备可能已拔出
  }
}

function UsbPanel({ support }: { support: HardwareSupport }) {
  const [devices, setDevices] = useState<USBDevice[]>([]);
  const [current, setCurrent] = useState<USBDevice | null>(null);
  const [info, setInfo] = useState<UsbDeviceInfo | null>(null);
  const [claimed, setClaimed] = useState<number | null>(null);
  const [preset, setPreset] = useState(USB_VENDOR_PRESETS[0].id);
  const [vendorText, setVendorText] = useState('');
  const [productText, setProductText] = useState('');
  const [inEndpoint, setInEndpoint] = useState('');
  const [inLength, setInLength] = useState('64');
  const [outEndpoint, setOutEndpoint] = useState('');
  const [outText, setOutText] = useState('');
  const [entries, setEntries] = useState<LogEntry[]>([]);
  const [status, setStatus] = useState<Status>(EMPTY_STATUS);
  const [busy, setBusy] = useState(false);

  const currentRef = useRef<USBDevice | null>(null);
  const nextId = useRef(1);

  useEffect(() => {
    currentRef.current = current;
  }, [current]);

  function append(kind: LogKind, bytes: Uint8Array | null, text = '') {
    const entry: LogEntry = { id: nextId.current++, time: Date.now(), kind, bytes, text };
    setEntries((previous) => pushCapped(previous, entry, MAX_LOG_ENTRIES));
  }

  async function refresh() {
    const usb = hardwareNavigator().usb;
    if (!usb) return;
    setBusy(true);
    try {
      const list = await usb.getDevices();
      setDevices(list);
      setStatus({
        text: list.length === 0 ? '还没有授权过设备。' : `已授权 ${list.length} 个设备。`,
        kind: list.length === 0 ? '' : 'ok'
      });
    } catch (cause) {
      setStatus({ text: `读取设备列表失败：${describeError(cause)}`, kind: 'error' });
    } finally {
      setBusy(false);
    }
  }

  // 页面打开时列一次已授权的设备，并跟踪设备的接入与拔出
  useEffect(() => {
    const usb = hardwareNavigator().usb;
    if (!usb) return;
    void refresh();
    const onConnect = () => void refresh();
    const onDisconnect = (event: Event) => {
      const device = (event as USBConnectionEvent).device;
      setDevices((previous) => previous.filter((item) => item !== device));
      if (currentRef.current === device) {
        setCurrent(null);
        setInfo(null);
        setClaimed(null);
        setStatus({ text: '设备已拔出。', kind: 'error' });
      }
    };
    usb.addEventListener('connect', onConnect);
    usb.addEventListener('disconnect', onDisconnect);
    return () => {
      usb.removeEventListener('connect', onConnect);
      usb.removeEventListener('disconnect', onDisconnect);
    };
  }, []);

  // 离开页面时释放接口并关闭设备
  useEffect(() => {
    return () => {
      const device = currentRef.current;
      if (device) void closeUsbDevice(device);
    };
  }, []);

  const bulkEndpoints = useMemo(() => {
    if (!info || claimed === null) return [];
    return bulkEndpointsOf(info, claimed);
  }, [info, claimed]);

  const bulkIn = bulkEndpoints.filter((endpoint) => endpoint.direction === 'in');
  const bulkOut = bulkEndpoints.filter((endpoint) => endpoint.direction === 'out');

  const ready = support.secure && support.usb;

  async function open(device: USBDevice) {
    setBusy(true);
    try {
      if (current && current !== device) {
        await closeUsbDevice(current);
        setCurrent(null);
        setInfo(null);
        setClaimed(null);
      }
      await device.open();
      if (!device.configuration && device.configurations.length > 0) {
        await device.selectConfiguration(device.configurations[0].configurationValue);
      }
      setCurrent(device);
      setInfo(describeUsbDevice(device));
      setClaimed(claimedOf(device));
      setInEndpoint('');
      setOutEndpoint('');
      setStatus({ text: `已打开 ${usbDeviceLabel(device)}。`, kind: 'ok' });
    } catch (cause) {
      setStatus({ text: `打开设备失败：${describeError(cause)}`, kind: 'error' });
    } finally {
      setBusy(false);
    }
  }

  async function close() {
    if (!current) return;
    setBusy(true);
    try {
      await closeUsbDevice(current);
      setCurrent(null);
      setInfo(null);
      setClaimed(null);
      setStatus({ text: '已关闭设备。', kind: 'ok' });
    } finally {
      setBusy(false);
    }
  }

  async function request() {
    const usb = hardwareNavigator().usb;
    if (!usb) return;
    const built = buildUsbFilters(preset, vendorText, productText);
    if (!built.ok) {
      setStatus({ text: built.reason, kind: 'error' });
      return;
    }
    setBusy(true);
    try {
      const device = await usb.requestDevice({ filters: built.filters });
      setDevices((previous) => (previous.includes(device) ? previous : [...previous, device]));
      await open(device);
    } catch (cause) {
      setStatus({ text: `请求设备失败：${describeError(cause)}`, kind: 'error' });
    } finally {
      setBusy(false);
    }
  }

  async function claim(interfaceNumber: number) {
    if (!current) return;
    setBusy(true);
    try {
      if (claimed !== null && claimed !== interfaceNumber) {
        try {
          await current.releaseInterface(claimed);
        } catch {
          // 接口可能已经释放
        }
      }
      await current.claimInterface(interfaceNumber);
      setClaimed(interfaceNumber);
      setInEndpoint('');
      setOutEndpoint('');
      setStatus({ text: `已占用接口 ${interfaceNumber}，可以进行批量传输。`, kind: 'ok' });
    } catch (cause) {
      setStatus({ text: `占用接口失败：${describeError(cause)}`, kind: 'error' });
    } finally {
      setBusy(false);
    }
  }

  async function release() {
    if (!current || claimed === null) return;
    setBusy(true);
    try {
      await current.releaseInterface(claimed);
      setClaimed(null);
      setStatus({ text: '已释放接口。', kind: 'ok' });
    } catch (cause) {
      setStatus({ text: `释放接口失败：${describeError(cause)}`, kind: 'error' });
    } finally {
      setBusy(false);
    }
  }

  async function read() {
    if (!current || claimed === null) {
      setStatus({ text: '请先占用一个接口。', kind: 'error' });
      return;
    }
    const endpoint = parseEndpointNumber(inEndpoint);
    if (endpoint === null) {
      setStatus({ text: '请选择要读取的 IN 端点。', kind: 'error' });
      return;
    }
    const length = parseTransferLength(inLength);
    if (length === null) {
      setStatus({ text: `读取长度请输入 1 到 ${MAX_TRANSFER_BYTES} 之间的整数。`, kind: 'error' });
      return;
    }
    setBusy(true);
    try {
      const result = await current.transferIn(endpoint, length);
      if (result.status === 'ok' && result.data) {
        const bytes = viewBytes(result.data);
        append('rx', bytes, `端点 ${endpoint}`);
        setStatus({ text: `读取到 ${bytes.length} 字节。`, kind: 'ok' });
      } else {
        append('info', null, `端点 ${endpoint} 读取失败：${result.status === 'stall' ? '端点已暂停（stall）' : '数据超出缓冲区（babble）'}`);
        setStatus({ text: `读取失败：${result.status}。`, kind: 'error' });
      }
    } catch (cause) {
      setStatus({ text: `读取失败：${describeError(cause)}`, kind: 'error' });
    } finally {
      setBusy(false);
    }
  }

  async function write() {
    if (!current || claimed === null) {
      setStatus({ text: '请先占用一个接口。', kind: 'error' });
      return;
    }
    const endpoint = parseEndpointNumber(outEndpoint);
    if (endpoint === null) {
      setStatus({ text: '请选择要写入的 OUT 端点。', kind: 'error' });
      return;
    }
    const parsed = parseHexBytes(outText);
    if (!parsed.ok) {
      setStatus({ text: hexErrorText(parsed.reason), kind: 'error' });
      return;
    }
    if (parsed.bytes.length === 0) {
      setStatus({ text: '请输入要写入的十六进制数据。', kind: 'error' });
      return;
    }
    setBusy(true);
    try {
      const result = await current.transferOut(endpoint, parsed.bytes);
      if (result.status === 'ok') {
        append('tx', parsed.bytes, `端点 ${endpoint}`);
        setStatus({ text: `已写入 ${result.bytesWritten} 字节。`, kind: 'ok' });
      } else {
        append('info', null, `端点 ${endpoint} 写入失败：端点已暂停（stall）`);
        setStatus({ text: '写入失败：端点已暂停（stall）。', kind: 'error' });
      }
    } catch (cause) {
      setStatus({ text: `写入失败：${describeError(cause)}`, kind: 'error' });
    } finally {
      setBusy(false);
    }
  }

  if (!ready) return <ApiNotice support={support} api="usb" />;

  return (
    <>
      <StatusLine status={status} />

      <section className="ip-card">
        <h2 className="ip-title">已授权的设备</h2>
        <div className="toolbar">
          <button type="button" className="btn" onClick={() => void refresh()} disabled={busy}>
            刷新列表
          </button>
        </div>
        {devices.length === 0 ? (
          <p className="status">还没有授权过设备。在下面请求一个设备后，它会出现在这里。</p>
        ) : (
          <ul className="ip-list">
            {devices.map((device, index) => (
              <li className={styles.deviceRow} key={`${usbDeviceLabel(device)}-${index}`}>
                <div className={styles.deviceMain}>
                  <span className={styles.deviceName}>{device.productName || '未命名设备'}</span>
                  <span className={styles.deviceMeta}>
                    {hex4(device.vendorId)}:{hex4(device.productId)} · 厂商 {device.manufacturerName || '未知'} · 序列号{' '}
                    {device.serialNumber || '未提供'}
                  </span>
                </div>
                {current === device ? (
                  <button type="button" className="btn btn-small" onClick={() => void close()} disabled={busy}>
                    关闭设备
                  </button>
                ) : (
                  <button type="button" className="btn btn-small" onClick={() => void open(device)} disabled={busy}>
                    打开
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="ip-card">
        <h2 className="ip-title">请求新设备</h2>
        <div className={styles.fields}>
          <label className="field-block">
            厂商
            <select value={preset} onChange={(event) => setPreset(event.target.value)}>
              {USB_VENDOR_PRESETS.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}（{hex4(item.vendorId)}）
                </option>
              ))}
              <option value="custom">自定义 VID / PID</option>
              <option value="any">不限厂商（部分浏览器会拒绝）</option>
            </select>
          </label>
          {preset === 'custom' && (
            <label className="field-block">
              厂商 ID（VID）
              <input
                value={vendorText}
                placeholder="例如 0x2341"
                spellCheck={false}
                onChange={(event) => setVendorText(event.target.value)}
              />
            </label>
          )}
          {preset !== 'any' && (
            <label className="field-block">
              产品 ID（PID，可选）
              <input
                value={productText}
                placeholder="例如 0x0043"
                spellCheck={false}
                onChange={(event) => setProductText(event.target.value)}
              />
            </label>
          )}
        </div>
        <p className="field-hint">
          ID 按十六进制填写，可带 0x 前缀。浏览器只会列出符合过滤条件的设备；“不限厂商”会提交空过滤器，
          浏览器要求至少一个过滤器时会直接拒绝。
        </p>
        <div className="toolbar">
          <button type="button" className="btn btn-primary" onClick={() => void request()} disabled={busy}>
            请求设备
          </button>
        </div>
      </section>

      <section className="ip-card">
        <h2 className="ip-title">描述符</h2>
        {info === null ? (
          <p className="status">打开一个设备后，这里会显示它的设备、配置、接口和端点描述符。</p>
        ) : (
          <>
            <ul className="ip-list">
              <li className="ip-row">
                <span className="ip-host">{info.productName || '未命名设备'}</span>
                <code className="ip-value">
                  VID {hex4(info.vendorId)} · PID {hex4(info.productId)}
                </code>
                <span className="ip-detail">
                  厂商 {info.manufacturerName || '未知'} · 序列号 {info.serialNumber || '未提供'}
                </span>
                <span className="ip-detail">
                  设备类 {info.deviceClass}（{info.deviceClassName}） · 子类 {info.deviceSubclass} · 协议{' '}
                  {info.deviceProtocol}
                </span>
              </li>
            </ul>
            {info.configurations.map((configuration) => (
              <div className={styles.block} key={configuration.value}>
                <h3 className={styles.blockTitle}>
                  配置 {configuration.value}
                  {configuration.name ? ` · ${configuration.name}` : ''}
                  {configuration.active ? '（当前）' : ''}
                </h3>
                {configuration.interfaces.map((item) => (
                  <div className={styles.item} key={item.number}>
                    <div className={styles.itemHead}>
                      <span className={styles.itemTitle}>接口 {item.number}</span>
                      {current !== null &&
                        (claimed === item.number ? (
                          <button type="button" className="btn btn-small" onClick={() => void release()} disabled={busy}>
                            释放接口
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="btn btn-small"
                            onClick={() => void claim(item.number)}
                            disabled={busy}
                          >
                            占用接口
                          </button>
                        ))}
                    </div>
                    {item.alternates.map((alternate) => (
                      <div className={styles.sub} key={alternate.setting}>
                        <p className={styles.line}>
                          备用设置 {alternate.setting}
                          {alternate.active ? '（当前）' : ''}
                          {alternate.name ? ` · ${alternate.name}` : ''} · 类 {alternate.classCode}（
                          {alternate.className}） · 子类 {alternate.subclass} · 协议 {alternate.protocol}
                        </p>
                        {alternate.endpoints.length === 0 ? (
                          <p className={styles.line}>没有端点。</p>
                        ) : (
                          <ul className={styles.endpoints}>
                            {alternate.endpoints.map((endpoint) => (
                              <li key={`${endpoint.direction}${endpoint.number}`}>
                                端点 {endpoint.number} · {endpoint.direction === 'in' ? 'IN' : 'OUT'} ·{' '}
                                {usbEndpointTypeLabel(endpoint.type)} · 最大包 {endpoint.packetSize}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            ))}
          </>
        )}
      </section>

      <section className="ip-card">
        <h2 className="ip-title">批量传输</h2>
        {current === null || info === null ? (
          <p className="status">先打开一个设备。</p>
        ) : claimed === null ? (
          <p className="status">在上面的描述符里占用一个接口后，才能做批量传输。</p>
        ) : bulkEndpoints.length === 0 ? (
          <p className="status">接口 {claimed} 当前的备用设置里没有批量端点，无法做批量传输。</p>
        ) : (
          <>
            <div className={styles.fields}>
              <label className="field-block">
                读取端点（IN）
                <select value={inEndpoint} onChange={(event) => setInEndpoint(event.target.value)}>
                  <option value="">请选择</option>
                  {bulkIn.map((endpoint) => (
                    <option key={endpoint.number} value={String(endpoint.number)}>
                      端点 {endpoint.number} · 最大包 {endpoint.packetSize}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field-block">
                读取长度（字节）
                <input
                  value={inLength}
                  inputMode="numeric"
                  spellCheck={false}
                  onChange={(event) => setInLength(event.target.value)}
                />
              </label>
              <label className="field-block">
                写入端点（OUT）
                <select value={outEndpoint} onChange={(event) => setOutEndpoint(event.target.value)}>
                  <option value="">请选择</option>
                  {bulkOut.map((endpoint) => (
                    <option key={endpoint.number} value={String(endpoint.number)}>
                      端点 {endpoint.number} · 最大包 {endpoint.packetSize}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label className="field-block">
              写入数据（十六进制）
              <textarea
                value={outText}
                spellCheck={false}
                placeholder="例如 01 02 03"
                onChange={(event) => setOutText(event.target.value)}
              />
            </label>
            <div className="toolbar">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void read()}
                disabled={busy || bulkIn.length === 0}
              >
                读取
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => void write()}
                disabled={busy || bulkOut.length === 0}
              >
                写入
              </button>
              <button type="button" className="btn btn-danger" onClick={() => void release()} disabled={busy}>
                释放接口
              </button>
            </div>
            <p className="ip-note">
              读取会等待设备返回数据，没有数据时可能一直挂起。写入的数据按十六进制解析，一次最多 16 KB。
            </p>
          </>
        )}
      </section>

      <LogPanel
        entries={entries}
        onClear={() => setEntries([])}
        emptyText="读取或写入数据后，日志会显示在这里。"
        exportName="usb-log"
      />
    </>
  );
}

/* ---------- 蓝牙 ---------- */

type CharacteristicView = {
  uuid: string;
  label: string;
  properties: string[];
  characteristic: BluetoothRemoteGATTCharacteristic;
};

type ServiceView = {
  uuid: string;
  label: string;
  characteristics: CharacteristicView[];
  error: string;
};

type Pick = { service: number; characteristic: number };

async function listServices(
  gatt: BluetoothRemoteGATTServer,
  wanted: string[]
): Promise<{ services: ServiceView[]; notes: string[] }> {
  const notes: string[] = [];
  let found: BluetoothRemoteGATTService[] = [];
  try {
    found = await gatt.getPrimaryServices();
  } catch (cause) {
    notes.push(describeError(cause));
  }
  // 浏览器只给列出过的服务时，整体列举会失败或为空，这时逐个按请求的 UUID 取
  if (found.length === 0) {
    for (const uuid of wanted) {
      try {
        found.push(await gatt.getPrimaryService(uuid));
      } catch (cause) {
        notes.push(`${shortUuid(uuid)}：${describeError(cause)}`);
      }
    }
  }
  const services: ServiceView[] = [];
  for (const service of found) {
    const view: ServiceView = {
      uuid: service.uuid,
      label: uuidLabel(service.uuid),
      characteristics: [],
      error: ''
    };
    try {
      const list = await service.getCharacteristics();
      view.characteristics = list.map((characteristic) => ({
        uuid: characteristic.uuid,
        label: uuidLabel(characteristic.uuid),
        properties: describeCharacteristicProperties(characteristic.properties),
        characteristic
      }));
    } catch (cause) {
      view.error = describeError(cause);
    }
    services.push(view);
  }
  return { services, notes };
}

async function writeCharacteristic(
  target: BluetoothRemoteGATTCharacteristic,
  bytes: Uint8Array
): Promise<void> {
  if (target.properties.write && target.writeValueWithResponse) {
    await target.writeValueWithResponse(bytes);
    return;
  }
  if (target.properties.writeWithoutResponse && target.writeWithoutResponse) {
    await target.writeWithoutResponse(bytes);
    return;
  }
  await target.writeValue(bytes);
}

function BluetoothPanel({ support }: { support: HardwareSupport }) {
  const [mode, setMode] = useState<'all' | 'service'>('all');
  const [uuidText, setUuidText] = useState('180f');
  const [wanted, setWanted] = useState<string[]>([]);
  const [device, setDevice] = useState<BluetoothDevice | null>(null);
  const [connected, setConnected] = useState(false);
  const [tree, setTree] = useState<ServiceView[]>([]);
  const [picked, setPicked] = useState<Pick | null>(null);
  const [notified, setNotified] = useState<Pick | null>(null);
  const [writeText, setWriteText] = useState('');
  const [writeMode, setWriteMode] = useState<'hex' | 'text'>('hex');
  const [readValue, setReadValue] = useState<Uint8Array | null>(null);
  const [entries, setEntries] = useState<LogEntry[]>([]);
  const [status, setStatus] = useState<Status>(EMPTY_STATUS);
  const [busy, setBusy] = useState(false);

  const deviceRef = useRef<BluetoothDevice | null>(null);
  const listenerRef = useRef<{
    target: BluetoothRemoteGATTCharacteristic;
    handler: (event: Event) => void;
  } | null>(null);
  const nextId = useRef(1);

  function append(kind: LogKind, bytes: Uint8Array | null, text = '') {
    const entry: LogEntry = { id: nextId.current++, time: Date.now(), kind, bytes, text };
    setEntries((previous) => pushCapped(previous, entry, MAX_LOG_ENTRIES));
  }

  function dropListener() {
    const current = listenerRef.current;
    listenerRef.current = null;
    if (!current) return;
    current.target.removeEventListener('characteristicvaluechanged', current.handler);
    void current.target.stopNotifications().catch(() => undefined);
  }

  useEffect(() => {
    if (!device) return;
    const onDisconnected = () => {
      listenerRef.current = null;
      setConnected(false);
      setTree([]);
      setPicked(null);
      setNotified(null);
      setReadValue(null);
      setStatus({ text: '设备已断开连接。', kind: 'error' });
    };
    device.addEventListener('gattserverdisconnected', onDisconnected);
    return () => device.removeEventListener('gattserverdisconnected', onDisconnected);
  }, [device]);

  // 离开页面时取消订阅并断开连接
  useEffect(() => {
    return () => {
      dropListener();
      deviceRef.current?.gatt?.disconnect();
    };
  }, []);

  const ready = support.secure && support.bluetooth;

  const current =
    picked === null ? null : (tree[picked.service]?.characteristics[picked.characteristic] ?? null);

  async function scan() {
    const bluetooth = hardwareNavigator().bluetooth;
    if (!bluetooth) return;
    const parsed = parseUuidList(uuidText);
    if (parsed.invalid.length > 0) {
      setStatus({ text: `无法识别这些 UUID：${parsed.invalid.join('、')}。`, kind: 'error' });
      return;
    }
    if (parsed.uuids.length === 0) {
      setStatus({ text: '请至少填写一个服务 UUID，例如 180F。', kind: 'error' });
      return;
    }
    setBusy(true);
    try {
      dropListener();
      deviceRef.current?.gatt?.disconnect();
      const options: BluetoothRequestDeviceOptions =
        mode === 'all'
          ? { acceptAllDevices: true, optionalServices: parsed.uuids }
          : { filters: [{ services: parsed.uuids }] };
      const chosen = await bluetooth.requestDevice(options);
      deviceRef.current = chosen;
      setDevice(chosen);
      setWanted(parsed.uuids);
      setConnected(false);
      setTree([]);
      setPicked(null);
      setNotified(null);
      setReadValue(null);
      setStatus({ text: `已选择 ${chosen.name || '未命名设备'}，点击连接。`, kind: 'ok' });
    } catch (cause) {
      setStatus({ text: `选择设备失败：${describeError(cause)}`, kind: 'error' });
    } finally {
      setBusy(false);
    }
  }

  async function connect() {
    const gatt = device?.gatt;
    if (!gatt) {
      setStatus({ text: '请先选择设备。', kind: 'error' });
      return;
    }
    setBusy(true);
    try {
      await gatt.connect();
      setConnected(true);
      const listed = await listServices(gatt, wanted);
      setTree(listed.services);
      setPicked(null);
      const problem = listed.notes.length > 0 ? `部分服务不可访问：${listed.notes.join('；')}` : '';
      setStatus({
        text:
          listed.services.length === 0
            ? `连接成功，但没有读到任何服务。浏览器只允许访问请求时列出的服务。${problem}`
            : `连接成功，读到 ${listed.services.length} 个服务。${problem}`,
        kind: listed.services.length === 0 ? 'error' : 'ok'
      });
    } catch (cause) {
      setConnected(false);
      setStatus({ text: `连接失败：${describeError(cause)}`, kind: 'error' });
    } finally {
      setBusy(false);
    }
  }

  function disconnect() {
    dropListener();
    device?.gatt?.disconnect();
    setConnected(false);
    setTree([]);
    setPicked(null);
    setNotified(null);
    setReadValue(null);
    setStatus({ text: '已断开连接。', kind: 'ok' });
  }

  async function read() {
    if (!current) return;
    setBusy(true);
    try {
      const bytes = viewBytes(await current.characteristic.readValue());
      setReadValue(bytes);
      append('rx', bytes, `读取 ${shortUuid(current.uuid)}`);
      setStatus({ text: `读取到 ${bytes.length} 字节。`, kind: 'ok' });
    } catch (cause) {
      setStatus({ text: `读取失败：${describeError(cause)}`, kind: 'error' });
    } finally {
      setBusy(false);
    }
  }

  async function write() {
    if (!current) return;
    let bytes: Uint8Array;
    if (writeMode === 'hex') {
      const parsed = parseHexBytes(writeText);
      if (!parsed.ok) {
        setStatus({ text: hexErrorText(parsed.reason), kind: 'error' });
        return;
      }
      bytes = parsed.bytes;
    } else {
      if (writeText === '') {
        setStatus({ text: '请输入要写入的内容。', kind: 'error' });
        return;
      }
      bytes = encodeText(writeText);
    }
    if (bytes.length === 0) {
      setStatus({ text: '没有可写入的字节。', kind: 'error' });
      return;
    }
    setBusy(true);
    try {
      await writeCharacteristic(current.characteristic, bytes);
      append('tx', bytes, `写入 ${shortUuid(current.uuid)}`);
      setStatus({ text: `已写入 ${bytes.length} 字节。`, kind: 'ok' });
    } catch (cause) {
      setStatus({ text: `写入失败：${describeError(cause)}`, kind: 'error' });
    } finally {
      setBusy(false);
    }
  }

  async function startNotify() {
    if (!current || !picked) return;
    dropListener();
    const target = current.characteristic;
    const label = shortUuid(current.uuid);
    const handler = (event: Event) => {
      const value = (event.target as BluetoothRemoteGATTCharacteristic | null)?.value;
      if (!value) return;
      append('rx', viewBytes(value), `通知 ${label}`);
    };
    target.addEventListener('characteristicvaluechanged', handler);
    try {
      await target.startNotifications();
      listenerRef.current = { target, handler };
      setNotified(picked);
      setStatus({ text: `已订阅 ${label} 的通知。`, kind: 'ok' });
    } catch (cause) {
      target.removeEventListener('characteristicvaluechanged', handler);
      setStatus({ text: `订阅失败：${describeError(cause)}`, kind: 'error' });
    }
  }

  function stopNotify() {
    dropListener();
    setNotified(null);
    setStatus({ text: '已取消订阅。', kind: 'ok' });
  }

  function addPreset(uuid: string) {
    setUuidText((previous) => (previous.trim() === '' ? uuid : `${previous.trim()}, ${uuid}`));
  }

  if (!ready) return <ApiNotice support={support} api="bluetooth" />;

  const notifying = picked !== null && notified !== null && notified.service === picked.service && notified.characteristic === picked.characteristic;
  const canRead = current !== null && current.properties.includes('读');
  const canWrite = current !== null && (current.properties.includes('写') || current.properties.includes('无响应写'));
  const canNotify = current !== null && (current.properties.includes('通知') || current.properties.includes('指示'));

  return (
    <>
      <StatusLine status={status} />

      <section className="ip-card">
        <h2 className="ip-title">选择设备</h2>
        <div className="toolbar">
          <div className={styles.segmented} role="group" aria-label="匹配方式">
            <button
              type="button"
              className={mode === 'all' ? 'btn btn-small is-on' : 'btn btn-small'}
              aria-pressed={mode === 'all'}
              onClick={() => setMode('all')}
            >
              接受所有设备
            </button>
            <button
              type="button"
              className={mode === 'service' ? 'btn btn-small is-on' : 'btn btn-small'}
              aria-pressed={mode === 'service'}
              onClick={() => setMode('service')}
            >
              按服务 UUID 过滤
            </button>
          </div>
        </div>
        <label className="field-block">
          服务 UUID（多个用逗号或空格分隔）
          <input
            value={uuidText}
            placeholder="例如 180F, 180A"
            spellCheck={false}
            onChange={(event) => setUuidText(event.target.value)}
          />
        </label>
        <div className={styles.chips}>
          {BLUETOOTH_SERVICE_PRESETS.map((preset) => (
            <button key={preset.uuid} type="button" className="btn btn-small" onClick={() => addPreset(preset.uuid)}>
              {preset.label}
            </button>
          ))}
        </div>
        <p className="field-hint">
          {mode === 'all'
            ? '接受所有设备时，这些 UUID 作为可选服务：连接后只有列出过的服务才能访问。'
            : '只有广播了这些服务的设备会出现在选择窗口里。'}
          UUID 可以写 16 位（180F）、32 位或完整的 128 位形式。
        </p>
        <div className="toolbar">
          <button type="button" className="btn btn-primary" onClick={() => void scan()} disabled={busy}>
            搜索设备
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => void connect()}
            disabled={busy || device === null || connected}
          >
            连接
          </button>
          <button type="button" className="btn btn-danger" onClick={disconnect} disabled={busy || !connected}>
            断开
          </button>
        </div>
        <p className="ip-note">
          {device === null ? '还没有选择设备。' : `已选择：${device.name || '未命名设备'}`}
        </p>
      </section>

      <section className="ip-card">
        <h2 className="ip-title">服务与特征</h2>
        {!connected ? (
          <p className="status">连接设备后，这里会列出它的服务和特征。</p>
        ) : tree.length === 0 ? (
          <p className="status">没有读到任何服务。浏览器只允许访问请求时列出的服务。</p>
        ) : (
          tree.map((service, serviceIndex) => (
            <div className={styles.block} key={service.uuid}>
              <h3 className={styles.blockTitle}>
                服务 {shortUuid(service.uuid)}
                {service.label ? ` · ${service.label}` : ''}
              </h3>
              {service.error !== '' && <p className="status error">读取特征失败：{service.error}</p>}
              {service.characteristics.length === 0 && service.error === '' && (
                <p className={styles.line}>这个服务没有特征。</p>
              )}
              {service.characteristics.map((item, index) => {
                const chosen = picked !== null && picked.service === serviceIndex && picked.characteristic === index;
                return (
                  <div className={styles.charRow} key={item.uuid}>
                    <div className={styles.charMain}>
                      <span className={styles.charName}>
                        {shortUuid(item.uuid)}
                        {item.label ? ` · ${item.label}` : ''}
                      </span>
                      <span className={styles.charUuid}>{item.uuid}</span>
                      <ul className="ip-tags">
                        {item.properties.length === 0 ? (
                          <li className="ip-tag">没有读写属性</li>
                        ) : (
                          item.properties.map((label) => (
                            <li className="ip-tag" key={label}>
                              {label}
                            </li>
                          ))
                        )}
                      </ul>
                    </div>
                    <button
                      type="button"
                      className={chosen ? 'btn btn-small is-on' : 'btn btn-small'}
                      aria-pressed={chosen}
                      onClick={() => setPicked({ service: serviceIndex, characteristic: index })}
                    >
                      {chosen ? '已选择' : '选择'}
                    </button>
                  </div>
                );
              })}
            </div>
          ))
        )}
      </section>

      <section className="ip-card">
        <h2 className="ip-title">特征操作</h2>
        {current === null ? (
          <p className="status">在上面的列表里选择一个特征。</p>
        ) : (
          <>
            <p className={styles.line}>
              当前特征：{shortUuid(current.uuid)}
              {current.label ? ` · ${current.label}` : ''}
            </p>
            <div className="toolbar">
              <button type="button" className="btn" onClick={() => void read()} disabled={busy || !canRead}>
                读取
              </button>
              {notifying ? (
                <button type="button" className="btn btn-danger" onClick={stopNotify} disabled={busy}>
                  取消订阅
                </button>
              ) : (
                <button type="button" className="btn" onClick={() => void startNotify()} disabled={busy || !canNotify}>
                  订阅通知
                </button>
              )}
            </div>
            <div className="toolbar">
              <div className={styles.segmented} role="group" aria-label="写入方式">
                <button
                  type="button"
                  className={writeMode === 'hex' ? 'btn btn-small is-on' : 'btn btn-small'}
                  aria-pressed={writeMode === 'hex'}
                  onClick={() => setWriteMode('hex')}
                >
                  十六进制
                </button>
                <button
                  type="button"
                  className={writeMode === 'text' ? 'btn btn-small is-on' : 'btn btn-small'}
                  aria-pressed={writeMode === 'text'}
                  onClick={() => setWriteMode('text')}
                >
                  文本
                </button>
              </div>
            </div>
            <label className="field-block">
              {writeMode === 'hex' ? '写入数据（十六进制）' : '写入数据（按 UTF-8 编码）'}
              <textarea
                value={writeText}
                spellCheck={false}
                placeholder={writeMode === 'hex' ? '例如 01 02 03' : '输入要写入的文本'}
                onChange={(event) => setWriteText(event.target.value)}
              />
            </label>
            <div className="toolbar">
              <button type="button" className="btn btn-primary" onClick={() => void write()} disabled={busy || !canWrite}>
                写入
              </button>
            </div>
            {readValue !== null && (
              <pre className={styles.value}>
                最近一次读取（{readValue.length} 字节）{'\n'}
                HEX：{bytesToHex(readValue)}
                {'\n'}ASCII：{payloadText(readValue, 'ascii')}
              </pre>
            )}
          </>
        )}
      </section>

      <LogPanel
        entries={entries}
        onClear={() => setEntries([])}
        emptyText="读取、写入或收到通知后，日志会显示在这里。"
        exportName="bluetooth-log"
      />
    </>
  );
}

/* ---------- MIDI ---------- */

type MidiLogEntry = {
  id: number;
  time: number;
  port: string;
  bytes: Uint8Array;
  meaning: string;
};

function MidiPanel({ support }: { support: HardwareSupport }) {
  const [access, setAccess] = useState<MIDIAccess | null>(null);
  const [inputs, setInputs] = useState<MidiPortView[]>([]);
  const [outputs, setOutputs] = useState<MidiPortView[]>([]);
  const [listenId, setListenId] = useState('all');
  const [outputId, setOutputId] = useState('');
  const [sendText, setSendText] = useState('90 3C 40');
  const [entries, setEntries] = useState<MidiLogEntry[]>([]);
  const [status, setStatus] = useState<Status>(EMPTY_STATUS);
  const [busy, setBusy] = useState(false);

  const nextId = useRef(1);

  function syncPorts(granted: MIDIAccess) {
    const inputList = listMidiInputs(granted);
    const outputList = listMidiOutputs(granted);
    setInputs(inputList);
    setOutputs(outputList);
    setOutputId((previous) => (outputList.some((item) => item.id === previous) ? previous : ''));
  }

  // 设备接入或拔出时刷新列表
  useEffect(() => {
    if (!access) return;
    const onChange = () => syncPorts(access);
    access.addEventListener('statechange', onChange);
    return () => access.removeEventListener('statechange', onChange);
  }, [access]);

  // 监听选中的输入设备
  useEffect(() => {
    if (!access) return;
    const bound: Array<{ port: MIDIInput; handler: (event: MIDIMessageEvent) => void }> = [];
    access.inputs.forEach((port) => {
      if (port.state !== 'connected') return;
      if (listenId !== 'all' && port.id !== listenId) return;
      const handler = (event: MIDIMessageEvent) => {
        const data = event.data;
        if (!data || data.length === 0) return;
        const entry: MidiLogEntry = {
          id: nextId.current++,
          time: Date.now(),
          port: port.name || '未命名设备',
          bytes: data.slice(),
          meaning: describeMidiMessage(data)
        };
        setEntries((previous) => pushCapped(previous, entry, MAX_LOG_ENTRIES));
      };
      port.onmidimessage = handler;
      bound.push({ port, handler });
    });
    return () => {
      for (const item of bound) {
        if (item.port.onmidimessage === item.handler) item.port.onmidimessage = null;
      }
    };
  }, [access, listenId, inputs]);

  const ready = support.secure && support.midi;

  async function enable() {
    const request = hardwareNavigator().requestMIDIAccess;
    if (!request) return;
    setBusy(true);
    try {
      const granted = await request({ sysex: false });
      setAccess(granted);
      syncPorts(granted);
      setStatus({
        text: `已获得 MIDI 访问权限：${granted.inputs.size} 个输入，${granted.outputs.size} 个输出。`,
        kind: 'ok'
      });
    } catch (cause) {
      setStatus({ text: `获取 MIDI 访问权限失败：${describeError(cause)}`, kind: 'error' });
    } finally {
      setBusy(false);
    }
  }

  function send() {
    const output = access?.outputs.get(outputId);
    if (!output) {
      setStatus({ text: '请先选择一个输出设备。', kind: 'error' });
      return;
    }
    const parsed = parseHexBytes(sendText, 256);
    if (!parsed.ok) {
      setStatus({ text: hexErrorText(parsed.reason, 256), kind: 'error' });
      return;
    }
    const problem = checkMidiMessage(parsed.bytes);
    if (problem !== '') {
      setStatus({ text: problem, kind: 'error' });
      return;
    }
    try {
      output.send(parsed.bytes);
      setStatus({ text: `已发送 ${parsed.bytes.length} 字节：${bytesToHex(parsed.bytes)}`, kind: 'ok' });
    } catch (cause) {
      setStatus({ text: `发送失败：${describeError(cause)}`, kind: 'error' });
    }
  }

  if (!ready) return <ApiNotice support={support} api="midi" />;

  return (
    <>
      <StatusLine status={status} />

      <section className="ip-card">
        <h2 className="ip-title">MIDI 设备</h2>
        <div className="toolbar">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => void enable()}
            disabled={busy || access !== null}
          >
            {access === null ? '授权并列出设备' : '已授权'}
          </button>
        </div>
        {access === null ? (
          <p className="status">点击上面的按钮后，浏览器会请求 MIDI 访问权限。</p>
        ) : (
          <>
            <h3 className="group-title">输入设备</h3>
            {inputs.length === 0 ? (
              <p className="status">没有检测到输入设备。</p>
            ) : (
              <ul className="ip-list">
                {inputs.map((item) => (
                  <li className="ip-row" key={item.id}>
                    <span className="ip-host">{item.name}</span>
                    <code className="ip-value">{item.manufacturer || '未知厂商'}</code>
                    <span className="ip-meta">{item.state === 'connected' ? '已连接' : '已断开'}</span>
                  </li>
                ))}
              </ul>
            )}
            <h3 className="group-title">输出设备</h3>
            {outputs.length === 0 ? (
              <p className="status">没有检测到输出设备。</p>
            ) : (
              <ul className="ip-list">
                {outputs.map((item) => (
                  <li className="ip-row" key={item.id}>
                    <span className="ip-host">{item.name}</span>
                    <code className="ip-value">{item.manufacturer || '未知厂商'}</code>
                    <span className="ip-meta">{item.state === 'connected' ? '已连接' : '已断开'}</span>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </section>

      <section className="ip-card">
        <h2 className="ip-title">监听输入</h2>
        <label className="field-block">
          监听的输入设备
          <select
            value={listenId}
            disabled={access === null}
            onChange={(event) => setListenId(event.target.value)}
          >
            <option value="all">全部输入设备</option>
            {inputs.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
        <div className="toolbar">
          <button
            type="button"
            className="btn btn-small"
            onClick={() => setEntries([])}
            disabled={entries.length === 0}
          >
            清空
          </button>
        </div>
        {entries.length === 0 ? (
          <p className="status">收到 MIDI 消息后，会显示在这里。</p>
        ) : (
          <ul className={styles.midiList}>
            {entries.map((entry) => (
              <li className={styles.midiItem} key={entry.id}>
                <span className={styles.logTime}>{formatClock(entry.time)}</span>
                <span className={styles.midiPort}>{entry.port}</span>
                <code className={styles.midiHex}>{bytesToHex(entry.bytes)}</code>
                <span className={styles.midiMeaning}>{entry.meaning}</span>
              </li>
            ))}
          </ul>
        )}
        <p className="ip-note">消息列表最多保留 {MAX_LOG_ENTRIES} 条。</p>
      </section>

      <section className="ip-card">
        <h2 className="ip-title">发送消息</h2>
        <label className="field-block">
          输出设备
          <select value={outputId} disabled={access === null} onChange={(event) => setOutputId(event.target.value)}>
            <option value="">请选择</option>
            {outputs.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
        <div className={styles.chips}>
          {MIDI_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              className="btn btn-small"
              onClick={() => setSendText(bytesToHex(new Uint8Array(preset.bytes)))}
            >
              {preset.label}
            </button>
          ))}
        </div>
        <label className="field-block">
          消息（十六进制）
          <textarea
            value={sendText}
            spellCheck={false}
            placeholder="例如 90 3C 40"
            onChange={(event) => setSendText(event.target.value)}
          />
        </label>
        <div className="toolbar">
          <button type="button" className="btn btn-primary" onClick={send} disabled={access === null}>
            发送
          </button>
        </div>
        <p className="ip-note">
          第一个字节是状态字节，通道消息最多 3 个字节。本页面没有请求 SysEx 权限，不能发送以 F0
          开头的系统专用消息。
        </p>
      </section>
    </>
  );
}

/* ---------- 页面 ---------- */

export default function Hardware() {
  usePageTitle('硬件调试');

  const [panel, setPanel] = useState<PanelId>('serial');
  const support = useMemo(() => detectSupport(), []);

  return (
    <Layout wide>
      <h1 className="page-title">硬件调试</h1>
      <p className="lead">
        在浏览器里直接连接串口、USB、蓝牙和 MIDI 设备。设备数据只在本机处理，不会上传，页面也不保存任何内容。
        设备由浏览器直接访问，首次使用需要授权；这些接口只在 HTTPS 或 localhost 下可用。
      </p>

      <div className={`toolbar ${styles.tabs}`} role="group" aria-label="硬件类型">
        {PANELS.map((item) => (
          <button
            key={item.id}
            type="button"
            className={panel === item.id ? 'btn btn-small is-on' : 'btn btn-small'}
            aria-pressed={panel === item.id}
            onClick={() => setPanel(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* 四个面板都保持挂载，切换时不丢失已建立的连接和日志 */}
      <div hidden={panel !== 'serial'}>
        <SerialPanel support={support} />
      </div>
      <div hidden={panel !== 'usb'}>
        <UsbPanel support={support} />
      </div>
      <div hidden={panel !== 'bluetooth'}>
        <BluetoothPanel support={support} />
      </div>
      <div hidden={panel !== 'midi'}>
        <MidiPanel support={support} />
      </div>
    </Layout>
  );
}
