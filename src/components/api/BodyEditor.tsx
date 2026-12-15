import { useState } from 'react';
import { describeJsonError, formatJson, minifyJson } from '../../lib/json';
import { newRow } from '../../lib/api/kv';
import { BODY_TYPES, type BodyConfig, type BodyType, type HttpMethod, type MultipartRow } from '../../lib/api/types';
import { formatSize } from '../../lib/shell/format';
import KeyValueTable from './KeyValueTable';

const BODY_LABELS: Record<BodyType, string> = {
  none: '无',
  json: 'JSON',
  form: '表单（x-www-form-urlencoded）',
  multipart: '表单（multipart/form-data）',
  raw: '原始文本',
  binary: '二进制文件'
};

const RAW_TYPES = [
  'text/plain;charset=UTF-8',
  'application/xml',
  'text/html',
  'application/javascript',
  'text/csv',
  'application/graphql'
];

function JsonEditor({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const [problem, setProblem] = useState('');

  function run(action: 'format' | 'minify') {
    try {
      onChange(action === 'format' ? formatJson(value, '  ') : minifyJson(value));
      setProblem('');
    } catch (error) {
      setProblem(describeJsonError(value, error));
    }
  }

  return (
    <>
      <textarea
        className="api-text"
        value={value}
        onChange={(event) => {
          onChange(event.target.value);
          setProblem('');
        }}
        spellCheck={false}
        placeholder='{"name": "test"}'
      />
      <div className="api-row-actions">
        <button type="button" className="btn btn-small" onClick={() => run('format')}>
          格式化
        </button>
        <button type="button" className="btn btn-small" onClick={() => run('minify')}>
          压缩
        </button>
        {problem && <span className="field-error">{problem}</span>}
      </div>
    </>
  );
}

function fileLabel(row: MultipartRow, file: File | undefined): string {
  if (file) return `${file.name}（${formatSize(file.size)}）`;
  // 文件本身不落盘，只记得上次用的文件名
  if (row.value) return `${row.value}（文件没有保存，需要重新选择）`;
  return '还没有选择文件';
}

type Props = {
  method: HttpMethod;
  body: BodyConfig;
  onChange: (body: BodyConfig) => void;
  /** multipart 里选中的文件，按行 id */
  files: Record<string, File>;
  onFile: (rowId: string, file: File | null) => void;
  binaryFile: File | null;
  onBinaryFile: (file: File | null) => void;
};

export default function BodyEditor({ method, body, onChange, files, onFile, binaryFile, onBinaryFile }: Props) {
  const update = (patch: Partial<BodyConfig>) => onChange({ ...body, ...patch });

  function updateRow(id: string, patch: Partial<MultipartRow>) {
    update({ multipart: body.multipart.map((row) => (row.id === id ? { ...row, ...patch } : row)) });
  }

  function changeRowType(id: string, type: 'text' | 'file') {
    // 文本和文件名不能混用，换类型时清掉原来的值
    onFile(id, null);
    updateRow(id, { type, value: '' });
  }

  function removeRow(id: string) {
    onFile(id, null);
    update({ multipart: body.multipart.filter((row) => row.id !== id) });
  }

  return (
    <div className="api-body-editor">
      <label className="field">
        类型
        <select value={body.type} onChange={(event) => update({ type: event.target.value as BodyType })}>
          {BODY_TYPES.map((type) => (
            <option key={type} value={type}>
              {BODY_LABELS[type]}
            </option>
          ))}
        </select>
      </label>

      {(method === 'GET' || method === 'HEAD') && body.type !== 'none' && (
        <p className="api-hint is-error">{method} 请求不能带请求体，浏览器会拒绝发送。</p>
      )}

      {body.type === 'none' && <p className="api-hint">这个请求不带请求体。</p>}

      {body.type === 'json' && <JsonEditor value={body.json} onChange={(json) => update({ json })} />}

      {body.type === 'form' && (
        <KeyValueTable
          name="form"
          rows={body.form}
          onChange={(form) => update({ form })}
          keyPlaceholder="字段名"
          valuePlaceholder="值"
        />
      )}

      {body.type === 'raw' && (
        <>
          <label className="field">
            Content-Type
            <select value={body.rawType} onChange={(event) => update({ rawType: event.target.value })}>
              {RAW_TYPES.map((type) => (
                <option key={type} value={type}>
                  {type}
                </option>
              ))}
              {!RAW_TYPES.includes(body.rawType) && <option value={body.rawType}>{body.rawType}</option>}
            </select>
          </label>
          <textarea
            className="api-text"
            value={body.raw}
            onChange={(event) => update({ raw: event.target.value })}
            spellCheck={false}
            placeholder="任意文本"
          />
        </>
      )}

      {body.type === 'multipart' && (
        <div className="api-kv">
          {body.multipart.map((row) => (
            <div className="api-mp-row" key={row.id}>
              <input
                className="api-mp-check"
                type="checkbox"
                checked={row.enabled}
                onChange={(event) => updateRow(row.id, { enabled: event.target.checked })}
                aria-label="启用这一行"
              />
              <input
                className="api-input api-mp-key"
                value={row.key}
                onChange={(event) => updateRow(row.id, { key: event.target.value })}
                placeholder="字段名"
                spellCheck={false}
                autoComplete="off"
              />
              <select
                className="api-mp-type"
                value={row.type}
                onChange={(event) => changeRowType(row.id, event.target.value as 'text' | 'file')}
                aria-label="字段类型"
              >
                <option value="text">文本</option>
                <option value="file">文件</option>
              </select>
              <div className="api-mp-value">
                {row.type === 'text' ? (
                  <input
                    className="api-input"
                    value={row.value}
                    onChange={(event) => updateRow(row.id, { value: event.target.value })}
                    placeholder="值"
                    spellCheck={false}
                    autoComplete="off"
                  />
                ) : (
                  <>
                    <label className="btn btn-small api-file">
                      选择文件
                      <input type="file" onChange={(event) => onFile(row.id, event.target.files?.[0] ?? null)} />
                    </label>
                    <span className="api-file-name">{fileLabel(row, files[row.id])}</span>
                    {files[row.id] && (
                      <button type="button" className="btn btn-small" onClick={() => onFile(row.id, null)}>
                        清除
                      </button>
                    )}
                  </>
                )}
              </div>
              <button type="button" className="api-icon-btn api-mp-del" onClick={() => removeRow(row.id)} aria-label="删除这一行">
                ×
              </button>
            </div>
          ))}
          <div className="api-row-actions">
            <button
              type="button"
              className="btn btn-small"
              onClick={() => update({ multipart: [...body.multipart, { ...newRow(), type: 'text' }] })}
            >
              添加一行
            </button>
          </div>
          <p className="api-hint">文件不会保存到浏览器里，重新打开页面后要再选一次。</p>
        </div>
      )}

      {body.type === 'binary' && (
        <div className="api-binary">
          <label className="btn api-file">
            选择文件
            <input type="file" onChange={(event) => onBinaryFile(event.target.files?.[0] ?? null)} />
          </label>
          <span className="api-file-name">
            {binaryFile
              ? `${binaryFile.name}（${formatSize(binaryFile.size)}）`
              : '还没有选择文件；文件不会保存，刷新后要重新选择'}
          </span>
          {binaryFile && (
            <button type="button" className="btn btn-small" onClick={() => onBinaryFile(null)}>
              清除
            </button>
          )}
        </div>
      )}
    </div>
  );
}
