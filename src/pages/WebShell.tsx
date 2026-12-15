import { useCallback, useEffect, useRef, useState } from 'react';
import Layout from '../components/Layout';
import CommandPanel from '../components/shell/CommandPanel';
import ConfigDialog from '../components/shell/ConfigDialog';
import GatewayDownload from '../components/shell/GatewayDownload';
import {
  AuthPromptDialog,
  ConfirmDialog,
  HostKeyDialog,
  MasterPasswordDialog,
  TokenDialog
} from '../components/shell/Prompts';
import ServerDialog, { type ServerDialogResult } from '../components/shell/ServerDialog';
import ServerPanel from '../components/shell/ServerPanel';
import SftpPanel from '../components/shell/SftpPanel';
import { usePageTitle } from '../hooks/usePageTitle';
import { useShell } from '../hooks/useShell';
import { downloadBlob } from '../lib/shell/format';
import type { ShellSession } from '../lib/shell/session';
import type { QuickCommand, ServerInfo, ServerSecret } from '../lib/shell/types';

type ServerDialogState =
  | { mode: 'add' }
  | { mode: 'edit'; server: ServerInfo }
  | {
      mode: 'connect';
      server: ServerInfo;
      resolve: (input: { secret: ServerSecret; remember: boolean } | null) => void;
    };

// 终端容器：ref 回调保持稳定，避免每次渲染都把终端摘下再挂上
function SessionHost({ session, active }: { session: ShellSession; active: boolean }) {
  const ref = useCallback((node: HTMLDivElement | null) => session.attach(node), [session]);
  return <div className={active ? 'shell-term is-active' : 'shell-term'} ref={ref} />;
}

export default function WebShell() {
  usePageTitle('Web Shell');
  const shell = useShell();
  const { snapshot, settings } = shell;
  const { sessions, activeId } = snapshot;
  const active = shell.activeSession;
  const activeView = sessions.find((session) => session.id === activeId) ?? null;

  const [side, setSide] = useState<'servers' | 'commands'>('servers');
  // 窄屏先让出空间给终端，侧栏由用户点开
  const [sideOpen, setSideOpen] = useState(() => window.matchMedia('(min-width: 900px)').matches);
  const [filesOpen, setFilesOpen] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [serverDialog, setServerDialog] = useState<ServerDialogState | null>(null);
  const [configOpen, setConfigOpen] = useState(false);
  const [deleting, setDeleting] = useState<ServerInfo | null>(null);
  const terminalsRef = useRef<HTMLDivElement>(null);

  // 终端区域大小变化（窗口缩放、面板开关、全屏）时重新适配终端
  useEffect(() => {
    const node = terminalsRef.current;
    if (!node) return;
    let frame = 0;
    const observer = new ResizeObserver(() => {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(() => shell.manager?.getActive()?.fitToHost());
    });
    observer.observe(node);
    return () => {
      observer.disconnect();
      window.cancelAnimationFrame(frame);
    };
  }, [shell.manager]);

  function askCredentials(server: ServerInfo): Promise<{ secret: ServerSecret; remember: boolean } | null> {
    return new Promise((resolve) => setServerDialog({ mode: 'connect', server, resolve }));
  }

  async function connect(server: ServerInfo) {
    let secret = await shell.loadSecret(server);
    if (!secret) {
      if (server.auth === 'agent') {
        secret = {};
      } else {
        const input = await askCredentials(server);
        if (!input) return;
        if (input.remember) {
          if (!(await shell.saveSecret(server, input.secret))) return;
        } else {
          shell.keepSecret(server, input.secret);
        }
        secret = input.secret;
      }
    }
    await shell.openSession(server, secret);
  }

  async function submitServer(result: ServerDialogResult) {
    const state = serverDialog;
    setServerDialog(null);
    if (!state) return;
    if (state.mode === 'connect') {
      state.resolve({ secret: result.secret ?? {}, remember: result.remember });
      return;
    }
    if (!(await shell.saveServer(result.server, result.secret, result.remember))) return;
    // 没勾"记住"的凭据不落盘，但本次打开页面期间有效，连接时不用再填一遍
    if (result.secret && !result.remember) shell.keepSecret(result.server, result.secret);
    shell.showNotice(
      result.connect ? `已保存「${result.server.name}」，正在连接。` : `已保存「${result.server.name}」。`,
      'ok'
    );
    if (result.connect) await connect(result.server);
  }

  function closeServerDialog() {
    const state = serverDialog;
    setServerDialog(null);
    if (state?.mode === 'connect') state.resolve(null);
  }

  function runCommand(command: QuickCommand, execute: boolean) {
    if (!active) {
      shell.showNotice('请先连接一台服务器。', 'error');
      return;
    }
    if (!active.sendText(command.command, execute)) {
      shell.showNotice('当前会话还没有可用的终端。', 'error');
    }
  }

  async function copy() {
    if (active && !(await active.copySelection())) shell.showNotice('没有选中的内容。');
  }

  async function paste() {
    if (active && !(await active.paste())) {
      shell.showNotice('浏览器不允许读取剪贴板，请直接按 Ctrl+V 粘贴。', 'error');
    }
  }

  function exportLog() {
    if (!active) return;
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    downloadBlob(new Blob([active.exportLog()], { type: 'text/plain;charset=utf-8' }), `${active.server.name}-${stamp}.txt`);
  }

  function closeSearch() {
    setSearchOpen(false);
    active?.clearSearch();
  }

  let statusText = '';
  if (activeView) {
    if (activeView.status === 'connecting') statusText = `正在连接 ${activeView.address}…`;
    else if (activeView.status === 'connected') {
      statusText = `已连接 ${activeView.address}${activeView.hasShell ? '' : '（这台服务器没有给终端，只能使用 SFTP）'}`;
    } else statusText = `已断开 ${activeView.address}：${activeView.message}`;
  }

  const noTerminal = !active;

  return (
    <Layout wide>
      <div className={fullscreen ? 'shell shell-fullscreen' : 'shell'}>
        {!fullscreen && (
          <div className="shell-head">
            <div>
              <h1 className="page-title">Web Shell</h1>
              <p className="shell-lead">
                在浏览器里连接 SSH 服务器：终端、SFTP 文件管理、常用命令。服务器信息和凭据保存在本机浏览器里。
              </p>
            </div>
            <button type="button" className="btn" onClick={() => setConfigOpen(true)}>
              设置与导入导出
            </button>
          </div>
        )}
        {shell.notice.text && (
          <p className={`status ${shell.notice.kind}`} role="status">
            {shell.notice.text}
          </p>
        )}

        <div className="shell-body">
          {!fullscreen && sideOpen && (
            <aside className="shell-side">
              <div className="shell-seg">
                <button type="button" className={side === 'servers' ? 'is-on' : ''} onClick={() => setSide('servers')}>
                  服务器
                </button>
                <button type="button" className={side === 'commands' ? 'is-on' : ''} onClick={() => setSide('commands')}>
                  常用命令
                </button>
                <button type="button" className="shell-seg-close" onClick={() => setSideOpen(false)} aria-label="收起侧栏">
                  ×
                </button>
              </div>
              {side === 'servers' ? (
                <ServerPanel
                  servers={shell.servers}
                  openIds={sessions.map((session) => session.serverId)}
                  onConnect={(server) => void connect(server)}
                  onAdd={() => setServerDialog({ mode: 'add' })}
                  onEdit={(server) => setServerDialog({ mode: 'edit', server })}
                  onDelete={(server) => setDeleting(server)}
                />
              ) : (
                <CommandPanel
                  commands={shell.commands}
                  runOnClick={settings.runOnClick}
                  onToggleRunOnClick={(value) => shell.updateSettings({ runOnClick: value })}
                  onRun={runCommand}
                  onAdd={shell.addCommand}
                  onUpdate={shell.updateCommand}
                  onDelete={shell.deleteCommand}
                  onMove={shell.moveCommand}
                />
              )}
            </aside>
          )}

          <section className="shell-main">
            <div className="shell-tabs" role="tablist">
              {!fullscreen && !sideOpen && (
                <button type="button" className="btn btn-small" onClick={() => setSideOpen(true)}>
                  侧栏
                </button>
              )}
              {sessions.map((session) => (
                <div
                  key={session.id}
                  className={`shell-tab is-${session.status}${session.id === activeId ? ' is-active' : ''}`}
                  role="tab"
                  aria-selected={session.id === activeId}
                  tabIndex={0}
                  onClick={() => shell.manager?.activate(session.id)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      shell.manager?.activate(session.id);
                    }
                  }}
                  title={session.address}
                >
                  <span className={`shell-dot is-${session.status}`} aria-hidden="true" />
                  <span className="shell-tab-title">{session.title}</span>
                  <button
                    type="button"
                    className="shell-tab-close"
                    onClick={(event) => {
                      event.stopPropagation();
                      shell.manager?.close(session.id);
                    }}
                    aria-label={`关闭 ${session.title}`}
                  >
                    ×
                  </button>
                </div>
              ))}
              {!fullscreen && (
                <button type="button" className="btn btn-small" onClick={() => setServerDialog({ mode: 'add' })}>
                  新连接
                </button>
              )}
            </div>

            <div className="shell-toolbar">
              {!fullscreen && (
                <>
                  <button
                    type="button"
                    className={filesOpen ? 'btn btn-small is-on' : 'btn btn-small'}
                    onClick={() => setFilesOpen(!filesOpen)}
                  >
                    文件
                  </button>
                  <span className="shell-sep" aria-hidden="true" />
                </>
              )}
              <button type="button" className="btn btn-small" onClick={() => void copy()} disabled={noTerminal}>
                复制
              </button>
              <button type="button" className="btn btn-small" onClick={() => void paste()} disabled={noTerminal}>
                粘贴
              </button>
              <button type="button" className="btn btn-small" onClick={() => active?.clear()} disabled={noTerminal}>
                清屏
              </button>
              <button type="button" className="btn btn-small" onClick={() => active?.selectAll()} disabled={noTerminal}>
                全选
              </button>
              <button
                type="button"
                className={searchOpen ? 'btn btn-small is-on' : 'btn btn-small'}
                onClick={() => (searchOpen ? closeSearch() : setSearchOpen(true))}
                disabled={noTerminal}
              >
                查找
              </button>
              <button
                type="button"
                className="btn btn-small"
                onClick={() => shell.updateSettings({ fontSize: Math.max(10, settings.fontSize - 1) })}
                aria-label="减小字号"
              >
                A-
              </button>
              <button
                type="button"
                className="btn btn-small"
                onClick={() => shell.updateSettings({ fontSize: Math.min(28, settings.fontSize + 1) })}
                aria-label="增大字号"
              >
                A+
              </button>
              <button type="button" className="btn btn-small" onClick={exportLog} disabled={noTerminal}>
                导出记录
              </button>
              <button type="button" className="btn btn-small" onClick={() => setFullscreen(!fullscreen)}>
                {fullscreen ? '退出全屏' : '全屏'}
              </button>
              {activeView?.status === 'disconnected' && (
                <button type="button" className="btn btn-small btn-primary" onClick={() => active?.reconnect()}>
                  重新连接
                </button>
              )}
              {activeView?.status === 'connected' && (
                <button type="button" className="btn btn-small" onClick={() => active?.disconnect()}>
                  断开
                </button>
              )}
            </div>

            {searchOpen && (
              <div className="shell-search">
                <input
                  value={searchTerm}
                  onChange={(event) => {
                    setSearchTerm(event.target.value);
                    active?.findNext(event.target.value);
                  }}
                  onKeyDown={(event) => {
                    if (event.key !== 'Enter') return;
                    if (event.shiftKey) active?.findPrevious(searchTerm);
                    else active?.findNext(searchTerm);
                  }}
                  placeholder="查找"
                  aria-label="查找"
                  autoFocus
                />
                <button type="button" className="btn btn-small" onClick={() => active?.findPrevious(searchTerm)}>
                  上一个
                </button>
                <button type="button" className="btn btn-small" onClick={() => active?.findNext(searchTerm)}>
                  下一个
                </button>
                <button type="button" className="btn btn-small" onClick={closeSearch}>
                  关闭
                </button>
              </div>
            )}

            <div
              className={settings.theme === 'light' ? 'shell-terminals is-light' : 'shell-terminals'}
              ref={terminalsRef}
            >
              {sessions.map((session) => {
                const instance = shell.manager?.get(session.id);
                if (!instance) return null;
                return <SessionHost key={session.id} session={instance} active={session.id === activeId} />;
              })}
              {sessions.length === 0 && (
                <div className="shell-welcome">
                  <p className="shell-welcome-title">还没有打开的会话</p>
                  <p>打开侧栏选择一台服务器连接，或者点“新连接”添加一台。连接前需要先启动网关。</p>
                  <GatewayDownload />
                </div>
              )}
            </div>
            <div className="shell-status">{statusText}</div>
          </section>

          {!fullscreen && filesOpen && (
            <aside className="shell-files">
              <SftpPanel
                session={active}
                showHidden={settings.showHidden}
                onToggleHidden={() => shell.updateSettings({ showHidden: !settings.showHidden })}
                onNotice={shell.showNotice}
              />
            </aside>
          )}
        </div>
      </div>

      {serverDialog && (
        <ServerDialog
          mode={serverDialog.mode}
          server={serverDialog.mode === 'add' ? null : serverDialog.server}
          hasSecret={serverDialog.mode !== 'add' && shell.hasSecret(serverDialog.server.id)}
          vaultSupported={shell.vault.supported}
          onSubmit={(result) => void submitServer(result)}
          onClose={closeServerDialog}
        />
      )}
      {configOpen && <ConfigDialog shell={shell} onClose={() => setConfigOpen(false)} />}
      {deleting && (
        <ConfirmDialog
          title="删除服务器"
          message={`确定删除「${deleting.name}」？已保存的凭据也会一起删除。`}
          confirmText="删除"
          danger
          onConfirm={() => {
            shell.deleteServer(deleting.id);
            setDeleting(null);
          }}
          onCancel={() => setDeleting(null)}
        />
      )}
      {shell.masterPrompt && <MasterPasswordDialog prompt={shell.masterPrompt} />}
      {shell.authPrompt && <AuthPromptDialog prompt={shell.authPrompt} onAnswer={shell.answerAuth} />}
      {shell.hostKeyPrompt && (
        <HostKeyDialog prompt={shell.hostKeyPrompt} onTrust={shell.trustHost} onReject={shell.rejectHost} />
      )}
      {shell.tokenPrompt && <TokenDialog onSubmit={shell.answerToken} />}
    </Layout>
  );
}
