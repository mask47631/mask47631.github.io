import { useState, type FormEvent } from 'react';
import type { AuthPromptState, HostKeyPrompt, MasterPrompt } from '../../hooks/useShell';
import Modal from './Modal';

export function MasterPasswordDialog({ prompt }: { prompt: MasterPrompt }) {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const creating = prompt.mode === 'create';

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (password.length < 6) {
      setError('主密码至少 6 位。');
      return;
    }
    if (creating && password !== confirm) {
      setError('两次输入的主密码不一致。');
      return;
    }
    setBusy(true);
    setError('');
    const problem = await prompt.submit(password);
    setBusy(false);
    if (problem) setError(`${problem}。`);
  }

  return (
    <Modal title={creating ? '设置主密码' : '输入主密码'} onClose={prompt.cancel}>
      <form className="prompt-form" onSubmit={submit}>
        <p className="prompt-text">{prompt.message}</p>
        <label className="field-block">
          主密码
          <input
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoFocus
            autoComplete="off"
          />
        </label>
        {creating && (
          <label className="field-block">
            再输入一次
            <input
              type="password"
              value={confirm}
              onChange={(event) => setConfirm(event.target.value)}
              autoComplete="off"
            />
          </label>
        )}
        <p className="prompt-hint">
          主密码只用来加密保存在本机的连接凭据，不会上传。忘记后只能重置，已保存的凭据会全部作废。
        </p>
        {error && <p className="status error">{error}</p>}
        <div className="prompt-actions">
          <button type="button" className="btn" onClick={prompt.cancel} disabled={busy}>
            取消
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? '处理中…' : '确定'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function AuthPromptDialog({
  prompt,
  onAnswer
}: {
  prompt: AuthPromptState;
  onAnswer: (answers: string[] | null) => void;
}) {
  const [answers, setAnswers] = useState(() => prompt.prompts.map(() => ''));

  function submit(event: FormEvent) {
    event.preventDefault();
    onAnswer(answers);
  }

  return (
    <Modal title={prompt.name || '服务器要求验证'} onClose={() => onAnswer(null)}>
      <form className="prompt-form" onSubmit={submit}>
        <p className="prompt-text">
          {prompt.sessionTitle}：{prompt.instructions || '请输入以下信息'}
        </p>
        {prompt.prompts.map((item, index) => (
          <label className="field-block" key={index}>
            {item.prompt}
            <input
              type={item.echo ? 'text' : 'password'}
              value={answers[index] ?? ''}
              onChange={(event) =>
                setAnswers((current) => current.map((value, i) => (i === index ? event.target.value : value)))
              }
              autoFocus={index === 0}
              autoComplete="off"
              spellCheck={false}
            />
          </label>
        ))}
        <div className="prompt-actions">
          <button type="button" className="btn" onClick={() => onAnswer(null)}>
            取消连接
          </button>
          <button type="submit" className="btn btn-primary">
            确定
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function HostKeyDialog({
  prompt,
  onTrust,
  onReject
}: {
  prompt: HostKeyPrompt;
  onTrust: (remember: boolean) => void;
  onReject: () => void;
}) {
  const changed = prompt.known !== undefined;
  return (
    <Modal title={changed ? '主机密钥已变化' : '确认主机密钥'} onClose={onReject}>
      <div className="prompt-form">
        <p className="prompt-text">
          {changed
            ? `${prompt.host}:${prompt.port} 的主机密钥和上次连接时不一样。可能是服务器重装过，也可能是有人冒充这台服务器。`
            : `第一次连接 ${prompt.host}:${prompt.port}，请确认它的主机密钥指纹。`}
        </p>
        <dl className="hostkey">
          <dt>算法</dt>
          <dd>{prompt.info.algo || '未知'}</dd>
          <dt>指纹</dt>
          <dd>
            <code>{prompt.info.fingerprint}</code>
          </dd>
          {changed && (
            <>
              <dt>上次记录</dt>
              <dd>
                <code>{prompt.known}</code>
              </dd>
            </>
          )}
        </dl>
        <div className="prompt-actions">
          <button type="button" className="btn" onClick={onReject}>
            拒绝连接
          </button>
          {changed ? (
            <button type="button" className="btn btn-danger" onClick={() => onTrust(true)}>
              仍然信任并更新
            </button>
          ) : (
            <>
              <button type="button" className="btn" onClick={() => onTrust(false)}>
                仅本次连接
              </button>
              <button type="button" className="btn btn-primary" onClick={() => onTrust(true)}>
                信任并记住
              </button>
            </>
          )}
        </div>
      </div>
    </Modal>
  );
}

export function TokenDialog({ onSubmit }: { onSubmit: (token: string | null) => void }) {
  const [token, setToken] = useState('');
  const [show, setShow] = useState(false);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (token.trim()) onSubmit(token.trim());
  }

  return (
    <Modal title="网关需要访问令牌" onClose={() => onSubmit(null)}>
      <form className="prompt-form" onSubmit={submit}>
        <p className="prompt-text">网关拒绝了这次连接，因为它没有收到正确的访问令牌。</p>
        <p className="prompt-hint">
          令牌在网关启动时打印在它的窗口里（“访问令牌”那一行），复制后填在下面。令牌只保存在这台电脑的浏览器里。
        </p>
        <label className="field-block">
          访问令牌
          <span className="config-token">
            <input
              type={show ? 'text' : 'password'}
              value={token}
              onChange={(event) => setToken(event.target.value)}
              autoFocus
              autoComplete="off"
              spellCheck={false}
            />
            <button type="button" className="btn btn-small" onClick={() => setShow(!show)}>
              {show ? '隐藏' : '显示'}
            </button>
          </span>
        </label>
        <div className="prompt-actions">
          <button type="button" className="btn" onClick={() => onSubmit(null)}>
            取消
          </button>
          <button type="submit" className="btn btn-primary" disabled={!token.trim()}>
            保存并重连
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function ConfirmDialog({
  title,
  message,
  confirmText = '确定',
  danger = false,
  onConfirm,
  onCancel
}: {
  title: string;
  message: string;
  confirmText?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Modal title={title} onClose={onCancel}>
      <p className="prompt-text">{message}</p>
      <div className="prompt-actions">
        <button type="button" className="btn" onClick={onCancel}>
          取消
        </button>
        <button type="button" className={danger ? 'btn btn-danger' : 'btn btn-primary'} onClick={onConfirm}>
          {confirmText}
        </button>
      </div>
    </Modal>
  );
}
