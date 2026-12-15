import { useState, type ChangeEvent, type FormEvent } from 'react';
import { DEFAULT_TERM, newId } from '../../lib/shell/storage';
import type { AuthMethod, ServerInfo, ServerSecret } from '../../lib/shell/types';
import Modal from './Modal';

export type ServerDialogResult = {
  server: ServerInfo;
  /** 用户填写的凭据；没有填写时为 null */
  secret: ServerSecret | null;
  remember: boolean;
  /** 保存后立即连接 */
  connect: boolean;
};

type Props = {
  mode: 'add' | 'edit' | 'connect';
  server: ServerInfo | null;
  /** 这台服务器已经保存了凭据 */
  hasSecret: boolean;
  vaultSupported: boolean;
  onSubmit: (result: ServerDialogResult) => void;
  onClose: () => void;
};

const AUTH_OPTIONS: Array<[AuthMethod, string]> = [
  ['password', '密码'],
  ['key', '私钥'],
  ['agent', 'SSH 代理（网关所在机器）'],
  ['keyboard', '键盘交互（连接时提问）']
];

const TERM_OPTIONS = ['xterm-256color', 'xterm', 'vt100', 'linux'];

export default function ServerDialog({ mode, server, hasSecret, vaultSupported, onSubmit, onClose }: Props) {
  const [name, setName] = useState(server?.name ?? '');
  const [host, setHost] = useState(server?.host ?? '');
  const [port, setPort] = useState(String(server?.port ?? 22));
  const [username, setUsername] = useState(server?.username ?? '');
  const [auth, setAuth] = useState<AuthMethod>(server?.auth ?? 'password');
  const [password, setPassword] = useState('');
  const [privateKey, setPrivateKey] = useState('');
  const [passphrase, setPassphrase] = useState('');
  const [group, setGroup] = useState(server?.group ?? '');
  const [note, setNote] = useState(server?.note ?? '');
  const [term, setTerm] = useState(server?.term ?? DEFAULT_TERM);
  const [startup, setStartup] = useState(server?.startup ?? '');
  const [remember, setRemember] = useState(server?.remember ?? false);
  const [error, setError] = useState('');

  const connecting = mode === 'connect';
  const usesPassword = auth === 'password' || auth === 'keyboard';
  const canRemember = auth !== 'agent';

  async function readKeyFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      setPrivateKey(await file.text());
    } catch {
      setError('读取私钥文件失败。');
    }
  }

  function submit(connect: boolean) {
    const cleanHost = host.trim();
    const cleanUser = username.trim();
    const portNumber = Number(port);
    if (!cleanHost || /\s/.test(cleanHost)) {
      setError('请填写主机地址。');
      return;
    }
    if (!cleanUser) {
      setError('请填写用户名。');
      return;
    }
    if (!Number.isInteger(portNumber) || portNumber < 1 || portNumber > 65535) {
      setError('端口必须是 1 到 65535 之间的整数。');
      return;
    }

    let secret: ServerSecret | null = null;
    if (usesPassword && password) secret = { password };
    if (auth === 'key' && privateKey.trim()) {
      secret = { privateKey: privateKey.trim(), passphrase: passphrase || undefined };
    }
    if (connecting && (auth === 'password' || auth === 'key') && !secret) {
      setError(auth === 'key' ? '请粘贴私钥内容。' : '请填写密码。');
      return;
    }
    // 没有凭据可存时，"记住"没有意义
    const keep = canRemember && remember && (secret !== null || hasSecret);
    onSubmit({
      server: {
        id: server?.id ?? newId(),
        name: name.trim() || cleanHost,
        host: cleanHost,
        port: portNumber,
        username: cleanUser,
        auth,
        group: group.trim(),
        note: note.trim(),
        term,
        startup,
        remember: keep
      },
      secret,
      remember: keep,
      connect
    });
  }

  const title = mode === 'add' ? '添加服务器' : mode === 'edit' ? '编辑服务器' : `连接 ${server?.name ?? ''}`;

  return (
    <Modal title={title} wide={!connecting} onClose={onClose}>
      <form
        className="form-grid"
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          submit(mode !== 'edit');
        }}
      >
        {!connecting && (
          <>
            <label className="field-block">
              名称
              <input
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="留空则用主机地址"
              />
            </label>
            <label className="field-block">
              主机
              <input
                value={host}
                onChange={(event) => setHost(event.target.value)}
                placeholder="192.168.1.10 或 example.com"
                spellCheck={false}
                autoCapitalize="off"
              />
            </label>
            <label className="field-block">
              端口
              <input value={port} onChange={(event) => setPort(event.target.value)} inputMode="numeric" />
            </label>
            <label className="field-block">
              用户名
              <input
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                placeholder="root"
                spellCheck={false}
                autoCapitalize="off"
              />
            </label>
          </>
        )}

        <label className="field-block field-wide">
          认证方式
          <select
            value={auth}
            onChange={(event) => setAuth(event.target.value as AuthMethod)}
            disabled={connecting}
          >
            {AUTH_OPTIONS.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>

        {usesPassword && (
          <label className="field-block field-wide">
            {auth === 'keyboard' ? '密码（可选，连接时自动填写第一道密码提示）' : '密码'}
            <input
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder={hasSecret ? '已保存，留空则不修改' : ''}
              autoComplete="off"
              autoFocus={connecting}
            />
          </label>
        )}

        {auth === 'key' && (
          <>
            <label className="field-block field-wide">
              私钥
              <textarea
                className="key-text"
                value={privateKey}
                onChange={(event) => setPrivateKey(event.target.value)}
                rows={5}
                spellCheck={false}
                placeholder={hasSecret ? '已保存，留空则不修改' : '-----BEGIN OPENSSH PRIVATE KEY-----'}
              />
              <span className="field-hint">
                支持 OpenSSH、PEM 格式的 RSA、ED25519、ECDSA 私钥。
                <label className="link-button">
                  从文件读取
                  <input type="file" onChange={readKeyFile} hidden />
                </label>
              </span>
            </label>
            <label className="field-block field-wide">
              私钥密码
              <input
                type="password"
                value={passphrase}
                onChange={(event) => setPassphrase(event.target.value)}
                placeholder="私钥没有密码时留空"
                autoComplete="off"
              />
            </label>
          </>
        )}

        {auth === 'agent' && (
          <p className="field-hint field-wide">使用网关所在机器上正在运行的 SSH 代理（SSH_AUTH_SOCK）。</p>
        )}

        {canRemember && (
          <label className="shell-check field-wide">
            <input
              type="checkbox"
              checked={remember}
              onChange={(event) => setRemember(event.target.checked)}
              disabled={!vaultSupported}
            />
            记住凭据（用主密码加密后保存在本机）
            {!vaultSupported && <span className="field-hint">当前页面不是安全上下文，无法加密保存。</span>}
          </label>
        )}

        {!connecting && (
          <details className="field-wide server-advanced">
            <summary>更多选项</summary>
            <div className="form-grid">
              <label className="field-block">
                分组
                <input
                  value={group}
                  onChange={(event) => setGroup(event.target.value)}
                  placeholder="例如 生产环境"
                />
              </label>
              <label className="field-block">
                终端类型
                <select value={term} onChange={(event) => setTerm(event.target.value)}>
                  {TERM_OPTIONS.map((value) => (
                    <option key={value} value={value}>
                      {value}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field-block field-wide">
                连接后执行的命令
                <input
                  value={startup}
                  onChange={(event) => setStartup(event.target.value)}
                  placeholder="例如 cd /var/www && ls"
                  spellCheck={false}
                />
              </label>
              <label className="field-block field-wide">
                备注
                <textarea value={note} onChange={(event) => setNote(event.target.value)} rows={2} />
              </label>
            </div>
          </details>
        )}

        {error && <p className="status error field-wide">{error}</p>}

        <div className="prompt-actions field-wide">
          <button type="button" className="btn" onClick={onClose}>
            取消
          </button>
          {mode === 'add' && (
            <button type="button" className="btn" onClick={() => submit(false)}>
              保存
            </button>
          )}
          <button type="submit" className="btn btn-primary">
            {mode === 'add' ? '保存并连接' : mode === 'edit' ? '保存' : '连接'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
