// GitHub Pages 的 404 回退页会把原路径放进 ?redirect=，这里在路由初始化前还原
export function restoreRedirect(): void {
  const redirect = new URLSearchParams(window.location.search).get('redirect');
  if (!redirect) return;

  const target = import.meta.env.BASE_URL + redirect.replace(/^\/+/, '');
  window.history.replaceState(null, '', target);
}
