import {
  CACHES,
  CHARSETS,
  CREDENTIALS,
  MODES,
  REDIRECTS,
  REFERRER_POLICIES,
  type HttpSettings
} from '../../lib/api/types';

const CREDENTIALS_LABELS: Record<(typeof CREDENTIALS)[number], string> = {
  omit: '不发送 Cookie',
  'same-origin': '仅同源发送 Cookie',
  include: '跨域也发送 Cookie（需要服务器允许）'
};

const MODE_LABELS: Record<(typeof MODES)[number], string> = {
  cors: 'cors（默认，可以读跨域响应）',
  'no-cors': 'no-cors（响应读不到）',
  'same-origin': 'same-origin（只能请求同源地址）'
};

const REDIRECT_LABELS: Record<(typeof REDIRECTS)[number], string> = {
  follow: 'follow（自动跟随）',
  manual: 'manual（不跟随，响应读不到）',
  error: 'error（遇到重定向就报错）'
};

const CHARSET_LABELS: Record<(typeof CHARSETS)[number], string> = {
  auto: '按响应头自动判断',
  'utf-8': 'UTF-8',
  gbk: 'GBK',
  gb18030: 'GB18030',
  big5: 'Big5',
  'iso-8859-1': 'ISO-8859-1',
  'utf-16le': 'UTF-16LE'
};

export default function SettingsEditor({
  settings,
  onChange
}: {
  settings: HttpSettings;
  onChange: (settings: HttpSettings) => void;
}) {
  const update = (patch: Partial<HttpSettings>) => onChange({ ...settings, ...patch });

  return (
    <div className="api-body-editor">
      <div className="form-grid">
        <label className="field-block">
          超时（毫秒）
          <input
            type="number"
            min={0}
            max={600000}
            step={1000}
            value={settings.timeout}
            onChange={(event) => update({ timeout: Math.max(0, Math.min(600000, Number(event.target.value) || 0)) })}
            inputMode="numeric"
          />
          <span className="field-hint">0 表示不限制，最长 10 分钟</span>
        </label>
        <label className="field-block">
          Cookie
          <select
            value={settings.credentials}
            onChange={(event) => update({ credentials: event.target.value as HttpSettings['credentials'] })}
          >
            {CREDENTIALS.map((item) => (
              <option key={item} value={item}>
                {CREDENTIALS_LABELS[item]}
              </option>
            ))}
          </select>
        </label>
        <label className="field-block">
          模式
          <select value={settings.mode} onChange={(event) => update({ mode: event.target.value as HttpSettings['mode'] })}>
            {MODES.map((item) => (
              <option key={item} value={item}>
                {MODE_LABELS[item]}
              </option>
            ))}
          </select>
        </label>
        <label className="field-block">
          缓存
          <select value={settings.cache} onChange={(event) => update({ cache: event.target.value as HttpSettings['cache'] })}>
            {CACHES.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
          <span className="field-hint">only-if-cached 需要把模式设为 same-origin</span>
        </label>
        <label className="field-block">
          重定向
          <select
            value={settings.redirect}
            onChange={(event) => update({ redirect: event.target.value as HttpSettings['redirect'] })}
          >
            {REDIRECTS.map((item) => (
              <option key={item} value={item}>
                {REDIRECT_LABELS[item]}
              </option>
            ))}
          </select>
        </label>
        <label className="field-block">
          Referrer 策略
          <select
            value={settings.referrerPolicy}
            onChange={(event) => update({ referrerPolicy: event.target.value as HttpSettings['referrerPolicy'] })}
          >
            {REFERRER_POLICIES.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
        </label>
        <label className="field-block">
          响应编码
          <select value={settings.charset} onChange={(event) => update({ charset: event.target.value })}>
            {CHARSETS.map((item) => (
              <option key={item} value={item}>
                {CHARSET_LABELS[item]}
              </option>
            ))}
          </select>
          <span className="field-hint">响应头里的 charset 解析不了时用这里选的</span>
        </label>
        <label className="field-block">
          完整性校验（SRI）
          <input
            value={settings.integrity}
            onChange={(event) => update({ integrity: event.target.value })}
            placeholder="sha384-…"
            spellCheck={false}
            autoComplete="off"
          />
          <span className="field-hint">填了以后响应摘要对不上会报错，一般留空</span>
        </label>
      </div>
      <label className="api-check">
        <input
          type="checkbox"
          checked={settings.keepalive}
          onChange={(event) => update({ keepalive: event.target.checked })}
        />
        页面关闭后继续发送请求（keepalive，请求体不能超过 64KB）
      </label>
      <p className="api-hint">
        请求由浏览器发出，受浏览器的安全策略限制：跨域需要对方服务器允许（CORS）；Cookie、Host、Origin、Referer
        等请求头不能手动设置；HTTPS 页面不能请求 HTTP 地址。
      </p>
    </div>
  );
}
