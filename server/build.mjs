#!/usr/bin/env node
// 把网关打包成单个可执行文件：esbuild 把源码和依赖打成一个脚本，
// Node 的单文件程序（SEA）把它和前端页面一起注入 Node 可执行文件。
// 用法：node server/build.mjs [前端构建产物目录，默认 ../dist]
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { inject } from 'postject';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(ROOT, 'build');
const DIST = path.resolve(process.argv[2] || path.join(ROOT, '..', 'dist'));
const SENTINEL_FUSE = 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2';

// 页面里的路径用正斜杠，和请求路径一致
function listFiles(dir, prefix = '') {
  const files = [];
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    const key = prefix ? `${prefix}/${name}` : name;
    if (statSync(full).isDirectory()) files.push(...listFiles(full, key));
    else files.push({ key, file: full });
  }
  return files;
}

const dist = statSync(DIST, { throwIfNoEntry: false });
if (!dist || !dist.isDirectory()) {
  console.error(`没有找到前端构建产物 ${DIST}，请先在项目根目录运行 npm run build`);
  process.exit(1);
}

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

// 1. 源码和依赖打成一个 CommonJS 脚本
await build({
  entryPoints: [path.join(ROOT, 'index.mjs')],
  outfile: path.join(OUT, 'gateway.cjs'),
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'cjs',
  // 这些是 ssh2 和 ws 的可选依赖，缺失时它们会退回纯 JS 实现
  external: ['node:sea', 'cpu-features', 'bufferutil', 'utf-8-validate', '*.node'],
  logLevel: 'warning'
});

// 2. 前端页面作为资源内嵌；文件清单单独存一份，程序启动时用它建索引
const files = listFiles(DIST);
const manifest = path.join(OUT, 'manifest.json');
writeFileSync(manifest, JSON.stringify(files.map((item) => item.key)));
const assets = { '_manifest.json': manifest };
for (const item of files) assets[item.key] = item.file;
writeFileSync(
  path.join(OUT, 'sea-config.json'),
  JSON.stringify(
    {
      main: 'gateway.cjs',
      output: 'sea-prep.blob',
      disableExperimentalSEAWarning: true,
      useSnapshot: false,
      useCodeCache: false,
      assets
    },
    null,
    2
  )
);

// 3. 生成要注入的数据块
execFileSync(process.execPath, ['--experimental-sea-config', 'sea-config.json'], { cwd: OUT, stdio: 'inherit' });

// 4. 复制当前运行的 Node 可执行文件并注入
const name = `webshell-gateway-${process.platform}-${process.arch}${process.platform === 'win32' ? '.exe' : ''}`;
const target = path.join(OUT, name);
copyFileSync(process.execPath, target);
await inject(target, 'NODE_SEA_BLOB', readFileSync(path.join(OUT, 'sea-prep.blob')), {
  sentinelFuse: SENTINEL_FUSE,
  machoSegmentName: 'NODE_SEA'
});

// 5. macOS 要求可执行文件有签名，否则 Apple 芯片上无法运行
if (process.platform === 'darwin') {
  try {
    execFileSync('codesign', ['--force', '--sign', '-', target], { stdio: 'inherit' });
  } catch {
    console.warn('签名失败，macOS 上可能无法直接运行');
  }
}

const size = (statSync(target).size / 1024 / 1024).toFixed(1);
console.log(`已生成 ${target}（${size} MB，内嵌 ${files.length} 个页面文件）`);
