import { registerSW } from 'virtual:pwa-register';

const CHECK_INTERVAL = 60 * 60 * 1000;
const MIN_GAP = 5 * 60 * 1000;

// 新版 Service Worker 接管页面后，vite-plugin-pwa 会自动刷新页面；这里只负责定期检查更新
export function setupPWA(): void {
  registerSW({
    immediate: true,
    onRegisteredSW(_swUrl, registration) {
      if (!registration) return;

      let lastCheck = Date.now();
      const check = () => {
        if (Date.now() - lastCheck < MIN_GAP) return;
        lastCheck = Date.now();
        registration.update().catch(() => {});
      };

      setInterval(check, CHECK_INTERVAL);
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') check();
      });
      window.addEventListener('pageshow', check);
    }
  });
}
