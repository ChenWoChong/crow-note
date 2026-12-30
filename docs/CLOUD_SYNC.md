# 在 Mac 上同步笔记

按[当前工作范围](../AGENTS.md#当前工作范围)，手机端尚未正式启动，暂停适配、开发和测试。涉及手机的说明仅记录原型行为。

每台设备保留自己的本地 Markdown。云同步默认关闭，启用后双向合并**当前本地库**和**一个远端位置**。不同的服务、桶或目录可以保存成多条连接，各有独立的同步进度和历史。每次只启用一条。

## 第一次连接

1. **备份并选好范围。** 先备份本地目录，包含隐藏的 `.crow-note/`。首次试用建议用一个空的私有桶或独立目录。已有笔记的设备在首次同步时也会上传内容。不要把工作库和私人库接到同一位置。
2. **在 Mac 上选库。** 打开「设置 → 云同步」。选服务，按下表填写已有的桶、区域和凭据。对象存储默认使用 `crow-note` 前缀。多库共用一个桶时每个库用不同前缀，例如 `personal/notes`、`work/notes`。「其他 S3 兼容存储」可展开「高级设置」修改前缀和寻址方式。提交前核对「目标」旁的最终地址。
3. **先验证，再传数据。** 选择「仅手动同步 → 验证并连接」，通过后点「立即同步」。直连验证会写入并删除随机测试对象，在新位置建立库标识。验证不上传笔记。选「自动同步 → 连接并同步」则会在通过后立即合并。
4. **在另一台 Mac 上加入。** 打开「设置 → 云同步」。选择相同服务、区域、桶和目录，填写能访问同一位置的凭据。不同设备可以分别发放密钥。点「立即同步」或启用自动模式，核对正文、标签和图片。
5. **试一次双向同步。** 在第二台 Mac 新建并保存一篇，在第一台确认收到。再在第一台改动正文，回到第二台确认更新。「版本历史」按日期分组。先点选或聚焦要恢复的路径与时间，再点「恢复副本」，原文保留。

浏览器预览和模拟器默认演示库都不会连接。iPhone 本机库可以离线保存。操作系统可能挂起后台应用，建议在离开设备前返回首页并核对同步结果。

## 按服务填写

下表中的标识和地址均为示例。先在服务商处创建私有存储位置并开通访问权。客户端不会创建账号、桶或容器。使用服务端 API 地址，避免网站托管、CDN、分享链接、预签名下载链接和会重定向的地址。

| 存储服务 | 要填写的内容 | 接入要求 |
| --- | --- | --- |
| Amazon S3 | 桶名、区域 ID（如 `us-west-2`）、Access Key ID、Secret Access Key。临时凭据展开「使用临时凭据」另填会话令牌 | 自动选择标准或中国区域域名。含点桶名采用路径式。使用 [SigV4 与条件写入](https://docs.aws.amazon.com/AmazonS3/latest/userguide/conditional-writes.html)。请看下方缺失对象权限 |
| 阿里云 OSS | 桶名、地域 ID（如 `cn-hangzhou`，去掉 `oss-`）、AccessKey ID、AccessKey Secret。STS 另填会话令牌 | [OSS V4](https://help.aliyun.com/zh/oss/developer-reference/recommend-to-use-signature-version-4/) 与 [禁止覆盖请求](https://help.aliyun.com/zh/oss/developer-reference/putobject/)。使用从未开启版本控制的标准桶 |
| Cloudflare R2 | 32 位 Cloudflare 账户 ID、桶名、R2 的 S3 Access Key ID 与 Secret Access Key | 区域固定 `auto`，地址为 `https://<账户>.r2.cloudflarestorage.com/<桶>`。使用 [R2 S3 条件写入](https://developers.cloudflare.com/r2/api/s3/conditional-operations/)。特殊区域端点可按「其他 S3 兼容存储」填写 |
| Cloudflare Worker · Crow Note | 已部署的 Worker 根地址和 `SYNC_TOKEN`。地址不带 `/v1` | 沿用[原有服务及历史](../cloudflare/README.md)。无需填写 R2 密钥。一个 Worker 对应一个库。旧版连接自动沿用 |
| 腾讯云 COS | 完整桶名（含 `-APPID`）、地域（如 `ap-guangzhou`）、SecretId、SecretKey | 使用 [AWS V4 兼容接口](https://cloud.tencent.com/document/product/436/41284)与 [`x-cos-forbid-overwrite`](https://cloud.tencent.com/document/product/436/7749)。使用从未开启版本控制的桶 |
| 华为云 OBS | 桶名、区域 ID（如 `cn-north-4`）、AK、SK | 使用 [V4 及 UNSIGNED-PAYLOAD](https://support.huaweicloud.com/obs_faq/obs_faq_0274.html) 与 [`x-obs-forbid-overwrite`](https://support.huaweicloud.com/api-obs/obs_04_0080.html)。使用从未开启版本控制的标准桶，需端点同时识别上述两项 |
| Google Cloud Storage | 桶名、服务账号的 HMAC Access ID 和 HMAC Secret | 使用 XML API、[GOOG4 HMAC 签名](https://docs.cloud.google.com/storage/docs/authentication/signatures)和 [`x-goog-if-generation-match: 0`](https://docs.cloud.google.com/storage/docs/xml-api/reference-headers)。不接受服务账号 JSON 或 Google Drive 链接 |
| Azure Blob Storage | 存储账户名、已有容器名、容器 SAS 的查询参数（可带起始 `?`） | 标准公有云 `blob.core.windows.net` 地址。仅把 [SAS](https://learn.microsoft.com/en-us/rest/api/storageservices/create-service-sas) 参数填入密钥栏。需要读取、创建、写入、删除权限，使用 [Block Blob 条件写入](https://learn.microsoft.com/en-us/rest/api/storageservices/specifying-conditional-headers-for-blob-service-operations) |
| 其他 S3 兼容存储 | 服务端点、寻址方式、桶名、签名区域、访问密钥对和可选会话令牌 | 可按下表试配。需要兼容 AWS SigV4 并支持原子 `If-None-Match: *`。只提供普通上传下载的服务不能安全同步 |
| WebDAV | 已创建的独立目录完整 HTTPS 地址、用户名、应用密码 | 使用 Basic 认证。典型目标包括提供 WebDAV 的 Nextcloud 或 NAS。需要 HEAD、GET、条件 PUT 和 DELETE，服务器必须遵守 [HTTP 条件请求](https://www.rfc-editor.org/rfc/rfc9110.html#name-if-none-match)。不会递归创建目录 |

### S3 兼容服务的寻址

服务端点只填**不含桶名**的 API 地址。路径式生成 `https://端点/桶名/库目录`，虚拟主机式生成 `https://桶名.端点/库目录`。按服务商面板使用实际端点和签名区域。以下仅为配置举例，各区域和版本的兼容性以验证结果为准。

| 服务 | 服务端点举例 | 区域与寻址 |
| --- | --- | --- |
| [MinIO / AIStor](https://docs.min.io/aistor/developers/s3-api-compatibility/) | `https://storage.example.com` | 按实例区域，如 `us-east-1`。一般用路径式，填写对象 API 端口 |
| [Backblaze B2](https://www.backblaze.com/docs/cloud-storage-present-a-branded-s3-endpoint) | `https://s3.us-west-004.backblazeb2.com` | 以桶的区域为准，例如 `us-west-004`，密钥使用应用密钥 ID 和应用密钥 |
| [Wasabi](https://docs.wasabi.com/docs/service-urls-for-wasabis-storage-regions) | `https://s3.us-east-1.wasabisys.com` | 以桶所在区域为准，如 `us-east-1` |
| [DigitalOcean Spaces](https://docs.digitalocean.com/products/spaces/reference/aws-sdks/) | `https://nyc3.digitaloceanspaces.com` | 如 `nyc3`，优先尝试虚拟主机式 |
| Ceph RGW 或 NAS 网关 | 管理员提供的对象服务端点 | 使用实际签名区域和网关配置的寻址方式 |

支持 S3 语法的网关仍可能忽略条件写入。验证未通过就停止，避免后写覆盖先写。WebDAV 也必须保证并发请求下的原子性，单次探测无法证明所有并发行为。自建网关请同时测试两台设备离线改动后重连。无原子创建能力时可选[个人 Worker](../cloudflare/README.md)。

## 权限与隐私

- **只授权专用位置。** 需要读取对象及元数据、创建、写入和删除。连接会先以随机键写入一次，再拒绝同名写入，确认原内容未变，最后删除并确认不可见。客户端不列举整个桶。AWS S3 对缺失对象需要 `s3:ListBucket` 才返回 404，否则 [HeadObject 可能返回 403](https://docs.aws.amazon.com/AmazonS3/latest/API/API_HeadObject.html)。建议专用私有桶，另授权对象的 `s3:GetObject`、`s3:PutObject`、`s3:DeleteObject`。
- **禁止覆盖要持续有效。** OSS、COS、OBS 请使用从未启用版本控制的桶。开启后再暂停也可能无效。客户端在这些目标发布新版本前会再检查。避免对同步位置启用自动过期、对象锁、归档迁移、代理缓存或改写请求头的规则。
- **凭据留在本机。** 钥匙串按本地库和目标区分凭据。应用不把凭据写入笔记、同步数据库或网页本地存储。只接受 HTTPS，回环地址可用 HTTP 做隔离测试。不要把令牌或 SAS 放进服务地址。临时凭据过期后，在各设备点「更新凭据」。撤销泄露的密钥需要到服务商控制台操作。
- **内容对存储服务可见。** 同步使用传输加密和内容校验，未提供端到端加密。能读取桶或目录的主体可以读取笔记和附件。历史、服务商回收站、快照、备份及未完成上传都可能保留旧内容。删除本机凭据不会删除云端数据。

## 切换与迁移

- **添加另一个目标**　在原连接下点「添加连接」，验证新目标。失败会继续保留原连接。成功后旧目标保留在「已保存的连接」。自动目标点「切换并同步」，手动目标点「切换（手动）」后按需点「立即同步」。各设备需分别切换。
- **切换前确认数据范围**　各目标共用当前本地库，已下载的笔记也会进入下一次双向合并。切换不会清空本地目录，也不自动同时向多个服务写入。不同用途的资料请使用不同本地库和不同远端位置。
- **迁到新服务**　先在所有设备完成旧服务同步并暂停编辑，核对冲突副本，备份包含隐藏目录的完整库。选一台资料齐全的设备连接新空位置，完成上传后再让其余设备加入。核对数量、图片与附件。旧服务历史和删除记录留在旧服务。只在旧服务上执行过的删除不会转成新服务的删除命令。
- **停用或移除**　当前连接点「断开连接」，非活动连接点行尾「… → 移除凭据」，确认后清除该目标在本机的凭据。按 Esc 取消确认，焦点回到原按钮。保留笔记、云端数据和本地进度，方便重新连接同一库。要轮换密钥可直接选「更新凭据」。

## 直连存储的实时通知

使用 Amazon S3、阿里云 OSS、Cloudflare R2、WebDAV 等直连存储时，默认定时检查即可。希望两端同时打开笔记时更快看到已保存的修改，可以增加通知服务。选用「Cloudflare Worker · Crow Note」保存笔记时已内置通知，直接更新同名 Worker 即可。

1. 在自己的 Worker [部署通知接口](../cloudflare/README.md#为直连存储部署通知服务)，或使用实现[通知协议](../ARCHITECTURE.md#24-云同步协议)的私有服务。准备 HTTPS 根地址和专用的 `SIGNAL_TOKEN`。请勿使用存储密钥、临时票据或笔记服务的访问令牌。
2. 在两端打开「云同步」，分别确认当前直连目标指向同一个私有目录。选择「自动同步」，点「实时通知」，填入相同的通知根地址与令牌，点「验证并启用」。如需在手动模式预先填写，点「仍要配置通知」。仍需切回自动模式才会自动检查。两台 Mac 用列表打开同一篇笔记，轮流输入并停笔，无需点刷新。
3. 通知设置随当前连接保存在本机钥匙串。刷新存储凭据不会移除通知。点「更换通知服务」验证新的地址和令牌，失败时仍保留旧设置。点「停用通知」恢复普通定时检查。移除或断开存储时一起删除该设备的通知配置。

通知服务能观察请求时间、提交标记的指纹和当前标记的临时监听标识，无法凭此读取存储。正文、标题、文件名、附件和存储密钥不会发给通知服务。未配置通知的设备仍能加入同一库。丢失通知时，等待端在约 5 秒后重新探测存储。通知服务异常时客户端提示并退回定时检查。停用、切换或进入手机后台时，已发出的短时等待请求可能稍后才结束。

## 接入其他存储

兼容 S3 或 WebDAV 的服务先试用已有入口，核对条件创建、删除和多端读取。自建服务也可以实现 [Crow HTTPS 协议](../ARCHITECTURE.md#24-云同步协议)，沿用 Worker 入口。普通网盘分享链接或仅提供覆盖上传的接口无法保护并发写入。

开发者可以按服务能力选择接入层。适配器随应用编译，应用不会加载第三方脚本或二进制插件。

| 接入范围 | 需要实现 | 验证重点 |
| --- | --- | --- |
| 已有协议的新服务预设 | 在 [providers](../src/lib/cloud.ts) 配置名称、公开字段、地址生成规则和已有 `driver`，例如 `s3`。已保存的连接沿用驱动名称与最终地址 | [预设测试](../scripts/cloud.test.mjs) 检查地址、两端目标一致与密钥隔离 |
| 新存储协议 | 在原生端登记类型并由 [Endpoint](../src-tauri/src/sync/commands.rs) 装配 [ObjectStore](../src-tauri/src/sync/objects.rs)，实现限长读取、检查、仅缺失时原子创建和幂等删除。可选实现 `wait` 与 `published` 接入原生通知或复用 [Relay](../src-tauri/src/sync/relay.rs) | [内存实现和双端用例](../src-tauri/src/sync/tests/storage.rs) 检查抢写、掉线、版本及清理。禁止先查询再无条件覆盖 |
| 自带版本、历史和附件的服务 | 装配 [Backend](../src-tauri/src/sync/remote.rs)，提供按序的变更、版本和条件提交。变更每页最多 100 条，较短的非末页带 `"more": true` | 验证短分页、重复序号、离线补拉、删除标记、并发合并、重试与回退保护。只有整批原子提交可直接确认全局进度 |

## 自动、手动与恢复

- **自动**　在启动、回到前台、恢复联网及本机写入后检查。相邻保存合并约 200 毫秒，连续写入最多等待 1.5 秒再排队。同步中又有修改时会追加检查，每 5 分钟复查本地文件。网络请求失败会自动退避重试，最长间隔 30 秒。
- **打开同一篇笔记**　Mac 列表文档和 iPhone 已有笔记停笔约 450 毫秒会自动写盘。写盘后即可传输，无需退出全文。输入法组词和等待保存时暂缓自动传输。远端内容先到达磁盘导致本机写入被拒时，输入会保留在本机恢复稿。Mac 卡片和 iPhone 新稿仍须点「保存」。同步以保存的版本为单位，不共享光标或按键。
- **远端更新**　新版 [Worker](../cloudflare/README.md#已保存版本的变更通知) 提交成功后唤醒前台客户端。使用自建旧 Worker 可更新同名服务，保留原令牌、绑定与数据。不支持通知时每 30 秒检查一次。直连存储每 2 秒探测下一代提交，连续 6 次无变化后每 5 秒探测一次，Mac 页面隐藏时降至 30 秒。iPhone 后台暂停发起新请求，恢复后立即检查。这些间隔不含网络、合并和附件传输耗时。轮询、等待通知和版本写入会产生服务用量。
- **仅手动**　关闭启动、网络、文件变动与定时触发。点「立即同步」双向合并。查看历史和恢复副本会主动访问服务。手动模式下恢复的副本也要等下一次同步才会上传。
- **范围**　已保存的 Markdown、标签顺序、置顶/归档/回收站状态、引用的受管图片和附件。自动保存的笔记和已恢复的旧稿副本也在同步范围内。本机恢复记录、偏好和无引用文件不上传。单篇同步数据含路径和附件清单最多 1 MiB，单附件 16 MiB，直连索引 16 MiB。同步前先处理重复 ID、不可读文件和库外图片。
- **图文顺序**　卡片和列表同步同一篇 Markdown。导入图片使用 `![说明](.crow-note/assets/图.png)`，子目录按层级补 `../`。同步保留正文顺序、相对链接和可选标题，只传受管目录里的文件。兼容原文件头里的受管图。手写的普通相对图、外部网址和仅通过引用定义指向的资源请另行备份。详见[旧图与文件](MARKDOWN_EDITOR.md#旧图与文件)。
- **冲突**　不同段落尝试三方合并。同一处无法合并时保留冲突副本。单篇保留最近 20 版，含当前。历史恢复生成独立副本。断网或另一设备抢先提交后，待网络恢复再同步，无需手动删除云端对象。
- **删除**　手工移走本地文件不触发远端删除。只有在活动连接下确认的永久删除会在目标同步时移除该记录的当前正文和可恢复历史，留下删除标记。其他设备接收删除时将原件隔离到 `.crow-note/removed/`，并保留未同步修改的副本。仍被其他版本引用的附件保留。
- **远端位置**　直接存储的是应用管理的对象，含 `crow-v1.json`、提交记录、索引和内容。不要在云端直接编辑或选择性清理它们。要编辑普通 Markdown 请使用本地库。iCloud Drive、Google Drive、OneDrive、Dropbox 等个人网盘的 OAuth 登录不在本次直连范围内。避免用另一个双向同步程序同时改写同一目录。

| 症状 | 处理 |
| --- | --- |
| 401、403 或验证失败 | 核对端点、区域、凭据类型、时钟、过期时间、对象权限及不存在的键是否返回 404。WebDAV 检查目录是否存在 |
| 同名探测未被拒绝 | 检查桶版本控制、网关条件头和服务商的原子创建能力。换到符合要求的独立位置 |
| 云端标识变化、进度回退、指纹不符 | 暂停各设备写入，先备份本地库。检查是否连错位置、误删对象、命中旧缓存或服务端回滚。优先恢复完整远端快照。确认需要重建时，从完整设备连接新的空位置 |
| 另一设备刚提交、索引已更新 | 等另一台完成后重新同步，检查冲突副本和最新正文。重复失败时先排查存储一致性 |

## 隔离测试

部分 Rust 测试会自行启动[只监听回环地址的模拟服务](../scripts/cloud-fixture.mjs)，用独立的 Node 实现核对 HTTP 签名、条件创建及错误处理。按[回归清单](REGRESSION.md#按改动选检查)只选相关桌面用例。用户明确要求后才做[本地 Worker 联测](../cloudflare/README.md#本地验证)等耗时验证。这些测试不需要真实密钥，无法替代某个云账户、地域或网关版本的线上验收。
