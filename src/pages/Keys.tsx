import { useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent, ReactNode } from 'react';
import Layout from '../components/Layout';
import { usePageTitle } from '../hooks/usePageTitle';
import {
  describeValidity,
  formatCertTime,
  parseCertificateFile,
  parseCertificatesFromText,
  type CertResult,
  type SanEntry
} from '../lib/cert';
import { copyText } from '../lib/clipboard';
import {
  CSR_KEY_KINDS,
  generateCsr,
  parseCsrFile,
  parseCsrFromText,
  type CsrInfo,
  type CsrKeyKind,
  type CsrSubjectInput,
  type GeneratedCsr
} from '../lib/csr';
import {
  base64ToBytes,
  bytesToBase64,
  bytesToHex,
  bytesToPem,
  hexToBytes,
  parsePemBlocks
} from '../lib/der';
import { parseSshPublicKeyText, type SshKeyInfo } from '../lib/sshkey';
import {
  downloadBlob,
  generateKeyPair,
  generatePgpKey,
  KEY_KINDS,
  pgpDecrypt,
  pgpEncrypt,
  pgpSign,
  pgpVerify,
  supportsEd25519,
  type GeneratedKeyPair,
  type KeyKind,
  type PgpKeyPair,
  type PgpSignature,
  type PgpTextResult
} from '../lib/keys';
import {
  generateTotp,
  parseTotpInput,
  secondsRemaining,
  splitCode,
  type TotpAlgorithm,
  type TotpSecret
} from '../lib/totp';
import styles from './Keys.module.css';

type Tab = 'totp' | 'keys' | 'cert' | 'csr' | 'pem' | 'pgp';

const TABS: { id: Tab; label: string }[] = [
  { id: 'totp', label: '动态口令' },
  { id: 'keys', label: '密钥对生成' },
  { id: 'cert', label: '证书解析' },
  { id: 'csr', label: 'CSR' },
  { id: 'pem', label: 'PEM 与 SSH' },
  { id: 'pgp', label: 'PGP' }
];

const SAN_LABELS: Record<SanEntry['type'], string> = {
  DNS: 'DNS',
  IP: 'IP',
  URI: 'URI',
  EMAIL: '邮箱',
  OTHER: '其他'
};

const SELF_SIGNATURE_WORDS = {
  valid: '签名有效',
  invalid: '签名无效',
  unknown: '无法验证（浏览器不支持该签名算法）'
};

function messageOf(cause: unknown, fallback: string): string {
  return cause instanceof Error ? cause.message : fallback;
}

/** 复制按钮的状态：1.5 秒内显示「已复制」或「复制失败」 */
function useCopy() {
  const [state, setState] = useState<{ id: string; ok: boolean } | null>(null);
  const timer = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    },
    []
  );

  async function copy(id: string, value: string) {
    let ok = true;
    try {
      await copyText(value);
    } catch {
      ok = false;
    }
    setState({ id, ok });
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setState(null), 1500);
  }

  function label(id: string, text = '复制'): string {
    if (state?.id !== id) return text;
    return state.ok ? '已复制' : '复制失败';
  }

  return { copy, label };
}

/** 一段可复制、可下载的结果 */
function ResultBlock({
  title,
  text,
  id,
  copyLabel,
  onCopy,
  downloadName,
  note
}: {
  title: string;
  text: string;
  id: string;
  copyLabel: string;
  onCopy: (id: string, value: string) => void;
  downloadName: string;
  note?: string;
}) {
  return (
    <div className="command">
      <div className="command-head">
        <h3 className="command-title">{title}</h3>
        <div className={styles.actions}>
          <button type="button" className="btn btn-small" onClick={() => onCopy(id, text)}>
            {copyLabel}
          </button>
          <button
            type="button"
            className="btn btn-small"
            onClick={() => downloadBlob(downloadName, text)}
          >
            下载
          </button>
        </div>
      </div>
      {note && <p className="command-note">{note}</p>}
      <pre className={`command-code ${styles.wrap}`}>{text}</pre>
    </div>
  );
}

/** 一行「字段名 + 值」 */
function Field({
  name,
  children,
  mono = false
}: {
  name: string;
  children: ReactNode;
  mono?: boolean;
}) {
  return (
    <div className="time-row">
      <span className={`time-label ${styles.label}`}>{name}</span>
      <span className={mono ? 'time-value' : styles.value}>{children}</span>
    </div>
  );
}

function TagList({ items }: { items: string[] }) {
  return (
    <ul className="ip-tags">
      {items.map((item, index) => (
        <li className="ip-tag" key={`${item}-${index}`}>
          {item}
        </li>
      ))}
    </ul>
  );
}

/* ########################## TOTP ########################## */

function TotpSection() {
  const { copy, label } = useCopy();
  const [input, setInput] = useState('');
  const [offset, setOffset] = useState(0);
  const [digitsChoice, setDigitsChoice] = useState('');
  const [periodChoice, setPeriodChoice] = useState('');
  const [algorithmChoice, setAlgorithmChoice] = useState<'' | TotpAlgorithm>('');
  const [now, setNow] = useState(() => Date.now());
  const [codes, setCodes] = useState<{
    previous: string;
    current: string;
    next: string;
  } | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, []);

  const parsed = useMemo<{ secret: TotpSecret | null; error: string }>(() => {
    if (input.trim() === '') return { secret: null, error: '' };
    try {
      return { secret: parseTotpInput(input), error: '' };
    } catch (cause) {
      return { secret: null, error: messageOf(cause, '密钥解析失败。') };
    }
  }, [input]);

  // 手动设置优先于解析结果，用于只有 Base32 密钥但参数不是默认值的场景
  const secret = useMemo<TotpSecret | null>(() => {
    if (!parsed.secret) return null;
    return {
      ...parsed.secret,
      digits: digitsChoice === '' ? parsed.secret.digits : Number(digitsChoice),
      period: periodChoice === '' ? parsed.secret.period : Number(periodChoice),
      algorithm: algorithmChoice === '' ? parsed.secret.algorithm : algorithmChoice
    };
  }, [parsed, digitsChoice, periodChoice, algorithmChoice]);

  useEffect(() => {
    if (!secret) {
      setCodes(null);
      return;
    }
    let cancelled = false;
    const time = now + offset * 1000;
    void Promise.all([
      generateTotp(secret, time - secret.period * 1000),
      generateTotp(secret, time),
      generateTotp(secret, time + secret.period * 1000)
    ])
      .then(([previous, current, next]) => {
        if (!cancelled) {
          setCodes({ previous, current, next });
          setError('');
        }
      })
      .catch((cause: unknown) => {
        if (!cancelled) {
          setCodes(null);
          setError(messageOf(cause, '生成验证码失败。'));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [secret, now, offset]);

  function applyOffset(raw: string) {
    const value = Number(raw);
    if (raw.trim() === '' || !Number.isFinite(value)) {
      setOffset(0);
      return;
    }
    setOffset(Math.max(-600, Math.min(600, Math.round(value))));
  }

  const adjusted = now + offset * 1000;
  const remaining = secret ? secondsRemaining(secret.period, adjusted) : 0;
  const percent = secret ? Math.round((remaining / secret.period) * 100) : 0;

  return (
    <section className="time-card">
      <h2 className="time-title">TOTP 动态口令</h2>

      <div className="form-grid">
        <label className="field-block field-wide">
          Base32 密钥或 otpauth:// 链接
          <input
            value={input}
            onChange={(event) => setInput(event.target.value)}
            placeholder="例如 JBSWY3DPEHPK3PXP，或 otpauth://totp/示例:alice@example.com?secret=…"
            spellCheck={false}
            autoComplete="off"
          />
          <span className="field-hint">密钥只在本机计算，不会上传，也不会保存。</span>
        </label>

        <label className="field-block">
          时间偏移（秒）
          <input
            type="number"
            value={offset}
            min={-600}
            max={600}
            step={1}
            onChange={(event) => applyOffset(event.target.value)}
          />
          <span className="field-hint">和服务器对时用，范围 ±600。</span>
        </label>

        <label className="field-block">
          位数
          <select value={digitsChoice} onChange={(event) => setDigitsChoice(event.target.value)}>
            <option value="">自动（{parsed.secret?.digits ?? 6} 位）</option>
            <option value="6">6</option>
            <option value="7">7</option>
            <option value="8">8</option>
            <option value="10">10</option>
          </select>
        </label>

        <label className="field-block">
          周期（秒）
          <select value={periodChoice} onChange={(event) => setPeriodChoice(event.target.value)}>
            <option value="">自动（{parsed.secret?.period ?? 30} 秒）</option>
            <option value="15">15</option>
            <option value="30">30</option>
            <option value="60">60</option>
            <option value="90">90</option>
          </select>
        </label>

        <label className="field-block">
          算法
          <select
            value={algorithmChoice}
            onChange={(event) => setAlgorithmChoice(event.target.value as '' | TotpAlgorithm)}
          >
            <option value="">自动（{parsed.secret?.algorithm ?? 'SHA1'}）</option>
            <option value="SHA1">SHA1</option>
            <option value="SHA256">SHA256</option>
            <option value="SHA512">SHA512</option>
          </select>
        </label>
      </div>

      <div className="toolbar">
        <button type="button" className="btn btn-small" onClick={() => setOffset(offset - 30)}>
          偏移 -30 秒
        </button>
        <button type="button" className="btn btn-small" onClick={() => setOffset(0)}>
          偏移归零
        </button>
        <button type="button" className="btn btn-small" onClick={() => setOffset(offset + 30)}>
          偏移 +30 秒
        </button>
      </div>

      {input.trim() === '' && <p className="status">输入 Base32 密钥或 otpauth:// 链接后显示验证码。</p>}
      {parsed.error !== '' && <p className="status error">{parsed.error}</p>}
      {error !== '' && <p className="status error">{error}</p>}

      {secret && codes && (
        <>
          <ul className="ip-tags">
            {secret.issuer !== '' && <li className="ip-tag">签发方 {secret.issuer}</li>}
            {secret.account !== '' && <li className="ip-tag">账号 {secret.account}</li>}
            <li className="ip-tag">{secret.digits} 位</li>
            <li className="ip-tag">周期 {secret.period} 秒</li>
            <li className="ip-tag">{secret.algorithm}</li>
            <li className="ip-tag">密钥 {secret.key.length} 字节</li>
          </ul>

          <div className="time-row">
            <span className="time-label">当前</span>
            <code className={`time-value ${styles.code}`}>{splitCode(codes.current)}</code>
            <button type="button" className="btn" onClick={() => copy('totp-now', codes.current)}>
              {label('totp-now')}
            </button>
          </div>

          <p className="ip-note">
            {remaining} 秒后更新
            {offset !== 0 ? `（已偏移 ${offset > 0 ? '+' : ''}${offset} 秒）` : ''}
          </p>
          <div className={styles.bar}>
            <span className={styles['bar-fill']} style={{ width: `${percent}%` }} />
          </div>

          <ul className={styles.codes}>
            {(
              [
                ['上一组', codes.previous],
                ['下一组', codes.next]
              ] as const
            ).map(([name, code]) => (
              <li className={styles.codeItem} key={name}>
                <span>{name}</span>
                <code>{splitCode(code)}</code>
                <button
                  type="button"
                  className="btn btn-small"
                  onClick={() => copy(`totp-${name}`, code)}
                >
                  {label(`totp-${name}`)}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

/* ########################## 密钥对生成 ########################## */

function KeyPairSection() {
  const { copy, label } = useCopy();
  const [kind, setKind] = useState<KeyKind>('rsa-2048');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [pair, setPair] = useState<GeneratedKeyPair | null>(null);
  const [ed25519, setEd25519] = useState<boolean | null>(null);

  useEffect(() => {
    let cancelled = false;
    void supportsEd25519().then((ok) => {
      if (!cancelled) setEd25519(ok);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  async function generate() {
    setBusy(true);
    setError('');
    try {
      setPair(await generateKeyPair(kind));
    } catch (cause) {
      setPair(null);
      setError(messageOf(cause, '生成密钥对失败。'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="time-card">
      <h2 className="time-title">密钥对生成</h2>

      <div className="form-grid">
        <label className="field-block field-wide">
          算法
          <select value={kind} onChange={(event) => setKind(event.target.value as KeyKind)}>
            {KEY_KINDS.map((item) => (
              <option
                key={item.kind}
                value={item.kind}
                disabled={item.kind === 'ed25519' && ed25519 === false}
              >
                {item.label}（{item.note}）
              </option>
            ))}
          </select>
          {ed25519 === null && <span className="field-hint">正在检测 Ed25519 支持情况…</span>}
          {ed25519 === false && (
            <span className="field-hint">
              当前浏览器不支持 Ed25519（WebCrypto），该选项已禁用，其余算法不受影响。
            </span>
          )}
        </label>
      </div>

      <div className="toolbar">
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => void generate()}
          disabled={busy}
        >
          {busy ? '正在生成…' : '生成密钥对'}
        </button>
        {pair && (
          <button type="button" className="btn btn-danger" onClick={() => setPair(null)}>
            清除结果
          </button>
        )}
      </div>

      {error !== '' && <p className="status error">{error}</p>}

      {pair && (
        <>
          <div className="time-row">
            <span className={`time-label ${styles.label}`}>算法</span>
            <span className={styles.value}>{pair.label}</span>
          </div>
          <div className="time-row">
            <span className={`time-label ${styles.label}`}>指纹</span>
            <code className="time-value">{pair.fingerprint}</code>
            <button type="button" className="btn btn-small" onClick={() => copy('fp', pair.fingerprint)}>
              {label('fp')}
            </button>
          </div>
          <p className="ip-note">指纹是公钥 SPKI 的 SHA-256 摘要，可用于核对密钥是否一致。</p>

          <p className={styles.danger}>私钥只在本地生成，不要泄露给任何人，也不要上传到不可信的位置。</p>

          <ResultBlock
            title="公钥 PEM（SPKI）"
            text={pair.publicKeyPem}
            id="pub-pem"
            copyLabel={label('pub-pem')}
            onCopy={copy}
            downloadName="public-key.pem"
          />
          <ResultBlock
            title="公钥 JWK"
            text={pair.publicKeyJwk}
            id="pub-jwk"
            copyLabel={label('pub-jwk')}
            onCopy={copy}
            downloadName="public-key.jwk.json"
            note={pair.publicKeyJwk === '' ? '当前浏览器不支持导出 JWK。' : undefined}
          />
          <ResultBlock
            title="私钥 PEM（PKCS#8）"
            text={pair.privateKeyPem}
            id="priv-pem"
            copyLabel={label('priv-pem')}
            onCopy={copy}
            downloadName="private-key.pem"
          />
          <ResultBlock
            title="私钥 JWK"
            text={pair.privateKeyJwk}
            id="priv-jwk"
            copyLabel={label('priv-jwk')}
            onCopy={copy}
            downloadName="private-key.jwk.json"
            note={pair.privateKeyJwk === '' ? '当前浏览器不支持导出 JWK。' : undefined}
          />
        </>
      )}
    </section>
  );
}

/* ########################## 证书解析 ########################## */

function CertCard({
  index,
  result,
  now,
  copy,
  label
}: {
  index: number;
  result: CertResult;
  now: number;
  copy: (id: string, value: string) => void;
  label: (id: string, text?: string) => string;
}) {
  const cert = result.cert;
  if (!cert) {
    return (
      <div className={styles.cert}>
        <div className={styles.certHead}>
          <h3 className={styles.certTitle}>证书 {index + 1}</h3>
        </div>
        <p className="status error">解析失败：{result.error}</p>
      </div>
    );
  }

  const validity = describeValidity(cert.notBefore, cert.notAfter, now);
  const selfSignature = cert.selfSignature ?? 'unknown';

  return (
    <div className={styles.cert}>
      <div className={styles.certHead}>
        <h3 className={styles.certTitle}>
          证书 {index + 1} · {cert.subject.entries[0]?.value ?? '（无主题）'}
        </h3>
        <div className={styles.actions}>
          <button
            type="button"
            className="btn btn-small"
            onClick={() => copy(`pem-${index}`, cert.pem)}
          >
            {label(`pem-${index}`, '复制 PEM')}
          </button>
          <button
            type="button"
            className="btn btn-small"
            onClick={() => downloadBlob(`certificate-${index + 1}.pem`, cert.pem)}
          >
            下载 PEM
          </button>
        </div>
      </div>

      <div className="time-row">
        <span className={`time-label ${styles.label}`}>状态</span>
        <span className={styles.value}>
          <span className={validity.state === 'valid' ? 'ip-detail' : 'ip-detail is-hit'}>
            {validity.text}
          </span>
        </span>
      </div>

      <Field name="主题">{cert.subject.text || '（空）'}</Field>
      <Field name="颁发者">{cert.issuer.text || '（空）'}</Field>
      <Field name="有效期">
        {formatCertTime(cert.notBefore)} 起
        <br />
        {formatCertTime(cert.notAfter)} 止
      </Field>
      <Field name="版本">{cert.version}</Field>
      <Field name="序列号" mono>
        {cert.serial}
      </Field>
      <Field name="签名算法">
        {cert.signatureAlgorithm}
        {cert.signatureAlgorithm === cert.signatureAlgorithmOid ? '' : `（${cert.signatureAlgorithmOid}）`}
      </Field>
      <Field name="公钥">
        {cert.publicKeyAlgorithm}
        {cert.publicKeyDetail === '' ? '' : ` · ${cert.publicKeyDetail}`}
      </Field>
      <Field name="基本约束">
        {cert.basicConstraints === null
          ? '未声明'
          : `CA：${cert.basicConstraints.isCa ? '是' : '否'}${
              cert.basicConstraints.pathLength === null
                ? ''
                : ` · 路径长度 ${cert.basicConstraints.pathLength}`
            }`}
      </Field>
      <Field name="密钥用法">
        {cert.keyUsage === null ? (
          '未声明'
        ) : cert.keyUsage.length === 0 ? (
          '无'
        ) : (
          <TagList items={cert.keyUsage} />
        )}
      </Field>
      <Field name="扩展密钥用法">
        {cert.extKeyUsage === null ? (
          '未声明'
        ) : cert.extKeyUsage.length === 0 ? (
          '无'
        ) : (
          <TagList items={cert.extKeyUsage} />
        )}
      </Field>
      <Field name="备用名称">
        {cert.subjectAltNames.length === 0 ? (
          '无'
        ) : (
          <TagList
            items={cert.subjectAltNames.map((entry) => `${SAN_LABELS[entry.type]}：${entry.value}`)}
          />
        )}
      </Field>
      <Field name="自签名">
        {cert.isSelfSigned
          ? `是 · ${SELF_SIGNATURE_WORDS[selfSignature]}`
          : '否（由颁发者签发，未验证签名链）'}
      </Field>

      <div className="time-row">
        <span className={`time-label ${styles.label}`}>SHA-1</span>
        <code className="time-value">{cert.sha1}</code>
        <button type="button" className="btn btn-small" onClick={() => copy(`sha1-${index}`, cert.sha1)}>
          {label(`sha1-${index}`)}
        </button>
      </div>
      <div className="time-row">
        <span className={`time-label ${styles.label}`}>SHA-256</span>
        <code className="time-value">{cert.sha256}</code>
        <button
          type="button"
          className="btn btn-small"
          onClick={() => copy(`sha256-${index}`, cert.sha256)}
        >
          {label(`sha256-${index}`)}
        </button>
      </div>

      <Field name="扩展">
        {cert.extensions.length === 0
          ? '无'
          : cert.extensions
              .map((extension) => `${extension.name}${extension.critical ? '（关键）' : ''}`)
              .join('、')}
      </Field>
      <p className="ip-note">证书共 {cert.derLength} 字节。</p>
    </div>
  );
}

function CertSection() {
  const { copy, label } = useCopy();
  const [text, setText] = useState('');
  const [results, setResults] = useState<CertResult[]>([]);
  const [fileName, setFileName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60000);
    return () => window.clearInterval(timer);
  }, []);

  async function parseText() {
    if (text.trim() === '') {
      setResults([]);
      setError('请先粘贴 PEM 证书，或上传证书文件。');
      return;
    }
    setBusy(true);
    setError('');
    try {
      setResults(await parseCertificatesFromText(text));
    } catch (cause) {
      setResults([]);
      setError(messageOf(cause, '证书解析失败。'));
    } finally {
      setBusy(false);
    }
  }

  async function handleFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    // 允许重复选择同一个文件
    event.target.value = '';
    if (!file) return;
    setBusy(true);
    setError('');
    setFileName(file.name);
    try {
      const buffer = await file.arrayBuffer();
      setResults(await parseCertificateFile(new Uint8Array(buffer)));
    } catch (cause) {
      setResults([]);
      setError(messageOf(cause, '证书解析失败。'));
    } finally {
      setBusy(false);
    }
  }

  function clear() {
    setText('');
    setResults([]);
    setFileName('');
    setError('');
  }

  return (
    <section className="time-card">
      <h2 className="time-title">证书解析</h2>

      <label className="upload">
        <input type="file" accept=".crt,.cer,.pem,.der" onChange={(event) => void handleFile(event)} />
        <span className="upload-title">点击选择证书文件</span>
        <span className="upload-hint">
          {fileName === '' ? '支持 .crt / .cer / .pem / .der，DER 按二进制读取' : fileName}
        </span>
      </label>

      <label className="field-block">
        或粘贴 PEM（可以包含多张证书）
        <textarea
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder="-----BEGIN CERTIFICATE-----"
          spellCheck={false}
        />
      </label>

      <div className="toolbar">
        <button type="button" className="btn btn-primary" onClick={() => void parseText()} disabled={busy}>
          {busy ? '正在解析…' : '解析'}
        </button>
        <button
          type="button"
          className="btn"
          onClick={clear}
          disabled={text === '' && results.length === 0 && fileName === ''}
        >
          清空
        </button>
      </div>

      {error !== '' && <p className="status error">{error}</p>}
      {results.length > 0 && (
        <p className="status ok">共解析出 {results.length} 张证书。</p>
      )}

      {results.map((result, index) => (
        <CertCard
          key={`${index}-${result.pem.length}`}
          index={index}
          result={result}
          now={now}
          copy={copy}
          label={label}
        />
      ))}
    </section>
  );
}

/* ########################## PGP ########################## */

function SignatureList({ signatures }: { signatures: PgpSignature[] }) {
  if (signatures.length === 0) {
    return <p className="ip-note">这条消息没有签名。</p>;
  }
  return (
    <ul className="ip-list">
      {signatures.map((signature, index) => (
        <li className="ip-row" key={`${signature.keyId}-${index}`}>
          <span className="ip-host">密钥 {signature.keyId}</span>
          <span className={signature.valid ? 'ip-text' : 'ip-error'}>{signature.message}</span>
        </li>
      ))}
    </ul>
  );
}

function PgpSection() {
  const { copy, label } = useCopy();

  // 生成密钥
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [genPassphrase, setGenPassphrase] = useState('');
  const [keyPair, setKeyPair] = useState<PgpKeyPair | null>(null);
  const [genBusy, setGenBusy] = useState(false);
  const [genError, setGenError] = useState('');

  // 自己的私钥与对方的公钥，加密、解密、签名、验签共用
  const [ownPrivateKey, setOwnPrivateKey] = useState('');
  const [ownPassphrase, setOwnPassphrase] = useState('');
  const [peerPublicKey, setPeerPublicKey] = useState('');

  // 加密
  const [plain, setPlain] = useState('');
  const [cipher, setCipher] = useState('');
  const [encBusy, setEncBusy] = useState(false);
  const [encError, setEncError] = useState('');

  // 解密
  const [cipherInput, setCipherInput] = useState('');
  const [decrypted, setDecrypted] = useState<PgpTextResult | null>(null);
  const [decBusy, setDecBusy] = useState(false);
  const [decError, setDecError] = useState('');

  // 签名
  const [signText, setSignText] = useState('');
  const [signed, setSigned] = useState('');
  const [signBusy, setSignBusy] = useState(false);
  const [signError, setSignError] = useState('');

  // 验签
  const [verifyInput, setVerifyInput] = useState('');
  const [verified, setVerified] = useState<PgpTextResult | null>(null);
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [verifyError, setVerifyError] = useState('');

  async function generate() {
    if (name.trim() === '' && email.trim() === '') {
      setKeyPair(null);
      setGenError('姓名和邮箱至少填写一项。');
      return;
    }
    if (email.trim() !== '' && !/^[^\s@]+@[^\s@]+$/.test(email.trim())) {
      setKeyPair(null);
      setGenError('邮箱格式不正确。');
      return;
    }
    setGenBusy(true);
    setGenError('');
    try {
      setKeyPair(await generatePgpKey(name, email, genPassphrase));
    } catch (cause) {
      setKeyPair(null);
      setGenError(messageOf(cause, '生成 PGP 密钥失败。'));
    } finally {
      setGenBusy(false);
    }
  }

  async function encrypt() {
    setEncBusy(true);
    setEncError('');
    try {
      setCipher(await pgpEncrypt(plain, peerPublicKey));
    } catch (cause) {
      setCipher('');
      setEncError(messageOf(cause, '加密失败。'));
    } finally {
      setEncBusy(false);
    }
  }

  async function decrypt() {
    setDecBusy(true);
    setDecError('');
    try {
      setDecrypted(await pgpDecrypt(cipherInput, ownPrivateKey, ownPassphrase));
    } catch (cause) {
      setDecrypted(null);
      setDecError(messageOf(cause, '解密失败。'));
    } finally {
      setDecBusy(false);
    }
  }

  async function sign() {
    setSignBusy(true);
    setSignError('');
    try {
      setSigned(await pgpSign(signText, ownPrivateKey, ownPassphrase));
    } catch (cause) {
      setSigned('');
      setSignError(messageOf(cause, '签名失败。'));
    } finally {
      setSignBusy(false);
    }
  }

  async function verify() {
    setVerifyBusy(true);
    setVerifyError('');
    try {
      setVerified(await pgpVerify(verifyInput, peerPublicKey));
    } catch (cause) {
      setVerified(null);
      setVerifyError(messageOf(cause, '验签失败。'));
    } finally {
      setVerifyBusy(false);
    }
  }

  return (
    <section className="time-card">
      <h2 className="time-title">PGP 密钥生成</h2>
      <p className="ip-note">
        私钥和口令只保存在当前页面的内存里，刷新或关闭页面就会消失，请先下载备份。
      </p>

      <div className="form-grid">
        <label className="field-block">
          姓名
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="例如 张三"
            autoComplete="off"
          />
        </label>
        <label className="field-block">
          邮箱
          <input
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="name@example.com"
            autoComplete="off"
          />
        </label>
        <label className="field-block field-wide">
          口令（可留空，留空则私钥不加密）
          <input
            type="password"
            value={genPassphrase}
            onChange={(event) => setGenPassphrase(event.target.value)}
            autoComplete="new-password"
          />
        </label>
      </div>

      <div className="toolbar">
        <button type="button" className="btn btn-primary" onClick={() => void generate()} disabled={genBusy}>
          {genBusy ? '正在生成…' : '生成 PGP 密钥'}
        </button>
        {keyPair && (
          <button type="button" className="btn btn-danger" onClick={() => setKeyPair(null)}>
            清除密钥
          </button>
        )}
      </div>

      {genError !== '' && <p className="status error">{genError}</p>}

      {keyPair && (
        <>
          <div className="time-row">
            <span className={`time-label ${styles.label}`}>指纹</span>
            <code className="time-value">{keyPair.fingerprint}</code>
            <button type="button" className="btn btn-small" onClick={() => copy('pgp-fp', keyPair.fingerprint)}>
              {label('pgp-fp')}
            </button>
          </div>
          <div className="time-row">
            <span className={`time-label ${styles.label}`}>密钥 ID</span>
            <code className="time-value">{keyPair.keyId}</code>
          </div>
          <div className="time-row">
            <span className={`time-label ${styles.label}`}>用户 ID</span>
            <span className={styles.value}>{keyPair.userIds.join('、') || '（无）'}</span>
          </div>

          <div className="toolbar">
            <button
              type="button"
              className="btn btn-small"
              onClick={() => {
                setOwnPrivateKey(keyPair.privateKey);
                setOwnPassphrase(genPassphrase);
              }}
            >
              填入「自己的私钥」
            </button>
            <button type="button" className="btn btn-small" onClick={() => setPeerPublicKey(keyPair.publicKey)}>
              填入「对方的公钥」（自己给自己加密时用）
            </button>
          </div>

          <p className={styles.danger}>私钥只在本地生成，不要泄露给任何人。</p>

          <ResultBlock
            title="公钥"
            text={keyPair.publicKey}
            id="pgp-pub"
            copyLabel={label('pgp-pub')}
            onCopy={copy}
            downloadName="pgp-public-key.asc"
          />
          <ResultBlock
            title="私钥"
            text={keyPair.privateKey}
            id="pgp-priv"
            copyLabel={label('pgp-priv')}
            onCopy={copy}
            downloadName="pgp-private-key.asc"
          />
          <ResultBlock
            title="吊销证书"
            text={keyPair.revocationCertificate}
            id="pgp-revoke"
            copyLabel={label('pgp-revoke')}
            onCopy={copy}
            downloadName="pgp-revocation.asc"
            note="私钥泄露时用它在其他设备上吊销这把密钥，请和私钥分开保管。"
          />
        </>
      )}

      <div className={styles.block}>
        <h2 className="time-title">密钥材料</h2>
        <div className="form-grid">
          <label className="field-block field-wide">
            自己的私钥
            <textarea
              className={styles.keybox}
              value={ownPrivateKey}
              onChange={(event) => setOwnPrivateKey(event.target.value)}
              placeholder="-----BEGIN PGP PRIVATE KEY BLOCK-----"
              spellCheck={false}
            />
          </label>
          <label className="field-block field-wide">
            私钥口令（私钥没有口令时留空）
            <input
              type="password"
              value={ownPassphrase}
              onChange={(event) => setOwnPassphrase(event.target.value)}
              autoComplete="off"
            />
          </label>
          <label className="field-block field-wide">
            对方的公钥
            <textarea
              className={styles.keybox}
              value={peerPublicKey}
              onChange={(event) => setPeerPublicKey(event.target.value)}
              placeholder="-----BEGIN PGP PUBLIC KEY BLOCK-----"
              spellCheck={false}
            />
          </label>
        </div>
      </div>

      <div className={styles.block}>
        <h2 className="time-title">用对方公钥加密</h2>
        <label className="field-block">
          明文
          <textarea
            className={styles.keybox}
            value={plain}
            onChange={(event) => setPlain(event.target.value)}
            spellCheck={false}
          />
        </label>
        <div className="toolbar">
          <button type="button" className="btn btn-primary" onClick={() => void encrypt()} disabled={encBusy}>
            {encBusy ? '正在加密…' : '加密'}
          </button>
        </div>
        {encError !== '' && <p className="status error">{encError}</p>}
        {cipher !== '' && (
          <ResultBlock
            title="密文"
            text={cipher}
            id="pgp-cipher"
            copyLabel={label('pgp-cipher')}
            onCopy={copy}
            downloadName="message.pgp.asc"
          />
        )}
      </div>

      <div className={styles.block}>
        <h2 className="time-title">用自己的私钥解密</h2>
        <label className="field-block">
          密文
          <textarea
            className={styles.keybox}
            value={cipherInput}
            onChange={(event) => setCipherInput(event.target.value)}
            placeholder="-----BEGIN PGP MESSAGE-----"
            spellCheck={false}
          />
        </label>
        <div className="toolbar">
          <button type="button" className="btn btn-primary" onClick={() => void decrypt()} disabled={decBusy}>
            {decBusy ? '正在解密…' : '解密'}
          </button>
        </div>
        {decError !== '' && <p className="status error">{decError}</p>}
        {decrypted && (
          <>
            <SignatureList signatures={decrypted.signatures} />
            <ResultBlock
              title="明文"
              text={decrypted.text}
              id="pgp-plain"
              copyLabel={label('pgp-plain')}
              onCopy={copy}
              downloadName="message.txt"
            />
          </>
        )}
      </div>

      <div className={styles.block}>
        <h2 className="time-title">对文本签名</h2>
        <label className="field-block">
          要签名的文本
          <textarea
            className={styles.keybox}
            value={signText}
            onChange={(event) => setSignText(event.target.value)}
            spellCheck={false}
          />
        </label>
        <div className="toolbar">
          <button type="button" className="btn btn-primary" onClick={() => void sign()} disabled={signBusy}>
            {signBusy ? '正在签名…' : '签名'}
          </button>
        </div>
        {signError !== '' && <p className="status error">{signError}</p>}
        {signed !== '' && (
          <ResultBlock
            title="带签名的消息"
            text={signed}
            id="pgp-signed"
            copyLabel={label('pgp-signed')}
            onCopy={copy}
            downloadName="message.signed.asc"
            note="签名是明文附在原文上的，对方需要用你的公钥验证。"
          />
        )}
      </div>

      <div className={styles.block}>
        <h2 className="time-title">用对方公钥验签</h2>
        <label className="field-block">
          带签名的消息
          <textarea
            className={styles.keybox}
            value={verifyInput}
            onChange={(event) => setVerifyInput(event.target.value)}
            placeholder="-----BEGIN PGP SIGNED MESSAGE-----"
            spellCheck={false}
          />
        </label>
        <div className="toolbar">
          <button type="button" className="btn btn-primary" onClick={() => void verify()} disabled={verifyBusy}>
            {verifyBusy ? '正在验签…' : '验签'}
          </button>
        </div>
        {verifyError !== '' && <p className="status error">{verifyError}</p>}
        {verified && (
          <>
            <SignatureList signatures={verified.signatures} />
            <ResultBlock
              title="原文"
              text={verified.text}
              id="pgp-verified"
              copyLabel={label('pgp-verified')}
              onCopy={copy}
              downloadName="message.verified.txt"
            />
          </>
        )}
      </div>
    </section>
  );
}

/* ########################## CSR ########################## */

const SELF_SIGN_LABELS = {
  valid: '签名有效',
  invalid: '签名无效',
  unknown: '无法验证（浏览器不支持该签名算法）'
} as const;

function safeFileName(text: string, fallback: string): string {
  const name = text
    .trim()
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return name === '' ? fallback : name;
}

function CsrSection() {
  const { copy, label } = useCopy();
  const [keyKind, setKeyKind] = useState<CsrKeyKind>('rsa-2048');
  const [subject, setSubject] = useState<CsrSubjectInput>({
    commonName: '',
    organization: '',
    organizationalUnit: '',
    country: '',
    state: '',
    locality: '',
    email: ''
  });
  const [dnsText, setDnsText] = useState('');
  const [ipText, setIpText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<GeneratedCsr | null>(null);

  const [csrText, setCsrText] = useState('');
  const [fileName, setFileName] = useState('');
  const [parseBusy, setParseBusy] = useState(false);
  const [parseError, setParseError] = useState('');
  const [info, setInfo] = useState<CsrInfo | null>(null);

  const baseName = safeFileName(subject.commonName, 'request');

  function updateSubject(field: keyof CsrSubjectInput, value: string) {
    setSubject((current) => ({ ...current, [field]: value }));
  }

  async function generate() {
    if (busy) return;
    setBusy(true);
    setError('');
    setResult(null);
    try {
      const dnsNames = dnsText.split(/[\s,，]+/).filter((item) => item.trim() !== '');
      const ipAddresses = ipText.split(/[\s,，]+/).filter((item) => item.trim() !== '');
      setResult(await generateCsr({ keyKind, subject, dnsNames, ipAddresses }));
    } catch (cause) {
      setError(messageOf(cause, '生成 CSR 失败。'));
    } finally {
      setBusy(false);
    }
  }

  async function parseText() {
    if (csrText.trim() === '') {
      setInfo(null);
      setParseError('请先粘贴 CSR，或上传 CSR 文件。');
      return;
    }
    setParseBusy(true);
    setParseError('');
    try {
      setInfo(await parseCsrFromText(csrText));
    } catch (cause) {
      setInfo(null);
      setParseError(messageOf(cause, 'CSR 解析失败。'));
    } finally {
      setParseBusy(false);
    }
  }

  async function handleFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setParseBusy(true);
    setParseError('');
    setFileName(file.name);
    try {
      const buffer = await file.arrayBuffer();
      setInfo(await parseCsrFile(new Uint8Array(buffer)));
    } catch (cause) {
      setInfo(null);
      setParseError(messageOf(cause, 'CSR 解析失败。'));
    } finally {
      setParseBusy(false);
    }
  }

  return (
    <>
      <section className="time-card">
        <h2 className="time-title">生成 CSR（PKCS#10）</h2>
        <div className="form-grid">
          <label className="field-block">
            密钥类型
            <select value={keyKind} onChange={(event) => setKeyKind(event.target.value as CsrKeyKind)}>
              {CSR_KEY_KINDS.map((item) => (
                <option key={item.kind} value={item.kind}>
                  {item.label} — {item.note}
                </option>
              ))}
            </select>
          </label>
          <label className="field-block">
            常用名称 CN
            <input
              value={subject.commonName}
              onChange={(event) => updateSubject('commonName', event.target.value)}
              placeholder="例如 example.com 或 张三"
              spellCheck={false}
            />
          </label>
          <label className="field-block">
            组织 O
            <input
              value={subject.organization}
              onChange={(event) => updateSubject('organization', event.target.value)}
              placeholder="例如 Example Inc."
              spellCheck={false}
            />
          </label>
          <label className="field-block">
            部门 OU
            <input
              value={subject.organizationalUnit}
              onChange={(event) => updateSubject('organizationalUnit', event.target.value)}
              placeholder="例如 IT"
              spellCheck={false}
            />
          </label>
          <label className="field-block">
            国家 C
            <input
              value={subject.country}
              onChange={(event) => updateSubject('country', event.target.value)}
              placeholder="两位代码，例如 CN"
              maxLength={2}
              spellCheck={false}
            />
          </label>
          <label className="field-block">
            省 / 州 ST
            <input
              value={subject.state}
              onChange={(event) => updateSubject('state', event.target.value)}
              placeholder="例如 Shanghai"
              spellCheck={false}
            />
          </label>
          <label className="field-block">
            城市 L
            <input
              value={subject.locality}
              onChange={(event) => updateSubject('locality', event.target.value)}
              placeholder="例如 Shanghai"
              spellCheck={false}
            />
          </label>
          <label className="field-block">
            邮箱
            <input
              value={subject.email}
              onChange={(event) => updateSubject('email', event.target.value)}
              placeholder="例如 admin@example.com"
              spellCheck={false}
            />
          </label>
          <label className="field-block">
            域名 SAN（每行一个）
            <textarea
              className={styles.keybox}
              value={dnsText}
              onChange={(event) => setDnsText(event.target.value)}
              placeholder={'example.com\nwww.example.com'}
              spellCheck={false}
            />
          </label>
          <label className="field-block">
            IP SAN（每行一个）
            <textarea
              className={styles.keybox}
              value={ipText}
              onChange={(event) => setIpText(event.target.value)}
              placeholder={'203.0.113.10\n2001:db8::1'}
              spellCheck={false}
            />
          </label>
        </div>
        <div className="toolbar">
          <button type="button" className="btn btn-primary" onClick={() => void generate()} disabled={busy}>
            {busy ? '正在生成密钥与 CSR…' : '生成 CSR'}
          </button>
        </div>
        {error !== '' && (
          <p className="status error" role="status">
            {error}
          </p>
        )}
        <p className="ip-note">
          密钥对由浏览器 WebCrypto 在本地生成，CSR 用私钥自签名；私钥、CSR 都不会上传，也不会保存，刷新页面即清空。请复制或下载私钥并妥善保管，申请证书时只需提交 CSR。
        </p>
      </section>

      {result && (
        <section className="time-card">
          <h2 className="time-title">生成结果</h2>
          <p className="status ok" role="status">
            已生成 {result.keyLabel} 的 CSR。
          </p>
          <p className={styles.danger}>私钥只存在于本页内存中，请立即保存，不要泄露给任何人。</p>
          <ResultBlock
            title="CSR（提交给 CA）"
            text={result.csrPem}
            id="csr-pem"
            copyLabel={label('csr-pem')}
            onCopy={copy}
            downloadName={`${baseName}.csr`}
          />
          <ResultBlock
            title="私钥 PEM（PKCS#8）"
            text={result.privateKeyPem}
            id="csr-key"
            copyLabel={label('csr-key')}
            onCopy={copy}
            downloadName={`${baseName}-key.pem`}
          />
          <ResultBlock
            title="公钥 PEM（SPKI）"
            text={result.publicKeyPem}
            id="csr-pub"
            copyLabel={label('csr-pub')}
            onCopy={copy}
            downloadName={`${baseName}-public.pem`}
          />
        </section>
      )}

      <section className="time-card">
        <h2 className="time-title">解析 CSR</h2>
        <label className="upload">
          <input type="file" accept=".csr,.pem,.req,.der" onChange={(event) => void handleFile(event)} />
          <span className="upload-title">点击选择 CSR 文件</span>
          <span className="upload-hint">
            {fileName === '' ? '支持 .csr / .pem / .req / .der' : fileName}
          </span>
        </label>
        <label className="field-block">
          或粘贴 PEM / Base64 文本
          <textarea
            className={styles.keybox}
            value={csrText}
            onChange={(event) => setCsrText(event.target.value)}
            placeholder="-----BEGIN CERTIFICATE REQUEST-----"
            spellCheck={false}
          />
        </label>
        <div className="toolbar">
          <button type="button" className="btn btn-primary" onClick={() => void parseText()} disabled={parseBusy}>
            {parseBusy ? '正在解析…' : '解析 CSR'}
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => {
              setCsrText('');
              setInfo(null);
              setFileName('');
              setParseError('');
            }}
          >
            清空
          </button>
        </div>
        {parseError !== '' && (
          <p className="status error" role="status">
            {parseError}
          </p>
        )}
        {info && (
          <>
            <p className="status ok" role="status">
              CSR 解析成功，自签名校验：{SELF_SIGN_LABELS[info.selfSignature]}。
            </p>
            <Field name="版本" mono>
              {info.version}
            </Field>
            <Field name="主题">{info.subject.text || '（空）'}</Field>
            <Field name="公钥" mono>
              {info.publicKeyAlgorithm} {info.publicKeyDetail}
            </Field>
            <Field name="签名算法" mono>
              {info.signatureAlgorithm}
            </Field>
            <Field name="DNS 名称">
              {info.dnsNames.length === 0 ? '（无）' : <TagList items={info.dnsNames} />}
            </Field>
            <Field name="IP 地址">
              {info.ipAddresses.length === 0 ? '（无）' : <TagList items={info.ipAddresses} />}
            </Field>
            {info.otherSans.length > 0 && (
              <Field name="其他 SAN">
                <TagList items={info.otherSans} />
              </Field>
            )}
            <Field name="DER 大小" mono>
              {info.derLength} 字节
            </Field>
            <Field name="SHA-256" mono>
              {info.sha256}
            </Field>
            <ResultBlock
              title="CSR PEM"
              text={info.pem}
              id="parsed-csr"
              copyLabel={label('parsed-csr')}
              onCopy={copy}
              downloadName="request.csr"
            />
          </>
        )}
      </section>
    </>
  );
}

/* ########################## PEM 与 SSH ########################## */

const PEM_LABELS = [
  'CERTIFICATE',
  'CERTIFICATE REQUEST',
  'PUBLIC KEY',
  'PRIVATE KEY',
  'RSA PRIVATE KEY',
  'EC PRIVATE KEY'
];

const SSH_SAMPLE =
  'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIF4uu8STbB27EZd5okJ0UI4t9kguVso6VDWw2JNWa4jt example@mask47631.github.io';

function PemToolsSection() {
  const { copy, label } = useCopy();
  const [mode, setMode] = useState<'pemToDer' | 'derToPem'>('pemToDer');
  const [pemText, setPemText] = useState('');
  const [derText, setDerText] = useState('');
  const [derFormat, setDerFormat] = useState<'hex' | 'base64'>('hex');
  const [pemLabel, setPemLabel] = useState('CERTIFICATE');

  const pemResult = useMemo(() => {
    if (pemText.trim() === '') return { blocks: [] as ReturnType<typeof parsePemBlocks>, error: '' };
    try {
      const blocks = parsePemBlocks(pemText);
      if (blocks.length === 0) {
        return {
          blocks: [] as ReturnType<typeof parsePemBlocks>,
          error: '没有找到 PEM 块，请粘贴包含 -----BEGIN …----- 与 -----END …----- 的完整内容。'
        };
      }
      return { blocks, error: '' };
    } catch (cause) {
      return { blocks: [] as ReturnType<typeof parsePemBlocks>, error: messageOf(cause, 'PEM 解析失败。') };
    }
  }, [pemText]);

  const derResult = useMemo(() => {
    if (derText.trim() === '') return { pem: '', hex: '', error: '', size: 0 };
    try {
      const bytes = derFormat === 'hex' ? hexToBytes(derText) : base64ToBytes(derText);
      if (bytes.length === 0) return { pem: '', hex: '', error: '解码后的内容为空。', size: 0 };
      const name = pemLabel.trim() === '' ? 'CERTIFICATE' : pemLabel.trim().toUpperCase();
      return {
        pem: bytesToPem(name, bytes),
        hex: bytesToHex(bytes),
        error: '',
        size: bytes.length
      };
    } catch (cause) {
      return { pem: '', hex: '', error: messageOf(cause, '转换失败。'), size: 0 };
    }
  }, [derText, derFormat, pemLabel]);

  return (
    <section className="time-card">
      <h2 className="time-title">PEM ↔ DER 互转</h2>
      <div className="toolbar" role="group" aria-label="转换方向">
        <button
          type="button"
          className={mode === 'pemToDer' ? 'btn is-on' : 'btn'}
          aria-pressed={mode === 'pemToDer'}
          onClick={() => setMode('pemToDer')}
        >
          PEM 转 DER
        </button>
        <button
          type="button"
          className={mode === 'derToPem' ? 'btn is-on' : 'btn'}
          aria-pressed={mode === 'derToPem'}
          onClick={() => setMode('derToPem')}
        >
          DER 转 PEM
        </button>
      </div>

      {mode === 'pemToDer' ? (
        <>
          <label className="field-block">
            粘贴 PEM（证书、CSR、公钥或私钥均可，支持多个块）
            <textarea
              className={styles.keybox}
              value={pemText}
              onChange={(event) => setPemText(event.target.value)}
              placeholder="-----BEGIN CERTIFICATE-----"
              spellCheck={false}
            />
          </label>
          {pemResult.error !== '' && (
            <p className="status error" role="status">
              {pemResult.error}
            </p>
          )}
          {pemResult.blocks.map((block, index) => {
            const base64 = bytesToBase64(block.der);
            const hex = bytesToHex(block.der);
            return (
              <div className={styles.cert} key={`${block.label}-${index}`}>
                <div className={styles.certHead}>
                  <h3 className={styles.certTitle}>
                    {block.label} · {block.der.length} 字节
                  </h3>
                  <div className={styles.actions}>
                    <button
                      type="button"
                      className="btn btn-small"
                      onClick={() => void copy(`pem-b64-${index}`, base64)}
                    >
                      {label(`pem-b64-${index}`, '复制 Base64')}
                    </button>
                    <button
                      type="button"
                      className="btn btn-small"
                      onClick={() => void copy(`pem-hex-${index}`, hex)}
                    >
                      {label(`pem-hex-${index}`, '复制十六进制')}
                    </button>
                    <button
                      type="button"
                      className="btn btn-small"
                      onClick={() =>
                        downloadBlob(
                          `${safeFileName(block.label.toLowerCase(), 'data')}.der`,
                          block.der,
                          'application/octet-stream'
                        )
                      }
                    >
                      下载 .der
                    </button>
                  </div>
                </div>
                <label className="field-block">
                  DER（Base64）
                  <textarea className={styles.keybox} value={base64} readOnly spellCheck={false} />
                </label>
                <label className="field-block">
                  DER（十六进制）
                  <textarea className={styles.keybox} value={hex} readOnly spellCheck={false} />
                </label>
              </div>
            );
          })}
          <p className="ip-note">PEM 是 Base64 编码的 DER 加上首尾标记；DER 是二进制 ASN.1 编码。互转不会校验内容是否合法。</p>
        </>
      ) : (
        <>
          <div className="form-grid">
            <label className="field-block">
              DER 输入格式
              <select value={derFormat} onChange={(event) => setDerFormat(event.target.value as 'hex' | 'base64')}>
                <option value="hex">十六进制（可含空格、冒号、0x）</option>
                <option value="base64">Base64</option>
              </select>
            </label>
            <label className="field-block">
              PEM 首尾标记
              <input
                value={pemLabel}
                onChange={(event) => setPemLabel(event.target.value)}
                list="pem-label-options"
                spellCheck={false}
              />
              <datalist id="pem-label-options">
                {PEM_LABELS.map((item) => (
                  <option key={item} value={item} />
                ))}
              </datalist>
            </label>
          </div>
          <label className="field-block">
            粘贴 DER 内容
            <textarea
              className={styles.keybox}
              value={derText}
              onChange={(event) => setDerText(event.target.value)}
              placeholder={derFormat === 'hex' ? '例如 30 82 01 0A 02 82 01 01 00 …' : '例如 MIIBIjANBgkqhkiG9w0BAQEF…'}
              spellCheck={false}
            />
          </label>
          {derResult.error !== '' && (
            <p className="status error" role="status">
              {derResult.error}
            </p>
          )}
          {derResult.pem !== '' && (
            <>
              <p className="status ok" role="status">
                已转换成 PEM，共 {derResult.size} 字节。
              </p>
              <ResultBlock
                title={`PEM（${pemLabel.trim().toUpperCase() || 'CERTIFICATE'}）`}
                text={derResult.pem}
                id="pem-output"
                copyLabel={label('pem-output')}
                onCopy={copy}
                downloadName={`${safeFileName(pemLabel.toLowerCase(), 'output')}.pem`}
              />
            </>
          )}
        </>
      )}
    </section>
  );
}

function SshKeySection() {
  const { copy, label } = useCopy();
  const [text, setText] = useState(SSH_SAMPLE);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{
    keys: SshKeyInfo[];
    errors: Array<{ line: number; message: string }>;
  }>({ keys: [], errors: [] });

  useEffect(() => {
    let cancelled = false;
    if (text.trim() === '') {
      setResult({ keys: [], errors: [] });
      setBusy(false);
      return;
    }
    setBusy(true);
    parseSshPublicKeyText(text).then((value) => {
      if (cancelled) return;
      setResult(value);
      setBusy(false);
    });
    return () => {
      cancelled = true;
    };
  }, [text]);

  return (
    <section className="time-card">
      <h2 className="time-title">SSH 公钥指纹</h2>
      <label className="field-block">
        粘贴 OpenSSH 公钥（authorized_keys 格式，可多行）
        <textarea
          className={styles.keybox}
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder="ssh-ed25519 AAAAC3NzaC1lZDI1NTE5… user@host"
          spellCheck={false}
        />
      </label>
      <div className="toolbar">
        <button type="button" className="btn" onClick={() => setText(SSH_SAMPLE)}>
          填入示例
        </button>
        <button type="button" className="btn" onClick={() => setText('')}>
          清空
        </button>
      </div>

      {busy && <p className="status">正在计算指纹…</p>}

      {!busy && text.trim() !== '' && result.keys.length === 0 && result.errors.length === 0 && (
        <p className="status">没有可解析的公钥行。</p>
      )}

      {result.errors.map((item) => (
        <p className="status error" key={`${item.line}-${item.message}`}>
          第 {item.line} 行：{item.message}
        </p>
      ))}

      {result.keys.length > 0 && (
        <>
          <p className="status ok" role="status">
            共解析出 {result.keys.length} 个公钥。
          </p>
          <ul className="ip-list">
            {result.keys.map((key, index) => (
              <li className="ip-group" key={`${key.sha256}-${index}`}>
                <div className="time-row">
                  <span className={`time-label ${styles.label}`}>类型</span>
                  <span className={styles.value}>
                    {key.type}
                    {key.bits === null ? '' : ` · ${key.bits} 位`}
                    {key.comment === '' ? '' : ` · ${key.comment}`}
                  </span>
                </div>
                <div className="time-row">
                  <span className={`time-label ${styles.label}`}>SHA256</span>
                  <code className="time-value">{key.sha256}</code>
                  <button
                    type="button"
                    className="btn btn-small"
                    onClick={() => void copy(`ssh-sha-${index}`, key.sha256)}
                  >
                    {label(`ssh-sha-${index}`)}
                  </button>
                </div>
                <div className="time-row">
                  <span className={`time-label ${styles.label}`}>MD5</span>
                  <code className="time-value">{key.md5}</code>
                  <button
                    type="button"
                    className="btn btn-small"
                    onClick={() => void copy(`ssh-md5-${index}`, key.md5)}
                  >
                    {label(`ssh-md5-${index}`)}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
      <p className="ip-note">
        SHA256 指纹与 <code>ssh-keygen -lf ~/.ssh/id_ed25519.pub</code> 的输出一致（带 SHA256: 前缀）；MD5 指纹是旧版 OpenSSH 的展示方式。解析与计算都在浏览器本地完成，公钥不会上传。
      </p>
    </section>
  );
}

function PemAndSshTab() {
  return (
    <>
      <PemToolsSection />
      <SshKeySection />
    </>
  );
}

export default function Keys() {
  usePageTitle('密钥与证书');

  const [tab, setTab] = useState<Tab>('totp');

  return (
    <Layout>
      <h1 className="page-title">密钥与证书</h1>
      <p className="lead">
        生成密钥对与 CSR、解析证书和 CSR、计算动态口令、转换 PEM / DER、计算 SSH 公钥指纹，以及 PGP 加解密和签名。密钥与证书只在浏览器本地处理，不上传、不保存，关闭页面后不会留下任何数据。
      </p>

      <div className="toolbar">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            className={tab === item.id ? 'btn is-on' : 'btn'}
            aria-pressed={tab === item.id}
            onClick={() => setTab(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* 各模块保持挂载，切换标签时不丢失已填写的内容 */}
      <div hidden={tab !== 'totp'}>
        <TotpSection />
      </div>
      <div hidden={tab !== 'keys'}>
        <KeyPairSection />
      </div>
      <div hidden={tab !== 'cert'}>
        <CertSection />
      </div>
      <div hidden={tab !== 'csr'}>
        <CsrSection />
      </div>
      <div hidden={tab !== 'pem'}>
        <PemAndSshTab />
      </div>
      <div hidden={tab !== 'pgp'}>
        <PgpSection />
      </div>
    </Layout>
  );
}
