/**
 * 单位换算的纯逻辑：长度、质量、面积、体积、温度、速度、时间、
 * 数据存储、压力、功率、能量、角度。所有换算在本地完成。
 */

export type Unit = {
  id: string;
  /** 中文名 */
  name: string;
  /** 符号 */
  symbol: string;
  toBase: (value: number) => number;
  fromBase: (value: number) => number;
};

export type UnitCategory = {
  id: string;
  label: string;
  /** 基准单位的说明 */
  base: string;
  units: Unit[];
};

function linear(id: string, name: string, symbol: string, factor: number): Unit {
  return {
    id,
    name,
    symbol,
    toBase: (value) => value * factor,
    fromBase: (value) => value / factor
  };
}

export const UNIT_CATEGORIES: UnitCategory[] = [
  {
    id: 'length',
    label: '长度',
    base: '米',
    units: [
      linear('nm', '纳米', 'nm', 1e-9),
      linear('um', '微米', 'µm', 1e-6),
      linear('mm', '毫米', 'mm', 0.001),
      linear('cm', '厘米', 'cm', 0.01),
      linear('m', '米', 'm', 1),
      linear('km', '千米', 'km', 1000),
      linear('in', '英寸', 'in', 0.0254),
      linear('ft', '英尺', 'ft', 0.3048),
      linear('yd', '码', 'yd', 0.9144),
      linear('mi', '英里', 'mi', 1609.344),
      linear('nmi', '海里', 'nmi', 1852),
      linear('li', '市里', '里', 500),
      linear('zhang', '市丈', '丈', 10 / 3)
    ]
  },
  {
    id: 'mass',
    label: '质量',
    base: '千克',
    units: [
      linear('mg', '毫克', 'mg', 1e-6),
      linear('g', '克', 'g', 0.001),
      linear('kg', '千克', 'kg', 1),
      linear('t', '吨', 't', 1000),
      linear('jin', '市斤', '斤', 0.5),
      linear('liang', '市两', '两', 0.05),
      linear('oz', '盎司', 'oz', 0.028349523125),
      linear('lb', '磅', 'lb', 0.45359237),
      linear('ct', '克拉', 'ct', 0.0002)
    ]
  },
  {
    id: 'area',
    label: '面积',
    base: '平方米',
    units: [
      linear('mm2', '平方毫米', 'mm²', 1e-6),
      linear('cm2', '平方厘米', 'cm²', 1e-4),
      linear('m2', '平方米', 'm²', 1),
      linear('km2', '平方千米', 'km²', 1e6),
      linear('ha', '公顷', 'ha', 10000),
      linear('mu', '亩', '亩', 2000 / 3),
      linear('in2', '平方英寸', 'in²', 0.00064516),
      linear('ft2', '平方英尺', 'ft²', 0.09290304),
      linear('acre', '英亩', 'ac', 4046.8564224)
    ]
  },
  {
    id: 'volume',
    label: '体积',
    base: '升',
    units: [
      linear('ml', '毫升', 'mL', 0.001),
      linear('l', '升', 'L', 1),
      linear('cm3', '立方厘米', 'cm³', 0.001),
      linear('m3', '立方米', 'm³', 1000),
      linear('tsp', '茶匙（美）', 'tsp', 0.00492892159375),
      linear('tbsp', '汤匙（美）', 'tbsp', 0.01478676478125),
      linear('floz', '液量盎司（美）', 'fl oz', 0.0295735295625),
      linear('cup', '杯（美）', 'cup', 0.2365882365),
      linear('gal-us', '加仑（美）', 'gal', 3.785411784),
      linear('gal-uk', '加仑（英）', 'gal', 4.54609)
    ]
  },
  {
    id: 'temperature',
    label: '温度',
    base: '摄氏度',
    units: [
      {
        id: 'c',
        name: '摄氏度',
        symbol: '°C',
        toBase: (value) => value,
        fromBase: (value) => value
      },
      {
        id: 'f',
        name: '华氏度',
        symbol: '°F',
        toBase: (value) => ((value - 32) * 5) / 9,
        fromBase: (value) => (value * 9) / 5 + 32
      },
      {
        id: 'k',
        name: '开尔文',
        symbol: 'K',
        toBase: (value) => value - 273.15,
        fromBase: (value) => value + 273.15
      },
      {
        id: 'r',
        name: '兰氏度',
        symbol: '°R',
        toBase: (value) => (value * 5) / 9 - 273.15,
        fromBase: (value) => (value + 273.15) * 9 / 5
      }
    ]
  },
  {
    id: 'speed',
    label: '速度',
    base: '米每秒',
    units: [
      linear('mps', '米每秒', 'm/s', 1),
      linear('kmh', '千米每小时', 'km/h', 1 / 3.6),
      linear('mph', '英里每小时', 'mph', 0.44704),
      linear('fps', '英尺每秒', 'ft/s', 0.3048),
      linear('knot', '节', 'kn', 1852 / 3600)
    ]
  },
  {
    id: 'time',
    label: '时间',
    base: '秒',
    units: [
      linear('ns', '纳秒', 'ns', 1e-9),
      linear('us', '微秒', 'µs', 1e-6),
      linear('ms', '毫秒', 'ms', 0.001),
      linear('s', '秒', 's', 1),
      linear('min', '分钟', 'min', 60),
      linear('h', '小时', 'h', 3600),
      linear('d', '天', 'd', 86400),
      linear('wk', '周', 'wk', 604800),
      linear('mon', '月（按 30 天）', 'mo', 2592000),
      linear('yr', '年（按 365 天）', 'yr', 31536000),
      linear('yr-trop', '回归年', 'a', 31556925.216)
    ]
  },
  {
    id: 'data',
    label: '数据存储',
    base: '比特',
    units: [
      linear('bit', '比特', 'bit', 1),
      linear('byte', '字节', 'B', 8),
      linear('kb', '千字节（1000）', 'kB', 8000),
      linear('mb', '兆字节（1000）', 'MB', 8e6),
      linear('gb', '吉字节（1000）', 'GB', 8e9),
      linear('tb', '太字节（1000）', 'TB', 8e12),
      linear('kib', '千字节（1024）', 'KiB', 8 * 1024),
      linear('mib', '兆字节（1024）', 'MiB', 8 * 1024 ** 2),
      linear('gib', '吉字节（1024）', 'GiB', 8 * 1024 ** 3),
      linear('tib', '太字节（1024）', 'TiB', 8 * 1024 ** 4)
    ]
  },
  {
    id: 'pressure',
    label: '压力',
    base: '帕斯卡',
    units: [
      linear('pa', '帕斯卡', 'Pa', 1),
      linear('kpa', '千帕', 'kPa', 1000),
      linear('mpa', '兆帕', 'MPa', 1e6),
      linear('bar', '巴', 'bar', 1e5),
      linear('atm', '标准大气压', 'atm', 101325),
      linear('mmhg', '毫米汞柱', 'mmHg', 133.322387415),
      linear('psi', '磅每平方英寸', 'psi', 6894.757293168)
    ]
  },
  {
    id: 'power',
    label: '功率',
    base: '瓦特',
    units: [
      linear('w', '瓦特', 'W', 1),
      linear('kw', '千瓦', 'kW', 1000),
      linear('mw', '兆瓦', 'MW', 1e6),
      linear('hp', '马力（米制）', 'hp', 735.49875),
      linear('ps', '马力（英制）', 'hp', 745.6998715822702),
      linear('btuh', 'BTU 每小时', 'BTU/h', 0.2930710701722222)
    ]
  },
  {
    id: 'energy',
    label: '能量',
    base: '焦耳',
    units: [
      linear('j', '焦耳', 'J', 1),
      linear('kj', '千焦', 'kJ', 1000),
      linear('cal', '卡', 'cal', 4.184),
      linear('kcal', '千卡（大卡）', 'kcal', 4184),
      linear('wh', '瓦时', 'Wh', 3600),
      linear('kwh', '千瓦时', 'kWh', 3.6e6),
      linear('ev', '电子伏', 'eV', 1.602176634e-19),
      linear('btu', 'BTU', 'BTU', 1055.05585262)
    ]
  },
  {
    id: 'angle',
    label: '角度',
    base: '度',
    units: [
      linear('deg', '度', '°', 1),
      linear('rad', '弧度', 'rad', 180 / Math.PI),
      linear('grad', '百分度', 'gon', 0.9),
      linear('arcmin', '角分', '′', 1 / 60),
      linear('arcsec', '角秒', '″', 1 / 3600),
      linear('turn', '转', 'turn', 360)
    ]
  }
];

export function findCategory(categoryId: string): UnitCategory {
  const category = UNIT_CATEGORIES.find((item) => item.id === categoryId);
  if (!category) throw new Error('未知的换算类别。');
  return category;
}

export function findUnit(category: UnitCategory, unitId: string): Unit {
  const unit = category.units.find((item) => item.id === unitId);
  if (!unit) throw new Error('未知的单位。');
  return unit;
}

/** 在同一类别内换算，出错时抛出中文提示 */
export function convertUnit(
  categoryId: string,
  fromId: string,
  toId: string,
  value: number
): number {
  if (!Number.isFinite(value)) throw new Error('请输入有效的数值。');
  const category = findCategory(categoryId);
  const from = findUnit(category, fromId);
  const to = findUnit(category, toId);
  const result = to.fromBase(from.toBase(value));
  if (!Number.isFinite(result)) throw new Error('换算结果超出可表示的范围。');
  return result;
}

/** 解析输入数值，允许千分位逗号、下划线、空格和科学计数法 */
export function parseUnitValue(text: string): number | null {
  const body = text.replace(/[\s_,]/g, '');
  if (body === '') return null;
  if (!/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(body)) return null;
  const value = Number(body);
  return Number.isFinite(value) ? value : null;
}

/** 以最多 12 位有效数字展示结果，去掉浮点误差产生的尾数 */
export function formatUnitNumber(value: number): string {
  if (!Number.isFinite(value)) return '—';
  if (value === 0) return '0';
  const abs = Math.abs(value);
  if (abs >= 1e15 || abs < 1e-9) return value.toExponential(6);
  return String(Number.parseFloat(value.toPrecision(12)));
}
