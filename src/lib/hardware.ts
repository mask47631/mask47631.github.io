/**
 * 硬件调试页面的纯逻辑：能力检测、字节与十六进制互转、描述符解读、错误提示，
 * 以及 Web Serial / WebUSB / Web Bluetooth / WebMIDI 的最小类型声明。
 * 不依赖 React，页面只负责界面和状态。
 */

/* ---------- Web Serial ---------- */

export interface SerialPortInfo {
  usbVendorId?: number;
  usbProductId?: number;
}

export type SerialParity = 'none' | 'even' | 'odd';

export type SerialFlowControl = 'none' | 'hardware';

export interface SerialOptions {
  baudRate: number;
  dataBits?: 7 | 8;
  stopBits?: 1 | 2;
  parity?: SerialParity;
  bufferSize?: number;
  flowControl?: SerialFlowControl;
}

export interface SerialPort extends EventTarget {
  readonly readable: ReadableStream<Uint8Array> | null;
  readonly writable: WritableStream<Uint8Array> | null;
  open(options: SerialOptions): Promise<void>;
  close(): Promise<void>;
  getInfo?(): SerialPortInfo;
  forget?(): Promise<void>;
}

export interface SerialPortFilter {
  usbVendorId?: number;
  usbProductId?: number;
}

export interface Serial extends EventTarget {
  getPorts(): Promise<SerialPort[]>;
  requestPort(options?: { filters?: SerialPortFilter[] }): Promise<SerialPort>;
}

/* ---------- WebUSB ---------- */

export type USBEndpointType = 'bulk' | 'interrupt' | 'isochronous' | 'control';

export interface USBEndpoint {
  readonly endpointNumber: number;
  readonly direction: 'in' | 'out';
  readonly type: USBEndpointType;
  readonly packetSize: number;
}

export interface USBAlternateInterface {
  readonly alternateSetting: number;
  readonly interfaceClass: number;
  readonly interfaceSubclass: number;
  readonly interfaceProtocol: number;
  readonly interfaceName?: string;
  readonly endpoints: USBEndpoint[];
}

export interface USBInterface {
  readonly interfaceNumber: number;
  readonly alternate: USBAlternateInterface;
  readonly alternates: USBAlternateInterface[];
}

export interface USBConfiguration {
  readonly configurationValue: number;
  readonly configurationName?: string;
  readonly interfaces: USBInterface[];
}

export interface USBDeviceFilter {
  vendorId?: number;
  productId?: number;
  classCode?: number;
}

export interface USBInTransferResult {
  data?: DataView;
  status: 'ok' | 'stall' | 'babble';
}

export interface USBOutTransferResult {
  bytesWritten: number;
  status: 'ok' | 'stall';
}

export interface USBDevice extends EventTarget {
  readonly vendorId: number;
  readonly productId: number;
  readonly deviceClass: number;
  readonly deviceSubclass: number;
  readonly deviceProtocol: number;
  readonly productName?: string;
  readonly manufacturerName?: string;
  readonly serialNumber?: string;
  readonly configuration: USBConfiguration | null;
  readonly configurations: USBConfiguration[];
  readonly opened: boolean;
  readonly claimedInterface: number | null;
  open(): Promise<void>;
  close(): Promise<void>;
  selectConfiguration(configurationValue: number): Promise<void>;
  claimInterface(interfaceNumber: number): Promise<void>;
  releaseInterface(interfaceNumber: number): Promise<void>;
  transferIn(endpointNumber: number, length: number): Promise<USBInTransferResult>;
  transferOut(endpointNumber: number, data: Uint8Array): Promise<USBOutTransferResult>;
}

export interface USB extends EventTarget {
  getDevices(): Promise<USBDevice[]>;
  requestDevice(options: { filters: USBDeviceFilter[] }): Promise<USBDevice>;
}

/** 设备接入或拔出时，usb 对象上触发的事件 */
export interface USBConnectionEvent extends Event {
  readonly device: USBDevice;
}

/* ---------- Web Bluetooth ---------- */

export interface BluetoothCharacteristicProperties {
  readonly broadcast: boolean;
  readonly read: boolean;
  readonly writeWithoutResponse: boolean;
  readonly write: boolean;
  readonly notify: boolean;
  readonly indicate: boolean;
  readonly authenticatedSignedWrites: boolean;
  readonly reliableWrite: boolean;
  readonly writableAuxiliaries: boolean;
}

export interface BluetoothRemoteGATTCharacteristic extends EventTarget {
  readonly uuid: string;
  readonly value?: DataView;
  readonly properties: BluetoothCharacteristicProperties;
  readValue(): Promise<DataView>;
  writeValue(value: Uint8Array): Promise<void>;
  writeValueWithResponse?(value: Uint8Array): Promise<void>;
  writeWithoutResponse?(value: Uint8Array): Promise<void>;
  startNotifications(): Promise<BluetoothRemoteGATTCharacteristic>;
  stopNotifications(): Promise<BluetoothRemoteGATTCharacteristic>;
}

export interface BluetoothRemoteGATTService {
  readonly uuid: string;
  readonly device: BluetoothDevice;
  getCharacteristics(): Promise<BluetoothRemoteGATTCharacteristic[]>;
}

export interface BluetoothRemoteGATTServer {
  readonly connected: boolean;
  connect(): Promise<BluetoothRemoteGATTServer>;
  disconnect(): void;
  getPrimaryServices(): Promise<BluetoothRemoteGATTService[]>;
  getPrimaryService(service: string): Promise<BluetoothRemoteGATTService>;
}

export interface BluetoothDevice extends EventTarget {
  readonly id: string;
  readonly name?: string;
  readonly gatt?: BluetoothRemoteGATTServer;
}

export interface BluetoothRequestDeviceFilter {
  services?: string[];
  name?: string;
  namePrefix?: string;
}

export interface BluetoothRequestDeviceOptions {
  filters?: BluetoothRequestDeviceFilter[];
  optionalServices?: string[];
  acceptAllDevices?: boolean;
}

export interface Bluetooth {
  requestDevice(options?: BluetoothRequestDeviceOptions): Promise<BluetoothDevice>;
}

/* ---------- WebMIDI ---------- */

export interface MIDIMessageEvent extends Event {
  readonly data: Uint8Array | null;
  readonly timeStamp: number;
}

export interface MIDIInput extends EventTarget {
  readonly id: string;
  readonly name?: string;
  readonly manufacturer?: string;
  readonly state: 'connected' | 'disconnected';
  readonly type: 'input';
  onmidimessage: ((event: MIDIMessageEvent) => void) | null;
}

export interface MIDIOutput extends EventTarget {
  readonly id: string;
  readonly name?: string;
  readonly manufacturer?: string;
  readonly state: 'connected' | 'disconnected';
  readonly type: 'output';
  send(data: number[] | Uint8Array, timestamp?: number): void;
}

export interface MIDIAccess extends EventTarget {
  readonly inputs: Map<string, MIDIInput>;
  readonly outputs: Map<string, MIDIOutput>;
  readonly sysexEnabled: boolean;
  onstatechange: ((event: Event) => void) | null;
}

/* ---------- 能力检测 ---------- */

export type HardwareApi = 'serial' | 'usb' | 'bluetooth' | 'midi';

/** navigator 上与硬件相关的接口；浏览器不支持时对应字段不存在 */
export interface HardwareNavigator {
  serial?: Serial;
  usb?: USB;
  bluetooth?: Bluetooth;
  requestMIDIAccess?: (options?: { sysex?: boolean }) => Promise<MIDIAccess>;
}

/** 浏览器对四种硬件接口的支持情况 */
export type HardwareSupport = {
  /** 页面是否处于安全上下文（HTTPS 或 localhost） */
  secure: boolean;
} & Record<HardwareApi, boolean>;

const API_NAMES: Record<HardwareApi, string> = {
  serial: 'Web Serial',
  usb: 'WebUSB',
  bluetooth: 'Web Bluetooth',
  midi: 'WebMIDI'
};

const API_NOTES: Record<HardwareApi, string> = {
  serial: 'Web Serial 只在桌面版 Chromium 内核浏览器（Chrome、Edge 等）提供，Safari 和 Firefox 不支持。',
  usb: 'WebUSB 只在桌面版 Chromium 内核浏览器（Chrome、Edge 等）提供，Safari 和 Firefox 不支持。',
  bluetooth:
    'Web Bluetooth 主要由 Chrome 和 Edge 提供（安卓也可用），Safari 不支持，Firefox 需要手动开启。',
  midi: 'WebMIDI 需要浏览器支持并授予权限，Chrome、Edge、Firefox 的桌面版可用，Safari 的支持随版本而异。'
};

/** 读取 navigator 上的硬件接口；用 unknown 中转，避免与浏览器自带的类型声明冲突 */
export function hardwareNavigator(): HardwareNavigator {
  return navigator as unknown as HardwareNavigator;
}

export function detectSupport(): HardwareSupport {
  const nav = hardwareNavigator();
  return {
    secure: window.isSecureContext,
    serial: typeof nav.serial === 'object' && nav.serial !== null,
    usb: typeof nav.usb === 'object' && nav.usb !== null,
    bluetooth: typeof nav.bluetooth === 'object' && nav.bluetooth !== null,
    midi: typeof nav.requestMIDIAccess === 'function'
  };
}

export function apiName(api: HardwareApi): string {
  return API_NAMES[api];
}

export function apiNote(api: HardwareApi): string {
  return API_NOTES[api];
}

/* ---------- 字节与文本 ---------- */

/** 一次最多解析多少字节的十六进制输入 */
export const MAX_HEX_BYTES = 16384;

/** 日志最多保留多少条 */
export const MAX_LOG_ENTRIES = 500;

/** 单条日志最多显示多少字节，超出部分只给出总长度 */
export const MAX_LOG_BYTES = 4096;

/** 字节转成大写十六进制，字节之间用空格分隔 */
export function bytesToHex(bytes: Uint8Array): string {
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i++) {
    parts.push(bytes[i].toString(16).toUpperCase().padStart(2, '0'));
  }
  return parts.join(' ');
}

/** 字节转成可打印 ASCII，其余字节显示为点 */
export function bytesToAscii(bytes: Uint8Array): string {
  let text = '';
  for (let i = 0; i < bytes.length; i++) {
    const value = bytes[i];
    text += value >= 0x20 && value <= 0x7e ? String.fromCharCode(value) : '.';
  }
  return text;
}

export type HexParse =
  | { ok: true; bytes: Uint8Array }
  | { ok: false; reason: 'empty' | 'invalid' | 'too-long' };

/**
 * 把 "41 42"、"0x41,0x42"、"4142" 这类写法解析成字节。
 * 允许用空格、逗号、分号、冒号、竖线和连字符分隔，0x 前缀可有可无。
 */
export function parseHexBytes(text: string, limit: number = MAX_HEX_BYTES): HexParse {
  const tokens = text.trim().split(/[\s,;:|-]+/).filter((token) => token !== '');
  if (tokens.length === 0) return { ok: false, reason: 'empty' };
  const values: number[] = [];
  for (const token of tokens) {
    const body = token.replace(/^0[xX]/, '');
    if (!/^[0-9a-fA-F]+$/.test(body) || body.length % 2 !== 0) {
      return { ok: false, reason: 'invalid' };
    }
    for (let i = 0; i < body.length; i += 2) {
      if (values.length >= limit) return { ok: false, reason: 'too-long' };
      values.push(Number.parseInt(body.slice(i, i + 2), 16));
    }
  }
  return { ok: true, bytes: new Uint8Array(values) };
}

export function hexErrorText(
  reason: 'empty' | 'invalid' | 'too-long',
  limit: number = MAX_HEX_BYTES
): string {
  if (reason === 'empty') return '请输入十六进制数据，例如 41 42 0A。';
  if (reason === 'too-long') return `数据过长，一次最多 ${limit} 字节。`;
  return '十六进制格式不正确：只能包含 0-9 和 A-F，每两个字符一个字节，可以用空格或逗号分隔。';
}

/** 文本按 UTF-8 编码成字节 */
export function encodeText(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

export type NewlineMode = 'none' | 'lf' | 'crlf';

/** 在字节末尾追加换行 */
export function withNewline(bytes: Uint8Array, mode: NewlineMode): Uint8Array {
  if (mode === 'none') return bytes;
  const extra = mode === 'lf' ? [0x0a] : [0x0d, 0x0a];
  const out = new Uint8Array(bytes.length + extra.length);
  out.set(bytes);
  out.set(extra, bytes.length);
  return out;
}

/** DataView 转成字节数组（共享同一段内存） */
export function viewBytes(view: DataView): Uint8Array {
  return new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
}

/** 时间戳显示成 时:分:秒.毫秒 */
export function formatClock(ms: number): string {
  const date = new Date(ms);
  const pad = (value: number, length = 2) => String(value).padStart(length, '0');
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.${pad(
    date.getMilliseconds(),
    3
  )}`;
}

/** 导出日志用的文件名，例如 serial-log-20261217-153000.txt */
export function logFileName(prefix: string, ms: number): string {
  const date = new Date(ms);
  const pad = (value: number) => String(value).padStart(2, '0');
  const stamp = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(
    date.getHours()
  )}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
  return `${prefix}-${stamp}.txt`;
}

/** 用 Blob 下载文本文件，下载触发后释放对象地址 */
export function downloadTextFile(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/* ---------- 日志 ---------- */

export type LogKind = 'rx' | 'tx' | 'info';

export type LogView = 'ascii' | 'hex';

export type LogEntry = {
  id: number;
  time: number;
  kind: LogKind;
  /** 字节内容，没有字节时为 null */
  bytes: Uint8Array | null;
  /** 说明文字：没有字节时作为整行内容，有字节时作为前缀 */
  text: string;
};

const LOG_KIND_LABELS: Record<LogKind, string> = { rx: 'RX', tx: 'TX', info: '提示' };

/** 往列表末尾加一项，超过上限时丢掉最旧的 */
export function pushCapped<T>(list: T[], item: T, limit: number): T[] {
  if (list.length >= limit) return [...list.slice(list.length - limit + 1), item];
  return [...list, item];
}

/** 一条日志里的字节内容，超长时截断并注明总长度 */
export function payloadText(bytes: Uint8Array, view: LogView): string {
  const truncated = bytes.length > MAX_LOG_BYTES;
  const shown = truncated ? bytes.subarray(0, MAX_LOG_BYTES) : bytes;
  const text = view === 'hex' ? bytesToHex(shown) : bytesToAscii(shown);
  return truncated ? `${text} …（本条共 ${bytes.length} 字节）` : text;
}

export function logLine(entry: LogEntry, view: LogView): string {
  const head = `[${formatClock(entry.time)}] ${LOG_KIND_LABELS[entry.kind]}`;
  if (entry.bytes === null) return `${head} ${entry.text}`;
  const payload = payloadText(entry.bytes, view);
  return entry.text === '' ? `${head} ${payload}` : `${head} ${entry.text} ${payload}`;
}

/** 整份日志导出成文本 */
export function logText(entries: LogEntry[], view: LogView): string {
  return entries.map((entry) => logLine(entry, view)).join('\n') + (entries.length > 0 ? '\n' : '');
}

/* ---------- 错误提示 ---------- */

const ERROR_HINTS: Record<string, string> = {
  NotFoundError: '没有找到设备，或者你在选择窗口里点了取消。',
  NotAllowedError: '浏览器拒绝了访问请求，请检查权限设置。',
  SecurityError: '页面没有访问该设备或服务的权限，可能需要把它加入允许列表。',
  NetworkError: '与设备的连接中断了。',
  InvalidStateError: '设备当前状态不允许这个操作，可能已被占用或已经断开。',
  NotSupportedError: '设备或浏览器不支持这个操作。',
  AbortError: '操作被中止。',
  TimeoutError: '设备没有在规定时间内响应。'
};

/** 把浏览器抛出的异常转成中文提示 */
export function describeError(cause: unknown): string {
  if (!(cause instanceof Error)) return '操作失败。';
  const hint = ERROR_HINTS[cause.name];
  if (hint) return cause.message ? `${hint}（${cause.message}）` : hint;
  return cause.message || '操作失败。';
}

/* ---------- 串口 ---------- */

/** 常用波特率 */
export const BAUD_RATES = [1200, 2400, 4800, 9600, 19200, 38400, 57600, 115200, 230400, 460800, 921600];

/** 浏览器接受的波特率上限（实际能否使用取决于设备） */
export const MAX_BAUD_RATE = 12000000;

export function parseBaudRate(text: string): number | null {
  const trimmed = text.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const value = Number(trimmed);
  if (!Number.isSafeInteger(value) || value <= 0 || value > MAX_BAUD_RATE) return null;
  return value;
}

/** 数值显示成 0x 加四位大写十六进制 */
export function hex4(value: number): string {
  return `0x${value.toString(16).toUpperCase().padStart(4, '0')}`;
}

export function describeSerialPort(info: SerialPortInfo | undefined): string {
  if (!info) return '已选择的端口';
  const { usbVendorId, usbProductId } = info;
  if (usbVendorId === undefined || usbProductId === undefined) {
    return '已选择的端口（浏览器没有提供 USB 信息）';
  }
  return `端口 ${hex4(usbVendorId)}:${hex4(usbProductId)}`;
}

/* ---------- USB ---------- */

export type UsbVendorPreset = { id: string; name: string; vendorId: number };

/** 常见厂商 ID，用于请求设备时的过滤器 */
export const USB_VENDOR_PRESETS: UsbVendorPreset[] = [
  { id: 'arduino', name: 'Arduino', vendorId: 0x2341 },
  { id: 'espressif', name: '乐鑫 Espressif', vendorId: 0x303a },
  { id: 'ftdi', name: 'FTDI', vendorId: 0x0403 },
  { id: 'wch', name: '沁恒 WCH（CH340 / CH343）', vendorId: 0x1a86 },
  { id: 'silabs', name: 'Silicon Labs（CP210x）', vendorId: 0x10c4 },
  { id: 'st', name: '意法半导体 ST', vendorId: 0x0483 },
  { id: 'microchip', name: 'Microchip', vendorId: 0x04d8 },
  { id: 'atmel', name: 'Atmel', vendorId: 0x03eb },
  { id: 'nordic', name: 'Nordic Semiconductor', vendorId: 0x1915 },
  { id: 'raspberry', name: 'Raspberry Pi', vendorId: 0x2e8a },
  { id: 'ti', name: '德州仪器 TI', vendorId: 0x0451 },
  { id: 'prolific', name: 'Prolific（PL2303）', vendorId: 0x067b },
  { id: 'nxp', name: 'NXP', vendorId: 0x1fc9 },
  { id: 'cypress', name: 'Cypress / Infineon', vendorId: 0x04b4 },
  { id: 'google', name: 'Google', vendorId: 0x18d1 }
];

/** 一次批量读取最多请求多少字节 */
export const MAX_TRANSFER_BYTES = 1048576;

export type UsbFilterResult =
  | { ok: true; filters: USBDeviceFilter[] }
  | { ok: false; reason: string };

/** 把 VID / PID 文本解析成 0 到 0xFFFF 的数值；按十六进制解析，0x 前缀可有可无 */
export function parseUsbId(text: string): number | null {
  const trimmed = text.trim().toLowerCase().replace(/^0x/, '');
  if (!/^[0-9a-f]{1,4}$/.test(trimmed)) return null;
  return Number.parseInt(trimmed, 16);
}

/**
 * 按所选预设和自定义输入生成请求设备用的过滤器。
 * 预设为 custom 时必须填写厂商 ID；预设为 any 时过滤器为空，部分浏览器会拒绝。
 */
export function buildUsbFilters(
  presetId: string,
  vendorText: string,
  productText: string
): UsbFilterResult {
  const product = productText.trim() === '' ? null : parseUsbId(productText);
  if (productText.trim() !== '' && product === null) {
    return { ok: false, reason: '产品 ID 请填写 1 到 4 位十六进制数，例如 0x0043。' };
  }
  if (presetId === 'any') {
    if (product !== null) {
      return { ok: false, reason: '不限厂商时不能只按产品 ID 过滤，请同时填写厂商 ID。' };
    }
    return { ok: true, filters: [] };
  }
  if (presetId === 'custom') {
    const vendor = parseUsbId(vendorText);
    if (vendor === null) {
      return { ok: false, reason: '自定义过滤需要填写厂商 ID（VID），1 到 4 位十六进制数，例如 0x2341。' };
    }
    return { ok: true, filters: [product === null ? { vendorId: vendor } : { vendorId: vendor, productId: product }] };
  }
  const preset = USB_VENDOR_PRESETS.find((item) => item.id === presetId);
  if (!preset) return { ok: false, reason: '请选择要请求的设备厂商。' };
  return {
    ok: true,
    filters: [
      product === null
        ? { vendorId: preset.vendorId }
        : { vendorId: preset.vendorId, productId: product }
    ]
  };
}

const USB_CLASS_NAMES: Record<number, string> = {
  0x00: '由接口决定',
  0x01: '音频',
  0x02: '通信',
  0x03: '人机接口',
  0x05: '物理',
  0x06: '图像',
  0x07: '打印机',
  0x08: '大容量存储',
  0x09: '集线器',
  0x0a: 'CDC 数据',
  0x0b: '智能卡',
  0x0d: '内容安全',
  0x0e: '视频',
  0xdc: '诊断',
  0xe0: '无线控制器',
  0xef: '杂项',
  0xfe: '应用专用',
  0xff: '厂商自定义'
};

export function usbClassName(code: number): string {
  return USB_CLASS_NAMES[code] ?? '未知';
}

const USB_ENDPOINT_TYPES: Record<USBEndpointType, string> = {
  bulk: '批量',
  interrupt: '中断',
  isochronous: '等时',
  control: '控制'
};

export function usbEndpointTypeLabel(type: USBEndpointType): string {
  return USB_ENDPOINT_TYPES[type];
}

export type UsbEndpointInfo = {
  number: number;
  direction: 'in' | 'out';
  type: USBEndpointType;
  packetSize: number;
};

export type UsbAlternateInfo = {
  setting: number;
  name: string;
  classCode: number;
  className: string;
  subclass: number;
  protocol: number;
  active: boolean;
  endpoints: UsbEndpointInfo[];
};

export type UsbInterfaceInfo = {
  number: number;
  alternates: UsbAlternateInfo[];
};

export type UsbConfigurationInfo = {
  value: number;
  name: string;
  active: boolean;
  interfaces: UsbInterfaceInfo[];
};

export type UsbDeviceInfo = {
  vendorId: number;
  productId: number;
  productName: string;
  manufacturerName: string;
  serialNumber: string;
  deviceClass: number;
  deviceClassName: string;
  deviceSubclass: number;
  deviceProtocol: number;
  configurations: UsbConfigurationInfo[];
};

/** 把设备对象的描述符整理成页面直接展示的结构 */
export function describeUsbDevice(device: USBDevice): UsbDeviceInfo {
  const configurations: UsbConfigurationInfo[] = device.configurations.map((configuration) => ({
    value: configuration.configurationValue,
    name: configuration.configurationName ?? '',
    active: device.configuration?.configurationValue === configuration.configurationValue,
    interfaces: configuration.interfaces.map((item) => ({
      number: item.interfaceNumber,
      alternates: item.alternates.map((alternate) => ({
        setting: alternate.alternateSetting,
        name: alternate.interfaceName ?? '',
        classCode: alternate.interfaceClass,
        className: usbClassName(alternate.interfaceClass),
        subclass: alternate.interfaceSubclass,
        protocol: alternate.interfaceProtocol,
        active: item.alternate.alternateSetting === alternate.alternateSetting,
        endpoints: alternate.endpoints.map((endpoint) => ({
          number: endpoint.endpointNumber,
          direction: endpoint.direction,
          type: endpoint.type,
          packetSize: endpoint.packetSize
        }))
      }))
    }))
  }));
  return {
    vendorId: device.vendorId,
    productId: device.productId,
    productName: device.productName ?? '',
    manufacturerName: device.manufacturerName ?? '',
    serialNumber: device.serialNumber ?? '',
    deviceClass: device.deviceClass,
    deviceClassName: usbClassName(device.deviceClass),
    deviceSubclass: device.deviceSubclass,
    deviceProtocol: device.deviceProtocol,
    configurations
  };
}

/** 已占用接口当前备用设置里的批量端点，只有这些端点能做批量传输 */
export function bulkEndpointsOf(info: UsbDeviceInfo, interfaceNumber: number): UsbEndpointInfo[] {
  const configuration = info.configurations.find((item) => item.active) ?? info.configurations[0];
  const item = configuration?.interfaces.find((entry) => entry.number === interfaceNumber);
  const alternate = item?.alternates.find((entry) => entry.active) ?? item?.alternates[0];
  if (!alternate) return [];
  return alternate.endpoints.filter((endpoint) => endpoint.type === 'bulk');
}

export function usbDeviceLabel(device: USBDevice): string {
  return `${device.productName || '未命名设备'}（${hex4(device.vendorId)}:${hex4(device.productId)}）`;
}

export function parseTransferLength(text: string): number | null {
  const trimmed = text.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const value = Number(trimmed);
  if (!Number.isSafeInteger(value) || value <= 0 || value > MAX_TRANSFER_BYTES) return null;
  return value;
}

export function parseEndpointNumber(text: string): number | null {
  const trimmed = text.trim();
  if (!/^\d{1,2}$/.test(trimmed)) return null;
  const value = Number(trimmed);
  return value >= 1 && value <= 15 ? value : null;
}

/* ---------- 蓝牙 ---------- */

const BLUETOOTH_BASE_UUID = '-0000-1000-8000-00805f9b34fb';

/** 常用服务与特征的名称 */
const BLUETOOTH_NAMES: Record<string, string> = {
  '00001800-0000-1000-8000-00805f9b34fb': '通用访问',
  '00001801-0000-1000-8000-00805f9b34fb': '通用属性',
  '0000180a-0000-1000-8000-00805f9b34fb': '设备信息',
  '0000180d-0000-1000-8000-00805f9b34fb': '心率',
  '0000180f-0000-1000-8000-00805f9b34fb': '电池',
  '00001812-0000-1000-8000-00805f9b34fb': '人机接口',
  '0000181a-0000-1000-8000-00805f9b34fb': '环境传感',
  '0000181c-0000-1000-8000-00805f9b34fb': '用户数据',
  '00002a00-0000-1000-8000-00805f9b34fb': '设备名称',
  '00002a19-0000-1000-8000-00805f9b34fb': '电池电量',
  '00002a29-0000-1000-8000-00805f9b34fb': '制造商名称',
  '00002a37-0000-1000-8000-00805f9b34fb': '心率测量',
  '00002a6d-0000-1000-8000-00805f9b34fb': '气压',
  '00002a6e-0000-1000-8000-00805f9b34fb': '温度',
  '00002a6f-0000-1000-8000-00805f9b34fb': '湿度',
  '6e400001-b5a3-f393-e0a9-e50e24dcca9e': 'Nordic UART 服务',
  '6e400002-b5a3-f393-e0a9-e50e24dcca9e': 'Nordic UART 写入',
  '6e400003-b5a3-f393-e0a9-e50e24dcca9e': 'Nordic UART 通知'
};

/** 可以一键填入的服务 UUID */
export const BLUETOOTH_SERVICE_PRESETS: Array<{ label: string; uuid: string }> = [
  { label: '电池', uuid: '180f' },
  { label: '心率', uuid: '180d' },
  { label: '设备信息', uuid: '180a' },
  { label: '通用访问', uuid: '1800' },
  { label: '环境传感', uuid: '181a' },
  { label: 'Nordic UART', uuid: '6e400001-b5a3-f393-e0a9-e50e24dcca9e' }
];

/**
 * 把 16 位（180F）、32 位、128 位 UUID 统一成小写的 128 位形式。
 * 16 位和 32 位按蓝牙基础 UUID 补全；不是合法 UUID 时返回 null。
 */
export function normalizeUuid(text: string): string | null {
  const trimmed = text.trim().toLowerCase().replace(/^0x/, '');
  if (trimmed === '') return null;
  const compact = trimmed.replace(/-/g, '');
  if (/^[0-9a-f]{4}$/.test(compact) || /^[0-9a-f]{8}$/.test(compact)) {
    return compact.padStart(8, '0') + BLUETOOTH_BASE_UUID;
  }
  if (/^[0-9a-f]{32}$/.test(compact)) {
    return [
      compact.slice(0, 8),
      compact.slice(8, 12),
      compact.slice(12, 16),
      compact.slice(16, 20),
      compact.slice(20)
    ].join('-');
  }
  if (/^[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(trimmed)) {
    return trimmed;
  }
  return null;
}

/** 解析用逗号或空白分隔的 UUID 列表，去重并分别给出无法识别的项 */
export function parseUuidList(text: string): { uuids: string[]; invalid: string[] } {
  const tokens = text.split(/[\s,;]+/).filter((token) => token.trim() !== '');
  const uuids: string[] = [];
  const invalid: string[] = [];
  for (const token of tokens) {
    const uuid = normalizeUuid(token);
    if (uuid === null) invalid.push(token);
    else if (!uuids.includes(uuid)) uuids.push(uuid);
  }
  return { uuids, invalid };
}

/** 标准 16 位 UUID 显示成 0x180F 这样的短形式，其余原样返回 */
export function shortUuid(uuid: string): string {
  const lower = uuid.toLowerCase();
  if (lower.length === 36 && lower.startsWith('0000') && lower.endsWith(BLUETOOTH_BASE_UUID)) {
    return hex4(Number.parseInt(lower.slice(4, 8), 16));
  }
  return lower;
}

export function uuidLabel(uuid: string): string {
  return BLUETOOTH_NAMES[uuid.toLowerCase()] ?? '';
}

/** 特征支持的读写方式，中文标签 */
export function describeCharacteristicProperties(
  properties: BluetoothCharacteristicProperties
): string[] {
  const labels: string[] = [];
  if (properties.read) labels.push('读');
  if (properties.write) labels.push('写');
  if (properties.writeWithoutResponse) labels.push('无响应写');
  if (properties.notify) labels.push('通知');
  if (properties.indicate) labels.push('指示');
  if (properties.broadcast) labels.push('广播');
  return labels;
}

/* ---------- MIDI ---------- */

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

const CONTROLLER_NAMES: Record<number, string> = {
  0: '音色库选择',
  1: '调制',
  7: '音量',
  10: '声像',
  11: '表情',
  64: '延音踏板',
  91: '混响',
  93: '合唱',
  120: '全部声音关闭',
  121: '重置全部控制器',
  123: '全部音符关闭'
};

/** 可以在发送框里一键填入的消息 */
export const MIDI_PRESETS: Array<{ id: string; label: string; bytes: number[] }> = [
  { id: 'note-on', label: '音符开 C4', bytes: [0x90, 0x3c, 0x40] },
  { id: 'note-off', label: '音符关 C4', bytes: [0x80, 0x3c, 0x00] },
  { id: 'volume', label: '音量 100', bytes: [0xb0, 0x07, 0x64] },
  { id: 'panic', label: '全部音符关闭', bytes: [0xb0, 0x7b, 0x00] },
  { id: 'clock', label: '时钟', bytes: [0xf8] }
];

/** 音符编号转成音名，60 是 C4 */
export function noteName(note: number): string {
  return `${NOTE_NAMES[note % 12]}${Math.floor(note / 12) - 1}`;
}

function describeSystemMessage(data: Uint8Array): string {
  switch (data[0]) {
    case 0xf0:
      return '系统专用（SysEx）开始';
    case 0xf1:
      return 'MTC 四分帧';
    case 0xf2:
      return '歌曲位置指针';
    case 0xf3:
      return '歌曲选择';
    case 0xf6:
      return '调音请求';
    case 0xf7:
      return '系统专用（SysEx）结束';
    case 0xf8:
      return '时钟';
    case 0xfa:
      return '开始播放';
    case 0xfb:
      return '继续播放';
    case 0xfc:
      return '停止播放';
    case 0xfe:
      return '活动传感';
    case 0xff:
      return '系统复位';
    default:
      return `未定义的系统消息 ${hex4(data[0])}`;
  }
}

/** 把一条 MIDI 消息翻译成中文含义 */
export function describeMidiMessage(data: Uint8Array): string {
  if (data.length === 0) return '空消息';
  const status = data[0];
  if (status < 0x80) return '数据字节（缺少状态字节）';
  if (status >= 0xf0) return describeSystemMessage(data);
  const channel = (status & 0x0f) + 1;
  const first = data.length > 1 ? data[1] : null;
  const second = data.length > 2 ? data[2] : null;
  const note = first === null ? '' : ` · ${noteName(first)}`;
  const amount = second === null ? '' : ` · ${second}`;
  switch (status & 0xf0) {
    case 0x80:
      return `音符关 · 通道 ${channel}${note} · 力度${second === null ? '（缺失）' : ` ${second}`}`;
    case 0x90:
      if (second === 0) return `音符关（力度 0） · 通道 ${channel}${note}`;
      return `音符开 · 通道 ${channel}${note} · 力度${second === null ? '（缺失）' : ` ${second}`}`;
    case 0xa0:
      return `复音触后 · 通道 ${channel}${note} · 压力${second === null ? '（缺失）' : ` ${second}`}`;
    case 0xb0: {
      if (first === null) return `控制变更 · 通道 ${channel}`;
      const name = CONTROLLER_NAMES[first];
      const label = name ? `（${name}）` : '';
      return `控制变更 · 通道 ${channel} · 控制器 ${first}${label}${amount === '' ? '' : ` · 值 ${second}`}`;
    }
    case 0xc0:
      return `音色切换 · 通道 ${channel}${first === null ? '' : ` · 音色 ${first}`}`;
    case 0xd0:
      return `通道触后 · 通道 ${channel}${first === null ? '' : ` · 压力 ${first}`}`;
    case 0xe0: {
      if (first === null || second === null) return `弯音 · 通道 ${channel}`;
      const value = first | (second << 7);
      return `弯音 · 通道 ${channel} · 值 ${value}（中点 8192）`;
    }
    default:
      return `未知消息 ${hex4(status)}`;
  }
}

/** 发送前检查 MIDI 消息；没有问题时返回空字符串 */
export function checkMidiMessage(data: Uint8Array): string {
  if (data.length === 0) return '请输入要发送的 MIDI 消息，例如 90 3C 40。';
  if (data[0] < 0x80) return '第一个字节必须是状态字节（0x80 及以上）。';
  if (data[0] === 0xf0 || data[0] === 0xf7) {
    return '系统专用（SysEx）消息需要单独授权，本页面没有请求，请改用普通通道消息。';
  }
  if (data[0] < 0xf0 && data.length > 3) return '通道消息最多 3 个字节。';
  if (data.length > 256) return '消息过长，最多 256 个字节。';
  return '';
}

export type MidiPortView = {
  id: string;
  name: string;
  manufacturer: string;
  state: 'connected' | 'disconnected';
};

export function listMidiInputs(access: MIDIAccess): MidiPortView[] {
  const list: MidiPortView[] = [];
  access.inputs.forEach((port, id) => {
    list.push({
      id,
      name: port.name || '未命名设备',
      manufacturer: port.manufacturer ?? '',
      state: port.state
    });
  });
  return list;
}

export function listMidiOutputs(access: MIDIAccess): MidiPortView[] {
  const list: MidiPortView[] = [];
  access.outputs.forEach((port, id) => {
    list.push({
      id,
      name: port.name || '未命名设备',
      manufacturer: port.manufacturer ?? '',
      state: port.state
    });
  });
  return list;
}
