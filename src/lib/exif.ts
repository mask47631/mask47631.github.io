export type ExifRow = { label: string; value: string };

export type ExifGroup = { title: string; rows: ExifRow[] };

export type ExifStatus = 'ok' | 'not-jpeg' | 'no-exif' | 'error';

export type ExifResult = {
  status: ExifStatus;
  /** 给用户看的说明 */
  message: string;
  groups: ExifGroup[];
  /** 读到的常见字段数 */
  count: number;
};

type Entry = { tag: number; numbers: number[]; text: string };

// TIFF 字段类型占的字节数
const TYPE_SIZES: Record<number, number> = {
  1: 1, // BYTE
  2: 1, // ASCII
  3: 2, // SHORT
  4: 4, // LONG
  5: 8, // RATIONAL
  6: 1, // SBYTE
  7: 1, // UNDEFINED
  8: 2, // SSHORT
  9: 4, // SLONG
  10: 8, // SRATIONAL
  11: 4, // FLOAT
  12: 8 // DOUBLE
};

// IFD0 里的标签
const TAG_MAKE = 0x010f;
const TAG_MODEL = 0x0110;
const TAG_ORIENTATION = 0x0112;
const TAG_X_RESOLUTION = 0x011a;
const TAG_Y_RESOLUTION = 0x011b;
const TAG_RESOLUTION_UNIT = 0x0128;
const TAG_SOFTWARE = 0x0131;
const TAG_DATETIME = 0x0132;
const TAG_EXIF_IFD = 0x8769;
const TAG_GPS_IFD = 0x8825;

// Exif 子 IFD 里的标签
const TAG_EXPOSURE_TIME = 0x829a;
const TAG_FNUMBER = 0x829d;
const TAG_ISO = 0x8827;
const TAG_DATETIME_ORIGINAL = 0x9003;
const TAG_DATETIME_DIGITIZED = 0x9004;
const TAG_EXPOSURE_BIAS = 0x9204;
const TAG_METERING_MODE = 0x9207;
const TAG_FLASH = 0x9209;
const TAG_FOCAL_LENGTH = 0x920a;
const TAG_PIXEL_X = 0xa002;
const TAG_PIXEL_Y = 0xa003;
const TAG_EXPOSURE_MODE = 0xa402;
const TAG_WHITE_BALANCE = 0xa403;
const TAG_SCENE_TYPE = 0xa406;
const TAG_FOCAL_35MM = 0xa405;
const TAG_LENS_MAKE = 0xa433;
const TAG_LENS_MODEL = 0xa434;

// GPS 子 IFD 里的标签
const TAG_GPS_LAT_REF = 0x0001;
const TAG_GPS_LAT = 0x0002;
const TAG_GPS_LON_REF = 0x0003;
const TAG_GPS_LON = 0x0004;
const TAG_GPS_ALT_REF = 0x0005;
const TAG_GPS_ALT = 0x0006;

const ORIENTATIONS: Record<number, string> = {
  1: '正常',
  2: '水平翻转',
  3: '旋转 180°',
  4: '垂直翻转',
  5: '转置',
  6: '顺时针旋转 90°',
  7: '反转置',
  8: '逆时针旋转 90°'
};

const METERING_MODES: Record<number, string> = {
  0: '未知',
  1: '平均测光',
  2: '中央重点测光',
  3: '点测光',
  4: '多点测光',
  5: '评价测光',
  6: '局部测光',
  255: '其他'
};

const RESOLUTION_UNITS: Record<number, string> = {
  1: '无单位',
  2: '英寸',
  3: '厘米'
};

function fail(status: ExifStatus, message: string): ExifResult {
  return { status, message, groups: [], count: 0 };
}

function first(entry: Entry | undefined): number | null {
  if (!entry || entry.numbers.length === 0) return null;
  const value = entry.numbers[0];
  return Number.isFinite(value) ? value : null;
}

function textOf(entry: Entry | undefined): string {
  return entry ? entry.text : '';
}

function trimNumber(value: number, digits: number): string {
  if (!Number.isFinite(value)) return '';
  return String(Number(value.toFixed(digits)));
}

function formatDateTime(text: string): string {
  const match = /^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}:\d{2}:\d{2})/.exec(text);
  return match ? `${match[1]}-${match[2]}-${match[3]} ${match[4]}` : text;
}

function formatExposure(value: number | null): string {
  if (value === null || value <= 0) return '';
  if (value >= 1) return `${trimNumber(value, 2)} 秒`;
  return `1/${Math.round(1 / value)} 秒`;
}

function formatAperture(value: number | null): string {
  if (value === null || value <= 0) return '';
  return `f/${trimNumber(value, 1)}`;
}

function formatFocal(value: number | null): string {
  if (value === null || value <= 0) return '';
  return `${trimNumber(value, 1)} mm`;
}

function formatBias(value: number | null): string {
  if (value === null) return '';
  const sign = value > 0 ? '+' : value < 0 ? '-' : '';
  return `${sign}${trimNumber(Math.abs(value), 1)} EV`;
}

function lookup(map: Record<number, string>, value: number | null): string {
  if (value === null) return '';
  return map[value] ?? `未知（${value}）`;
}

/** 度分秒转十进制，ref 为 N/S/E/W */
function formatCoordinate(entry: Entry | undefined, ref: string): string {
  if (!entry || entry.numbers.length < 3) return '';
  const [degree, minute, second] = entry.numbers;
  if (!Number.isFinite(degree) || !Number.isFinite(minute) || !Number.isFinite(second)) return '';
  const upper = ref.toUpperCase();
  const negative = upper === 'S' || upper === 'W';
  const value = (degree + minute / 60 + second / 3600) * (negative ? -1 : 1);
  const direction = upper === 'N' || upper === 'S' || upper === 'E' || upper === 'W' ? upper : '';
  return `${Math.abs(value).toFixed(6)}°${direction ? ` ${direction}` : ''}`;
}

function addRow(group: ExifGroup, label: string, value: string): void {
  if (value !== '') group.rows.push({ label, value });
}

function createTiff(view: DataView, start: number, little: boolean) {
  const size = view.byteLength - start;
  const fits = (rel: number, length: number) =>
    Number.isInteger(rel) && rel >= 0 && length >= 0 && rel + length <= size;

  function u16(rel: number): number | null {
    return fits(rel, 2) ? view.getUint16(start + rel, little) : null;
  }

  function u32(rel: number): number | null {
    return fits(rel, 4) ? view.getUint32(start + rel, little) : null;
  }

  function readEntry(rel: number): Entry | null {
    if (!fits(rel, 12)) return null;
    const tag = u16(rel);
    const type = u16(rel + 2);
    const count = u32(rel + 4);
    if (tag === null || type === null || count === null) return null;
    const unit = TYPE_SIZES[type];
    // 异常数据里的巨大计数直接放弃，免得空转
    if (unit === undefined || count > 0x10000) return null;
    const total = unit * count;
    // 不超过 4 字节的值直接放在目录项里，否则后面跟的是偏移
    const dataRel = total <= 4 ? rel + 8 : u32(rel + 8);
    if (dataRel === null || !fits(dataRel, total)) return null;

    if (type === 2) {
      const bytes = new Uint8Array(view.buffer, view.byteOffset + start + dataRel, count);
      let end = bytes.length;
      for (let index = 0; index < bytes.length; index += 1) {
        if (bytes[index] === 0) {
          end = index;
          break;
        }
      }
      const text = new TextDecoder('utf-8').decode(bytes.subarray(0, end)).trim();
      return { tag, numbers: [], text };
    }

    const numbers: number[] = [];
    for (let index = 0; index < count; index += 1) {
      const at = start + dataRel + index * unit;
      switch (type) {
        case 1:
        case 7:
          numbers.push(view.getUint8(at));
          break;
        case 3:
          numbers.push(view.getUint16(at, little));
          break;
        case 4:
          numbers.push(view.getUint32(at, little));
          break;
        case 5: {
          const numerator = view.getUint32(at, little);
          const denominator = view.getUint32(at + 4, little);
          numbers.push(denominator === 0 ? 0 : numerator / denominator);
          break;
        }
        case 6:
          numbers.push(view.getInt8(at));
          break;
        case 8:
          numbers.push(view.getInt16(at, little));
          break;
        case 9:
          numbers.push(view.getInt32(at, little));
          break;
        case 10: {
          const numerator = view.getInt32(at, little);
          const denominator = view.getInt32(at + 4, little);
          numbers.push(denominator === 0 ? 0 : numerator / denominator);
          break;
        }
        case 11:
          numbers.push(view.getFloat32(at, little));
          break;
        case 12:
          numbers.push(view.getFloat64(at, little));
          break;
        default:
          break;
      }
    }
    return { tag, numbers, text: '' };
  }

  function readIfd(rel: number): Map<number, Entry> {
    const entries = new Map<number, Entry>();
    const count = u16(rel);
    if (count === null || count > 4096) return entries;
    for (let index = 0; index < count; index += 1) {
      const entry = readEntry(rel + 2 + index * 12);
      if (entry) entries.set(entry.tag, entry);
    }
    return entries;
  }

  return { u16, u32, readIfd };
}

type Scan =
  | { kind: 'ok'; start: number }
  | { kind: 'not-jpeg' }
  | { kind: 'no-exif' }
  | { kind: 'broken' };

function isExifHeader(view: DataView, at: number): boolean {
  return (
    view.getUint8(at) === 0x45 && // E
    view.getUint8(at + 1) === 0x78 && // x
    view.getUint8(at + 2) === 0x69 && // i
    view.getUint8(at + 3) === 0x66 && // f
    view.getUint8(at + 4) === 0x00 &&
    view.getUint8(at + 5) === 0x00
  );
}

/** 逐个标记扫描 JPEG，找到 APP1 里的 Exif 头，返回 TIFF 数据起点 */
function scanJpeg(view: DataView): Scan {
  const length = view.byteLength;
  if (length < 4 || view.getUint8(0) !== 0xff || view.getUint8(1) !== 0xd8) {
    return { kind: 'not-jpeg' };
  }
  let offset = 2;
  while (offset + 2 <= length) {
    if (view.getUint8(offset) !== 0xff) return { kind: 'broken' };
    // 标记前可能有好几个填充字节 0xFF
    let markerAt = offset + 1;
    while (markerAt < length && view.getUint8(markerAt) === 0xff) markerAt += 1;
    if (markerAt >= length) return { kind: 'broken' };
    const marker = view.getUint8(markerAt);
    // 这些标记后面没有长度字段
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      offset = markerAt + 1;
      continue;
    }
    // 压缩数据开始或文件结束，后面不会再有 APP 段
    if (marker === 0xda || marker === 0xd9) break;
    const header = markerAt + 1;
    if (header + 2 > length) return { kind: 'broken' };
    const size = view.getUint16(header, false);
    if (size < 2) return { kind: 'broken' };
    const payload = header + 2;
    const end = header + size;
    if (end > length) return { kind: 'broken' };
    if (marker === 0xe1 && end - payload >= 6 && isExifHeader(view, payload)) {
      return { kind: 'ok', start: payload + 6 };
    }
    offset = end;
  }
  return { kind: 'no-exif' };
}

function cameraGroup(ifd0: Map<number, Entry>, exif: Map<number, Entry>): ExifGroup {
  const group: ExifGroup = { title: '相机', rows: [] };
  addRow(group, '品牌', textOf(ifd0.get(TAG_MAKE)));
  addRow(group, '型号', textOf(ifd0.get(TAG_MODEL)));
  addRow(group, '镜头品牌', textOf(exif.get(TAG_LENS_MAKE)));
  addRow(group, '镜头型号', textOf(exif.get(TAG_LENS_MODEL)));
  addRow(group, '软件', textOf(ifd0.get(TAG_SOFTWARE)));
  return group;
}

function shotGroup(ifd0: Map<number, Entry>, exif: Map<number, Entry>): ExifGroup {
  const group: ExifGroup = { title: '拍摄参数', rows: [] };
  const original = textOf(exif.get(TAG_DATETIME_ORIGINAL));
  const digitized = textOf(exif.get(TAG_DATETIME_DIGITIZED));
  const modified = textOf(ifd0.get(TAG_DATETIME));
  addRow(group, '拍摄时间', original ? formatDateTime(original) : '');
  addRow(group, '数字化时间', digitized ? formatDateTime(digitized) : '');
  addRow(group, '文件修改时间', modified ? formatDateTime(modified) : '');
  addRow(group, '曝光时间', formatExposure(first(exif.get(TAG_EXPOSURE_TIME))));
  addRow(group, '光圈', formatAperture(first(exif.get(TAG_FNUMBER))));
  const iso = first(exif.get(TAG_ISO));
  addRow(group, 'ISO', iso === null ? '' : String(Math.round(iso)));
  const focal = formatFocal(first(exif.get(TAG_FOCAL_LENGTH)));
  const focal35 = formatFocal(first(exif.get(TAG_FOCAL_35MM)));
  addRow(group, '焦距', focal);
  addRow(group, '等效焦距（35mm）', focal35);
  addRow(group, '曝光补偿', formatBias(first(exif.get(TAG_EXPOSURE_BIAS))));
  addRow(group, '测光模式', lookup(METERING_MODES, first(exif.get(TAG_METERING_MODE))));
  const flash = first(exif.get(TAG_FLASH));
  addRow(group, '闪光灯', flash === null ? '' : (flash & 1) === 1 ? '已闪光' : '未闪光');
  const whiteBalance = first(exif.get(TAG_WHITE_BALANCE));
  addRow(group, '白平衡', whiteBalance === null ? '' : whiteBalance === 0 ? '自动' : '手动');
  const exposureMode = first(exif.get(TAG_EXPOSURE_MODE));
  addRow(
    group,
    '曝光模式',
    exposureMode === null ? '' : exposureMode === 0 ? '自动' : exposureMode === 1 ? '手动' : '自动包围曝光'
  );
  const scene = first(exif.get(TAG_SCENE_TYPE));
  addRow(
    group,
    '场景模式',
    scene === null ? '' : scene === 0 ? '标准' : scene === 1 ? '风景' : scene === 2 ? '人像' : scene === 3 ? '夜景' : `未知（${scene}）`
  );
  return group;
}

function imageGroup(ifd0: Map<number, Entry>, exif: Map<number, Entry>): ExifGroup {
  const group: ExifGroup = { title: '图像', rows: [] };
  addRow(group, '方向', lookup(ORIENTATIONS, first(ifd0.get(TAG_ORIENTATION))));
  const pixelX = first(exif.get(TAG_PIXEL_X));
  const pixelY = first(exif.get(TAG_PIXEL_Y));
  if (pixelX !== null && pixelY !== null) {
    addRow(group, 'EXIF 记录的像素尺寸', `${Math.round(pixelX)}×${Math.round(pixelY)}`);
  }
  const xResolution = first(ifd0.get(TAG_X_RESOLUTION));
  const yResolution = first(ifd0.get(TAG_Y_RESOLUTION));
  if (xResolution !== null && yResolution !== null) {
    const unit = lookup(RESOLUTION_UNITS, first(ifd0.get(TAG_RESOLUTION_UNIT)));
    addRow(
      group,
      '分辨率',
      `${trimNumber(xResolution, 0)} × ${trimNumber(yResolution, 0)}（每${unit === '无单位' ? '单位' : unit}）`
    );
  }
  return group;
}

function gpsGroup(gps: Map<number, Entry>): ExifGroup {
  const group: ExifGroup = { title: 'GPS', rows: [] };
  addRow(
    group,
    '纬度',
    formatCoordinate(gps.get(TAG_GPS_LAT), textOf(gps.get(TAG_GPS_LAT_REF)))
  );
  addRow(
    group,
    '经度',
    formatCoordinate(gps.get(TAG_GPS_LON), textOf(gps.get(TAG_GPS_LON_REF)))
  );
  const altitude = first(gps.get(TAG_GPS_ALT));
  if (altitude !== null) {
    const below = first(gps.get(TAG_GPS_ALT_REF)) === 1;
    addRow(group, '海拔', `${trimNumber(Math.abs(altitude), 1)} 米${below ? '（低于海平面）' : ''}`);
  }
  return group;
}

/**
 * 解析 JPEG 里的 EXIF（APP1 段里的 TIFF 结构）。
 * 只读取常见字段；数据残缺时给出说明而不是抛异常。
 */
export function parseExif(input: ArrayBuffer | Uint8Array): ExifResult {
  const view =
    input instanceof Uint8Array
      ? new DataView(input.buffer, input.byteOffset, input.byteLength)
      : new DataView(input);

  const scan = scanJpeg(view);
  if (scan.kind === 'not-jpeg') {
    return fail('not-jpeg', '这不是 JPEG 文件，EXIF 通常只存在于 JPEG 里。');
  }
  if (scan.kind === 'no-exif') {
    return fail('no-exif', '这张 JPEG 里没有 EXIF 信息（可能拍摄时已关闭，或已经被去除）。');
  }
  if (scan.kind === 'broken') {
    return fail('error', 'JPEG 文件不完整或结构异常，无法读取 EXIF。');
  }

  const start = scan.start;
  if (start + 8 > view.byteLength) return fail('error', 'EXIF 数据不完整，无法解析。');
  const order = view.getUint16(start, false);
  if (order !== 0x4949 && order !== 0x4d4d) {
    return fail('error', 'EXIF 数据的字节序无法识别。');
  }
  const little = order === 0x4949;
  if (view.getUint16(start + 2, little) !== 42) {
    return fail('error', 'EXIF 数据不是有效的 TIFF 结构。');
  }

  const tiff = createTiff(view, start, little);
  const ifd0Offset = tiff.u32(4);
  const ifd0 = ifd0Offset === null ? new Map<number, Entry>() : tiff.readIfd(ifd0Offset);
  const exifOffset = first(ifd0.get(TAG_EXIF_IFD));
  const exif = exifOffset === null ? new Map<number, Entry>() : tiff.readIfd(exifOffset);
  const gpsOffset = first(ifd0.get(TAG_GPS_IFD));
  const gps = gpsOffset === null ? new Map<number, Entry>() : tiff.readIfd(gpsOffset);

  const groups = [cameraGroup(ifd0, exif), shotGroup(ifd0, exif), imageGroup(ifd0, exif), gpsGroup(gps)].filter(
    (group) => group.rows.length > 0
  );
  const count = groups.reduce((sum, group) => sum + group.rows.length, 0);
  return {
    status: 'ok',
    message:
      count > 0
        ? `读取到 ${count} 个 EXIF 字段。`
        : '文件里有 EXIF 段，但没有可识别的常见字段。',
    groups,
    count
  };
}
