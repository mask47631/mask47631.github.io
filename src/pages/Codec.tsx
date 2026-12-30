import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent, ReactNode } from 'react';
import Layout from '../components/Layout';
import { usePageTitle } from '../hooks/usePageTitle';
import { copyText } from '../lib/clipboard';
import {
  AES_PREFIX,
  BASE64_FILE_MAX_BYTES,
  BASE64_FILE_WARN_BYTES,
  CodecError,
  HASH_ALGORITHMS,
  HASH_FILE_MAX_BYTES,
  HMAC_ALGORITHMS,
  MAX_WIDTH,
  PBKDF2_ITERATIONS,
  RADIXES,
  aesDecrypt,
  aesEncrypt,
  bitwise,
  bytesToBase64,
  decodeBase64,
  decodeJwt,
  decodeUnicode,
  decodeUrlComponent,
  describeError,
  encodeBase64,
  encodeUnicode,
  encodeUrlComponent,
  fitsWidth,
  formatBytes,
  formatRadix,
  hashBytes,
  hmacHex,
  parseBigInt,
  utf8Encode
} from '../lib/codec';
import type {
  BitwiseOp,
  Bytes,
  HashResult,
  HmacAlgorithm,
  JwtInfo,
  JwtTimeName,
  Radix
} from '../lib/codec';
import {
  caesarShift,
  decodeBase32,
  decodeBase58,
  decodeBase85,
  decodeMorse,
  encodeBase32,
  encodeBase58,
  encodeBase85,
  encodeMorse,
  decodePunycode,
  encodePunycode
} from '../lib/encodings';
import styles from './Codec.module.css';

type Kind = '' | 'ok' | 'error';

const SECTIONS: readonly { id: string; label: string }[] = [
  { id: 'base64', label: 'Base64' },
  { id: 'url', label: 'URL 编码' },
  { id: 'unicode', label: 'Unicode 转义' },
  { id: 'hash', label: '哈希' },
  { id: 'hmac', label: 'HMAC' },
  { id: 'jwt', label: 'JWT 解码' },
  { id: 'aes', label: 'AES-GCM' },
  { id: 'radix', label: '进制转换' },
  { id: 'encodings', label: '其他编码' }
];

function CopyButton({ value, small = false }: { value: string; small?: boolean }) {
  const [state, setState] = useState<Kind>('');
  const timer = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    },
    []
  );

  async function copy() {
    let ok = true;
    try {
      await copyText(value);
    } catch {
      ok = false;
    }
    setState(ok ? 'ok' : 'error');
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setState(''), 1500);
  }

  return (
    <button
      type="button"
      className={small ? 'btn btn-small' : 'btn'}
      onClick={() => void copy()}
      disabled={value === ''}
    >
      {state === 'ok' ? '已复制' : state === 'error' ? '复制失败' : '复制'}
    </button>
  );
}

function StatusLine({ text, kind = '' }: { text: string; kind?: Kind }) {
  if (text === '') return null;
  return (
    <p className={kind ? `status ${kind}` : 'status'} role="status" aria-live="polite">
      {text}
    </p>
  );
}

function Card({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section className="ip-card" id={id}>
      <h2 className={`ip-title ${styles.cardTitle}`}>{title}</h2>
      {children}
    </section>
  );
}

function Segmented<T extends string>({
  value,
  options,
  onChange
}: {
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <div className={styles.seg} role="group">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          className={option.value === value ? 'btn btn-small is-on' : 'btn btn-small'}
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

function ValueRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="time-row">
      <span className="time-label">{label}</span>
      <code className="time-value">{value}</code>
      <CopyButton value={value} small />
    </div>
  );
}

/** 文本 ↔ 文本的即时转换：输入一变，结果立刻重算 */
function useTransform(encode: (text: string) => string, decode: (text: string) => string) {
  const [input, setInput] = useState('');
  const [decodeMode, setDecodeMode] = useState(false);
  const result = useMemo(() => {
    if (input.trim() === '') return { text: '', error: '' };
    try {
      return { text: decodeMode ? decode(input) : encode(input), error: '' };
    } catch (cause) {
      return { text: '', error: describeError(cause, '处理失败') };
    }
  }, [input, decodeMode, encode, decode]);
  return {
    input,
    setInput,
    decodeMode,
    setDecodeMode,
    output: result.text,
    error: result.error
  };
}

const DIRECTIONS = [
  { value: 'encode', label: '编码' },
  { value: 'decode', label: '解码' }
] as const;

function TextPair({
  inputLabel,
  outputLabel,
  placeholder,
  input,
  onInput,
  output,
  error,
  decodeMode,
  onDecodeMode,
  onSwap,
  children
}: {
  inputLabel: string;
  outputLabel: string;
  placeholder: string;
  input: string;
  onInput: (value: string) => void;
  output: string;
  error: string;
  decodeMode: boolean;
  onDecodeMode: (value: boolean) => void;
  onSwap: () => void;
  children?: ReactNode;
}) {
  return (
    <>
      <Segmented
        value={decodeMode ? 'decode' : 'encode'}
        options={DIRECTIONS}
        onChange={(next) => onDecodeMode(next === 'decode')}
      />
      {children}
      <div className="panes">
        <label className={styles.pane}>
          <span className="pane-label">{inputLabel}</span>
          <textarea
            className={styles.text}
            value={input}
            onChange={(event) => onInput(event.target.value)}
            placeholder={placeholder}
            spellCheck={false}
          />
        </label>
        <label className={styles.pane}>
          <span className="pane-label">{outputLabel}</span>
          <textarea className={styles.text} value={output} readOnly spellCheck={false} />
        </label>
      </div>
      <div className={`toolbar ${styles.actions}`}>
        <CopyButton value={output} />
        <button type="button" className="btn" onClick={onSwap} disabled={output === ''}>
          结果放回输入并反向
        </button>
      </div>
      {error !== '' ? (
        <StatusLine text={error} kind="error" />
      ) : (
        <StatusLine text={input.trim() === '' ? '请输入内容。' : ''} />
      )}
    </>
  );
}

function Base64Card() {
  const [urlSafe, setUrlSafe] = useState(false);
  const encode = useCallback((text: string) => encodeBase64(text, urlSafe), [urlSafe]);
  const decode = useCallback((text: string) => decodeBase64(text), []);
  const pair = useTransform(encode, decode);
  const [file, setFile] = useState<{ name: string; bytes: Bytes } | null>(null);
  const [fileError, setFileError] = useState('');

  const fileBase64 = useMemo(
    () => (file ? bytesToBase64(file.bytes, urlSafe) : ''),
    [file, urlSafe]
  );

  async function pickFile(event: ChangeEvent<HTMLInputElement>) {
    const picked = event.target.files?.[0];
    event.target.value = '';
    if (!picked) return;
    if (picked.size > BASE64_FILE_MAX_BYTES) {
      setFile(null);
      setFileError(
        `「${picked.name}」有 ${formatBytes(picked.size)}，超过 ${formatBytes(BASE64_FILE_MAX_BYTES)} 的上限。` +
          '转换后的 Base64 文本太长，浏览器容易卡死，请换小一些的文件。'
      );
      return;
    }
    setFileError('');
    try {
      const bytes = new Uint8Array(await picked.arrayBuffer());
      setFile({ name: picked.name, bytes });
    } catch {
      setFile(null);
      setFileError('读取文件失败，请重试。');
    }
  }

  return (
    <Card id="base64" title="Base64">
      <p className={styles.note}>
        文本按 UTF-8 转换，中文和 emoji 都能正确往返。解码时忽略空白和末尾的填充，两套字母表都接受。
      </p>
      <TextPair
        inputLabel={pair.decodeMode ? 'Base64' : '文本'}
        outputLabel={pair.decodeMode ? '文本' : 'Base64'}
        placeholder={pair.decodeMode ? '粘贴 Base64 内容' : '输入要编码的文本'}
        input={pair.input}
        onInput={pair.setInput}
        output={pair.output}
        error={pair.error}
        decodeMode={pair.decodeMode}
        onDecodeMode={pair.setDecodeMode}
        onSwap={() => {
          pair.setInput(pair.output);
          pair.setDecodeMode(!pair.decodeMode);
        }}
      >
        <div className={styles.option}>
          <label className="field">
            <input
              type="checkbox"
              checked={urlSafe}
              onChange={(event) => setUrlSafe(event.target.checked)}
            />
            URL-safe：用 - _ 代替 + /，并去掉末尾的 =
          </label>
        </div>
      </TextPair>

      <label className={`upload ${styles.file}`}>
        <span className="upload-title">文件转 Base64</span>
        <span className="upload-hint">
          {file
            ? `${file.name} · ${formatBytes(file.bytes.length)}（${file.bytes.length} 字节）`
            : '文件只在本机读取，不会上传'}
        </span>
        <input type="file" onChange={(event) => void pickFile(event)} />
      </label>
      <StatusLine text={fileError} kind="error" />
      {file && (
        <>
          {file.bytes.length > BASE64_FILE_WARN_BYTES && (
            <StatusLine
              text={`文件较大（${formatBytes(file.bytes.length)}），生成的 Base64 约有 ${fileBase64.length} 个字符，页面可能短暂卡顿。`}
            />
          )}
          <label className={styles.pane}>
            <span className="pane-label">文件的 Base64</span>
            <textarea className={styles.text} value={fileBase64} readOnly spellCheck={false} />
          </label>
          <div className={`toolbar ${styles.actions}`}>
            <CopyButton value={fileBase64} />
            <button type="button" className="btn" onClick={() => setFile(null)}>
              清除文件
            </button>
          </div>
        </>
      )}
    </Card>
  );
}

function UrlCard() {
  const encode = useCallback((text: string) => encodeUrlComponent(text), []);
  const decode = useCallback((text: string) => decodeUrlComponent(text), []);
  const pair = useTransform(encode, decode);

  return (
    <Card id="url" title="URL 编码">
      <p className={styles.note}>
        用 encodeURIComponent / decodeURIComponent 处理，/ ? &amp; = 等字符都会被编码，适合编码参数值。
      </p>
      <TextPair
        inputLabel={pair.decodeMode ? '已编码的文本' : '文本'}
        outputLabel={pair.decodeMode ? '文本' : '已编码的文本'}
        placeholder={pair.decodeMode ? '例如 %E4%B8%AD%E6%96%87' : '输入要编码的文本'}
        input={pair.input}
        onInput={pair.setInput}
        output={pair.output}
        error={pair.error}
        decodeMode={pair.decodeMode}
        onDecodeMode={pair.setDecodeMode}
        onSwap={() => {
          pair.setInput(pair.output);
          pair.setDecodeMode(!pair.decodeMode);
        }}
      />
    </Card>
  );
}

function UnicodeCard() {
  const [keepAscii, setKeepAscii] = useState(true);
  const encode = useCallback((text: string) => encodeUnicode(text, keepAscii), [keepAscii]);
  const decode = useCallback((text: string) => decodeUnicode(text), []);
  const pair = useTransform(encode, decode);

  return (
    <Card id="unicode" title="Unicode 转义">
      <p className={styles.note}>
        把非 ASCII 字符写成 \uXXXX，emoji 这类超出基本平面的字符会写成一对代理项。解码同时支持 \u{'{'}XXXXX{'}'}{' '}
        写法，不成对的代理项会报错。
      </p>
      <TextPair
        inputLabel={pair.decodeMode ? '转义文本' : '文本'}
        outputLabel={pair.decodeMode ? '文本' : '转义文本'}
        placeholder={pair.decodeMode ? '例如 \\u4e2d\\u6587' : '输入要转义的文本'}
        input={pair.input}
        onInput={pair.setInput}
        output={pair.output}
        error={pair.error}
        decodeMode={pair.decodeMode}
        onDecodeMode={pair.setDecodeMode}
        onSwap={() => {
          pair.setInput(pair.output);
          pair.setDecodeMode(!pair.decodeMode);
        }}
      >
        <div className={styles.option}>
          <label className="field">
            <input
              type="checkbox"
              checked={keepAscii}
              onChange={(event) => setKeepAscii(event.target.checked)}
            />
            保留可打印的 ASCII 字符（反斜杠总是写成 \\）
          </label>
        </div>
      </TextPair>
    </Card>
  );
}

function HashCard() {
  const [text, setText] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [upper, setUpper] = useState(false);
  const [results, setResults] = useState<HashResult[] | null>(null);
  const [sourceLabel, setSourceLabel] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const runId = useRef(0);

  // 输入变了就清掉旧结果，避免结果和输入对不上
  function clear() {
    setResults(null);
    setSourceLabel('');
    setError('');
  }

  async function run() {
    runId.current += 1;
    const id = runId.current;
    if (file === null && text.trim() === '') {
      setResults(null);
      setError('请输入要计算哈希的文本，或选择一个文件。');
      return;
    }
    setBusy(true);
    setError('');
    try {
      let data: Bytes;
      let label: string;
      if (file) {
        if (file.size > HASH_FILE_MAX_BYTES) {
          throw new CodecError(
            `「${file.name}」有 ${formatBytes(file.size)}，超过 ${formatBytes(HASH_FILE_MAX_BYTES)} 的上限，请换小一些的文件。`
          );
        }
        data = new Uint8Array(await file.arrayBuffer());
        label = `文件「${file.name}」，${data.length} 字节`;
      } else {
        data = utf8Encode(text);
        label = `文本，${data.length} 字节（UTF-8）`;
      }
      const list = await Promise.all(HASH_ALGORITHMS.map((algorithm) => hashBytes(algorithm, data)));
      if (runId.current !== id) return;
      setResults(list);
      setSourceLabel(label);
    } catch (cause) {
      if (runId.current !== id) return;
      setResults(null);
      setError(describeError(cause, '计算哈希失败'));
    } finally {
      if (runId.current === id) setBusy(false);
    }
  }

  function pickFile(event: ChangeEvent<HTMLInputElement>) {
    const picked = event.target.files?.[0];
    event.target.value = '';
    if (!picked) return;
    setFile(picked);
    clear();
  }

  return (
    <Card id="hash" title="哈希">
      <p className={styles.note}>
        SHA-1 / SHA-256 / SHA-384 / SHA-512 由浏览器的 WebCrypto 计算。MD5 是自写实现，只适合校验数据是否一致，不能用于安全用途。
      </p>
      <div className="panes">
        <label className={styles.pane}>
          <span className="pane-label">文本</span>
          <textarea
            className={styles.text}
            value={text}
            onChange={(event) => {
              setText(event.target.value);
              clear();
            }}
            placeholder="输入要计算哈希的文本"
            spellCheck={false}
          />
        </label>
        <div className={styles.pane}>
          <span className="pane-label">或选择文件（选了文件就不看文本）</span>
          <label className={`upload ${styles.file}`}>
            <span className="upload-title">选择文件</span>
            <span className="upload-hint">
              {file
                ? `${file.name} · ${formatBytes(file.size)}（${file.size} 字节）`
                : '文件只在本机读取，不会上传'}
            </span>
            <input type="file" onChange={pickFile} />
          </label>
          {file && (
            <button
              type="button"
              className="btn btn-small"
              onClick={() => {
                setFile(null);
                clear();
              }}
            >
              改用文本
            </button>
          )}
        </div>
      </div>
      <div className={`toolbar ${styles.actions}`}>
        <button type="button" className="btn btn-primary" onClick={() => void run()} disabled={busy}>
          {busy ? '正在计算…' : '计算哈希'}
        </button>
        <button
          type="button"
          className={upper ? 'btn is-on' : 'btn'}
          aria-pressed={upper}
          onClick={() => setUpper(!upper)}
        >
          十六进制大写
        </button>
      </div>
      <StatusLine text={error} kind="error" />
      {results && (
        <>
          <p className={styles.note}>输入：{sourceLabel}</p>
          <ul className={styles.results}>
            {results.map((item) => (
              <li className={styles.hashItem} key={item.algorithm}>
                <div className={styles.hashHead}>
                  <span className={styles.hashName}>{item.algorithm}</span>
                  <span className={styles.hashNote}>
                    {item.algorithm === 'MD5'
                      ? '仅用于校验，不用于安全'
                      : `${item.hex.length / 2} 字节`}
                  </span>
                </div>
                <ValueRow
                  label="十六进制"
                  value={upper ? item.hex.toUpperCase() : item.hex}
                />
                <ValueRow label="Base64" value={item.base64} />
              </li>
            ))}
          </ul>
        </>
      )}
    </Card>
  );
}

function HmacCard() {
  const [message, setMessage] = useState('');
  const [key, setKey] = useState('');
  const [algorithm, setAlgorithm] = useState<HmacAlgorithm>('SHA-256');
  const [result, setResult] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const runId = useRef(0);

  async function run() {
    runId.current += 1;
    const id = runId.current;
    if (message.trim() === '') {
      setResult('');
      setError('请输入要计算 HMAC 的消息。');
      return;
    }
    if (key === '') {
      setResult('');
      setError('请输入密钥。');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const hex = await hmacHex(algorithm, key, utf8Encode(message));
      if (runId.current !== id) return;
      setResult(hex);
    } catch (cause) {
      if (runId.current !== id) return;
      setResult('');
      setError(describeError(cause, '计算 HMAC 失败'));
    } finally {
      if (runId.current === id) setBusy(false);
    }
  }

  return (
    <Card id="hmac" title="HMAC">
      <p className={styles.note}>
        消息和密钥都按 UTF-8 处理，输出小写十六进制。改了输入后需要重新计算。
      </p>
      <label className={styles.pane}>
        <span className="pane-label">消息</span>
        <textarea
          className={styles.text}
          value={message}
          onChange={(event) => {
            setMessage(event.target.value);
            setResult('');
            setError('');
          }}
          placeholder="输入要计算 HMAC 的消息"
          spellCheck={false}
        />
      </label>
      <div className={`form-grid ${styles.actions}`}>
        <label className="field-block">
          密钥
          <input
            value={key}
            onChange={(event) => {
              setKey(event.target.value);
              setResult('');
              setError('');
            }}
            placeholder="例如 secret"
            autoComplete="off"
            spellCheck={false}
          />
        </label>
        <label className="field-block">
          算法
          <select
            value={algorithm}
            onChange={(event) => {
              setAlgorithm(event.target.value as HmacAlgorithm);
              setResult('');
              setError('');
            }}
          >
            {HMAC_ALGORITHMS.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="toolbar">
        <button type="button" className="btn btn-primary" onClick={() => void run()} disabled={busy}>
          {busy ? '正在计算…' : '计算 HMAC'}
        </button>
      </div>
      <StatusLine text={error} kind="error" />
      {result !== '' && <ValueRow label="十六进制" value={result} />}
    </Card>
  );
}

const JWT_TIME_LABELS: Record<JwtTimeName, string> = {
  exp: '过期时间 exp',
  nbf: '生效时间 nbf',
  iat: '签发时间 iat'
};

function ClaimRow({ label, value }: { label: string; value: string }) {
  return (
    <li className="ip-row">
      <span className="ip-host">{label}</span>
      <code className="ip-value">{value === '' ? '（未提供）' : value}</code>
    </li>
  );
}

function JwtCard() {
  const [token, setToken] = useState('');
  const state = useMemo((): { info: JwtInfo | null; error: string } => {
    if (token.trim() === '') return { info: null, error: '' };
    try {
      return { info: decodeJwt(token), error: '' };
    } catch (cause) {
      return { info: null, error: describeError(cause, '解析失败') };
    }
  }, [token]);
  const info = state.info;

  let signature = '';
  if (info) {
    signature =
      info.signature === ''
        ? '空（alg 为 none 时常见）'
        : info.signature.length > 80
          ? `${info.signature.slice(0, 40)}…${info.signature.slice(-20)}`
          : info.signature;
  }

  return (
    <Card id="jwt" title="JWT 解码">
      <p className={styles.warn}>
        这里只解码、不验签：签名内容不可信，header 和 payload 可以被任何人随意伪造，不要据此做权限判断。
      </p>
      <label className={styles.pane}>
        <span className="pane-label">JWT</span>
        <textarea
          className={styles.text}
          value={token}
          onChange={(event) => setToken(event.target.value)}
          placeholder="粘贴形如 header.payload.signature 的 JWT，可以带 Bearer 前缀"
          spellCheck={false}
        />
      </label>
      {state.error !== '' ? (
        <StatusLine text={state.error} kind="error" />
      ) : (
        <StatusLine text={info ? '' : '粘贴 JWT 后显示解码结果。'} />
      )}
      {info && (
        <>
          <ul className="ip-list">
            <ClaimRow label="算法 alg" value={info.alg} />
            <ClaimRow label="类型 typ" value={info.typ} />
            <ClaimRow label="签发者 iss" value={info.issuer} />
            <ClaimRow label="主体 sub" value={info.subject} />
            <ClaimRow label="受众 aud" value={info.audience} />
            {info.times.map((time) => (
              <li className="ip-row" key={time.name}>
                <span className="ip-host">{JWT_TIME_LABELS[time.name]}</span>
                <code className="ip-value">{time.local}</code>
                <span className="ip-meta">{time.seconds}</span>
                <span className="ip-detail">
                  {time.utc !== '' ? `UTC ${time.utc}` : '超出可表示的时间范围'}
                </span>
                {time.name === 'exp' && (
                  <ul className={`ip-tags ${styles.tags}`}>
                    <li className={info.expired ? 'ip-tag is-hit' : 'ip-tag is-on'}>
                      {info.expired ? '已过期' : '未过期'}
                    </li>
                  </ul>
                )}
                {time.name === 'nbf' && (
                  <ul className={`ip-tags ${styles.tags}`}>
                    <li className={info.notYetValid ? 'ip-tag is-hit' : 'ip-tag is-on'}>
                      {info.notYetValid ? '尚未生效' : '已生效'}
                    </li>
                  </ul>
                )}
              </li>
            ))}
          </ul>
          <div className="command">
            <div className="command-head">
              <h3 className="command-title">header</h3>
              <CopyButton value={info.headerText} small />
            </div>
            <pre className="command-code">{info.headerText}</pre>
          </div>
          <div className="command">
            <div className="command-head">
              <h3 className="command-title">payload</h3>
              <CopyButton value={info.payloadText} small />
            </div>
            <pre className="command-code">{info.payloadText}</pre>
          </div>
          <p className={styles.note}>
            签名（未校验，共 {info.signature.length} 个字符）：{signature}
          </p>
        </>
      )}
    </Card>
  );
}

type AesMode = 'encrypt' | 'decrypt';

const AES_MODES = [
  { value: 'encrypt', label: '加密' },
  { value: 'decrypt', label: '解密' }
] as const;

function AesCard() {
  const [mode, setMode] = useState<AesMode>('encrypt');
  const [plain, setPlain] = useState('');
  const [cipher, setCipher] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [output, setOutput] = useState('');
  const [message, setMessage] = useState<{ text: string; kind: Kind }>({ text: '', kind: '' });
  const [busy, setBusy] = useState(false);
  const runId = useRef(0);

  const encrypting = mode === 'encrypt';
  const input = encrypting ? plain : cipher;
  const setInput = encrypting ? setPlain : setCipher;

  function changeMode(next: AesMode) {
    if (next === mode) return;
    setMode(next);
    setOutput('');
    setMessage({ text: '', kind: '' });
  }

  async function run() {
    runId.current += 1;
    const id = runId.current;
    if (input.trim() === '') {
      setOutput('');
      setMessage({ text: encrypting ? '请输入要加密的明文。' : '请输入要解密的密文。', kind: 'error' });
      return;
    }
    if (password === '') {
      setOutput('');
      setMessage({ text: '请输入口令。', kind: 'error' });
      return;
    }
    setBusy(true);
    setMessage({ text: '正在处理…', kind: '' });
    try {
      if (encrypting) {
        const token = await aesEncrypt(plain, password);
        if (runId.current !== id) return;
        setOutput(token);
        // 加密结果同时留在密文框里，切到解密就能直接验证
        setCipher(token);
        setMessage({
          text: '已加密。盐和 IV 每次随机生成，同样的明文和口令每次结果都不同。',
          kind: 'ok'
        });
      } else {
        const text = await aesDecrypt(cipher, password);
        if (runId.current !== id) return;
        setOutput(text);
        setMessage({ text: '解密成功。', kind: 'ok' });
      }
    } catch (cause) {
      if (runId.current !== id) return;
      setOutput('');
      setMessage({
        text: describeError(cause, encrypting ? '加密失败' : '解密失败'),
        kind: 'error'
      });
    } finally {
      if (runId.current === id) setBusy(false);
    }
  }

  return (
    <Card id="aes" title="AES-GCM 加解密">
      <p className={styles.note}>
        用口令派生密钥：PBKDF2（SHA-256，{PBKDF2_ITERATIONS} 次迭代），随机盐 16 字节、IV 12 字节。
        密文格式：{AES_PREFIX}$盐$IV$密文，后三段都是 Base64。口令请自己记牢，丢了就解不开了。
      </p>
      <Segmented value={mode} options={AES_MODES} onChange={changeMode} />
      <div className="panes">
        <label className={styles.pane}>
          <span className="pane-label">{encrypting ? '明文' : '密文'}</span>
          <textarea
            className={styles.text}
            value={input}
            onChange={(event) => {
              setInput(event.target.value);
              setOutput('');
              setMessage({ text: '', kind: '' });
            }}
            placeholder={encrypting ? '输入要加密的文本' : `粘贴 ${AES_PREFIX}$… 格式的密文`}
            spellCheck={false}
          />
        </label>
        <label className={styles.pane}>
          <span className="pane-label">{encrypting ? '密文' : '明文'}</span>
          <textarea className={styles.text} value={output} readOnly spellCheck={false} />
        </label>
      </div>
      <div className="form-grid">
        <label className="field-block">
          口令
          <input
            type={showPassword ? 'text' : 'password'}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete="off"
            spellCheck={false}
          />
        </label>
      </div>
      <div className={styles.option}>
        <label className="field">
          <input
            type="checkbox"
            checked={showPassword}
            onChange={(event) => setShowPassword(event.target.checked)}
          />
          显示口令
        </label>
      </div>
      <div className="toolbar">
        <button type="button" className="btn btn-primary" onClick={() => void run()} disabled={busy}>
          {busy ? '正在处理…' : encrypting ? '加密' : '解密'}
        </button>
        <CopyButton value={output} />
      </div>
      <StatusLine text={message.text} kind={message.kind} />
    </Card>
  );
}

const RADIX_LABELS: Record<Radix, string> = {
  10: '十进制',
  16: '十六进制',
  2: '二进制',
  8: '八进制'
};

const BIT_OPS: readonly { value: BitwiseOp; label: string }[] = [
  { value: 'and', label: '与' },
  { value: 'or', label: '或' },
  { value: 'xor', label: '异或' },
  { value: 'not', label: '取反' },
  { value: 'shl', label: '左移' },
  { value: 'shr', label: '右移' }
];

interface RadixRows {
  rows: { radix: Radix; text: string }[];
  overflow: boolean;
  error: string;
}

const NO_ROWS: RadixRows = { rows: [], overflow: false, error: '' };

function RadixCard() {
  const [radix, setRadix] = useState<Radix>(10);
  const [widthText, setWidthText] = useState('0');
  const [value, setValue] = useState('');
  const [left, setLeft] = useState('');
  const [right, setRight] = useState('');
  const [op, setOp] = useState<BitwiseOp>('and');

  // -1 表示输入的位宽不合法
  const width = useMemo(() => {
    const text = widthText.trim();
    if (!/^\d+$/.test(text)) return -1;
    const parsed = Number(text);
    return parsed > MAX_WIDTH ? -1 : parsed;
  }, [widthText]);
  const widthError = `位宽应为 0 到 ${MAX_WIDTH} 的整数（0 表示不限）。`;

  const converted = useMemo((): RadixRows => {
    if (value.trim() === '') return NO_ROWS;
    if (width < 0) return { rows: [], overflow: false, error: widthError };
    try {
      const parsed = parseBigInt(value, radix);
      return {
        rows: RADIXES.map((item) => ({ radix: item, text: formatRadix(parsed, item, width) })),
        overflow: width > 0 && !fitsWidth(parsed, width),
        error: ''
      };
    } catch (cause) {
      return { rows: [], overflow: false, error: describeError(cause, '解析失败') };
    }
  }, [value, radix, width, widthError]);

  const needsB = op !== 'not';
  const shifting = op === 'shl' || op === 'shr';
  const computed = useMemo((): RadixRows => {
    if (left.trim() === '' || (needsB && right.trim() === '')) return NO_ROWS;
    if (width < 0) return { rows: [], overflow: false, error: widthError };
    try {
      const a = parseBigInt(left, radix);
      const b = needsB ? parseBigInt(right, radix) : 0n;
      const result = bitwise(op, a, b, width);
      return {
        rows: RADIXES.map((item) => ({ radix: item, text: formatRadix(result, item, width) })),
        overflow: false,
        error: ''
      };
    } catch (cause) {
      return { rows: [], overflow: false, error: describeError(cause, '运算失败') };
    }
  }, [left, right, radix, width, widthError, op, needsB]);

  return (
    <Card id="radix" title="进制转换与位运算">
      <p className={styles.note}>
        用 BigInt 计算，不限整数大小，支持负数和 0x / 0b / 0o 前缀。
      </p>
      <div className="form-grid">
        <label className="field-block field-wide">
          数值
          <input
            value={value}
            onChange={(event) => setValue(event.target.value)}
            placeholder="例如 255、0xFF、-42"
            spellCheck={false}
          />
        </label>
        <label className="field-block">
          进制
          <select value={radix} onChange={(event) => setRadix(Number(event.target.value) as Radix)}>
            {RADIXES.map((item) => (
              <option key={item} value={item}>
                {RADIX_LABELS[item]}
              </option>
            ))}
          </select>
        </label>
        <label className="field-block">
          位宽（比特，0 为不限）
          <input
            type="number"
            min={0}
            max={MAX_WIDTH}
            value={widthText}
            onChange={(event) => setWidthText(event.target.value)}
          />
          <span className="field-hint">
            二进制补到 N 位，十六进制补到 ⌈N/4⌉ 位，八进制补到 ⌈N/3⌉ 位；负数按 N 位补码显示，十进制不补零。
          </span>
        </label>
      </div>
      {converted.error !== '' ? (
        <StatusLine text={converted.error} kind="error" />
      ) : (
        <StatusLine text={value.trim() === '' ? '输入数值后显示各进制的结果。' : ''} />
      )}
      {converted.overflow && (
        <StatusLine text={`数值超出 ${width} 位有符号范围，上面按原值显示，没有补零。`} />
      )}
      {converted.rows.map((row) => (
        <ValueRow key={row.radix} label={RADIX_LABELS[row.radix]} value={row.text} />
      ))}

      <h3 className="group-title">位运算</h3>
      <p className={styles.note}>
        A 和 B 按上面的进制输入。不限位宽时按补码语义运算，右移是算术右移；给了位宽时，操作数和结果都按该位宽的有符号补码处理。
      </p>
      <Segmented value={op} options={BIT_OPS} onChange={setOp} />
      <div className="form-grid">
        <label className="field-block">
          A
          <input
            value={left}
            onChange={(event) => setLeft(event.target.value)}
            placeholder="例如 0xFF"
            spellCheck={false}
          />
        </label>
        <label className="field-block">
          {shifting ? 'B（移位位数）' : 'B'}
          <input
            value={right}
            onChange={(event) => setRight(event.target.value)}
            placeholder={needsB ? (shifting ? '例如 4' : '例如 0x0F') : '取反只用 A'}
            disabled={!needsB}
            spellCheck={false}
          />
        </label>
      </div>
      {computed.error !== '' ? (
        <StatusLine text={computed.error} kind="error" />
      ) : (
        <StatusLine
          text={
            left.trim() === ''
              ? '输入 A 后显示结果。'
              : needsB && right.trim() === ''
                ? '输入 B 后显示结果。'
                : ''
          }
        />
      )}
      {computed.rows.map((row) => (
        <ValueRow key={row.radix} label={RADIX_LABELS[row.radix]} value={row.text} />
      ))}
    </Card>
  );
}

type OtherId = 'base32' | 'base58' | 'base85' | 'morse' | 'punycode' | 'caesar';

const OTHER_CODECS: readonly {
  id: OtherId;
  label: string;
  hint: string;
  placeholder: string;
  encode: (text: string, shift: number) => string;
  decode: (text: string, shift: number) => string;
}[] = [
  {
    id: 'base32',
    label: 'Base32',
    hint: 'RFC 4648，用 A–Z 与 2–7 表示字节，字母不区分大小写，常用于密钥与二步验证备份码。',
    placeholder: '输入要编码或解码的文本',
    encode: (text) => encodeBase32(text),
    decode: (text) => decodeBase32(text)
  },
  {
    id: 'base58',
    label: 'Base58',
    hint: '去掉了 0、O、I、l 等容易看错的字符，用于比特币地址、IPFS 等场景。',
    placeholder: '输入要编码或解码的文本',
    encode: (text) => encodeBase58(text),
    decode: (text) => decodeBase58(text)
  },
  {
    id: 'base85',
    label: 'Base85',
    hint: 'RFC 1924（与 Python base64.b85encode 一致），每 4 个字节编码成 5 个字符，比 Base64 更紧凑。',
    placeholder: '输入要编码或解码的文本',
    encode: (text) => encodeBase85(text),
    decode: (text) => decodeBase85(text)
  },
  {
    id: 'morse',
    label: '摩尔斯电码',
    hint: '字母用空格分隔，单词用 / 分隔；解码时也接受 | 作为单词分隔。',
    placeholder: '例如 SOS 或 ... --- ...',
    encode: (text) => encodeMorse(text),
    decode: (text) => decodeMorse(text)
  },
  {
    id: 'punycode',
    label: 'Punycode',
    hint: 'RFC 3492，把中文等 Unicode 字符串转成 ASCII；域名转码时通常在前面加 xn--。',
    placeholder: '例如 中文 或 fiq228c',
    encode: (text) => encodePunycode(text),
    decode: (text) => decodePunycode(text)
  },
  {
    id: 'caesar',
    label: '凯撒移位',
    hint: '只移动英文字母，保留大小写，其他字符不变；移位 13 就是 ROT13，解码反向移回。',
    placeholder: '输入要移位的文本',
    encode: (text, shift) => caesarShift(text, shift),
    decode: (text, shift) => caesarShift(text, -shift)
  }
];

function OtherEncodingCard() {
  const [codec, setCodec] = useState<OtherId>('base32');
  const [shiftText, setShiftText] = useState('3');
  const shiftValue = Number.parseInt(shiftText, 10);
  const shift = Number.isFinite(shiftValue) ? shiftValue : 0;
  const current = OTHER_CODECS.find((item) => item.id === codec) ?? OTHER_CODECS[0];

  const encode = useCallback(
    (text: string) => current.encode(text, shift),
    [current, shift]
  );
  const decode = useCallback(
    (text: string) => current.decode(text, shift),
    [current, shift]
  );
  const pair = useTransform(encode, decode);

  return (
    <Card id="encodings" title="其他编码">
      <p className={styles.note}>{current.hint}</p>
      <div className={styles.seg} role="group" aria-label="编码类型">
        {OTHER_CODECS.map((item) => (
          <button
            key={item.id}
            type="button"
            className={item.id === codec ? 'btn btn-small is-on' : 'btn btn-small'}
            aria-pressed={item.id === codec}
            onClick={() => setCodec(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>
      {codec === 'caesar' && (
        <div className="form-grid">
          <label className="field-block">
            移位位数（0–25）
            <input
              value={shiftText}
              onChange={(event) => setShiftText(event.target.value)}
              inputMode="numeric"
              spellCheck={false}
            />
            <span className="field-hint">例如 3 表示 A→D；填 13 就是 ROT13。</span>
          </label>
        </div>
      )}
      <TextPair
        inputLabel={pair.decodeMode ? '已编码的内容' : '文本'}
        outputLabel={pair.decodeMode ? '文本' : '已编码的内容'}
        placeholder={pair.decodeMode ? '粘贴要解码的内容' : current.placeholder}
        input={pair.input}
        onInput={pair.setInput}
        output={pair.output}
        error={pair.error}
        decodeMode={pair.decodeMode}
        onDecodeMode={pair.setDecodeMode}
        onSwap={() => {
          pair.setInput(pair.output);
          pair.setDecodeMode(!pair.decodeMode);
        }}
      />
    </Card>
  );
}

export default function Codec() {
  usePageTitle('编码与哈希');

  return (
    <Layout wide>
      <h1 className="page-title">编码与哈希</h1>
      <p className="lead">
        Base64、URL 编码、Unicode 转义、哈希、HMAC、JWT 解码、AES-GCM 加解密、进制转换，以及 Base32、Base58、Base85、摩尔斯电码、Punycode 与凯撒移位。数据只在浏览器本地处理，不会上传，刷新页面即清空。
      </p>

      <div className="toolbar">
        {SECTIONS.map((section) => (
          <button
            key={section.id}
            type="button"
            className="btn btn-small"
            onClick={() =>
              document.getElementById(section.id)?.scrollIntoView({ behavior: 'smooth' })
            }
          >
            {section.label}
          </button>
        ))}
      </div>

      <Base64Card />
      <UrlCard />
      <UnicodeCard />
      <HashCard />
      <HmacCard />
      <JwtCard />
      <AesCard />
      <RadixCard />
      <OtherEncodingCard />
    </Layout>
  );
}
