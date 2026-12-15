import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// 站点发布在根路径（mask47631.github.io 用户站点）；改成项目站点时改为 '/仓库名/'
const base = '/';

// GitHub Pages 对未知路径返回 404.html，这里把原路径带回首页，由应用还原后显示对应页面
function githubPagesFallback(): Plugin {
  return {
    name: 'github-pages-fallback',
    apply: 'build',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: '404.html',
        source: `<!DOCTYPE html>
<html lang="zh-CN">
  <head>
    <meta charset="utf-8" />
    <title>跳转中…</title>
    <script>
      var base = '${base}';
      var path = location.pathname.slice(base.length) + location.search + location.hash;
      location.replace(base + '?redirect=' + encodeURIComponent(path));
    </script>
  </head>
  <body></body>
</html>
`
      });
    }
  };
}

export default defineConfig({
  base,
  // 本地开发时把网关的 WebSocket 和令牌接口转发过去，页面和网关同源
  server: {
    proxy: {
      '/ws': { target: 'ws://127.0.0.1:7788', ws: true },
      '/gateway-info.json': 'http://127.0.0.1:7788'
    }
  },
  plugins: [
    react(),
    githubPagesFallback(),
    VitePWA({
      registerType: 'autoUpdate',
      // 注册逻辑在 src/lib/pwa.ts 里，用于定期检查更新
      injectRegister: false,
      // 图标已由 globPatterns 覆盖，不需要再按 manifest 重复加入预缓存
      includeManifestIcons: false,
      manifest: {
        name: 'Mask47631网页工具箱',
        short_name: '工具箱',
        description: '纯前端网页工具箱：JSON、XML 等小工具，数据只在浏览器本地处理。',
        lang: 'zh-CN',
        display: 'standalone',
        background_color: '#ffffff',
        theme_color: '#ffffff',
        icons: [
          {
            src: 'icons/icon-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any'
          },
          {
            src: 'icons/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any'
          }
        ]
      },
      workbox: {
        // manifest.webmanifest 由插件自己加入预缓存，这里不重复匹配
        globPatterns: ['**/*.{js,css,html,png,svg,ico}'],
        globIgnores: ['404.html'],
        cleanupOutdatedCaches: true,
        // 新版 Service Worker 立即接管页面，应用在 src/lib/pwa.ts 里随之刷新
        skipWaiting: true,
        clientsClaim: true
      }
    })
  ]
});
