import { useState, type ChangeEvent, type FormEvent } from 'react';
import type { useShell } from '../../hooks/useShell';
import { downloadBlob } from '../../lib/shell/format';
import { DEFAULT_GATEWAY_URL, type ImportMode } from '../../lib/shell/storage';
import type { TerminalTheme } from '../../lib/shell/types';
import GatewayDownload from './GatewayDownload';
import Modal from './Modal';
import { ConfirmDialog } from './Prompts';

type Props = {
  shell: ReturnType<typeof useShell>;
  onClose: () => void;
};

export default function ConfigDialog({ shell, onClose }: Props) {
  const { settings, vault } = shell;
  const [gatewayUrl, setGatewayUrl] = useState(settings.gatewayUrl);
  const [gatewayToken, setGatewayToken] = useState(settings.gatewayToken);
  const [showToken, setShowToken] = useState(false);
  const [fontSize, setFontSize] = useState(String(settings.fontSize));
  const [scrollback, setScrollback] = useState(String(settings.scrollback));
  const [testResult, setTestResult] = useState('');
  const [includeSecrets, setIncludeSecrets] = useState(false);
  const [importMode, setImportMode] = useState<ImportMode>('merge');
  const [importText, setImportText] = useState('');
  const [importName, setImportName] = useState('');
  const [master, setMaster] = useState({ current: '', next: '', confirm: '' });
  const [masterError, setMasterError] = useState('');
  const [confirm, setConfirm] = useState<'vault' | 'all' | null>(null);

  async function test() {
    setTestResult('正在测试…');
    setTestResult(await shell.checkGateway(gatewayUrl.trim() || DEFAULT_GATEWAY_URL));
  }

  async function exportConfig() {
    const text = await shell.exportConfig(includeSecrets);
    if (text === null) return;
    const date = new Date().toISOString().slice(0, 10);
    downloadBlob(new Blob([text], { type: 'application/json' }), `webshell-config-${date}.json`);
    shell.showNotice(includeSecrets ? '已导出配置，文件里包含明文凭据，请妥善保管。' : '已导出配置。', 'ok');
  }

  async function readImport(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      setImportText(await file.text());
      setImportName(file.name);
    } catch {
      shell.showNotice('读取文件失败。', 'error');
    }
  }

  async function runImport() {
    if (!importText) return;
    const summary = await shell.importConfig(importText, importMode);
    if (!summary) return;
    setImportText('');
    setImportName('');
    shell.showNotice(
      `已导入 ${summary.servers} 台服务器、${summary.commands} 条命令、${summary.credentials} 份凭据。`,
      'ok'
    );
    onClose();
  }

  async function changeMaster(event: FormEvent) {
    event.preventDefault();
    if (master.next.length < 6) {
      setMasterError('新主密码至少 6 位。');
      return;
    }
    if (master.next !== master.confirm) {
      setMasterError('两次输入的新主密码不一致。');
      return;
    }
    const problem = await shell.changeMaster(master.current, master.next);
    if (problem) {
      setMasterError(`${problem}。`);
      return;
    }
    setMaster({ current: '', next: '', confirm: '' });
    setMasterError('');
    shell.showNotice('主密码已修改。', 'ok');
  }

  return (
    <Modal title="设置与导入导出" wide onClose={onClose}>
      <div className="config">
        <section className="config-section">
          <h3 className="config-title">网关</h3>
          <label className="field-block">
            网关地址
            <input
              value={gatewayUrl}
              onChange={(event) => {
                setGatewayUrl(event.target.value);
                shell.updateSettings({ gatewayUrl: event.target.value.trim() });
              }}
              placeholder={`留空自动判断，本机默认 ${DEFAULT_GATEWAY_URL}`}
              spellCheck={false}
            />
          </label>
          <label className="field-block">
            访问令牌
            <span className="config-token">
              <input
                type={showToken ? 'text' : 'password'}
                value={gatewayToken}
                onChange={(event) => {
                  setGatewayToken(event.target.value);
                  shell.updateSettings({ gatewayToken: event.target.value.trim() });
                }}
                placeholder="页面由网关托管时不需要填"
                autoComplete="off"
              />
              <button type="button" className="btn btn-small" onClick={() => setShowToken(!showToken)}>
                {showToken ? '隐藏' : '显示'}
              </button>
            </span>
          </label>
          <div className="config-row">
            <button type="button" className="btn" onClick={() => void test()}>
              测试连接
            </button>
            {testResult && <span className="status">{testResult}</span>}
          </div>
          <p className="config-help">
            浏览器不能直接连 SSH，需要先启动网关：在项目根目录运行 <code>npm run gateway</code>（第一次先运行{' '}
            <code>npm --prefix server install</code>），或者下载下面的可执行文件。网关启动时会打印访问令牌。
          </p>
          <GatewayDownload />
        </section>

        <section className="config-section">
          <h3 className="config-title">终端</h3>
          <div className="form-grid">
            <label className="field-block">
              字号
              <input
                type="number"
                min={10}
                max={28}
                value={fontSize}
                onChange={(event) => {
                  setFontSize(event.target.value);
                  const size = Number(event.target.value);
                  if (Number.isInteger(size) && size >= 10 && size <= 28) shell.updateSettings({ fontSize: size });
                }}
                onBlur={() => setFontSize(String(shell.settings.fontSize))}
              />
            </label>
            <label className="field-block">
              历史行数
              <input
                type="number"
                min={0}
                max={100000}
                step={500}
                value={scrollback}
                onChange={(event) => {
                  setScrollback(event.target.value);
                  const lines = Number(event.target.value);
                  if (Number.isInteger(lines) && lines >= 0 && lines <= 100000) {
                    shell.updateSettings({ scrollback: lines });
                  }
                }}
                onBlur={() => setScrollback(String(shell.settings.scrollback))}
              />
            </label>
            <label className="field-block">
              配色
              <select
                value={settings.theme}
                onChange={(event) => shell.updateSettings({ theme: event.target.value as TerminalTheme })}
              >
                <option value="dark">深色</option>
                <option value="light">浅色</option>
              </select>
            </label>
            <label className="shell-check">
              <input
                type="checkbox"
                checked={settings.verifyHostKey}
                onChange={(event) => shell.updateSettings({ verifyHostKey: event.target.checked })}
              />
              连接时校验主机密钥
            </label>
          </div>
        </section>

        <section className="config-section">
          <h3 className="config-title">主密码</h3>
          {!vault.supported ? (
            <p className="status error">当前页面不是安全上下文（需要 HTTPS 或 localhost），无法加密保存凭据。</p>
          ) : !vault.exists ? (
            <p className="config-help">还没有设置主密码。添加服务器时勾选“记住凭据”会提示设置。</p>
          ) : (
            <>
              <div className="config-row">
                <span className="status">
                  {vault.unlocked ? '已解锁。' : '未解锁，读取或保存凭据时会要求输入。'}
                </span>
                {vault.unlocked && (
                  <button type="button" className="btn btn-small" onClick={shell.lock}>
                    锁定
                  </button>
                )}
                <button type="button" className="btn btn-small" onClick={() => setConfirm('vault')}>
                  重置主密码
                </button>
              </div>
              <form className="form-grid" onSubmit={(event) => void changeMaster(event)}>
                <label className="field-block">
                  当前主密码
                  <input
                    type="password"
                    value={master.current}
                    onChange={(event) => setMaster({ ...master, current: event.target.value })}
                    autoComplete="off"
                  />
                </label>
                <label className="field-block">
                  新主密码
                  <input
                    type="password"
                    value={master.next}
                    onChange={(event) => setMaster({ ...master, next: event.target.value })}
                    autoComplete="off"
                  />
                </label>
                <label className="field-block">
                  确认新主密码
                  <input
                    type="password"
                    value={master.confirm}
                    onChange={(event) => setMaster({ ...master, confirm: event.target.value })}
                    autoComplete="off"
                  />
                </label>
                <div className="config-row">
                  <button type="submit" className="btn">
                    修改主密码
                  </button>
                  {masterError && <span className="status error">{masterError}</span>}
                </div>
              </form>
            </>
          )}
        </section>

        <section className="config-section">
          <h3 className="config-title">导出与导入</h3>
          <p className="config-help">导出的文件包含服务器列表、常用命令、终端设置和已信任的主机密钥。</p>
          <div className="config-row">
            <label className="shell-check">
              <input
                type="checkbox"
                checked={includeSecrets}
                onChange={(event) => setIncludeSecrets(event.target.checked)}
              />
              包含密码和私钥（明文）
            </label>
            <button type="button" className="btn" onClick={() => void exportConfig()}>
              导出配置
            </button>
          </div>
          {includeSecrets && (
            <p className="status error">导出的文件里密码和私钥是明文，任何拿到这个文件的人都能看到，请妥善保管。</p>
          )}
          <div className="config-row">
            <label className="btn">
              选择文件
              <input type="file" accept=".json,application/json" onChange={readImport} hidden />
            </label>
            <select value={importMode} onChange={(event) => setImportMode(event.target.value as ImportMode)}>
              <option value="merge">合并：同名覆盖，其余保留</option>
              <option value="replace">覆盖：只保留导入的内容</option>
            </select>
            <button type="button" className="btn btn-primary" onClick={() => void runImport()} disabled={!importText}>
              导入
            </button>
          </div>
          {importName && <p className="config-help">已读取 {importName}，点击“导入”后生效。</p>}
          <div className="config-row">
            <button type="button" className="btn btn-danger" onClick={() => setConfirm('all')}>
              清空所有配置
            </button>
          </div>
        </section>

        <div className="prompt-actions">
          <button type="button" className="btn btn-primary" onClick={onClose}>
            完成
          </button>
        </div>
      </div>

      {confirm === 'vault' && (
        <ConfirmDialog
          title="重置主密码"
          message="重置后已保存的密码和私钥会全部作废，需要重新填写。服务器列表和常用命令不受影响。"
          confirmText="重置"
          danger
          onConfirm={() => {
            setConfirm(null);
            shell.resetVault();
            shell.showNotice('主密码已重置。', 'ok');
          }}
          onCancel={() => setConfirm(null)}
        />
      )}
      {confirm === 'all' && (
        <ConfirmDialog
          title="清空所有配置"
          message="服务器、常用命令、设置、已保存的凭据和主密码都会删除，并且无法恢复。"
          confirmText="清空"
          danger
          onConfirm={() => {
            setConfirm(null);
            shell.resetAll();
            onClose();
            shell.showNotice('已清空所有配置。', 'ok');
          }}
          onCancel={() => setConfirm(null)}
        />
      )}
    </Modal>
  );
}
