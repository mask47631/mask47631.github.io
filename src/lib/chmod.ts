/**
 * 文件权限（chmod）：八进制、符号写法与三组权限位互转。
 */

export type Perm = {
  read: boolean;
  write: boolean;
  execute: boolean;
};

export type ChmodMode = {
  user: Perm;
  group: Perm;
  other: Perm;
  setuid: boolean;
  setgid: boolean;
  sticky: boolean;
};

export type ChmodResult = { ok: true; mode: ChmodMode } | { ok: false; error: string };

export type PermKey = 'read' | 'write' | 'execute';

export const PERM_GROUPS: Array<{ key: 'user' | 'group' | 'other'; label: string }> = [
  { key: 'user', label: '所有者' },
  { key: 'group', label: '所属组' },
  { key: 'other', label: '其他用户' }
];

export const PERM_BITS: Array<{ key: PermKey; label: string; char: string; value: number }> = [
  { key: 'read', label: '读', char: 'r', value: 4 },
  { key: 'write', label: '写', char: 'w', value: 2 },
  { key: 'execute', label: '执行', char: 'x', value: 1 }
];

export const SPECIAL_BITS: Array<{
  key: 'setuid' | 'setgid' | 'sticky';
  label: string;
  hint: string;
  value: number;
}> = [
  { key: 'setuid', label: 'setuid', hint: '以文件所有者身份执行（4）', value: 4 },
  { key: 'setgid', label: 'setgid', hint: '以文件所属组身份执行（2）', value: 2 },
  { key: 'sticky', label: 'sticky', hint: '目录里只有所有者能删自己的文件（1）', value: 1 }
];

export const CHMOD_PRESETS: Array<{ value: string; label: string }> = [
  { value: '644', label: '普通文件' },
  { value: '755', label: '可执行 / 目录' },
  { value: '600', label: '仅自己读写' },
  { value: '700', label: '仅自己读写执行' },
  { value: '664', label: '同组可写' },
  { value: '775', label: '同组可写可执行' },
  { value: '444', label: '只读' },
  { value: '777', label: '全部开放' }
];

const EMPTY_PERM: Perm = { read: false, write: false, execute: false };

export const DEFAULT_MODE: ChmodMode = {
  user: { read: true, write: true, execute: true },
  group: { read: true, write: false, execute: true },
  other: { read: true, write: false, execute: true },
  setuid: false,
  setgid: false,
  sticky: false
};

function emptyMode(): ChmodMode {
  return {
    user: { ...EMPTY_PERM },
    group: { ...EMPTY_PERM },
    other: { ...EMPTY_PERM },
    setuid: false,
    setgid: false,
    sticky: false
  };
}

function permFromDigit(digit: number): Perm {
  return {
    read: (digit & 4) !== 0,
    write: (digit & 2) !== 0,
    execute: (digit & 1) !== 0
  };
}

function digitFromPerm(perm: Perm): number {
  return (perm.read ? 4 : 0) + (perm.write ? 2 : 0) + (perm.execute ? 1 : 0);
}

/** 解析八进制写法，如 755、0755、4755 */
export function parseOctal(text: string): ChmodResult {
  const trimmed = text.trim();
  if (trimmed === '') return { ok: false, error: '请输入八进制权限，例如 755。' };
  if (!/^[0-7]{3,4}$/.test(trimmed)) {
    return { ok: false, error: '八进制权限需要 3 或 4 位数字，每位取 0–7，例如 755 或 4755。' };
  }
  const digits = trimmed.slice(-3).split('').map(Number);
  const special = trimmed.length === 4 ? Number(trimmed[0]) : 0;
  return {
    ok: true,
    mode: {
      user: permFromDigit(digits[0]),
      group: permFromDigit(digits[1]),
      other: permFromDigit(digits[2]),
      setuid: (special & 4) !== 0,
      setgid: (special & 2) !== 0,
      sticky: (special & 1) !== 0
    }
  };
}

function permText(perm: Perm): string {
  return `${perm.read ? '读' : ''}${perm.write ? '写' : ''}${perm.execute ? '执行' : ''}` || '无权限';
}

/** 解析符号写法，如 rwxr-xr-x、-rwxr-xr-x、rwsr-xr-t */
export function parseSymbolic(text: string): ChmodResult {
  const trimmed = text.trim();
  if (trimmed === '') return { ok: false, error: '请输入符号权限，例如 rwxr-xr-x。' };
  // 允许带文件类型前缀，例如 -rwxr-xr-x
  const body = trimmed.length === 10 && '-dlbcpsD'.includes(trimmed[0]) ? trimmed.slice(1) : trimmed;
  if (body.length !== 9) {
    return { ok: false, error: '符号权限需要 9 个字符，按所有者、所属组、其他用户各 3 个排列。' };
  }

  const mode = emptyMode();
  const groups: Array<{ perm: Perm; label: string }> = [
    { perm: mode.user, label: '所有者' },
    { perm: mode.group, label: '所属组' },
    { perm: mode.other, label: '其他用户' }
  ];
  const execChars = ['x', '-', 's', 'S', 't', 'T'];

  for (let i = 0; i < 9; i++) {
    const position = i % 3;
    const char = body[i];
    const { perm, label } = groups[Math.floor(i / 3)];
    if (position === 0) {
      if (char !== 'r' && char !== '-') {
        return { ok: false, error: `「${label}」的读位应为 r 或 -，实际是「${char}」。` };
      }
      perm.read = char === 'r';
    } else if (position === 1) {
      if (char !== 'w' && char !== '-') {
        return { ok: false, error: `「${label}」的写位应为 w 或 -，实际是「${char}」。` };
      }
      perm.write = char === 'w';
    } else {
      if (!execChars.includes(char)) {
        return { ok: false, error: `「${label}」的执行位应为 x、-、s、S、t 或 T，实际是「${char}」。` };
      }
      perm.execute = char === 'x' || char === 's' || char === 't';
      if (char === 's' || char === 'S') {
        if (label === '其他用户') {
          return { ok: false, error: 's / S 只能出现在所有者或所属组的执行位。' };
        }
        if (label === '所有者') mode.setuid = true;
        else mode.setgid = true;
      }
      if (char === 't' || char === 'T') {
        if (label !== '其他用户') {
          return { ok: false, error: 't / T 只能出现在其他用户的执行位。' };
        }
        mode.sticky = true;
      }
    }
  }

  return { ok: true, mode };
}

function specialDigit(mode: ChmodMode): number {
  return (mode.setuid ? 4 : 0) + (mode.setgid ? 2 : 0) + (mode.sticky ? 1 : 0);
}

/** 八进制写法，设置了特殊位时为 4 位 */
export function toOctal(mode: ChmodMode): string {
  const special = specialDigit(mode);
  const digits = `${digitFromPerm(mode.user)}${digitFromPerm(mode.group)}${digitFromPerm(mode.other)}`;
  return special === 0 ? digits : `${special}${digits}`;
}

function groupChars(perm: Perm, special: boolean, specialChar: string): string {
  const exec = special
    ? perm.execute
      ? specialChar
      : specialChar.toUpperCase()
    : perm.execute
      ? 'x'
      : '-';
  return `${perm.read ? 'r' : '-'}${perm.write ? 'w' : '-'}${exec}`;
}

/** 符号写法，设置了特殊位时用 s / S / t / T */
export function toSymbolic(mode: ChmodMode): string {
  return (
    groupChars(mode.user, mode.setuid, 's') +
    groupChars(mode.group, mode.setgid, 's') +
    groupChars(mode.other, mode.sticky, 't')
  );
}

/** 权限的中文说明 */
export function describeMode(mode: ChmodMode): string {
  const parts = [
    `所有者${permText(mode.user)}`,
    `所属组${permText(mode.group)}`,
    `其他用户${permText(mode.other)}`
  ];
  if (mode.setuid) parts.push('setuid');
  if (mode.setgid) parts.push('setgid');
  if (mode.sticky) parts.push('sticky');
  return parts.join('，');
}

/** chmod 命令写法，符号形式便于看出改了哪一位 */
export function toCommand(mode: ChmodMode): string {
  return `chmod ${toOctal(mode)} 文件名`;
}
