# Mask47631 网页工具箱

纯前端网页工具箱：JSON、XML、编码哈希、图片、PDF、IP 检测等 35 个小工具，打开即用，数据只在浏览器本地处理。

在线使用：<https://mask47631.github.io/>

## 工具一览

| 工具 | 路径 | 说明 | 联网 |
| --- | --- | --- | --- |
| JSON 工具 | `/json` | 格式化、压缩、校验（保留超长整数字面量）、JSONPath 查询、JSON Schema 校验、转 TypeScript / Go / Rust 类型 | 否 |
| XML 工具 | `/xml` | 格式化、压缩、校验，保留 XML 声明与 DOCTYPE | 否 |
| 编码与哈希 | `/codec` | Base64、URL、Unicode、Base32、Base58、Base85、摩尔斯电码、Punycode、凯撒移位，哈希、HMAC、JWT、AES-GCM、进制转换 | 否 |
| 文本处理 | `/text` | 正则测试、文本对比、文本整理、命名风格转换、Markdown 预览 | 否 |
| 格式转换 | `/convert` | CSV、YAML、TOML、INI 与 JSON 互转，SQL 格式化，CSS / HTML 压缩 | 否 |
| 生成器 | `/generator` | UUID、随机密码、二维码生成与解析、.gitignore、Cron、Chmod、状态码与端口速查 | 否 |
| 条形码生成 | `/barcode` | Code 128、Code 39、EAN-13、EAN-8、UPC-A、ITF-14，可导出 SVG / PNG | 否 |
| 密钥与证书 | `/keys` | TOTP、密钥对生成、证书解析、CSR 生成与解析、PEM/DER 互转、SSH 公钥指纹、PGP | 否 |
| 时间戳工具 | `/timestamp` | 时间戳与日期时间互转，秒/毫秒自动判断 | 否 |
| 单位换算 | `/units` | 长度、质量、面积、体积、温度、速度、时间、数据存储、压力、功率、能量、角度互转 | 否 |
| 计算器 | `/calc` | 表达式计算、贷款（等额本息 / 等额本金）与 BMI | 否 |
| 时区与计时 | `/clock` | 世界时钟、时区换算、日期差与工作日、秒表与番茄钟 | 否 |
| 汇率换算 | `/currency` | 按欧洲央行参考汇率换算货币，并查看最近走势 | 是 |
| IP 检测 | `/ip` | 并列对比多个服务的出口 IP，查询网络类型与风险标记，并做 WebRTC、DNS、指纹、性能与网络诊断 | 是 |
| 网速测试 | `/speedtest` | 通过 Cloudflare 测速端点测量下载、上传速度、延迟与抖动 | 是 |
| 邮箱服务器测试 | `/mail` | 填写 SMTP 信息，生成测试邮件命令 | 否 |
| HTTP / WS 调试 | `/api` | 发送 GET、POST 等请求和测试 WebSocket | 是 |
| 推文媒体下载 | `/tweet-media` | 粘贴推文链接，下载其中的图片和视频 | 是 |
| 文件互传 | `/p2p` | 两台设备点对点直传文件，不经过服务器 | 默认否 |
| Web Shell | `/shell` | 在浏览器里连接 SSH 服务器：终端、SFTP | 需本机网关 |
| App 图标生成 | `/app-icons` | 上传一张图片，生成安卓和苹果应用图标并打包下载 | 否 |
| 像素画 | `/pixel` | 在网格上逐格作画，或上传图片自动像素化 | 否 |
| SVG 工具 | `/svg` | 改颜色、调尺寸、整理代码并导出 SVG 或 PNG | 否 |
| 图片工具 | `/image` | 压缩与格式转换、裁剪旋转、水印、九宫格切图、ICO、EXIF | 否 |
| 颜色工具 | `/color` | 颜色空间互转、对比度、调色板、渐变、图片取色、色盲模拟 | 否 |
| ASCII 字符画 | `/ascii` | 把图片或文字转成字符画，可调字符集、明暗与颜色 | 否 |
| 表情包生成器 | `/meme` | 给图片加字、调描边和位置，导出表情包 | 否 |
| PDF 工具 | `/pdf` | 合并、拆分、页面编辑、水印与元数据 | 否 |
| 文件工具 | `/file` | 十六进制查看、文件哈希、docx / xlsx 预览 | 否 |
| GIF 合成 | `/gif` | 图片序列合成 GIF，视频逐帧转 GIF | 否 |
| 音频处理 | `/audio` | 裁剪、淡入淡出、增益、归一化并导出 WAV | 否 |
| 录制与拍照 | `/capture` | 屏幕录制、录音、拍照 | 否 |
| 设备与显示器测试 | `/device-test` | 屏幕坏点与刷新率、键盘按键、手柄、左右声道与麦克风电平 | 否 |
| 硬件调试 | `/hardware` | 串口、USB、蓝牙与 MIDI 调试 | 否 |
| 假装更新 / 蓝屏 | `/fake-screen` | 全屏伪装系统更新或蓝屏画面，文字、二维码和颜色可调 | 否 |

首页按分类展示：文本与编码、时间与换算、网络与调试、图片与设计、文件与办公、音视频、系统与娱乐。

### JSON / XML 工具

- 格式化、压缩、校验，缩进可选 2 空格、4 空格或 Tab，结果可一键复制。
- JSON 格式化用自写的解析器重排，不经过 `JSON.parse` 重新序列化，超长整数不会丢精度；出错时提示到第几行第几列。
- JSONPath 查询：支持 `$`、`.key`、`['key']`、`[n]`、`[*]`、切片 `[start:end:step]`、联合选择、`..` 递归下降和 `[?(@.字段 比较 值)]` 过滤，结果带路径并可复制为 JSON 数组或路径列表。
- JSON Schema 校验：ajv 支持 draft-07 与 2019-09 / 2020-12（按 `$schema` 自动选择）和 format 校验，错误信息中文化。
- 类型生成：按示例 JSON 推断 TypeScript interface、Go struct 或 Rust struct，数组会合并元素字段并标出可选字段。
- XML 保留声明和 DOCTYPE，含内联文本的元素不会被拆行。

### 编码与哈希

- Base64（文本或文件，UTF-8 安全，可切换 URL-safe）、URL 编码、Unicode 转义互转。
- 哈希：SHA-1、SHA-256、SHA-384、SHA-512（WebCrypto）和自写的 MD5（只用于校验）；输入可以是文本或文件，输出十六进制与 Base64。
- HMAC（SHA-1 / 256 / 512）；JWT 解码只解码不验签，并标注是否过期、是否尚未生效。
- AES-GCM 加解密：PBKDF2-SHA256 迭代 210000 次从口令派生密钥，密文自带盐和 IV。
- 进制转换用 BigInt，支持大整数、负数、按位宽补零和位运算。
- 其他编码：Base32（RFC 4648）、Base58（比特币字母表）、Base85（RFC 1924）、摩尔斯电码、Punycode（RFC 3492）与凯撒移位，均可双向转换。

### 文本处理

- 正则测试：匹配高亮，逐条列出位置、捕获组和命名分组，替换预览支持 `$1`、`$<名字>`；内置常用正则。
- 文本对比：自写行级 diff，统计新增、删除和未变化的行。
- 文本整理：去重、排序、去空行、加前后缀、行号，以及字符、字节、行、词、汉字、唯一行统计。
- 命名风格互转；Markdown 预览经 DOMPurify 消毒，脚本不会执行。

### 格式转换

- CSV（按 RFC 4180，自动识别分隔符）、YAML、TOML、INI 与 JSON 双向转换。
- SQL 格式化与压缩；CSS、HTML、JSON 压缩。不提供 JS 压缩，浏览器端没有可靠的压缩器。

### 生成器

- UUID v4、v7 和随机字符串、密码（`crypto.getRandomValues`，显示熵与强度）。
- 二维码：生成 SVG / PNG（颜色、纠错等级、边距可调）；解析支持上传图片和摄像头扫描。
- .gitignore 模板合并、Cron 表达式解析（中文说明与未来执行时间）、Chmod 互转、HTTP 状态码与常用端口速查。

### 条形码生成

- 支持 Code 128、Code 39、EAN-13、EAN-8、UPC-A 与 ITF-14，基于 jsbarcode 在浏览器本地生成。
- EAN / UPC / ITF 填数据位会自动补校验位，填完整位数时会校验校验位并给出中文提示；Code 39 自动转大写。
- 条宽、高度、字号、留白、条码色与背景色可调，可导出 SVG、PNG 或复制 SVG 代码。

### 密钥与证书

- TOTP：Base32 密钥或 `otpauth://` 链接，显示当前与下一组验证码，可设时间偏移对时；密钥只在内存里。
- 密钥对：RSA-OAEP、ECDSA、Ed25519（浏览器支持时），导出 PEM 与 JWK，显示公钥指纹。
- 证书解析：自写 ASN.1 DER 解析，支持 PEM、DER 和证书链，展示有效期、主体备用名称、密钥用法、指纹等。
- CSR：用 WebCrypto 生成 RSA 2048 / 3072 / 4096 或 ECDSA P-256 / P-384 / P-521 密钥，填写主题与 DNS / IP SAN 后输出 PKCS#10 CSR、私钥和公钥 PEM；解析支持 PEM、DER 与文件上传，展示主题、公钥、SAN、签名算法并在本地验证自签名。
- PEM ↔ DER 互转：粘贴 PEM 可得到 Base64 / 十六进制 DER 与 .der 下载；十六进制或 Base64 的 DER 可按指定标记转回 PEM。
- SSH 公钥指纹：解析 authorized_keys 格式的 ssh-rsa、ssh-ed25519、ecdsa-sha2-nistp256/384/521、ssh-dss 与 sk-* 公钥，计算 SHA256 与 MD5 指纹（与 `ssh-keygen -lf` 一致）。
- PGP：生成密钥、加密、解密、签名、验签。

### 时间戳工具

- 实时显示当前时间（秒、毫秒、本地时间、时区偏移）。
- 时间戳转时间：单位可选自动、秒、毫秒，输出本地时间、ISO UTC、星期和相对时间。
- 时间转时间戳：按浏览器所在时区解析，拒绝 `2026-02-30` 这类被自动顺延的日期。

### 单位换算

- 长度、质量、面积、体积、温度、速度、时间、数据存储、压力、功率、能量、角度共 12 类单位，包含市斤、市里、亩等常用市制单位。
- 输入数值后同时给出目标单位结果和该类别下所有单位的换算表，可一键互换单位与复制结果。
- 温度支持摄氏度、华氏度、开尔文与兰氏度；数据存储区分 1000 进制与 1024 进制。

### 计算器

- 表达式计算：自写递归下降解析器（不用 eval），支持 + - * / ^ % !、括号、pi / e 常量、三角函数与常用数学函数，可切换角度制 / 弧度制，保留最近 20 条历史。
- 贷款计算：输入金额（万元）、年利率与期限，按等额本息或等额本金计算月供 / 首末月月供、总利息、总还款与按年汇总的还款计划。
- BMI：按中国成人标准给出 BMI、体型分类与该身高对应的正常体重范围。

### 时区与计时

- 世界时钟（时区列表来自 `Intl`）、多时区换算、日期差与工作日统计。
- 秒表、倒计时和番茄钟；到点用 Web Audio 合成提示音，可选桌面通知。

### 汇率换算

- 输入金额，选源币种和目标币种，可一键互换；给出换算结果、正反向汇率和数据日期。
- 常见币种一览：把当前金额同时换算成多种常用币种。
- 走势：最近 30、90、365 天的汇率折线，标注最高、最低与起止日期。
- 数据来自 frankfurter.dev（欧洲央行参考汇率），仅供参考、不含手续费；周末和节假日没有数据。

### IP 检测

- 同时请求 12 个出口 IP 服务（ipify、ipinfo、ipwho.is、geojs、Cloudflare、icanhazip、AWS、seeip、ident.me、ip.sb、db-ip、ipip.net），按 IP 分组对比；结果不一致时提示可能是双栈、代理或分流。
- IP 质量：网络类型、公司、ASN、任播与风险标记（VPN、代理、Tor、机房、滥用等）。
- IP 风险：地址类型、数据中心、rdns、RPKI 状态、信任分与滥用评分。
- 质量与风险都按 IP 查询：各服务返回多个出口 IP 时，每个 IP 各查一遍并分别展示。
- WebRTC 检测：列出本地地址、经 STUN 的公网地址和中继地址，与出口 IP 不一致时给出提示。
- DNS（DoH）：并列查询 Cloudflare 与 Google 的 A、AAAA、CNAME、MX、TXT、NS、SOA、PTR，并对比两边结果；默认反查当前出口 IP。
- 指纹与隐私：Canvas、WebGL、Audio 指纹，字体、navigator、屏幕与存储可用性，汇总成指纹哈希并提示可被用于追踪。
- 浏览器与环境：User-Agent 解析与 UA-CH、视口信息、本页性能自测（FCP、LCP、CLS、INP）、网络诊断（连接信息、资源计时、导航计时）。
- 界面：顶部锚点导航、出口 IP 主结论卡片、各服务耗时条、风险汇总，结果可导出为 Markdown 或 JSON。
- 请求由浏览器直接发往这些服务，没有自建代理，页面不保存任何数据。第三方标记只是数据库判断，不是权威结论。

### 网速测试

- 通过 speed.cloudflare.com 的公开测速端点测量：8 次延迟采样（平均值、最低值、抖动）、下载与上传速度。
- 数据量可选快速（10 MB / 5 MB）、标准（25 MB / 10 MB）与完整（50 MB / 25 MB），测速过程实时显示进度与速度，可随时停止。
- 读取 Cloudflare 返回的出口 IP；跨域规则限制下节点名称可能不可用。结果可一键复制，页面不保存任何数据。请求由浏览器直接发往 Cloudflare。

### 邮箱服务器测试

- 页面不联网发信，只根据表单生成可以在本地终端运行的命令：`swaks`、Python `smtplib`、`curl`、PowerShell `Send-MailMessage`，以及连通性检查命令（`nc` / `openssl s_client`）。
- 没有密码输入框，密码不会出现在页面和命令里，由命令运行时交互输入。

### App 图标生成

- 图片只在浏览器本地用 Canvas 处理，不会上传。
- 产物：iOS 全套 `Icon-App-*.png`（不带透明通道）、Android 各密度的 `ic_launcher`、`ic_launcher_round`、自适应图标前景与背景、`playstore-icon.png` 及自适应图标 XML，打包为 `app-icons.zip`。
- 可选背景色填充透明区域；原图小于 1024×1024 时会给出提示。

### 像素画

- 画布默认 32×32 格，边长可改成 1 到 128 格之间的任意整数；改尺寸时保留左上角已有的内容。
- 画笔、橡皮、填充、吸管四种工具，笔刷 1 到 8 格；16 色调色板加自定义取色；可撤销、重做、清空。
- 上传图片后按原图比例取样成像素画，拖动「像素大小」可以调整粗细：每个像素块取原图对应区域的平均色，透明区域保持透明。
- 导出 PNG 或 SVG，可选 1、4、8、16 倍：PNG 每格放大成整数倍方块；SVG 是矢量图，同一行里连续的同色格子合并成矩形，放大不糊。

### SVG 工具

- 粘贴代码或上传文件，实时预览，可切换透明、白底、深色背景。
- 改色：列出文件里的颜色，来源包括 `fill`、`stroke`、`stop-color` 等属性，以及 `style` 和 `<style>` 里的颜色；同一种颜色的不同写法（颜色名、`rgb()`、大小写不同的十六进制）合并成一项。可以逐个替换，也可以统一成一个颜色或全部改为 `currentColor`；半透明的颜色改色后保留原来的透明度。
- 尺寸：改宽高，可锁定比例；文件没有 `viewBox` 时按原宽高补一个，改尺寸才会等比缩放。
- 导出：复制代码、下载 SVG、导出 PNG（1、2、4、8 倍）；代码可保持原样、格式化或压缩，压缩会去掉标签之间的空白。
- 缺少 `xmlns` 的文件会自动补上。预览和导出都用 `<img>` 加载，SVG 里的脚本不会执行；文件只在浏览器本地处理，不会上传。

### 图片工具

- 压缩与格式转换（PNG、JPEG、WebP，带质量滑块）、缩放、裁剪、旋转、翻转、文字水印。
- 九宫格切图；ICO / favicon 生成（自写 ICO 文件头，内嵌多个尺寸的 PNG）。
- EXIF 查看（自写 JPEG APP1 解析）与去除；去除靠重新编码，会重采样。

### 颜色工具

- HEX、RGB、HSL、HSV、HWB、LAB、LCH、OKLCH 互转；WCAG 2.1 与 APCA 对比度。
- 调色板、渐变 CSS 生成、图片取色（量化并给出占比）、色盲模拟。

### ASCII 字符画

- 图片或文字都能转成字符画：文字先画成位图，再走同一套转换。
- 可调字符集（标准、简单、块状、数字字母或自定义）、反转明暗、输出列数、对比度、亮度和字符格宽高比。
- 彩色开关：预览和导出的 PNG 按原图颜色着色。
- 结果可复制、下载 txt 或 PNG；预览字号可调。

### 表情包生成器

- 上传、拖入或粘贴图片，本地用 Canvas 加字；可添加多段文字。
- 每段可调内容、字体、字号、颜色、描边颜色与宽度、旋转、不透明度、位置和最大宽度，也能在预览上直接拖动。
- 经典样式是白字黑描边；一键添加上下文字。
- 导出 PNG，或复制到剪贴板（仅安全上下文可用）。

### PDF 工具

- 合并、拆分、删除、重排、旋转页面，加文字水印，读取与写入元数据。
- 水印用 PDF 内置字体，不支持中文；不做 PDF 转图片，浏览器端没有可靠的渲染方案。

### 文件工具

- 十六进制查看器（跳转偏移、搜索十六进制或文本）；文件哈希（SHA-1、256、512、MD5、CRC32，可与期望值比对）。
- docx、xlsx / xls / csv 预览；docx 内容经 DOMPurify 消毒后渲染。

### GIF 合成

- 页面内置 GIF89a 编码器（LZW 压缩、256 色）。
- 图片序列合成；视频逐帧抓取转 GIF，最多 120 帧，是逐帧抓取而不是实时录屏。

### 音频处理

- 解码后裁剪、淡入淡出、增益、归一化、混成单声道、改采样率，波形预览与试听。
- 只导出 16 位 WAV：浏览器端没有可靠的内置 MP3、AAC 编码器。

### 录制与拍照

- 屏幕录制（可同时录系统声音和麦克风）、录音、拍照（摄像头切换与镜像）。
- 音视频只在本机处理，不上传、不保存，离开页面即停止所有采集。

### 设备与显示器测试

- 屏幕信息：分辨率、可用区域、设备像素比、视口、色深、触控点、指针类型、系统主题与全屏 API 支持情况。
- 纯色检测：全屏依次显示黑、白、红、绿、蓝、灰六种纯色，用于检查坏点、漏光与烧屏；点击或空格 / 方向键切换，Esc 退出。
- 刷新率测试：用 requestAnimationFrame 统计约 5 秒内的帧数估算当前刷新率。
- 键盘测试：虚拟键盘高亮按下的键，显示 key / code / keyCode / 位置、修饰键状态、按键次数与最多同时按下的键数，可检查 N-key rollover。
- 手柄测试：Gamepad API 实时显示摇杆轴与按键状态，支持震动测试。
- 声音测试：左右声道 / 双声道 440 Hz 测试音，以及麦克风实时电平条（不录音、不上传）。

### 硬件调试

- 串口（Web Serial）、USB（WebUSB）、蓝牙（Web Bluetooth）、MIDI（WebMIDI）四个面板，各自收发十六进制或文本并记录日志。
- Web Serial 与 WebUSB 只有桌面 Chromium 内核支持，Safari、Firefox 不支持；这些接口只在 HTTPS 或 localhost 下可用。

### 假装更新 / 蓝屏

- 两种画面：系统更新（转圈、标题与百分比、提示、底部文字，版式参考 fakeupdate.net/win10ue）和蓝屏（表情、正文、进度，底部左边二维码、右边提示与停止代码，版式参考 toolv.com 的假蓝屏）。
- 文字全部可改；颜色可调背景色、文字色、强调色和二维码前景 / 背景色，另有四套配色预设；字号可缩放。
- 二维码用页面里的生成器渲染，内容、说明文字、大小和颜色可调，只在蓝屏画面里出现。
- 进度默认每秒自动增加，速度可调；到 100% 后停住，也可以设为回到 0 重新开始。
- 全屏后按 Esc 退出（浏览器自带行为）；还可以开启双击或任意键退出，也可隐藏鼠标指针、禁用右键菜单。浏览器不给全屏时改为覆盖整个窗口，同样按 Esc 退出。

### 推文媒体下载

- 推文数据通过 FxTwitter 公开接口（`api.fxtwitter.com`）获取，媒体文件直接从 X 的 `twimg.com` 域名加载和下载，没有自建代理。
- 媒体地址和原推文链接都做了域名白名单校验，只接受 `https`。
- 下载失败时改为在新标签页打开原文件，可自行另存。

### 文件互传

- 基于 WebRTC 数据通道，文件在两台设备之间直连传输并加密，不经过任何服务器。
- 没有信令服务器：一方生成“连接码”，另一方粘贴后生成“应答码”，靠手动复制粘贴交换。
- 默认不连接任何外部服务，只适合同一局域网；勾选“跨网络传输”后才会用 Cloudflare 的 STUN 收集公网地址，文件本身仍不经过它。
- 传输按块发送并校验字节数，接收不完整会报错。

### Web Shell

浏览器不能直接连接 SSH，需要在本机运行一个网关程序：页面通过 WebSocket 连到网关，网关再连 SSH 服务器。

- 多标签页会话、断线重连；终端支持字号与配色调整、查找、复制粘贴、清屏、全选、导出记录、全屏。
- 认证方式：密码、私钥（可带口令）、网关机器的 SSH 代理、键盘交互。
- 主机密钥校验：首次连接展示指纹，可选择记住；指纹变化时警告可能被冒充。
- SFTP：浏览目录，上传文件或文件夹（支持拖入），下载，在线编辑 UTF-8 文本，新建文件夹，重命名，改权限，递归删除。
- 服务器分组管理、搜索；内置 18 条常用命令，可增删改和调整顺序。
- 配置可导入导出；勾选“记住凭据”时用主密码加密后保存在本机。

### HTTP / WS 调试

- HTTP：GET、POST、PUT、PATCH、DELETE、HEAD、OPTIONS；请求体支持 JSON、表单、multipart、原始文本、二进制；认证支持 Basic、Bearer、API Key。
- 全局变量 `{{变量名}}` 可在地址、参数、请求头、请求体、认证和 WebSocket 地址中引用。
- 响应可预览、复制、下载，图片可直接查看，JSON / XML 可格式化；可一键生成 cURL 命令。
- WebSocket：子协议、连接后自动发送、心跳、自动重连、消息记录与日志导出。
- 请求和连接都由浏览器直接发出，没有代理，受 CORS、禁止请求头、混合内容等浏览器限制；遇到限制时改用生成的 cURL 在终端执行。

## Web Shell 网关

### 下载

页面 `/shell` 内有下载按钮，也可以直接从 [GitHub Releases](https://github.com/mask47631/mask47631.github.io/releases/latest) 下载：

| 系统 | 文件 |
| --- | --- |
| Windows | `webshell-gateway-win32-x64.exe` |
| macOS（Apple 芯片） | `webshell-gateway-darwin-arm64` |
| macOS（Intel） | `webshell-gateway-darwin-x64` |
| Linux | `webshell-gateway-linux-x64` |

可执行文件已内嵌前端页面，下载后直接运行即可：

```bash
./webshell-gateway-linux-x64
```

- 启动后自动打开浏览器 `http://127.0.0.1:7788/shell`，并在窗口里打印访问令牌；关掉窗口网关就停止。
- Windows 首次运行若弹出 SmartScreen 提示，点“更多信息 → 仍要运行”；macOS 首次运行请右键 → 打开。

### 命令行参数

| 参数 | 说明 |
| --- | --- |
| `--host <地址>` | 监听地址，默认 `127.0.0.1` |
| `--port <端口>` | 监听端口，默认 `7788` |
| `--open` / `--no-open` | 启动后是否自动打开浏览器（单文件版默认打开） |
| `--version` | 显示版本 |
| `--help` | 显示说明 |

### 环境变量

| 变量 | 说明 |
| --- | --- |
| `PORT` | 监听端口，默认 `7788` |
| `HOST` | 监听地址，默认 `127.0.0.1` |
| `GATEWAY_TOKEN` | 访问令牌；不设置时自动生成并保存到程序所在目录的 `.gateway-token` |
| `ALLOWED_ORIGINS` | 允许的页面来源，逗号分隔；不设置表示不限制 |
| `MAX_SESSIONS` | 同时存在的连接数上限，默认 `20` |
| `STATIC_DIR` | 前端构建产物目录，默认 `../dist`；打包成单文件后页面已内嵌，这个变量不起作用 |

### 安全提醒

- 网关默认只监听 `127.0.0.1`。改成其他地址后其他设备可以访问，请勿暴露到公网。
- 令牌只下发给同源页面；同一地址连续 5 次令牌错误后，一分钟内不再接受连接。
- 建议在需要时用 `ALLOWED_ORIGINS` 限定页面来源。

## 本地开发

需要 Node.js `^20.19.0` 或 `>=22.12.0`（Vite 8 的要求）；网关本身要求 Node.js 18 及以上。

```bash
npm install
npm run dev
```

Web Shell 需要另开一个网关：

```bash
npm run build                # 网关按源码方式运行时读取 dist 里的页面
npm --prefix server install
npm run gateway              # http://127.0.0.1:7788/shell
```

开发服务器已把 `/ws` 和 `/gateway-info.json` 代理到 `127.0.0.1:7788`，所以在 `npm run dev` 的页面里也能直接连上本机网关。

### 脚本

| 命令 | 说明 |
| --- | --- |
| `npm run dev` | 启动开发服务器 |
| `npm run build` | 类型检查并构建到 `dist/` |
| `npm run preview` | 预览构建产物 |
| `npm run typecheck` | 只做类型检查 |
| `npm run gateway` | 以源码方式启动 Web Shell 网关 |
| `npm --prefix server run build` | 把网关打包成单个可执行文件（需先 `npm run build`） |

## 项目结构

```
index.html              页面入口
src/
  main.tsx              应用入口：PWA 注册、404 跳转还原
  App.tsx               路由（体积大的工具页按需加载）
  tools.ts              工具清单
  pages/                各工具页面；新工具的专属样式在同名 .module.css 里
  components/           通用组件，以及 api/、shell/ 子组件
  hooks/                useTool、useShell、usePageTitle
  lib/                  纯逻辑：json、jsonpath、jsonschema、jsontypes、xml、codec、encodings、text、diff、markdown、convert、sql、minify、gen、barcode、qr、cron、chmod、reference、gitignore、totp、cert、der、csr、sshkey、keys、time、units、calc、clock、currency、ip、speedtest、rtc、dns、fingerprint、ua、vitals、netdiag、mail、icons、pixel、svg、image、ico、exif、color、ascii、meme、pdf、hex、office、gif、audio、capture、hardware、fakescreen、version、tweet、p2p、api/、shell/
  styles/global.css     全局样式
server/                 Web Shell 网关（index.mjs、ssh.mjs、build.mjs）
public/icons/           站点与 PWA 图标
.github/workflows/      deploy.yml（GitHub Pages）、release.yml（网关程序）
```

## 构建与发布

- 推送到 `main` 分支后，`deploy.yml` 构建并发布到 GitHub Pages。站点是用户站点，发布在根路径；改成项目站点时需要调整 `vite.config.ts` 里的 `base`。
- 推送 `v*` 标签或手动触发 `release.yml`，会构建 Windows、macOS（Apple 芯片与 Intel）、Linux 四个网关可执行文件并发布到 GitHub Releases，页面上的下载链接始终指向最新版。

## 数据与隐私

没有后端，所有工具都在浏览器里运行。

- 不保存任何数据、刷新即清空：JSON、XML、编码与哈希、文本处理、格式转换、生成器、条形码生成、密钥与证书、时间戳、单位换算、计算器、邮箱测试、App 图标生成、像素画、SVG、图片、颜色、ASCII 字符画、表情包生成器、PDF、文件、GIF、音频、录制与拍照、设备与显示器测试、硬件调试、假装更新 / 蓝屏。
- 时区与计时：只把选中的时区名存到浏览器 localStorage（`clock:zones`、`clock:targets`）。
- IP 检测、推文媒体下载、汇率换算、网速测试：请求由浏览器直接发往第三方服务，页面不保存结果。IP 检测还会向 Cloudflare 和 Google 的 DoH 解析器发查询，汇率换算请求 frankfurter.dev，网速测试请求 speed.cloudflare.com。
- 文件互传：文件只在两台设备之间传输，不落盘、不经过服务器。
- Web Shell：服务器列表、常用命令、设置和已信任主机指纹保存在浏览器 localStorage（`webshell.*`）。凭据默认只留在内存，刷新即失；勾选“记住凭据”后用主密码加密保存（PBKDF2-SHA256 210000 次迭代派生 AES-GCM 256 位密钥）。主密码不上传，忘记后只能重置，已保存的凭据全部作废。导出配置时若勾选包含凭据，文件里的密码和私钥是明文。
- HTTP / WS 调试：请求列表、草稿和变量保存在浏览器 localStorage（`apiclient.*`），其中的认证信息是明文。multipart 和二进制请求体里的文件不保存，刷新后需要重新选择。

## 技术栈

- 前端：React 19、React Router 8、TypeScript、Vite 8、vite-plugin-pwa（PWA 离线可用与自动更新）、xterm.js、fflate。
- 按需加载的库：openpgp（PGP）、pdf-lib（PDF）、mammoth 与 SheetJS（Office 预览）、yaml 与 smol-toml（格式转换）、qrcode 与 jsQR（二维码）、jsbarcode（条形码）、ajv / ajv-formats / ajv-i18n（JSON Schema 校验与中文错误）、marked 与 DOMPurify（Markdown 与消毒）。
- 网关：Node.js、`ws`、`ssh2`；用 esbuild 打包后通过 Node 单文件程序（SEA）注入成单个可执行文件。

## 许可证

[MIT](LICENSE)
