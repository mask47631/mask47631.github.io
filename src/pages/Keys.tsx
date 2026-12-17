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

type Tab = 'totp' | 'keys' | 'cert' | 'pgp';

const TABS: { id: Tab; label: string }[] = [
  { id: 'totp', label: '动态口令' },
  { id: 'keys', label: '密钥对生成' },
  { id: 'cert', label: '证书解析' },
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

export default function Keys() {
  usePageTitle('密钥与证书');

  const [tab, setTab] = useState<Tab>('totp');

  return (
    <Layout>
      <h1 className="page-title">密钥与证书</h1>
      <p className="lead">
        生成密钥对、解析证书、计算动态口令，以及 PGP 加解密和签名。密钥与证书只在浏览器本地处理，不上传、不保存，关闭页面后不会留下任何数据。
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
      <div hidden={tab !== 'pgp'}>
        <PgpSection />
      </div>
    </Layout>
  );
}
