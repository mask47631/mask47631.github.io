export type Encryption = 'starttls' | 'ssl' | 'none';

export type MailConfig = {
  host: string;
  port: string;
  encryption: Encryption;
  username: string;
  from: string;
  to: string;
  subject: string;
  body: string;
};

export type FieldErrors = Partial<Record<keyof MailConfig, string>>;

export type Command = {
  id: string;
  title: string;
  note: string;
  /** 为空表示这种方式不适用 */
  script: string;
};

const HOST_PATTERN =
  /^[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?)*$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PORT_PATTERN = /^\d{1,5}$/;

function line(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').trim();
}

export function validate(config: MailConfig): FieldErrors {
  const errors: FieldErrors = {};

  const host = line(config.host);
  if (!host) errors.host = '请输入 SMTP 服务器地址';
  else if (!HOST_PATTERN.test(host)) errors.host = '服务器地址只能包含字母、数字、点和连字符';

  const port = line(config.port);
  const portNumber = Number(port);
  if (!PORT_PATTERN.test(port) || portNumber < 1 || portNumber > 65535) {
    errors.port = '端口需为 1 到 65535 的整数';
  }

  const from = line(config.from);
  if (!from) errors.from = '请输入发件人';
  else if (!EMAIL_PATTERN.test(from)) errors.from = '发件人需为邮箱地址';

  const to = line(config.to);
  if (!to) errors.to = '请输入收件人';
  else if (!EMAIL_PATTERN.test(to)) errors.to = '收件人需为邮箱地址';

  return errors;
}

// POSIX shell 单引号
function sh(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

// PowerShell 单引号
function ps(value: string): string {
  return `'${value.replace(/'/g, `''`)}'`;
}

// Python 字符串
function py(value: string): string {
  return JSON.stringify(value);
}

function heredoc(content: string): string {
  const lines = content.split('\n');
  let delimiter = 'MAIL_EOF';
  while (lines.includes(delimiter)) delimiter += '_';
  return `cat > mail.txt <<'${delimiter}'\n${content}\n${delimiter}`;
}

// 密码不写进命令：各工具在运行时提示输入
export function buildCommands(config: MailConfig): Command[] {
  const host = line(config.host);
  const port = line(config.port);
  const username = line(config.username);
  const from = line(config.from);
  const to = line(config.to);
  const subject = line(config.subject);
  const body = config.body.replace(/\r\n?/g, '\n').trim();
  const { encryption } = config;
  const authNote = username
    ? '运行时会提示输入密码，密码不会出现在命令里。'
    : '没有填写用户名，命令不含登录步骤。';

  const swaks = ['swaks', `--server ${sh(host)}`, `--port ${port}`, `--to ${sh(to)}`, `--from ${sh(from)}`];
  if (username) swaks.push('--auth LOGIN', `--auth-user ${sh(username)}`);
  if (encryption === 'starttls') swaks.push('--tls');
  if (encryption === 'ssl') swaks.push('--tls-on-connect');
  swaks.push(`--header ${sh(`Subject: ${subject}`)}`, `--body ${sh(body)}`);

  const python = ['import smtplib'];
  if (username) python.push('import getpass');
  python.push(
    'from email.message import EmailMessage',
    '',
    'msg = EmailMessage()',
    `msg["Subject"] = ${py(subject)}`,
    `msg["From"] = ${py(from)}`,
    `msg["To"] = ${py(to)}`,
    `msg.set_content(${py(body)})`,
    '',
    `with smtplib.${encryption === 'ssl' ? 'SMTP_SSL' : 'SMTP'}(${py(host)}, ${port}, timeout=10) as server:`
  );
  if (encryption === 'starttls') python.push('    server.starttls()');
  if (username) python.push(`    server.login(${py(username)}, getpass.getpass("密码: "))`);
  python.push('    server.send_message(msg)', '', 'print("发送成功")');

  const mail = `From: ${from}\nTo: ${to}\nSubject: ${subject}\n\n${body}`;
  const curl = [
    '--url',
    sh(`${encryption === 'ssl' ? 'smtps' : 'smtp'}://${host}:${port}`),
    ...(encryption === 'starttls' ? ['--ssl-reqd'] : []),
    `--mail-from ${sh(from)}`,
    `--mail-rcpt ${sh(to)}`,
    ...(username ? [`--user ${sh(username)}`] : []),
    '--crlf',
    '-T mail.txt'
  ].join(' ');

  const sendMail = [
    'Send-MailMessage',
    `-SmtpServer ${ps(host)}`,
    `-Port ${port}`,
    ...(encryption === 'starttls' ? ['-UseSsl'] : []),
    ...(username ? ['-Credential $cred'] : []),
    `-From ${ps(from)}`,
    `-To ${ps(to)}`,
    `-Subject ${ps(subject)}`,
    `-Body ${ps(body)}`,
    '-Encoding UTF8'
  ].join(' ');

  let connect: string;
  let connectNote: string;
  if (encryption === 'none') {
    connect = `nc -vz ${sh(host)} ${port}`;
    connectNote = '显示 succeeded 说明端口可达。';
  } else {
    connect =
      encryption === 'starttls'
        ? `openssl s_client -starttls smtp -connect ${sh(`${host}:${port}`)} -crlf`
        : `openssl s_client -connect ${sh(`${host}:${port}`)} -crlf`;
    connectNote =
      '连上后出现 220 开头的欢迎语，说明端口和加密正常；输入 EHLO test 回车，再输入 QUIT 退出。';
  }

  return [
    {
      id: 'swaks',
      title: 'swaks（Linux / macOS）',
      note: `需要先安装（apt install swaks 或 brew install swaks）。${authNote}`,
      script: swaks.join(' \\\n  ')
    },
    {
      id: 'python',
      title: 'Python（Windows / macOS / Linux）',
      note: `只用标准库，不需要安装依赖。${authNote}`,
      script: python.join('\n')
    },
    {
      id: 'curl',
      title: 'curl（Linux / macOS）',
      note: `会在当前目录生成 mail.txt，发送后可以删除。${authNote}`,
      script: `${heredoc(mail)}\ncurl ${curl}`
    },
    {
      id: 'powershell',
      title: 'PowerShell（Windows）',
      note:
        encryption === 'ssl'
          ? '不支持 465 端口的隐式 SSL，请改用 Python 或 swaks。'
          : username
            ? '会弹出窗口输入密码。'
            : '没有填写用户名，命令不含登录步骤。',
      script:
        encryption === 'ssl'
          ? ''
          : username
            ? `$cred = Get-Credential -UserName ${ps(username)} -Message '输入邮箱密码'\n${sendMail}`
            : sendMail
    },
    {
      id: 'connect',
      title: '连通性检查（不发送邮件）',
      note: connectNote,
      script: connect
    }
  ];
}
