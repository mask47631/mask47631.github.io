import { useState, type ClipboardEvent } from 'react';
import Layout from '../components/Layout';
import { usePageTitle } from '../hooks/usePageTitle';
import { copyText } from '../lib/clipboard';
import { buildCommands, validate, type Command, type Encryption, type MailConfig } from '../lib/mail';

const INITIAL: MailConfig = {
  host: '',
  port: '587',
  encryption: 'starttls',
  username: '',
  from: '',
  to: '',
  subject: '测试邮件',
  body: '这是一封测试邮件。'
};

type Touched = Partial<Record<keyof MailConfig, boolean>>;

export default function MailTest() {
  usePageTitle('邮箱服务器测试');

  const [config, setConfig] = useState(INITIAL);
  const [touched, setTouched] = useState<Touched>({});
  const [copyState, setCopyState] = useState<{ id: string; ok: boolean } | null>(null);

  const errors = validate(config);
  const valid = Object.keys(errors).length === 0;
  const commands = valid ? buildCommands(config) : [];

  function update<K extends keyof MailConfig>(key: K, value: MailConfig[K]) {
    setConfig((previous) => ({ ...previous, [key]: value }));
    setTouched((previous) => ({ ...previous, [key]: true }));
  }

  // 粘贴 "主机:端口" 时自动拆开
  function pasteHost(event: ClipboardEvent<HTMLInputElement>) {
    const match = /^\s*(\S+):(\d{1,5})\s*$/.exec(event.clipboardData.getData('text'));
    if (!match) return;
    event.preventDefault();
    setConfig((previous) => ({ ...previous, host: match[1], port: match[2] }));
    setTouched((previous) => ({ ...previous, host: true, port: true }));
  }

  async function copy(command: Command) {
    let ok = true;
    try {
      await copyText(command.script);
    } catch {
      ok = false;
    }
    setCopyState({ id: command.id, ok });
    window.setTimeout(() => {
      setCopyState((current) => (current?.id === command.id ? null : current));
    }, 1500);
  }

  function hint(key: keyof MailConfig, text: string) {
    return errors[key] && touched[key] ? (
      <span className="field-error">{errors[key]}</span>
    ) : (
      <span className="field-hint">{text}</span>
    );
  }

  return (
    <Layout>
      <h1 className="page-title">邮箱服务器测试</h1>
      <p className="lead">
        填写 SMTP 服务器信息，生成测试命令，在本地终端运行。页面不联网发信，密码不会出现在页面和命令里。
      </p>

      <div className="form-grid">
        <label className="field-block">
          SMTP 服务器
          <input
            value={config.host}
            onChange={(event) => update('host', event.target.value)}
            onPaste={pasteHost}
            placeholder="smtp.example.com"
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
          />
          {hint('host', '只填主机名；粘贴 主机:端口 会自动拆开')}
        </label>
        <label className="field-block">
          端口
          <input
            value={config.port}
            onChange={(event) => update('port', event.target.value)}
            inputMode="numeric"
          />
          {hint('port', '587 或 465 最常用')}
        </label>
        <label className="field-block">
          加密
          <select
            value={config.encryption}
            onChange={(event) => update('encryption', event.target.value as Encryption)}
          >
            <option value="starttls">STARTTLS</option>
            <option value="ssl">SSL</option>
            <option value="none">不加密</option>
          </select>
        </label>
        <label className="field-block">
          用户名
          <input
            value={config.username}
            onChange={(event) => update('username', event.target.value)}
            placeholder="通常为完整邮箱地址"
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
          />
          {hint('username', '留空表示服务器不要求登录')}
        </label>
        <label className="field-block">
          发件人
          <input
            value={config.from}
            onChange={(event) => update('from', event.target.value)}
            placeholder="me@example.com"
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
          />
          {hint('from', '测试邮件的发件地址')}
        </label>
        <label className="field-block">
          收件人
          <input
            value={config.to}
            onChange={(event) => update('to', event.target.value)}
            placeholder="you@example.com"
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
          />
          {hint('to', '测试邮件发到的地址')}
        </label>
        <label className="field-block field-wide">
          主题
          <input value={config.subject} onChange={(event) => update('subject', event.target.value)} />
        </label>
        <label className="field-block field-wide">
          内容
          <textarea
            value={config.body}
            onChange={(event) => update('body', event.target.value)}
            rows={3}
          />
        </label>
      </div>

      {!valid && <p className="status">填写 SMTP 服务器、发件人和收件人后，下方会生成命令。</p>}

      {commands.map((command) => (
        <section className="command" key={command.id}>
          <div className="command-head">
            <h2 className="command-title">{command.title}</h2>
            {command.script && (
              <button type="button" className="btn" onClick={() => copy(command)}>
                {copyState?.id === command.id ? (copyState.ok ? '已复制' : '复制失败') : '复制'}
              </button>
            )}
          </div>
          <p className="command-note">{command.note}</p>
          {command.script && (
            <pre className="command-code">
              <code>{command.script}</code>
            </pre>
          )}
        </section>
      ))}
    </Layout>
  );
}
