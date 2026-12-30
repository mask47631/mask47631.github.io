/**
 * 根据示例 JSON 推断类型并生成 TypeScript / Go / Rust 代码。
 * 数组会合并所有元素的字段并标出可选字段，null 会进入联合类型。
 */

export type TypeTarget = 'ts' | 'go' | 'rust';

type Primitive = 'string' | 'number' | 'boolean' | 'null';

type TypeNode =
  | { kind: 'primitive'; type: Primitive; integer?: boolean }
  | { kind: 'any' }
  | { kind: 'array'; item: TypeNode }
  | { kind: 'object'; props: TypeProp[] }
  | { kind: 'union'; types: TypeNode[] };

type TypeProp = { key: string; type: TypeNode; optional: boolean };

const MAX_DEPTH = 40;

export class JsonTypeError extends Error {}

/* ---------- 推断与合并 ---------- */

function infer(value: unknown, depth: number): TypeNode {
  if (depth > MAX_DEPTH) throw new JsonTypeError('JSON 嵌套太深，无法生成类型。');
  if (value === null) return { kind: 'primitive', type: 'null' };
  if (typeof value === 'string') return { kind: 'primitive', type: 'string' };
  if (typeof value === 'boolean') return { kind: 'primitive', type: 'boolean' };
  if (typeof value === 'number') {
    return { kind: 'primitive', type: 'number', integer: Number.isInteger(value) };
  }
  if (Array.isArray(value)) {
    if (value.length === 0) return { kind: 'array', item: { kind: 'any' } };
    let item = infer(value[0], depth + 1);
    for (let i = 1; i < value.length; i += 1) {
      item = mergeTypes(item, infer(value[i], depth + 1), depth + 1);
    }
    return { kind: 'array', item };
  }
  if (typeof value === 'object') {
    const props: TypeProp[] = Object.keys(value as Record<string, unknown>).map((key) => ({
      key,
      type: infer((value as Record<string, unknown>)[key], depth + 1),
      optional: false
    }));
    return { kind: 'object', props };
  }
  return { kind: 'any' };
}

function typesEqual(a: TypeNode, b: TypeNode): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'primitive' && b.kind === 'primitive') {
    return a.type === b.type && Boolean(a.integer) === Boolean(b.integer);
  }
  if (a.kind === 'any' && b.kind === 'any') return true;
  if (a.kind === 'array' && b.kind === 'array') return typesEqual(a.item, b.item);
  if (a.kind === 'object' && b.kind === 'object') {
    if (a.props.length !== b.props.length) return false;
    return a.props.every((prop, index) => {
      const other = b.props[index];
      return (
        prop.key === other.key &&
        prop.optional === other.optional &&
        typesEqual(prop.type, other.type)
      );
    });
  }
  if (a.kind === 'union' && b.kind === 'union') {
    return (
      a.types.length === b.types.length &&
      a.types.every((item) => b.types.some((other) => typesEqual(item, other)))
    );
  }
  return false;
}

function flattenUnion(types: TypeNode[]): TypeNode[] {
  const out: TypeNode[] = [];
  for (const type of types) {
    if (type.kind === 'union') out.push(...flattenUnion(type.types));
    else out.push(type);
  }
  return out;
}

function makeUnion(types: TypeNode[]): TypeNode {
  const flat = flattenUnion(types);
  const unique: TypeNode[] = [];
  for (const type of flat) {
    if (!unique.some((item) => typesEqual(item, type))) unique.push(type);
  }
  if (unique.length === 0) return { kind: 'any' };
  if (unique.length === 1) return unique[0];
  return { kind: 'union', types: unique };
}

function mergeObjects(a: TypeNode & { kind: 'object' }, b: TypeNode & { kind: 'object' }, depth: number): TypeNode {
  if (depth > MAX_DEPTH) throw new JsonTypeError('JSON 嵌套太深，无法生成类型。');
  const keys = new Set<string>();
  for (const prop of a.props) keys.add(prop.key);
  for (const prop of b.props) keys.add(prop.key);
  const props: TypeProp[] = [];
  for (const key of keys) {
    const left = a.props.find((prop) => prop.key === key);
    const right = b.props.find((prop) => prop.key === key);
    if (left && right) {
      props.push({
        key,
        type: mergeTypes(left.type, right.type, depth + 1),
        optional: left.optional || right.optional
      });
    } else {
      const only = left ?? right;
      if (only) props.push({ key, type: only.type, optional: true });
    }
  }
  return { kind: 'object', props };
}

function mergeTypes(a: TypeNode, b: TypeNode, depth: number): TypeNode {
  if (typesEqual(a, b)) return a;
  if (a.kind === 'any' || b.kind === 'any') return { kind: 'any' };
  if (a.kind === 'primitive' && b.kind === 'primitive') {
    if (a.type === 'number' && b.type === 'number') {
      return { kind: 'primitive', type: 'number', integer: Boolean(a.integer && b.integer) };
    }
    return makeUnion([a, b]);
  }
  if (a.kind === 'array' && b.kind === 'array') {
    return { kind: 'array', item: mergeTypes(a.item, b.item, depth + 1) };
  }
  if (a.kind === 'object' && b.kind === 'object') return mergeObjects(a, b, depth);
  return makeUnion([a, b]);
}

/* ---------- 命名工具 ---------- */

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function words(text: string): string[] {
  return text
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .split(/[^A-Za-z0-9]+/)
    .filter((word) => word !== '');
}

function pascalCase(text: string): string {
  const parts = words(text);
  if (parts.length === 0) return 'Type';
  let name = parts.map((part) => capitalize(part.toLowerCase())).join('');
  if (/^\d/.test(name)) name = `N${name}`;
  return name;
}

function singular(text: string): string {
  if (/ies$/i.test(text) && text.length > 3) return `${text.slice(0, -3)}y`;
  if (/[^s]s$/i.test(text) && text.length > 2) return text.slice(0, -1);
  return text;
}

function tsPropertyKey(key: string): string {
  return /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(key) ? key : JSON.stringify(key);
}

function snakeCase(text: string): string {
  const parts = words(text);
  if (parts.length === 0) return 'field';
  let name = parts.map((part) => part.toLowerCase()).join('_');
  if (/^\d/.test(name)) name = `_${name}`;
  return name;
}

const RUST_KEYWORDS = new Set([
  'as', 'async', 'await', 'break', 'const', 'continue', 'crate', 'dyn', 'else', 'enum', 'extern',
  'false', 'fn', 'for', 'if', 'impl', 'in', 'let', 'loop', 'match', 'mod', 'move', 'mut', 'pub',
  'ref', 'return', 'self', 'Self', 'static', 'struct', 'super', 'trait', 'true', 'type', 'unsafe',
  'use', 'where', 'while'
]);

/* ---------- TypeScript ---------- */

function generateTs(root: TypeNode): string {
  const declarations: string[] = [];
  const usedNames = new Set<string>();

  function uniqueName(base: string): string {
    let name = base;
    let counter = 2;
    while (usedNames.has(name)) {
      name = `${base}${counter}`;
      counter += 1;
    }
    usedNames.add(name);
    return name;
  }

  function typeText(node: TypeNode, hint: string): string {
    switch (node.kind) {
      case 'any':
        return 'unknown';
      case 'primitive':
        return node.type;
      case 'array': {
        const inner = typeText(node.item, singular(hint));
        return inner.includes(' | ') ? `(${inner})[]` : `${inner}[]`;
      }
      case 'object': {
        const name = uniqueName(pascalCase(hint));
        const fields = node.props.map((prop) => {
          const key = tsPropertyKey(prop.key);
          const optional = prop.optional ? '?' : '';
          const fieldHint = prop.key;
          return `  ${key}${optional}: ${typeText(prop.type, fieldHint)};`;
        });
        declarations.push(`export interface ${name} {\n${fields.join('\n')}\n}`);
        return name;
      }
      case 'union':
        return node.types.map((type) => typeText(type, hint)).join(' | ');
    }
  }

  let code: string;
  if (root.kind === 'object') {
    typeText(root, 'Root');
    code = declarations.join('\n\n');
  } else {
    const rootText = typeText(root, root.kind === 'array' ? 'Items' : 'Root');
    code = [...declarations, `export type Root = ${rootText};`].join('\n\n');
  }
  return `// 由示例 JSON 推断生成；可选字段用 ?，null 会出现在联合类型里。\n\n${code}\n`;
}

/* ---------- Go ---------- */

function generateGo(root: TypeNode): string {
  const declarations: string[] = [];
  const usedNames = new Set<string>();

  function uniqueName(base: string): string {
    let name = base;
    let counter = 2;
    while (usedNames.has(name)) {
      name = `${base}${counter}`;
      counter += 1;
    }
    usedNames.add(name);
    return name;
  }

  function fieldName(key: string, used: Set<string>, index: number): string {
    const parts = words(key);
    let name = parts.length === 0 ? `Field${index + 1}` : parts.map((part) => capitalize(part.toLowerCase())).join('');
    if (/^\d/.test(name)) name = `F${name}`;
    let unique = name;
    let counter = 2;
    while (used.has(unique)) {
      unique = `${name}${counter}`;
      counter += 1;
    }
    used.add(unique);
    return unique;
  }

  function typeText(node: TypeNode, hint: string, nullable = false): string {
    let text: string;
    switch (node.kind) {
      case 'any':
        text = 'interface{}';
        break;
      case 'primitive':
        if (node.type === 'string') text = 'string';
        else if (node.type === 'boolean') text = 'bool';
        else if (node.type === 'number') text = node.integer ? 'int64' : 'float64';
        else text = 'interface{}';
        // null 单独出现时按可空处理，不套指针
        if (node.type === 'null') return 'interface{}';
        break;
      case 'array':
        text = `[]${typeText(node.item, singular(hint))}`;
        break;
      case 'object': {
        const name = uniqueName(pascalCase(hint));
        const fieldUsed = new Set<string>();
        const fields = node.props.map((prop, index) => {
          const nameText = fieldName(prop.key, fieldUsed, index);
          const propType = typeText(prop.type, prop.key);
          const tag = `json:"${prop.key.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}${prop.optional ? ',omitempty' : ''}"`;
          return `\t${nameText} ${propType} \`${tag}\``;
        });
        declarations.push(`type ${name} struct {\n${fields.join('\n')}\n}`);
        text = name;
        break;
      }
      case 'union': {
        const nonNull = node.types.filter((type) => !(type.kind === 'primitive' && type.type === 'null'));
        const hasNull = nonNull.length !== node.types.length;
        if (nonNull.length === 1) {
          return typeText(nonNull[0], hint, hasNull);
        }
        return 'interface{}';
      }
    }
    if (nullable && text !== 'interface{}' && !text.startsWith('*') && !text.startsWith('[]')) {
      return `*${text}`;
    }
    return text;
  }

  let code: string;
  if (root.kind === 'object') {
    typeText(root, 'Root');
    code = declarations.join('\n\n');
  } else {
    const rootText = typeText(root, root.kind === 'array' ? 'Items' : 'Root');
    code = [...declarations, `type Root ${rootText}`].join('\n\n');
  }
  return `// 由示例 JSON 推断生成；整数字段用 int64，可空字段用指针或 interface{}。\n\n${code}\n`;
}

/* ---------- Rust ---------- */

function generateRust(root: TypeNode): string {
  const declarations: string[] = [];
  const usedNames = new Set<string>();
  let needsSerdeJson = false;

  function uniqueName(base: string): string {
    let name = base;
    let counter = 2;
    while (usedNames.has(name)) {
      name = `${base}${counter}`;
      counter += 1;
    }
    usedNames.add(name);
    return name;
  }

  function typeText(node: TypeNode, hint: string): string {
    switch (node.kind) {
      case 'any':
        needsSerdeJson = true;
        return 'serde_json::Value';
      case 'primitive':
        if (node.type === 'string') return 'String';
        if (node.type === 'boolean') return 'bool';
        if (node.type === 'number') return node.integer ? 'i64' : 'f64';
        needsSerdeJson = true;
        return 'serde_json::Value';
      case 'array':
        return `Vec<${typeText(node.item, singular(hint))}>`;
      case 'object': {
        const name = uniqueName(pascalCase(hint));
        const fieldUsed = new Set<string>();
        const lines: string[] = [];
        node.props.forEach((prop) => {
          let field = snakeCase(prop.key);
          if (RUST_KEYWORDS.has(field)) field = `${field}_`;
          let unique = field;
          let counter = 2;
          while (fieldUsed.has(unique)) {
            unique = `${field}_${counter}`;
            counter += 1;
          }
          fieldUsed.add(unique);
          if (unique !== prop.key) lines.push(`    #[serde(rename = ${JSON.stringify(prop.key)})]`);
          let propType = typeText(prop.type, prop.key);
          const optional = prop.optional && !propType.startsWith('Option<');
          if (optional) propType = `Option<${propType}>`;
          lines.push(`    pub ${unique}: ${propType},`);
        });
        declarations.push(
          `#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]\npub struct ${name} {\n${lines.join('\n')}\n}`
        );
        return name;
      }
      case 'union': {
        const nonNull = node.types.filter((type) => !(type.kind === 'primitive' && type.type === 'null'));
        const hasNull = nonNull.length !== node.types.length;
        if (nonNull.length === 1) {
          const inner = typeText(nonNull[0], hint);
          return hasNull && !inner.startsWith('Option<') ? `Option<${inner}>` : inner;
        }
        needsSerdeJson = true;
        return 'serde_json::Value';
      }
    }
  }

  let code: string;
  if (root.kind === 'object') {
    typeText(root, 'Root');
    code = declarations.join('\n\n');
  } else {
    const rootText = typeText(root, root.kind === 'array' ? 'Items' : 'Root');
    code = [...declarations, `pub type Root = ${rootText};`].join('\n\n');
  }
  const extra = needsSerdeJson
    ? '\n// 使用了 serde_json::Value，需要在 Cargo.toml 里加上 serde_json 依赖。'
    : '';
  return `// 由示例 JSON 推断生成；需要 serde 的 Serialize / Deserialize 派生。\n\n${code}\n${extra}\n`;
}

/** 解析示例 JSON 并生成对应语言的类型定义 */
export function generateTypes(
  jsonText: string,
  target: TypeTarget
): { ok: true; code: string } | { ok: false; error: string } {
  let value: unknown;
  try {
    value = JSON.parse(jsonText);
  } catch (cause) {
    return {
      ok: false,
      error: `JSON 解析失败：${cause instanceof Error ? cause.message : '格式不正确'}`
    };
  }
  try {
    const root = infer(value, 0);
    const code =
      target === 'ts' ? generateTs(root) : target === 'go' ? generateGo(root) : generateRust(root);
    return { ok: true, code };
  } catch (cause) {
    return { ok: false, error: cause instanceof Error ? cause.message : '生成失败。' };
  }
}
