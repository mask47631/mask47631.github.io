// 一条 WebSocket 对应一条 SSH 连接：交互式终端和 SFTP 共用这条连接。
// 文本帧是 JSON 控制消息；二进制帧是带标签的数据块：0 终端数据，1 上传分块，2 下载分块。
// 带请求号的数据块在标签后跟 4 字节大端无符号整数。
import crypto from 'node:crypto';
import path from 'node:path';
import ssh2 from 'ssh2';

const { Client, utils } = ssh2;

const TAG_TERMINAL = 0;
const TAG_UPLOAD = 1;
const TAG_DOWNLOAD = 2;

const CONNECT_TIMEOUT = 30000;
const HOST_KEY_TIMEOUT = 60000;
const AUTH_PROMPT_TIMEOUT = 120000;
const HIGH_WATER = 8 * 1024 * 1024;
const LOW_WATER = 1024 * 1024;
const MAX_TEXT_SIZE = 5 * 1024 * 1024;
const MAX_PATH = 4096;
const MAX_UPLOADS = 16;

const S_IFMT = 0o170000;
const S_IFDIR = 0o040000;
const S_IFREG = 0o100000;
const S_IFLNK = 0o120000;

const SFTP_ERRORS = {
  2: '文件或目录不存在',
  3: '没有权限',
  4: '操作失败（目录可能不为空，或目标已存在）',
  8: '服务器不支持该操作',
  11: '文件已存在'
};

function typeOf(mode) {
  switch (mode & S_IFMT) {
    case S_IFDIR:
      return 'dir';
    case S_IFREG:
      return 'file';
    case S_IFLNK:
      return 'link';
    default:
      return 'other';
  }
}

function call(target, method, ...args) {
  return new Promise((resolve, reject) => {
    target[method](...args, (err, value) => (err ? reject(err) : resolve(value)));
  });
}

function fingerprint(key) {
  const digest = crypto.createHash('sha256').update(key).digest('base64');
  return 'SHA256:' + digest.replace(/=+$/, '');
}

function describeError(err) {
  const text = err && typeof err.message === 'string' ? err.message : String(err);
  const code = err && err.code;
  if (code === 'ECONNREFUSED') return '连接被拒绝，请检查主机和端口';
  if (code === 'ETIMEDOUT') return '连接超时，请检查网络和主机';
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return '无法解析主机名';
  if (code === 'EHOSTUNREACH' || code === 'ENETUNREACH') return '主机不可达';
  if (code === 'ECONNRESET') return '连接被重置';
  if (/All configured authentication methods failed/i.test(text)) return '认证失败：用户名、密码或密钥不正确';
  if (/passphrase given/i.test(text)) return '私钥受密码保护，请填写私钥密码';
  if (/bad passphrase|bad decrypt|Cannot decrypt|integrity check failed/i.test(text)) return '私钥密码不正确';
  if (/Unsupported key format|Malformed|Cannot parse privateKey|does not contain a \(valid\) private key/i.test(text)) return '私钥格式无法识别';
  if (/Timed out while waiting for handshake/i.test(text)) return 'SSH 握手超时';
  if (/Handshake failed/i.test(text)) return 'SSH 握手失败';
  if (/Keepalive timeout/i.test(text)) return '连接超时（服务器没有响应）';
  if (/No response from server/i.test(text)) return '服务器没有响应';
  if (/Not implemented at all/i.test(text)) return '服务器不支持该操作';
  if (/Permission denied/i.test(text)) return '没有权限';
  if (/No such file/i.test(text)) return '文件或目录不存在';
  return text || '未知错误';
}

function sftpErrorText(err) {
  const code = err && err.code;
  if (typeof code === 'number' && SFTP_ERRORS[code]) return SFTP_ERRORS[code];
  return describeError(err);
}

// ssh2 在 connect() 里解析私钥，格式不对会直接抛出异常；这里先检查，把问题变成给用户的提示
export function checkPrivateKey(privateKey, passphrase) {
  let parsed;
  try {
    parsed = utils.parseKey(privateKey, passphrase);
  } catch (err) {
    return describeError(err);
  }
  if (parsed instanceof Error) return describeError(parsed);
  if (Array.isArray(parsed)) parsed = parsed[0];
  if (!parsed || typeof parsed.getPrivatePEM !== 'function' || parsed.getPrivatePEM() === null) {
    return '这不是私钥（可能是公钥），请粘贴私钥内容';
  }
  return null;
}

function toEntry(name, attrs) {
  const mode = typeof attrs.mode === 'number' ? attrs.mode : 0;
  return {
    name,
    type: typeOf(mode),
    size: typeof attrs.size === 'number' ? attrs.size : 0,
    mtime: typeof attrs.mtime === 'number' ? attrs.mtime : 0,
    mode,
    uid: typeof attrs.uid === 'number' ? attrs.uid : null,
    gid: typeof attrs.gid === 'number' ? attrs.gid : null
  };
}

// 目录里的符号链接：补上指向哪里、目标是目录还是文件
async function describeEntry(sftp, dir, item) {
  const entry = toEntry(item.filename, item.attrs || {});
  if (entry.type !== 'link') return entry;
  const full = path.posix.join(dir, item.filename);
  try {
    entry.linkTarget = await call(sftp, 'readlink', full);
  } catch {
    // 读不到链接目标不影响列表
  }
  try {
    const target = await call(sftp, 'stat', full);
    entry.linkType = typeOf(target.mode);
    if (typeof target.size === 'number') entry.size = target.size;
    if (typeof target.mtime === 'number') entry.mtime = target.mtime;
  } catch {
    // 悬空链接按链接本身显示
  }
  return entry;
}

async function makeDirs(sftp, target) {
  let current = '';
  for (const part of target.split('/').filter(Boolean)) {
    current += '/' + part;
    try {
      await call(sftp, 'mkdir', current, { mode: 0o755 });
    } catch (err) {
      const info = await call(sftp, 'lstat', current).catch(() => null);
      if (!info || typeOf(info.mode) !== 'dir') throw err;
    }
  }
}

async function remove(sftp, target, recursive) {
  const info = await call(sftp, 'lstat', target);
  if (typeOf(info.mode) !== 'dir') {
    await call(sftp, 'unlink', target);
    return;
  }
  if (recursive) {
    const items = await call(sftp, 'readdir', target);
    for (const item of items) await remove(sftp, path.posix.join(target, item.filename), true);
  }
  await call(sftp, 'rmdir', target);
}

/**
 * @param {object} options
 * @param {import('ws').WebSocket} options.ws
 * @param {object} options.request 已校验的连接参数
 * @param {(message: string) => void} options.log
 */
export function startSshSession({ ws, request, log }) {
  const conn = new Client();
  let shell = null;
  let sftp = null;
  let sftpPromise = null;
  let home = null;
  let ended = false;
  let acceptedFingerprint = null;
  let hostKeyRejected = false;
  let hostKeyReply = null;
  let hostKeyTimer = null;
  let authReply = null;
  let authTimer = null;
  let connectTimer = null;
  const uploads = new Map();
  const downloads = new Map();

  // 认证完成前不能开 SFTP 通道（ssh2 不做这个检查，服务器会直接断开），所有 SFTP 请求先等这里
  let markReady;
  let markClosed;
  const connected = new Promise((resolve, reject) => {
    markReady = resolve;
    markClosed = reject;
  });
  connected.catch(() => {});

  function send(message) {
    if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(message));
  }

  function sendBinary(tag, id, payload) {
    if (ws.readyState !== ws.OPEN) return;
    const header = id === undefined ? 1 : 5;
    const frame = Buffer.allocUnsafe(header + payload.length);
    frame[0] = tag;
    if (id !== undefined) frame.writeUInt32BE(id, 1);
    payload.copy(frame, header);
    ws.send(frame);
  }

  function clearConnectTimer() {
    if (connectTimer) clearTimeout(connectTimer);
    connectTimer = null;
  }

  // 握手和认证阶段的总超时；等待用户输入期间会重新计时
  function armConnectTimer(ms) {
    clearConnectTimer();
    connectTimer = setTimeout(() => fail('连接超时，请检查主机和端口'), ms);
  }

  function fail(message) {
    if (ended) return;
    send({ type: 'error', message });
    end();
  }

  function end(message) {
    if (ended) return;
    ended = true;
    markClosed(new Error('连接已断开'));
    clearConnectTimer();
    clearTimeout(hostKeyTimer);
    clearTimeout(authTimer);
    for (const upload of uploads.values()) upload.stream.destroy();
    uploads.clear();
    for (const stream of downloads.values()) stream.destroy();
    downloads.clear();
    if (message) send({ type: 'close', message });
    try {
      conn.end();
    } catch {
      // 连接已经断开
    }
    ws.close(1000);
    log(`会话结束 ${request.username}@${request.host}:${request.port}`);
  }

  function onOutput(chunk) {
    sendBinary(TAG_TERMINAL, undefined, chunk);
    // 浏览器来不及接收时先暂停输出，缓冲降下来再继续
    if (ws.bufferedAmount > HIGH_WATER && shell) {
      const stream = shell;
      stream.pause();
      const timer = setInterval(() => {
        if (ended || ws.readyState !== ws.OPEN || ws.bufferedAmount <= LOW_WATER) {
          clearInterval(timer);
          if (!ended) stream.resume();
        }
      }, 50);
    }
  }

  function openShell() {
    conn.shell({ term: request.term, cols: request.cols, rows: request.rows, width: 0, height: 0 }, (err, stream) => {
      if (err) {
        // 不允许开终端的账号（例如只提供 SFTP 的账号）仍然可以管理文件
        send({ type: 'ready', shell: false });
        send({ type: 'shell-error', message: '无法打开终端：' + describeError(err) });
        return;
      }
      shell = stream;
      stream.on('data', onOutput);
      stream.stderr.on('data', onOutput);
      stream.on('close', () => end('终端已关闭'));
      stream.on('error', (error) => fail('终端出错：' + describeError(error)));
      send({ type: 'ready', shell: true });
      if (request.startup) stream.write(request.startup + '\n');
    });
  }

  function verifyHostKey(key, verify) {
    const print = fingerprint(key);
    if (!request.verifyHostKey || print === acceptedFingerprint || print === request.hostKey) {
      acceptedFingerprint = print;
      verify(true);
      return;
    }
    let algo = '';
    try {
      const parsed = utils.parseKey(key);
      if (parsed && !Array.isArray(parsed)) algo = parsed.type;
    } catch {
      // 解析不出算法名不影响校验
    }
    clearConnectTimer();
    hostKeyReply = (accept) => {
      hostKeyReply = null;
      clearTimeout(hostKeyTimer);
      if (!accept) hostKeyRejected = true;
      else acceptedFingerprint = print;
      verify(accept);
      if (accept) armConnectTimer(CONNECT_TIMEOUT);
    };
    hostKeyTimer = setTimeout(() => {
      if (hostKeyReply) hostKeyReply(false);
    }, HOST_KEY_TIMEOUT);
    send({ type: 'host-key', fingerprint: print, algo, key: key.toString('base64') });
  }

  function onKeyboardInteractive(name, instructions, lang, prompts, finish) {
    // 已保存密码时，自动填第一个密码提示；其余提示（如二次验证码）交给用户
    const base = [];
    const first = prompts[0];
    if (request.password && first && !first.echo && /password|密码/i.test(first.prompt)) {
      base.push(request.password);
      prompts = prompts.slice(1);
      if (prompts.length === 0) {
        finish(base);
        return;
      }
    }
    clearConnectTimer();
    authReply = (values) => {
      authReply = null;
      clearTimeout(authTimer);
      finish(base.concat(values));
      armConnectTimer(CONNECT_TIMEOUT);
    };
    authTimer = setTimeout(() => {
      if (authReply) authReply([]);
    }, AUTH_PROMPT_TIMEOUT);
    send({
      type: 'auth-prompt',
      name,
      instructions,
      prompts: prompts.map((prompt) => ({ prompt: prompt.prompt, echo: prompt.echo === true }))
    });
  }

  function getSftp() {
    if (sftp) return Promise.resolve(sftp);
    if (!sftpPromise) {
      sftpPromise = connected.then(
        () =>
          new Promise((resolve, reject) => {
            conn.sftp((err, instance) => {
              if (err) {
                reject(new Error('无法打开 SFTP：' + describeError(err)));
                return;
              }
              sftp = instance;
              resolve(instance);
            });
          })
      );
      // 失败后允许下次请求重试
      sftpPromise.catch(() => {
        sftpPromise = null;
      });
    }
    return sftpPromise;
  }

  function resolvePath(value) {
    if (typeof value !== 'string' || !value || value.length > MAX_PATH || value.includes('\0')) {
      throw new Error('路径无效');
    }
    if (value === '~') return home || '/';
    if (value.startsWith('~/')) return path.posix.join(home || '/', value.slice(2));
    if (!value.startsWith('/')) return path.posix.join(home || '/', value);
    return path.posix.normalize(value);
  }

  function reply(id, data, error) {
    if (error) send({ type: 'sftp-result', id, ok: false, error: sftpErrorText(error) });
    else send({ type: 'sftp-result', id, ok: true, data });
  }

  async function handleSftp(message) {
    const { id, action } = message;
    switch (action) {
      case 'init': {
        const instance = await getSftp();
        if (home === null) home = await call(instance, 'realpath', '.');
        return { home };
      }
      case 'list': {
        const instance = await getSftp();
        const dir = resolvePath(message.path);
        const items = await call(instance, 'readdir', dir);
        const entries = await Promise.all(items.map((item) => describeEntry(instance, dir, item)));
        return { path: dir, entries };
      }
      case 'stat': {
        const instance = await getSftp();
        const target = resolvePath(message.path);
        const info = await call(instance, 'lstat', target);
        return { entry: toEntry(path.posix.basename(target), info) };
      }
      case 'realpath': {
        const instance = await getSftp();
        return { path: await call(instance, 'realpath', resolvePath(message.path)) };
      }
      case 'mkdir': {
        const instance = await getSftp();
        const target = resolvePath(message.path);
        if (message.recursive) await makeDirs(instance, target);
        else await call(instance, 'mkdir', target, { mode: 0o755 });
        return {};
      }
      case 'rename': {
        const instance = await getSftp();
        await call(instance, 'rename', resolvePath(message.from), resolvePath(message.to));
        return {};
      }
      case 'delete': {
        const instance = await getSftp();
        const target = resolvePath(message.path);
        if (target === '/') throw new Error('不能删除根目录');
        await remove(instance, target, message.recursive === true);
        return {};
      }
      case 'chmod': {
        const instance = await getSftp();
        const mode = message.mode;
        if (!Number.isInteger(mode) || mode < 0 || mode > 0o7777) throw new Error('权限值无效');
        await call(instance, 'chmod', resolvePath(message.path), mode);
        return {};
      }
      case 'read': {
        const instance = await getSftp();
        const target = resolvePath(message.path);
        const info = await call(instance, 'stat', target);
        if (typeOf(info.mode) === 'dir') throw new Error('这是一个目录');
        if (info.size > MAX_TEXT_SIZE) throw new Error('文件超过 5 MB，请下载后查看');
        const buffer = await call(instance, 'readFile', target);
        return { content: buffer.toString('base64'), size: buffer.length, mode: info.mode };
      }
      case 'write': {
        const instance = await getSftp();
        const target = resolvePath(message.path);
        const content = Buffer.from(typeof message.content === 'string' ? message.content : '', 'base64');
        if (content.length > MAX_TEXT_SIZE) throw new Error('内容超过 5 MB');
        // 覆盖已有文件时保留原权限
        let mode = 0o644;
        if (Number.isInteger(message.mode)) mode = message.mode & 0o7777;
        else {
          const info = await call(instance, 'stat', target).catch(() => null);
          if (info && typeof info.mode === 'number') mode = info.mode & 0o7777;
        }
        await call(instance, 'writeFile', target, content, { mode, flag: 'w' });
        return {};
      }
      case 'upload': {
        const instance = await getSftp();
        const target = resolvePath(message.path);
        const size = message.size;
        if (!Number.isInteger(size) || size < 0) throw new Error('文件大小无效');
        if (uploads.size >= MAX_UPLOADS) throw new Error('同时上传的文件过多');
        const stream = instance.createWriteStream(target, { flags: 'w', mode: 0o644 });
        const upload = { stream, size, received: 0, error: null };
        stream.on('error', (err) => {
          upload.error = err;
        });
        try {
          await new Promise((resolve, reject) => {
            stream.once('open', resolve);
            stream.once('error', reject);
          });
        } catch (err) {
          stream.destroy();
          throw err;
        }
        uploads.set(id, upload);
        return {};
      }
      case 'upload-end': {
        const upload = uploads.get(id);
        if (!upload) throw new Error('上传已取消');
        uploads.delete(id);
        try {
          await new Promise((resolve, reject) => {
            if (upload.error) {
              reject(upload.error);
              return;
            }
            upload.stream.once('error', reject);
            upload.stream.end(() => {
              upload.stream.removeListener('error', reject);
              if (upload.error) reject(upload.error);
              else resolve();
            });
          });
        } catch (err) {
          upload.stream.destroy();
          throw err;
        }
        if (upload.received !== upload.size) throw new Error('上传不完整');
        return {};
      }
      case 'upload-abort': {
        const upload = uploads.get(id);
        if (upload) upload.stream.destroy();
        uploads.delete(id);
        return {};
      }
      case 'download': {
        const instance = await getSftp();
        const target = resolvePath(message.path);
        const info = await call(instance, 'stat', target);
        if (typeOf(info.mode) === 'dir') throw new Error('这是一个目录');
        const stream = instance.createReadStream(target, { highWaterMark: 256 * 1024 });
        // 先等文件打开，出错时按普通失败返回；此时还没有开始读，文件信息一定先于数据块发出
        await new Promise((resolve, reject) => {
          stream.once('open', () => {
            stream.removeListener('error', reject);
            resolve();
          });
          stream.once('error', reject);
        });
        stream.on('error', (err) => {
          downloads.delete(id);
          reply(id, null, err);
        });
        stream.on('data', (chunk) => sendBinary(TAG_DOWNLOAD, id, chunk));
        stream.on('end', () => {
          downloads.delete(id);
          reply(id, { done: true });
        });
        downloads.set(id, stream);
        return { name: path.posix.basename(target), size: typeof info.size === 'number' ? info.size : 0 };
      }
      default:
        throw new Error('未知操作');
    }
  }

  function handleMessage(message) {
    if (ended || !message || typeof message !== 'object') return;
    switch (message.type) {
      case 'host-key':
        if (hostKeyReply) hostKeyReply(message.accept === true);
        break;
      case 'auth-reply':
        if (authReply && Array.isArray(message.answers)) {
          authReply(message.answers.map((value) => (typeof value === 'string' ? value : '')));
        }
        break;
      case 'input':
        if (shell && typeof message.data === 'string') shell.write(message.data);
        break;
      case 'resize': {
        const cols = message.cols;
        const rows = message.rows;
        if (shell && Number.isInteger(cols) && Number.isInteger(rows) && cols > 0 && rows > 0 && cols <= 1000 && rows <= 1000) {
          shell.setWindow(rows, cols, 0, 0);
        }
        break;
      }
      case 'ping':
        send({ type: 'pong', t: message.t });
        break;
      case 'sftp':
        if (Number.isInteger(message.id) && message.id >= 0 && message.id <= 0xffffffff) {
          handleSftp(message).then(
            (data) => reply(message.id, data),
            (err) => reply(message.id, null, err)
          );
        }
        break;
      case 'disconnect':
        end('已断开');
        break;
      default:
        break;
    }
  }

  function handleBinary(frame) {
    if (ended || frame.length < 1) return;
    if (frame[0] === TAG_TERMINAL) {
      if (shell) shell.write(frame.subarray(1));
      return;
    }
    if (frame[0] === TAG_UPLOAD && frame.length >= 5) {
      const upload = uploads.get(frame.readUInt32BE(1));
      if (!upload || upload.error) return;
      const chunk = frame.subarray(5);
      upload.received += chunk.length;
      upload.stream.write(chunk);
    }
  }

  conn.on('ready', () => {
    clearConnectTimer();
    markReady();
    openShell();
  });
  conn.on('keyboard-interactive', onKeyboardInteractive);
  conn.on('error', (err) => fail(hostKeyRejected ? '主机密钥校验未通过' : describeError(err)));
  conn.on('close', () => end());
  ws.on('close', () => end());
  ws.on('error', () => end());

  const options = {
    host: request.host,
    port: request.port,
    username: request.username,
    readyTimeout: 0,
    keepaliveInterval: 20000,
    keepaliveCountMax: 3,
    tryKeyboard: true,
    hostVerifier: verifyHostKey
  };
  if (request.password) options.password = request.password;
  if (request.privateKey) options.privateKey = request.privateKey;
  if (request.passphrase) options.passphrase = request.passphrase;
  if (request.agent) options.agent = request.agent;

  log(`会话开始 ${request.username}@${request.host}:${request.port}`);
  armConnectTimer(CONNECT_TIMEOUT);
  try {
    conn.connect(options);
  } catch (err) {
    fail(describeError(err));
  }

  return { handleMessage, handleBinary, close: () => end('已断开') };
}
