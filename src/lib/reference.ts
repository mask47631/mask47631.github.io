/**
 * 速查表数据：HTTP 状态码与常用端口号，支持关键词过滤。
 */

export type HttpStatus = {
  code: number;
  name: string;
  desc: string;
};

export type HttpClass = {
  title: string;
  items: HttpStatus[];
};

export type PortEntry = {
  port: number;
  proto: string;
  service: string;
  desc: string;
};

export const HTTP_CLASSES: HttpClass[] = [
  {
    title: '1xx 信息响应',
    items: [
      { code: 100, name: 'Continue', desc: '请求头已收到，客户端可以继续发送请求体' },
      { code: 101, name: 'Switching Protocols', desc: '服务器同意按客户端要求切换协议（如升级到 WebSocket）' },
      { code: 102, name: 'Processing', desc: '服务器正在处理，暂无响应（WebDAV）' },
      { code: 103, name: 'Early Hints', desc: '提前返回部分响应头，常用于预加载资源' }
    ]
  },
  {
    title: '2xx 成功',
    items: [
      { code: 200, name: 'OK', desc: '请求成功，响应体里是请求的数据' },
      { code: 201, name: 'Created', desc: '资源已创建，Location 头给出新资源地址' },
      { code: 202, name: 'Accepted', desc: '请求已接受但尚未处理完成（异步任务）' },
      { code: 203, name: 'Non-Authoritative Information', desc: '数据来自代理或缓存，可能被修改过' },
      { code: 204, name: 'No Content', desc: '成功但没有响应体，常见于删除或保存操作' },
      { code: 205, name: 'Reset Content', desc: '成功，要求客户端重置表单或文档视图' },
      { code: 206, name: 'Partial Content', desc: '返回部分内容，用于断点续传和分段下载' },
      { code: 207, name: 'Multi-Status', desc: '一个请求里包含多个子状态（WebDAV）' },
      { code: 208, name: 'Already Reported', desc: '成员已在同一响应里报告过（WebDAV）' },
      { code: 226, name: 'IM Used', desc: '服务器对资源做了实例操作后返回结果' }
    ]
  },
  {
    title: '3xx 重定向',
    items: [
      { code: 300, name: 'Multiple Choices', desc: '有多个可选地址，需要客户端选择' },
      { code: 301, name: 'Moved Permanently', desc: '永久重定向，地址已变更，浏览器会缓存' },
      { code: 302, name: 'Found', desc: '临时重定向，通常仍用原方法访问新地址' },
      { code: 303, name: 'See Other', desc: '用 GET 访问 Location 指定的地址' },
      { code: 304, name: 'Not Modified', desc: '资源未变化，直接用本地缓存' },
      { code: 305, name: 'Use Proxy', desc: '需要通过代理访问（已废弃）' },
      { code: 307, name: 'Temporary Redirect', desc: '临时重定向，保持原请求方法与请求体' },
      { code: 308, name: 'Permanent Redirect', desc: '永久重定向，保持原请求方法与请求体' }
    ]
  },
  {
    title: '4xx 客户端错误',
    items: [
      { code: 400, name: 'Bad Request', desc: '请求格式或参数有误，服务器无法处理' },
      { code: 401, name: 'Unauthorized', desc: '未认证，需要登录或带上有效凭据' },
      { code: 402, name: 'Payment Required', desc: '需要付费，保留用于将来的支付场景' },
      { code: 403, name: 'Forbidden', desc: '服务器理解请求但拒绝执行，常见于权限不足' },
      { code: 404, name: 'Not Found', desc: '资源不存在' },
      { code: 405, name: 'Method Not Allowed', desc: '请求方法不被该地址支持' },
      { code: 406, name: 'Not Acceptable', desc: '服务器无法返回客户端可接受的内容类型' },
      { code: 407, name: 'Proxy Authentication Required', desc: '需要先通过代理认证' },
      { code: 408, name: 'Request Timeout', desc: '服务器等待请求超时' },
      { code: 409, name: 'Conflict', desc: '与资源当前状态冲突，常见于并发修改' },
      { code: 410, name: 'Gone', desc: '资源已被永久删除' },
      { code: 411, name: 'Length Required', desc: '缺少 Content-Length 请求头' },
      { code: 412, name: 'Precondition Failed', desc: '请求头里的前置条件不成立' },
      { code: 413, name: 'Content Too Large', desc: '请求体过大' },
      { code: 414, name: 'URI Too Long', desc: '请求地址过长' },
      { code: 415, name: 'Unsupported Media Type', desc: '不支持的请求体类型' },
      { code: 416, name: 'Range Not Satisfiable', desc: '请求的字节范围无效' },
      { code: 417, name: 'Expectation Failed', desc: 'Expect 请求头里的预期无法满足' },
      { code: 418, name: "I'm a teapot", desc: '彩蛋状态码，服务器拒绝用茶壶煮咖啡' },
      { code: 421, name: 'Misdirected Request', desc: '请求被发到了无法处理它的服务器' },
      { code: 422, name: 'Unprocessable Content', desc: '格式正确但语义有误，常见于表单校验失败' },
      { code: 423, name: 'Locked', desc: '资源被锁定（WebDAV）' },
      { code: 424, name: 'Failed Dependency', desc: '依赖的前置请求失败（WebDAV）' },
      { code: 425, name: 'Too Early', desc: '服务器不愿处理可能被重放的早期请求' },
      { code: 426, name: 'Upgrade Required', desc: '需要升级协议，Upgrade 头给出要求' },
      { code: 428, name: 'Precondition Required', desc: '要求请求带上条件头，避免丢失更新' },
      { code: 429, name: 'Too Many Requests', desc: '请求过于频繁，被限流' },
      { code: 431, name: 'Request Header Fields Too Large', desc: '请求头过大' },
      { code: 451, name: 'Unavailable For Legal Reasons', desc: '因法律原因拒绝提供内容' }
    ]
  },
  {
    title: '5xx 服务端错误',
    items: [
      { code: 500, name: 'Internal Server Error', desc: '服务器内部错误，代码抛出了未处理的异常' },
      { code: 501, name: 'Not Implemented', desc: '服务器不支持该请求方法或功能' },
      { code: 502, name: 'Bad Gateway', desc: '网关或代理从上游服务器收到了无效响应' },
      { code: 503, name: 'Service Unavailable', desc: '服务暂时不可用，常见于维护或过载' },
      { code: 504, name: 'Gateway Timeout', desc: '网关或代理等待上游服务器超时' },
      { code: 505, name: 'HTTP Version Not Supported', desc: '不支持请求所用的 HTTP 版本' },
      { code: 506, name: 'Variant Also Negotiates', desc: '内容协商配置有误' },
      { code: 507, name: 'Insufficient Storage', desc: '服务器存储空间不足（WebDAV）' },
      { code: 508, name: 'Loop Detected', desc: '处理请求时检测到死循环（WebDAV）' },
      { code: 510, name: 'Not Extended', desc: '请求需要的扩展策略未被满足' },
      { code: 511, name: 'Network Authentication Required', desc: '需要先完成网络认证，常见于公共 Wi-Fi 门户' }
    ]
  }
];

export const PORTS: PortEntry[] = [
  { port: 20, proto: 'TCP', service: 'FTP 数据', desc: '文件传输协议的数据通道（主动模式）' },
  { port: 21, proto: 'TCP', service: 'FTP 控制', desc: '文件传输协议的命令通道，明文传输' },
  { port: 22, proto: 'TCP', service: 'SSH', desc: '远程登录与 SFTP、SCP，加密传输' },
  { port: 23, proto: 'TCP', service: 'Telnet', desc: '明文远程登录，已基本被 SSH 取代' },
  { port: 25, proto: 'TCP', service: 'SMTP', desc: '邮件服务器之间投递邮件' },
  { port: 53, proto: 'TCP/UDP', service: 'DNS', desc: '域名解析，UDP 为主，大响应与区域传送用 TCP' },
  { port: 67, proto: 'UDP', service: 'DHCP 服务器', desc: '给客户端分配 IP 地址' },
  { port: 68, proto: 'UDP', service: 'DHCP 客户端', desc: '客户端接收地址配置' },
  { port: 69, proto: 'UDP', service: 'TFTP', desc: '简单文件传输，无认证，常用于网络启动' },
  { port: 80, proto: 'TCP', service: 'HTTP', desc: '明文网页访问' },
  { port: 110, proto: 'TCP', service: 'POP3', desc: '从邮件服务器取信，明文传输' },
  { port: 123, proto: 'UDP', service: 'NTP', desc: '网络时间同步' },
  { port: 143, proto: 'TCP', service: 'IMAP', desc: '在服务器上管理邮件，常见于网页邮箱' },
  { port: 161, proto: 'UDP', service: 'SNMP', desc: '网络设备管理与监控' },
  { port: 389, proto: 'TCP', service: 'LDAP', desc: '目录服务（用户、组），明文' },
  { port: 443, proto: 'TCP', service: 'HTTPS', desc: '加密的网页访问，TLS' },
  { port: 445, proto: 'TCP', service: 'SMB', desc: 'Windows 文件与打印机共享' },
  { port: 465, proto: 'TCP', service: 'SMTPS', desc: '加密的邮件投递（隐式 TLS）' },
  { port: 514, proto: 'UDP', service: 'Syslog', desc: '系统日志转发' },
  { port: 587, proto: 'TCP', service: 'SMTP 提交', desc: '邮件客户端发信（STARTTLS）' },
  { port: 636, proto: 'TCP', service: 'LDAPS', desc: '加密的目录服务' },
  { port: 993, proto: 'TCP', service: 'IMAPS', desc: '加密的 IMAP（隐式 TLS）' },
  { port: 995, proto: 'TCP', service: 'POP3S', desc: '加密的 POP3（隐式 TLS）' },
  { port: 1433, proto: 'TCP', service: 'SQL Server', desc: '微软 SQL Server 数据库' },
  { port: 1521, proto: 'TCP', service: 'Oracle', desc: 'Oracle 数据库' },
  { port: 2049, proto: 'TCP', service: 'NFS', desc: '网络文件系统' },
  { port: 2181, proto: 'TCP', service: 'ZooKeeper', desc: '分布式协调服务客户端端口' },
  { port: 2379, proto: 'TCP', service: 'etcd', desc: '键值存储，Kubernetes 的配置中心' },
  { port: 3306, proto: 'TCP', service: 'MySQL', desc: 'MySQL 与 MariaDB 数据库' },
  { port: 3389, proto: 'TCP', service: 'RDP', desc: 'Windows 远程桌面' },
  { port: 4444, proto: 'TCP', service: 'Metasploit', desc: '渗透测试框架的默认监听端口' },
  { port: 5000, proto: 'TCP', service: '开发服务器', desc: 'Flask、AirPlay 等常用端口，容易撞车' },
  { port: 5432, proto: 'TCP', service: 'PostgreSQL', desc: 'PostgreSQL 数据库' },
  { port: 5672, proto: 'TCP', service: 'RabbitMQ', desc: '消息队列的 AMQP 端口' },
  { port: 5900, proto: 'TCP', service: 'VNC', desc: '远程桌面，画面传输' },
  { port: 6379, proto: 'TCP', service: 'Redis', desc: 'Redis 缓存与消息队列' },
  { port: 6443, proto: 'TCP', service: 'Kubernetes API', desc: '容器集群的管理接口' },
  { port: 8000, proto: 'TCP', service: '开发服务器', desc: 'Django、Python http.server 等常用端口' },
  { port: 8080, proto: 'TCP', service: 'HTTP 备用', desc: '常见的 HTTP 代理与 Java 应用端口' },
  { port: 8443, proto: 'TCP', service: 'HTTPS 备用', desc: '常见的 HTTPS 管理后台端口' },
  { port: 9000, proto: 'TCP', service: 'PHP-FPM / MinIO', desc: 'FastCGI 或对象存储的常用端口' },
  { port: 9092, proto: 'TCP', service: 'Kafka', desc: '消息队列的客户端端口' },
  { port: 9200, proto: 'TCP', service: 'Elasticsearch', desc: '全文检索的 REST 接口' },
  { port: 9300, proto: 'TCP', service: 'Elasticsearch 集群', desc: '节点之间通信的传输端口' },
  { port: 11211, proto: 'TCP', service: 'Memcached', desc: '内存缓存' },
  { port: 15672, proto: 'TCP', service: 'RabbitMQ 管理', desc: '消息队列的网页控制台' },
  { port: 27017, proto: 'TCP', service: 'MongoDB', desc: '文档数据库' }
];

type Field = string | number;

/** 关键词匹配：多个关键词用空格分隔，全部命中才算匹配 */
export function matchesQuery(query: string, ...fields: Field[]): boolean {
  const keywords = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (keywords.length === 0) return true;
  const haystack = fields.join(' ').toLowerCase();
  return keywords.every((keyword) => haystack.includes(keyword));
}

/** 按关键词过滤列表 */
export function filterByQuery<T>(
  items: T[],
  query: string,
  fields: (item: T) => Field[]
): T[] {
  const keywords = query.trim();
  if (keywords === '') return items;
  return items.filter((item) => matchesQuery(keywords, ...fields(item)));
}
