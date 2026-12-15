import { AUTH_TYPES, type AuthConfig, type AuthType } from '../../lib/api/types';

const AUTH_LABELS: Record<AuthType, string> = {
  none: '无',
  basic: 'Basic（用户名 + 密码）',
  bearer: 'Bearer Token',
  apikey: 'API Key'
};

export default function AuthEditor({ auth, onChange }: { auth: AuthConfig; onChange: (auth: AuthConfig) => void }) {
  const update = (patch: Partial<AuthConfig>) => onChange({ ...auth, ...patch });

  return (
    <div className="api-body-editor">
      <label className="field">
        认证方式
        <select value={auth.type} onChange={(event) => update({ type: event.target.value as AuthType })}>
          {AUTH_TYPES.map((type) => (
            <option key={type} value={type}>
              {AUTH_LABELS[type]}
            </option>
          ))}
        </select>
      </label>

      {auth.type === 'none' && <p className="api-hint">不带认证信息。需要别的认证方式时，在“请求头”里自己加。</p>}

      {auth.type === 'basic' && (
        <div className="form-grid">
          <label className="field-block">
            用户名
            <input
              value={auth.username}
              onChange={(event) => update({ username: event.target.value })}
              autoComplete="off"
              spellCheck={false}
            />
          </label>
          <label className="field-block">
            密码
            <input
              type="password"
              value={auth.password}
              onChange={(event) => update({ password: event.target.value })}
              autoComplete="new-password"
            />
          </label>
        </div>
      )}

      {auth.type === 'bearer' && (
        <div className="form-grid">
          <label className="field-block">
            Token
            <input
              value={auth.token}
              onChange={(event) => update({ token: event.target.value })}
              placeholder="可以用 {{变量}} 引用"
              autoComplete="off"
              spellCheck={false}
            />
          </label>
          <label className="field-block">
            前缀
            <input
              value={auth.prefix}
              onChange={(event) => update({ prefix: event.target.value })}
              placeholder="Bearer"
              autoComplete="off"
              spellCheck={false}
            />
          </label>
        </div>
      )}

      {auth.type === 'apikey' && (
        <div className="form-grid">
          <label className="field-block">
            名称
            <input
              value={auth.apiKey}
              onChange={(event) => update({ apiKey: event.target.value })}
              placeholder="例如 X-API-Key"
              autoComplete="off"
              spellCheck={false}
            />
          </label>
          <label className="field-block">
            值
            <input
              value={auth.apiValue}
              onChange={(event) => update({ apiValue: event.target.value })}
              placeholder="可以用 {{变量}} 引用"
              autoComplete="off"
              spellCheck={false}
            />
          </label>
          <label className="field-block">
            放在
            <select value={auth.apiIn} onChange={(event) => update({ apiIn: event.target.value as 'header' | 'query' })}>
              <option value="header">请求头</option>
              <option value="query">查询参数</option>
            </select>
          </label>
        </div>
      )}

      {auth.type !== 'none' && (
        <p className="api-hint">认证信息会加到请求里；请求头里自己填的同名项会被它覆盖。认证信息明文保存在这台电脑的浏览器里。</p>
      )}
    </div>
  );
}
