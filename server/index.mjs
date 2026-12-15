#!/usr/bin/env node
// Web Shell 网关入口：HTTP 托管前端页面，WebSocket 把浏览器的连接转发到 SSH 服务器。
// 环境变量：
//   PORT             监听端口，默认 7788
//   HOST             监听地址，默认 127.0.0.1
//   GATEWAY_TOKEN    访问令牌；不设置时自动生成并保存到程序所在目录的 .gateway-token
//   ALLOWED_ORIGINS  允许的页面来源，逗号分隔；不设置表示不限制来源
//   MAX_SESSIONS     同时存在的连接数上限，默认 20
//   STATIC_DIR       前端构建产物目录，默认 ../dist；打包成单文件后页面已内嵌，这个变量不起作用
// 命令行参数：
//   --host <地址>  --port <端口>  --open  --no-open  --version  --help
import http from 'node:http';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { createReadStream, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import path from 'node:path';

const VERSION = '1.0.0';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.txt': 'text/plain; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2'
};

function parseArgs(argv) {
  const options = { help: false, version: false, open: null, host: '', port: undefined };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') options.help = true;
    else if (arg === '--version' || arg === '-v') options.version = true;
    else if (arg === '--open') options.open = true;
    else if (arg === '--no-open') options.open = false;
    else if (arg === '--host') options.host = argv[++i] || '';
    else if (arg === '--port') options.port = argv[++i];
  }
  return options;
}

function printHelp() {
  console.log(`webshell-gateway ${VERSION}
用法：webshell-gateway [选项]
  --host <地址>   监听地址，默认 127.0.0.1（也可用环境变量 HOST）
  --port <端口>   监听端口，默认 7788（也可用环境变量 PORT）
  --open          启动后自动打开浏览器（单文件版默认打开）
  --no-open       启动后不打开浏览器
  --version       显示版本
  --help          显示这段说明
其余配置用环境变量：GATEWAY_TOKEN、ALLOWED_ORIGINS、MAX_SESSIONS、STATIC_DIR`);
}

function intOption(name, override, fallback, min, max) {
  const raw = override === undefined ? process.env[name] : String(override);
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    console.error(`${name} 必须是 ${min} 到 ${max} 之间的整数`);
    process.exit(1);
  }
  return value;
}

function openBrowser(url) {
  const [command, args] =
    process.platform === 'win32'
      ? ['cmd', ['/c', 'start', '', url]]
      : process.platform === 'darwin'
        ? ['open', [url]]
        : ['xdg-open', [url]];
  // 打不开时不做任何事，用户可以自己复制页面地址
  execFile(command, args, () => {});
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.version) {
    console.log(`webshell-gateway ${VERSION}`);
    return;
  }
  if (args.help) {
    printHelp();
    return;
  }

  let WebSocketServer;
  let startSshSession;
  let checkPrivateKey;
  try {
    ({ WebSocketServer } = await import('ws'));
    ({ startSshSession, checkPrivateKey } = await import('./ssh.mjs'));
  } catch (err) {
    if (err && err.code === 'ERR_MODULE_NOT_FOUND' && /'(ws|ssh2)'/.test(err.message)) {
      console.error('缺少依赖，请先在项目根目录运行：npm --prefix server install');
      process.exit(1);
    }
    throw err;
  }

  // 打包成单文件后（Node SEA），前端页面内嵌在程序里，程序所在目录用来放令牌文件
  let sea = null;
  try {
    const module = await import('node:sea');
    if (module.isSea()) sea = module;
  } catch {
    // 不是单文件程序，按源码方式运行
  }

  const ROOT = sea ? path.dirname(process.execPath) : path.dirname(path.resolve(process.argv[1]));
  const PORT = intOption('PORT', args.port, 7788, 1, 65535);
  const HOST = args.host || (process.env.HOST || '').trim() || '127.0.0.1';
  const MAX_SESSIONS = intOption('MAX_SESSIONS', undefined, 20, 1, 1000);
  const STATIC_DIR = path.resolve((process.env.STATIC_DIR || '').trim() || path.join(ROOT, '..', 'dist'));
  const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
  const TOKEN_FILE = path.join(ROOT, '.gateway-token');

  function loadToken() {
    const fromEnv = (process.env.GATEWAY_TOKEN || '').trim();
    if (fromEnv) return fromEnv;
    try {
      if (existsSync(TOKEN_FILE)) {
        const saved = readFileSync(TOKEN_FILE, 'utf8').trim();
        if (saved) return saved;
      }
    } catch {
      // 读不到就重新生成
    }
    const token = crypto.randomBytes(32).toString('hex');
    try {
      writeFileSync(TOKEN_FILE, token + '\n', { mode: 0o600 });
    } catch {
      console.log('  提示：令牌无法保存到程序所在目录，每次启动都会更换');
    }
    return token;
  }

  const TOKEN = loadToken();
  const TOKEN_HASH = crypto.createHash('sha256').update(TOKEN).digest();

  function tokenMatches(value) {
    if (typeof value !== 'string') return false;
    return crypto.timingSafeEqual(crypto.createHash('sha256').update(value).digest(), TOKEN_HASH);
  }

  function log(message) {
    const time = new Date().toLocaleTimeString('zh-CN', { hour12: false });
    console.log(`[${time}] ${message}`);
  }

  // ---------- HTTP：健康检查、令牌下发（仅同源）、前端页面 ----------

  // 内嵌页面的文件表：键是页面里的路径，值是内容类型和缓存策略
  let embedded = null;
  if (sea) {
    try {
      const keys = JSON.parse(Buffer.from(sea.getAsset('_manifest.json')).toString('utf8'));
      embedded = new Map(
        keys.map((key) => [
          key,
          {
            type: MIME[path.extname(key).toLowerCase()] || 'application/octet-stream',
            immutable: key.startsWith('assets/')
          }
        ])
      );
    } catch (err) {
      console.error('内嵌的页面读取失败：' + (err && err.message));
    }
  }

  function sendJson(res, status, body, headers = {}) {
    const payload = JSON.stringify(body);
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': Buffer.byteLength(payload),
      'X-Content-Type-Options': 'nosniff',
      ...headers
    });
    res.end(payload);
  }

  function notFound(res, message) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end(message);
  }

  function serveEmbedded(req, res, relative) {
    let key = relative.replace(/^\/+/, '');
    if (!embedded.has(key)) {
      // 没有扩展名的路径交给前端路由
      if (path.extname(relative)) {
        notFound(res, 'Not Found');
        return;
      }
      key = 'index.html';
    }
    const info = embedded.get(key);
    if (!info) {
      notFound(res, '程序里没有内嵌页面');
      return;
    }
    const body = Buffer.from(sea.getAsset(key));
    res.writeHead(200, {
      'Content-Type': info.type,
      'Content-Length': body.length,
      'Cache-Control': info.immutable ? 'public, max-age=31536000, immutable' : 'no-cache'
    });
    res.end(req.method === 'HEAD' ? undefined : body);
  }

  async function serveStatic(req, res, pathname) {
    let relative;
    try {
      relative = decodeURIComponent(pathname);
    } catch {
      res.writeHead(400).end();
      return;
    }
    if (embedded) {
      serveEmbedded(req, res, relative);
      return;
    }
    const target = path.join(STATIC_DIR, relative);
    if (target !== STATIC_DIR && !target.startsWith(STATIC_DIR + path.sep)) {
      res.writeHead(403).end();
      return;
    }
    let file = target;
    let info = await stat(file).catch(() => null);
    if (!info || !info.isFile()) {
      // 没有扩展名的路径交给前端路由
      if (path.extname(relative)) {
        notFound(res, 'Not Found');
        return;
      }
      file = path.join(STATIC_DIR, 'index.html');
      info = await stat(file).catch(() => null);
      if (!info) {
        notFound(res, '前端尚未构建，请先运行 npm run build');
        return;
      }
    }
    const immutable = file.startsWith(path.join(STATIC_DIR, 'assets') + path.sep);
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Content-Length': info.size,
      'Cache-Control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache'
    });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    createReadStream(file).pipe(res);
  }

  const server = http.createServer((req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' }).end();
      return;
    }
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/health') {
      sendJson(res, 200, { ok: true, name: 'webshell-gateway', version: 1, token: true }, { 'Access-Control-Allow-Origin': '*' });
      return;
    }
    if (url.pathname === '/gateway-info.json') {
      // 令牌只给同源页面：跨站请求既读不到响应，也会被下面的来源检查拦下
      const site = req.headers['sec-fetch-site'];
      if (site && site !== 'same-origin' && site !== 'none') {
        sendJson(res, 403, { error: 'forbidden' });
        return;
      }
      sendJson(res, 200, { token: TOKEN }, { 'Cache-Control': 'no-store' });
      return;
    }
    serveStatic(req, res, url.pathname).catch(() => {
      if (res.headersSent) res.destroy();
      else res.writeHead(500).end();
    });
  });

  // ---------- WebSocket：令牌校验后建立 SSH 会话 ----------

  function parseMessage(data) {
    try {
      const text = typeof data === 'string' ? data : Buffer.isBuffer(data) ? data.toString('utf8') : '';
      const value = JSON.parse(text);
      return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
    } catch {
      return null;
    }
  }

  function toBuffer(data) {
    if (Buffer.isBuffer(data)) return data;
    if (Array.isArray(data)) return Buffer.concat(data);
    return Buffer.from(data);
  }

  function text(value, max) {
    return typeof value === 'string' && value.length > 0 && value.length <= max ? value : null;
  }

  // 返回 { request } 或 { error }；error 是给用户看的提示
  function validateConnect(message) {
    const invalid = { error: '连接参数无效' };
    const host = text(message.host, 255);
    const username = text(message.username, 128);
    if (!host || /[\s/@?#\\]/.test(host) || !username) return invalid;

    const port = message.port === undefined ? 22 : message.port;
    const cols = message.cols === undefined ? 80 : message.cols;
    const rows = message.rows === undefined ? 24 : message.rows;
    if (![port, cols, rows].every(Number.isInteger)) return invalid;
    if (port < 1 || port > 65535 || cols < 1 || cols > 1000 || rows < 1 || rows > 1000) return invalid;

    const request = {
      host: host.replace(/^\[(.+)\]$/, '$1'),
      port,
      username,
      cols,
      rows,
      term: /^[A-Za-z0-9._-]{1,64}$/.test(message.term ?? '') ? message.term : 'xterm-256color',
      verifyHostKey: message.verifyHostKey !== false,
      hostKey: text(message.hostKey, 128) || undefined,
      startup: text(message.startup, 4096) || undefined
    };
    const password = text(message.password, 4096);
    if (password) request.password = password;
    const privateKey = text(message.privateKey, 256 * 1024);
    if (privateKey) request.privateKey = privateKey;
    const passphrase = text(message.passphrase, 4096);
    if (passphrase) request.passphrase = passphrase;
    if (message.agent === true || message.agent === 'default') {
      if (!process.env.SSH_AUTH_SOCK) return { error: '网关所在的机器没有可用的 SSH 代理（SSH_AUTH_SOCK 未设置）' };
      request.agent = process.env.SSH_AUTH_SOCK;
    } else {
      request.agent = text(message.agent, 256) || undefined;
    }
    if (request.privateKey) {
      const problem = checkPrivateKey(request.privateKey, request.passphrase);
      if (problem) return { error: problem };
    }
    return { request };
  }

  // 同一地址连续输错令牌达到 5 次后，一分钟内不再接受连接
  const failures = new Map();

  function tooManyFailures(ip) {
    const entry = failures.get(ip);
    return Boolean(entry && entry.until > Date.now() && entry.count >= 5);
  }

  function recordFailure(ip) {
    const now = Date.now();
    const entry = failures.get(ip);
    if (!entry || entry.until <= now) {
      if (failures.size > 1000) {
        for (const [key, value] of failures) if (value.until <= now) failures.delete(key);
      }
      failures.set(ip, { count: 1, until: now + 60000 });
    } else {
      entry.count += 1;
    }
  }

  const sessions = new Set();
  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 16 * 1024 * 1024 });

  wss.on('connection', (ws, req) => {
    ws.isAlive = true;
    ws.on('pong', () => {
      ws.isAlive = true;
    });

    const ip = req.socket.remoteAddress || 'unknown';
    const origin = req.headers.origin;
    if (ALLOWED_ORIGINS.length > 0 && (!origin || !ALLOWED_ORIGINS.includes(origin))) {
      ws.close(4003, 'origin not allowed');
      return;
    }
    if (sessions.size >= MAX_SESSIONS) {
      ws.send(JSON.stringify({ type: 'error', message: '网关连接数已达上限' }));
      ws.close(4002, 'too many sessions');
      return;
    }

    let session = null;
    const authTimer = setTimeout(() => {
      if (!session) ws.close(4008, 'auth timeout');
    }, 10000);

    ws.on('message', (data, isBinary) => {
      if (session) {
        // 单条消息处理出错只影响这条连接，不能让整个网关崩溃
        try {
          if (isBinary) {
            session.handleBinary(toBuffer(data));
          } else {
            const message = parseMessage(data);
            if (message) session.handleMessage(message);
          }
        } catch (err) {
          log('处理消息出错：' + (err && err.message));
        }
        return;
      }
      if (isBinary) return;
      const message = parseMessage(data);
      if (!message || message.type !== 'connect') return;

      if (tooManyFailures(ip)) {
        ws.close(4029, 'too many attempts');
        return;
      }
      if (!tokenMatches(message.token)) {
        recordFailure(ip);
        ws.send(JSON.stringify({ type: 'error', message: '网关令牌不正确' }));
        ws.close(4001, 'unauthorized');
        return;
      }
      const checked = validateConnect(message);
      if (checked.error) {
        ws.send(JSON.stringify({ type: 'error', message: checked.error }));
        ws.close(4000, 'bad request');
        return;
      }
      clearTimeout(authTimer);
      sessions.add(ws);
      try {
        session = startSshSession({ ws, request: checked.request, log });
      } catch (err) {
        sessions.delete(ws);
        log('建立会话失败：' + (err && err.message));
        ws.send(JSON.stringify({ type: 'error', message: '网关内部错误' }));
        ws.close(1011, 'internal error');
      }
    });

    ws.on('close', () => {
      clearTimeout(authTimer);
      sessions.delete(ws);
      if (session) session.close();
    });
    ws.on('error', () => {
      // 关闭事件会随后触发，由它清理会话
    });
  });

  // 定期 ping，清理已经断网但没有正常关闭的连接
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (ws.isAlive === false) {
        ws.terminate();
        continue;
      }
      ws.isAlive = false;
      ws.ping();
    }
  }, 30000);
  wss.on('close', () => clearInterval(heartbeat));

  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') console.error(`端口 ${PORT} 已被占用，请换一个端口：--port 7789`);
    else console.error('网关启动失败：' + err.message);
    process.exit(1);
  });

  server.listen(PORT, HOST, () => {
    const shown = HOST === '0.0.0.0' || HOST === '::' ? '127.0.0.1' : HOST;
    const hostPart = shown.includes(':') ? `[${shown}]` : shown;
    const page = `http://${hostPart}:${PORT}/shell`;
    console.log('Web Shell 网关已启动');
    console.log(`  页面地址   ${page}`);
    console.log(`  WebSocket  ws://${hostPart}:${PORT}/ws`);
    console.log(`  访问令牌   ${TOKEN}`);
    console.log('  关闭这个窗口就会停止网关');
    if (HOST !== '127.0.0.1' && HOST !== 'localhost' && HOST !== '::1') {
      console.log('  警告：正在监听非本机地址，网关可被其他设备访问，请勿暴露到公网');
    }
    if (!embedded && !existsSync(path.join(STATIC_DIR, 'index.html'))) {
      console.log('  提示：没有找到前端构建产物，页面需要先执行 npm run build');
    }
    const autoOpen = args.open === null ? Boolean(sea) : args.open;
    if (autoOpen && !process.env.CI) openBrowser(page);
  });

  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, () => {
      for (const ws of wss.clients) ws.terminate();
      wss.close();
      server.close(() => process.exit(0));
      setTimeout(() => process.exit(0), 1000).unref();
    });
  }
}

main().catch((err) => {
  console.error('网关启动失败：' + (err && err.message ? err.message : err));
  process.exit(1);
});
