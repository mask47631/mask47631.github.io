import { useEffect, useMemo, useState } from 'react';
import { copyText } from '../../lib/clipboard';
import { prettyBody, suggestFileName } from '../../lib/api/request';
import type { PreparedRequest, ResponseData } from '../../lib/api/types';
import { downloadBlob, formatSize } from '../../lib/shell/format';

type Tab = 'body' | 'headers' | 'request';

type Props = {
  response: ResponseData | null;
  /** 最近一次发送的请求 */
  request: PreparedRequest | null;
  sending: boolean;
};

function HeaderTable({ rows }: { rows: Array<[string, string]> }) {
  if (rows.length === 0) return <p className="api-hint">没有请求头。</p>;
  return (
    <table className="api-table">
      <tbody>
        {rows.map(([name, value]) => (
          <tr key={name}>
            <th scope="row">{name}</th>
            <td>{value}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function RequestInfo({ request }: { request: PreparedRequest }) {
  let body = request.bodyText;
  if (request.bodyType === 'multipart') {
    body = request.parts
      .map((part) => (part.fileName ? `${part.key}: [文件 ${part.fileName}]` : `${part.key}: ${part.value}`))
      .join('\n');
  } else if (request.bodyType === 'binary') {
    body = `[文件 ${request.fileName}]`;
  }

  return (
    <div className="api-request-info">
      <p className="api-request-line">
        <span className="api-badge is-options">{request.method}</span>
        <code>{request.url}</code>
      </p>
      <h3 className="api-subtitle">请求头</h3>
      <HeaderTable rows={request.headers} />
      <h3 className="api-subtitle">请求体</h3>
      {body ? <pre className="api-pre">{body}</pre> : <p className="api-hint">没有请求体。</p>}
    </div>
  );
}

export default function ResponseView({ response, request, sending }: Props) {
  const [tab, setTab] = useState<Tab>('body');
  const [pretty, setPretty] = useState(true);
  const [copied, setCopied] = useState(false);

  const imageUrl = useMemo(() => {
    const blob = response?.blob;
    if (!blob || response?.bodyKind !== 'binary' || !response.contentType.startsWith('image/')) return '';
    return URL.createObjectURL(blob);
  }, [response]);

  useEffect(() => {
    return () => {
      if (imageUrl) URL.revokeObjectURL(imageUrl);
    };
  }, [imageUrl]);

  if (sending) {
    return (
      <section className="api-card">
        <p className="api-empty">正在发送…</p>
      </section>
    );
  }

  if (!response) {
    return (
      <section className="api-card">
        <p className="api-empty">发送请求后，响应会显示在这里。</p>
      </section>
    );
  }

  const text = response.bodyKind === 'text' ? (pretty ? prettyBody(response.body, response.contentType) : response.body) : '';

  async function copy() {
    let ok = true;
    try {
      await copyText(text);
    } catch {
      ok = false;
    }
    setCopied(ok);
    window.setTimeout(() => setCopied(false), 1500);
  }

  function download() {
    if (!response) return;
    const blob = response.blob ?? new Blob([response.body], { type: response.contentType || 'text/plain' });
    downloadBlob(blob, suggestFileName(response));
  }

  return (
    <section className="api-card">
      <div className="api-response-head">
        <span className={response.ok ? 'api-status is-ok' : 'api-status is-error'}>
          {response.status} {response.statusText}
        </span>
        <span className="api-meta">{response.timeMs} ms</span>
        {response.bodyKind !== 'opaque' && <span className="api-meta">{formatSize(response.size)}</span>}
        <span className="api-meta">{response.contentType || '没有 Content-Type'}</span>
        {response.redirected && <span className="api-meta">已重定向</span>}
      </div>
      {response.redirected && <p className="api-preview">最终地址：{response.url}</p>}

      <div className="api-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'body'} className={tab === 'body' ? 'api-tab is-on' : 'api-tab'} onClick={() => setTab('body')}>
          响应体
        </button>
        <button type="button" role="tab" aria-selected={tab === 'headers'} className={tab === 'headers' ? 'api-tab is-on' : 'api-tab'} onClick={() => setTab('headers')}>
          响应头（{response.headers.length}）
        </button>
        <button type="button" role="tab" aria-selected={tab === 'request'} className={tab === 'request' ? 'api-tab is-on' : 'api-tab'} onClick={() => setTab('request')}>
          请求信息
        </button>
      </div>

      {tab === 'body' && (
        <div className="api-pane">
          {response.bodyKind === 'opaque' && (
            <p className="api-hint">
              浏览器的安全策略不允许读取这个响应（no-cors 模式或不跟随重定向时会出现）。状态码、响应头和响应体都看不到。
            </p>
          )}
          {response.bodyKind === 'text' && (
            <>
              <div className="api-row-actions is-top">
                <button type="button" className={pretty ? 'btn btn-small is-on' : 'btn btn-small'} onClick={() => setPretty(!pretty)}>
                  格式化
                </button>
                <button type="button" className="btn btn-small" onClick={() => void copy()}>
                  {copied ? '已复制' : '复制'}
                </button>
                <button type="button" className="btn btn-small" onClick={download}>
                  下载
                </button>
              </div>
              {response.truncated && <p className="api-hint is-error">响应体超过 2 MB，只显示了开头，完整内容请下载。</p>}
              <pre className="api-pre">{text || '（响应体为空）'}</pre>
            </>
          )}
          {response.bodyKind === 'binary' && (
            <>
              <div className="api-row-actions is-top">
                <button type="button" className="btn btn-small" onClick={download}>
                  下载
                </button>
              </div>
              {imageUrl ? (
                <img className="api-image" src={imageUrl} alt="响应图片预览" />
              ) : (
                <pre className="api-pre">{response.hex || '（响应体为空）'}</pre>
              )}
            </>
          )}
        </div>
      )}

      {tab === 'headers' && (
        <div className="api-pane">
          {response.bodyKind === 'opaque' ? (
            <p className="api-hint">这个响应读不到，响应头也看不到。</p>
          ) : (
            <>
              <HeaderTable rows={response.headers} />
              <p className="api-hint">跨域请求只能看到对方允许暴露的响应头，其余的浏览器不给读。</p>
            </>
          )}
        </div>
      )}

      {tab === 'request' && (
        <div className="api-pane">
          {request ? <RequestInfo request={request} /> : <p className="api-hint">没有这个响应对应的请求信息。</p>}
        </div>
      )}
    </section>
  );
}
