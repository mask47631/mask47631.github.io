/**
 * JSON Schema 校验：ajv（draft-07 与 2020-12）+ ajv-formats + 中文错误信息。
 * 全部在浏览器本地执行。
 */

import Ajv from 'ajv';
import Ajv2019 from 'ajv/dist/2019';
import Ajv2020 from 'ajv/dist/2020';
import addFormats from 'ajv-formats';
import localizeZh from 'ajv-i18n/localize/zh';

export type SchemaIssue = {
  /** 出错的数据路径，例如 /items/0/name */
  path: string;
  message: string;
  keyword: string;
};

export type SchemaValidation =
  | { ok: true; issues: [] }
  | { ok: false; setupError?: string; issues: SchemaIssue[] };

function parseJson(text: string, what: string): { ok: true; value: unknown } | { ok: false; error: string } {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch (cause) {
    const detail = cause instanceof Error ? cause.message : '格式不正确';
    return { ok: false, error: `${what}不是合法的 JSON：${detail}` };
  }
}

/** 校验数据是否符合 schema；schema 编译失败时 setupError 给出原因 */
export function validateJsonSchema(schemaText: string, dataText: string): SchemaValidation {
  const schemaParsed = parseJson(schemaText, 'Schema ');
  if (!schemaParsed.ok) return { ok: false, setupError: schemaParsed.error, issues: [] };
  const dataParsed = parseJson(dataText, '数据');
  if (!dataParsed.ok) return { ok: false, setupError: dataParsed.error, issues: [] };

  const schema = schemaParsed.value;
  if (typeof schema !== 'object' || schema === null || Array.isArray(schema)) {
    return { ok: false, setupError: 'Schema 顶层应为一个 JSON 对象（或布尔值 true / false）。', issues: [] };
  }

  const draftText =
    typeof (schema as Record<string, unknown>).$schema === 'string'
      ? String((schema as Record<string, unknown>).$schema)
      : '';
  const use2020 = draftText.includes('2020-12');
  const use2019 = draftText.includes('2019-09');

  try {
    const options = { allErrors: true, strict: false } as const;
    const ajv = use2020
      ? (new Ajv2020(options) as unknown as Ajv)
      : use2019
        ? (new Ajv2019(options) as unknown as Ajv)
        : new Ajv(options);
    addFormats(ajv);
    const validate = ajv.compile(schema as object);
    if (validate(dataParsed.value)) return { ok: true, issues: [] };
    const errors = validate.errors ?? [];
    localizeZh(errors as never);
    const issues: SchemaIssue[] = errors.map((error) => ({
      path: error.instancePath === '' ? '/' : error.instancePath,
      message: error.message ?? '不符合 Schema',
      keyword: error.keyword
    }));
    return { ok: false, issues };
  } catch (cause) {
    return {
      ok: false,
      setupError: `Schema 有误：${cause instanceof Error ? cause.message : '无法编译'}`,
      issues: []
    };
  }
}
