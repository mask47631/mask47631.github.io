/**
 * 行级文本对比：自己实现的 LCS（最长公共子序列）比较，不依赖任何库。
 */

export type DiffKind = 'same' | 'add' | 'remove';

export type DiffLine = {
  kind: DiffKind;
  text: string;
  /** 左侧行号（从 1 开始），新增行为 null */
  left: number | null;
  /** 右侧行号（从 1 开始），删除行为 null */
  right: number | null;
};

export type DiffOptions = {
  /** 比较时忽略行尾的空格与制表符 */
  ignoreTrailingWhitespace: boolean;
  /** 比较时忽略大小写 */
  ignoreCase: boolean;
};

export type DiffResult = {
  lines: DiffLine[];
  added: number;
  removed: number;
  unchanged: number;
  /** 文本过长、放弃了逐行比较时为 true */
  degraded: boolean;
  /** 结果行数超过上限、只保留前面一部分时为 true */
  truncated: boolean;
};

/** LCS 动态规划表的最大格数，超过后不再逐行比较 */
const MAX_CELLS = 4_000_000;
/** 两侧总行数超过这个值就直接放弃逐行比较 */
const MAX_LINES = 200_000;
/** 最多返回的结果行数，避免一次渲染过多节点 */
const MAX_OUTPUT = 5000;

/** 末尾的换行不额外算一行 */
function toLines(text: string): string[] {
  if (text === '') return [];
  const lines = text.split(/\r\n|\r|\n/);
  if (lines[lines.length - 1] === '') lines.pop();
  return lines;
}

function compareKey(line: string, options: DiffOptions): string {
  let key = options.ignoreCase ? line.toLowerCase() : line;
  if (options.ignoreTrailingWhitespace) key = key.replace(/[ \t]+$/, '');
  return key;
}

type Op = { kind: DiffKind; left: number; right: number };

/**
 * 用 LCS 动态规划求出编辑脚本。a、b 是比较用的键，
 * aStart、bStart 是它们在原始行数组里的偏移，用于还原行号。
 */
function lcsOps(a: string[], b: string[], aStart: number, bStart: number): Op[] {
  const n = a.length;
  const m = b.length;
  const width = m + 1;
  // table[i * width + j] 是 a[i..] 与 b[j..] 的最长公共子序列长度
  const table = new Int32Array((n + 1) * width);
  for (let i = n - 1; i >= 0; i--) {
    const row = i * width;
    const next = row + width;
    for (let j = m - 1; j >= 0; j--) {
      table[row + j] =
        a[i] === b[j] ? table[next + j + 1] + 1 : Math.max(table[next + j], table[row + j + 1]);
    }
  }

  const ops: Op[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      ops.push({ kind: 'same', left: aStart + i, right: bStart + j });
      i++;
      j++;
    } else if (table[(i + 1) * width + j] >= table[i * width + j + 1]) {
      ops.push({ kind: 'remove', left: aStart + i, right: -1 });
      i++;
    } else {
      ops.push({ kind: 'add', left: -1, right: bStart + j });
      j++;
    }
  }
  while (i < n) {
    ops.push({ kind: 'remove', left: aStart + i, right: -1 });
    i++;
  }
  while (j < m) {
    ops.push({ kind: 'add', left: -1, right: bStart + j });
    j++;
  }
  return ops;
}

/** 同一处改动里先列删除的行，再列新增的行 */
function groupOps(ops: Op[]): Op[] {
  const result: Op[] = [];
  let i = 0;
  while (i < ops.length) {
    if (ops[i].kind === 'same') {
      result.push(ops[i]);
      i++;
      continue;
    }
    const removes: Op[] = [];
    const adds: Op[] = [];
    while (i < ops.length && ops[i].kind !== 'same') {
      if (ops[i].kind === 'remove') removes.push(ops[i]);
      else adds.push(ops[i]);
      i++;
    }
    // 逐个追加，避免一次展开过多参数
    for (const op of removes) result.push(op);
    for (const op of adds) result.push(op);
  }
  return result;
}

/**
 * 逐行比较两段文本。
 * 先去掉首尾相同的行，再对中间部分做 LCS；文本过长时退化为“全部删除 + 全部新增”。
 */
export function diffLines(left: string, right: string, options: DiffOptions): DiffResult {
  const a = toLines(left);
  const b = toLines(right);
  const keysA = a.map((line) => compareKey(line, options));
  const keysB = b.map((line) => compareKey(line, options));

  let start = 0;
  while (start < a.length && start < b.length && keysA[start] === keysB[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && keysA[endA - 1] === keysB[endB - 1]) {
    endA--;
    endB--;
  }

  const middleA = keysA.slice(start, endA);
  const middleB = keysB.slice(start, endB);
  let degraded = false;
  let ops: Op[];

  if (
    middleA.length * middleB.length > MAX_CELLS ||
    middleA.length + middleB.length > MAX_LINES
  ) {
    degraded = true;
    ops = [];
    for (let i = 0; i < middleA.length; i++) ops.push({ kind: 'remove', left: start + i, right: -1 });
    for (let j = 0; j < middleB.length; j++) ops.push({ kind: 'add', left: -1, right: start + j });
  } else {
    ops = lcsOps(middleA, middleB, start, start);
  }

  const all: Op[] = [];
  for (let i = 0; i < start; i++) all.push({ kind: 'same', left: i, right: i });
  for (const op of ops) all.push(op);
  for (let k = 0; k < a.length - endA; k++) {
    all.push({ kind: 'same', left: endA + k, right: endB + k });
  }

  let added = 0;
  let removed = 0;
  let unchanged = 0;
  const lines: DiffLine[] = [];
  for (const op of groupOps(all)) {
    if (op.kind === 'add') added++;
    else if (op.kind === 'remove') removed++;
    else unchanged++;
    if (lines.length >= MAX_OUTPUT) continue;
    lines.push({
      kind: op.kind,
      text: op.kind === 'add' ? b[op.right] : a[op.left],
      left: op.left < 0 ? null : op.left + 1,
      right: op.right < 0 ? null : op.right + 1
    });
  }

  return {
    lines,
    added,
    removed,
    unchanged,
    degraded,
    truncated: lines.length < added + removed + unchanged
  };
}
