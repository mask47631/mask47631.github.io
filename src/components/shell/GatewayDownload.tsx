// 网关可执行文件由发布工作流上传到 GitHub Releases。
// 页面托管在 GitHub Pages 时按自己的地址推断仓库；换到其他域名时改下面的默认地址。
function releaseBase(): string {
  const host = window.location.hostname;
  if (host.endsWith('.github.io')) {
    const owner = host.split('.')[0];
    const project = import.meta.env.BASE_URL.replace(/\//g, '');
    return `https://github.com/${owner}/${project || `${owner}.github.io`}/releases/latest/download/`;
  }
  return 'https://github.com/mask47631/mask47631.github.io/releases/latest/download/';
}

const FILES = [
  { label: 'Windows', file: 'webshell-gateway-win32-x64.exe' },
  { label: 'macOS（Apple 芯片）', file: 'webshell-gateway-darwin-arm64' },
  { label: 'macOS（Intel）', file: 'webshell-gateway-darwin-x64' },
  { label: 'Linux', file: 'webshell-gateway-linux-x64' }
];

export default function GatewayDownload() {
  const base = releaseBase();
  return (
    <div className="gateway-download">
      <p className="gateway-download-title">没有网关？下载后直接运行：</p>
      <div className="gateway-download-links">
        {FILES.map((item) => (
          <a key={item.file} className="btn btn-small" href={base + item.file}>
            {item.label}
          </a>
        ))}
      </div>
      <p className="field-hint">
        运行后会自动打开浏览器，关掉它的窗口网关就停止。Windows 首次运行若弹出 SmartScreen 提示，点“更多信息 →
        仍要运行”；macOS 首次运行请右键 → 打开。
      </p>
    </div>
  );
}
