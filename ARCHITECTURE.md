# Crow Note 技术架构与数据契约

**当前只维护桌面应用和浏览器预览。** 手机端尚未正式启动，文中的手机入口和共享关系仅说明已有实现。按[协作规则](AGENTS.md#当前工作范围)，共享代码变动不触发手机适配、开发、构建或测试。

一篇正式笔记对应一个可独立阅读的本地 Markdown 文件。卡片是这篇 Markdown 的紧凑视图。卡片、放大和列表共用正文、解析器和编辑命令，按空间调整工具、可见高度和换行。正文顺序只由 Markdown 决定，禁止引入卡片专用语法、封面槽或第二份正文。文档的保存时机见[产品基线](FEATURES.md#11-自动保存与恢复)。架构变更先更新本文再实施。

[共享实体](#21-共享实体) · [文件与附件](#22-文件写入与附件) · [IPC](#23-tauri-ipc-命令) · [同步协议](#24-云同步协议) · [自动保存与恢复](#自动保存与恢复) · [iPhone](#4-iphone-入口)

## 1. 从编辑器到文件

```text
桌面与浏览器 App.tsx / iPhone MobileApp.tsx
└─ 视图组件与 NoteMilkdown 通过回调交给 useNoteVault
   ├─ useDocumentSave → 串行保存，useRecovery 按库保存恢复记录
   ├─ useCloudSync  → 管理每个本地库的连接状态与同步时机
   └─ lib/tauri.ts
      ├─ 浏览器 → localStorage 模拟工作区
      └─ 原生 IPC → Rust
         ├─ vault → Markdown、标签、附件与本机同步进度
         └─ sync  → 调用 vault，合并版本并访问 HTTPS 服务
```

### 分层边界

| 层 | 职责与约束 |
| --- | --- |
| 入口与视图 | [main.tsx](src/main.tsx) 只挂载 React 和样式。[App](src/App.tsx) 编排桌面选择、卡片、文档、弹窗与快捷键。[MobileApp](src/ios/MobileApp.tsx) 编排手机卡片流和正文。组件通过属性与回调交互，禁止直接访问笔记库、`localStorage`、`lib/tauri.ts` 或 `invoke` |
| 工作区 | [useNoteVault](src/hooks/useNoteVault.ts) 负责加载、增删改查、路由、主题、排序、选择、撤销，是唯一调用适配层的业务入口。路径、笔记、标签按同一快照发布。切换库时更换会话，即使切回同一路径也忽略旧会话的异步回执。[useCloudSync](src/hooks/useCloudSync.ts) 接收注入的接口，切换笔记库时清除定时器和监听器，忽略旧库返回的结果 |
| 恢复与交互 | [useRecovery](src/hooks/useRecovery.ts) 管理本机恢复记录，写入由工作区提供。[useCardMarquee](src/hooks/useCardMarquee.ts) 捕获指针并处理边缘滚动，[cardMarquee](src/lib/cardMarquee.ts) 计算包含屏外部分的交集，命中 ID 交还工作区。设置中的搜索、分类和焦点只留在本次会话 |
| 适配与工具 | [tauri.ts](src/lib/tauri.ts) 集中原生调用和浏览器回退，不持有 React 状态。[notes.ts](src/lib/notes.ts) 处理路由、颜色、链接、摘要与空卡判定。其中 `resolveImageSrc` 和 `resolveMarkdownImage` 只为显示图片使用 `isTauri` / `convertFileSrc`。[shortcuts.ts](src/lib/shortcuts.ts) 管理键盘约定，[brand.ts](src/lib/brand.ts) 定义名称和键前缀 |
| 文件存储 | [vault.rs](src-tauri/src/commands/vault.rs) 定义文件指纹和受管路径。[replica.rs](src-tauri/src/commands/vault/replica.rs) 处理可移植文档与附件。两者共用 [markdown.rs](src-tauri/src/commands/vault/markdown.rs) 的编解码和文件头边界。[sync_store.rs](src-tauri/src/commands/vault/sync_store.rs) 存放本机同步进度和删除记录 |
| 原生入口与同步 | [lib.rs](src-tauri/src/lib.rs) 装配插件与命令。[models.rs](src-tauri/src/models.rs) 只定义数据结构。[sync](src-tauri/src/sync/) 单向调用文件存储，管理网络、合并和凭据，网络等待期间不持有本地文件写锁 |
| 同步服务 | [Worker](cloudflare/worker.js) 以 Durable Object 事务提交单项。[直连存储](src-tauri/src/sync/objects.rs) 以条件创建发布一批变更。[传输层](src-tauri/src/sync/storage.rs) 处理签名、请求上限和写入能力检查。两条路径共用本机扫描、合并、冲突与恢复逻辑 |

桌面和浏览器入口为 [index.html](index.html)。前端使用 React 19、TypeScript 7、Vite 8、Oxlint、Milkdown Crepe 和 Lucide。Maia 组件只依赖基础交互与样式，Base UI 与 Tailwind CSS 4 的边界见[设计规范](DESIGN.md#组件选用)。原生端使用 Tauri 2、Rust 2021、serde 和系统对话框插件 `tauri-plugin-dialog`。版本以 [package.json](package.json) 和 [Cargo.toml](src-tauri/Cargo.toml) 为准。

### 必须保持的行为

1. **本地可读，原路径更新。** 私有数据库不能替代正文。标题变化不得重命名或移动已有文件。默认库、自选库均不自动写入示例或预设标签。
2. **回收站只读，永久删除先确认。** 归档和移至回收站只改元数据。禁止从回收站编辑标题、正文、任务、标签、颜色和置顶，禁用批量、重排与修改快捷键。只允许还原、确认永久删除或确认清空。全库标签操作的现有限制见[文件写入](#22-文件写入与附件)。
3. **默认顺序一致。** `sortNotes` 与 `ordered_workspace` 均为 `pinned DESC → (order ?? -updatedAt) ASC → updatedAt DESC`。其他排序只改显示。同组移动按可见分区写顺序。选择只存一份 ID 集合，选中记录由可见结果推导，排除回收站。单篇与批量整理共用成功回执，批量失败项保留选中。撤销核对同一库的原件身份及当前状态，只反向修改仍与本次写入结果一致的变更字段。
4. **两种运行环境都可用。** IPC 改动同步维护浏览器分支或明确的不可用状态。实体变更须获批准，并同步 TypeScript、Rust、Frontmatter 双向转换、测试和本文。手机复用原生命令和数据格式。

## 2. 数据与接口

### 2.1 共享实体

[TypeScript](src/types/note.ts) 与 [Rust](src-tauri/src/models.rs) 靠 `#[serde(rename_all = "camelCase")]` 对齐。下表列出 `Note` 的 IPC 名和 Rust 源字段。路径、文件名和版本是运行时信息，正文位于文件头之后。

| 前端字段 (TS) | Rust 字段 | 类型 | 说明 |
| :--- | :--- | :--- | :--- |
| `id` | `id` | `string` / `String` | 沿用传入 ID。新建缺省用 UUID，浏览器回退为 `note-<毫秒>`，碰撞时递增数字。旧文件缺 ID 取不含扩展名的文件名 |
| `revision?` | `revision` | `string` / `Option<String>` | 原生端原文指纹。更新时传入则校验，不写入 Markdown |
| `path` | `path` | `string` / `String` | 磁盘绝对路径（浏览器模式为 `/local/Crow Note/<id>.md`） |
| `fileName` | `file_name` | `string` / `String` | 文件名（含扩展名） |
| `title` | `title` | `string` / `String` | 笔记标题，可为空字符串 |
| `content` | `content` | `string` / `String` | Markdown 正文，可混排 `- [ ]` / `- [x]` 任务行 |
| `color` | `color` | `NoteColorId \| string` / `String` | 背景色 ID，缺省为 `"default"` |
| `pinned` | `pinned` | `boolean` / `bool` | 是否置顶 |
| `archived` | `archived` | `boolean` / `bool` | 是否归档 |
| `trashed` | `trashed` | `boolean` / `bool` | 是否位于回收站 |
| `isChecklist` | `is_checklist` | `boolean` / `bool` | 兼容旧版纯清单，按正文 Markdown 混排 |
| `labels` | `labels` | `string[]` / `Vec<String>` | 所属标签名列表 |
| `reminder` | `reminder` | `string \| null` / `Option<String>` | 仅保留旧文件中的值。应用不再显示、调度或请求通知权限 |
| `images` | `images` | `string[]` / `Vec<String>` | 兼容旧附件路径或 Data URL。新插图只进入 `content`，不双写 |
| `order?` | `order` | `number \| null` / `Option<i64>` | 自定义排序权重（越小越靠前，缺省按 `-updatedAt` 排序） |
| `createdAt` | `created_at` | `number` / `u64` | Unix 毫秒时间戳 |
| `updatedAt` | `updated_at` | `number` / `u64` | Unix 毫秒时间戳 |

- **背景色 ID**　按色板顺序为 `default`、`coral`、`peach`、`sand`、`mint`、`sage`、`fog`、`storm`、`dusk`、`blossom`、`clay`、`chalk`。更换主题不得改写 ID。
- **`NoteWorkspace`**　包含 `vaultPath: string`（Rust 为 `vault_path`）、`labels: string[]` 和 `notes: Note[]`。
- **`SaveNotePayload`**　沿用 `Note` 字段，其中 `id`、`path`、`revision`、`order`、`createdAt` 可选。省略 `fileName` 和 `updatedAt`，由写入层计算。[notePayload.ts](src/lib/notePayload.ts) 只投影允许写入的字段。更新沿用原件身份与旧提醒，恢复副本只取内容和属性，恢复记录标识不进入 IPC。

### 2.2 文件写入与附件

```text
<vaultPath>/                        # 默认 ~/Documents/Crow Note
├── <slug>.md                       # 笔记正文 + YAML Frontmatter（重名追加 -2, -3...）
└── .crow-note/
    ├── labels.json                 # JSON string[]，保存标签展示顺序
    ├── removed/                    # 接收云端永久删除时移入的本机原文件，不参与扫描
    └── assets/
        └── <slug>-<ms>.<ext>       # 应用导入的图片和文件附件
```

**定位与扫描。** 应用标识 `com.wochong.crownote`。Mac 优先加载上次成功打开的库。首次或失败时才在系统文稿目录下打开或创建 `Crow Note`，文稿目录不可用时回退到应用数据目录。自选库保留原路径。根目录深度为 0，最多进入 6 层子目录。扩展名忽略大小写，接受 `.md`、`.markdown`、`.mdown`、`.mkd`、`.mdx`。跳过点开头的文件和目录、`node_modules`、`target` 与符号链接。普通加载保留可读项，同步和清理要求完整扫描。标签先取 `labels.json` 的顺序，再补上笔记中出现、但尚未列入该文件的标签。

**读取失败与空库。** 桌面启动和设置中的手动刷新通过 [load_catalog](src-tauri/src/commands/vault/catalog.rs) 加载目录，索引不可用时回退到 `load_workspace` 读取完整工作区。扫描成功且没有笔记才显示空库。部分可读时展示可读项，扫描出错且一篇都未读到时返回原因。首次打开失败可重试，手动刷新失败保留原工作区并在设置页提示。

**解析与写回。** `parse_note_markdown` 从原始内容取 `revision`，缺少时间用文件修改时间。编辑器、附件转换与同步合并共用 `split_frontmatter`，接受 LF、CRLF 和文件末尾的结束分隔线。附件路径转换保留正文及其他文件头行。无文件头且首行是 `# 标题` 时提取标题，剩余内容作为正文。`parse_frontmatter_lines` 同时接受 `isChecklist`、`createdAt`、`updatedAt` 及其 snake_case 别名。

`serialize_note_markdown` 用两行 `---` 包住文件头，依次写 `id`、`title`、`color`、`pinned`、`archived`、`trashed`、`isChecklist`、`labels`，按需写 `reminder`、`images`、`order`，最后写 `createdAt`、`updatedAt`。数组为行内形式。字符串通过 `yaml_escape` / `yaml_unescape` 处理引号、反斜杠与换行。正文在第二条分隔线后，文件以换行结尾。**只支持已知字段，重新写入会丢弃未知 YAML 字段和注释。**

| 动作 | 原生端约束 |
| --- | --- |
| 新建 | 优先取标题，否则从正文首行生成最长 36 个字符的文件名主体。行内插图只取替代文字，不取地址和可选图片标题。结果为空时用 `note`，重名依次加 `-2`、`-3`。更新用非空 `payload.path`，沿用 ID 和创建时间 |
| 更新 | 进程内写锁串行处理。更新与永久删除共用库内 Markdown 路径校验。重读原件，缺失或传入的 `revision` 不匹配时拒写，不重建已移走的目录。同目录临时文件原子替换，返回新指纹。外部程序不受该锁约束 |
| 全库标签 | `rename_label` / `delete_label` 共用一次扫描，逐篇重建命中文件并更新时间和指纹，按首次出现位置合并同名项。返回与普通加载同样排序和补全标签的工作区。目前也命中回收站文件。浏览器也会更新所有匹配的模拟记录。此风险不改变回收站界面只读约束 |
| 永久删除 | 仅处理确认快照里的目标。逐项确认在库内、非符号链接、扩展名有效、仍在回收站且版本未变，再删除。连接同步时记录删除。全库标签和清空回收站均无跨文件事务回滚 |

**图片与文件共用 Markdown 引用。**

卡片、列表和手机共用[附件导入](src/hooks/useAttachmentInputs.tsx)。桌面由 WebView 接收拖放。浮层阅读时粘贴图片、选择或拖入文件，先启动编辑器。拖入时先从阅读正文记录落点，编辑器就绪后再由 [markdownAttachments](src/lib/markdownAttachments.ts) 跟踪选区或落点，随后才导入文件。成功项按原顺序一次插入，可整体撤销。导入中卡片拒绝关闭和另起新稿，普通文档的迟到结果只交给原件的保存队列。原生导入与新建笔记共用写锁和重名处理，同毫秒同名附件依次加 `-2`、`-3`。

拖入文件时让编辑器立即接收输入。移动已有插图沿用原节点与链接，剪切或移动单图段落只在原处确实留空时合并删除该段，撤销仍是一步。复制选中的行内图片时，纯文本剪贴板保留 Markdown，HTML 保留原链接，不带 WebView 专用地址。

1. `useNoteVault.attachFile` 通过 `save_note_image` 写入受管目录，按笔记所在目录生成相对路径。图片写作 `![说明](.crow-note/assets/a.png)`，文件写作 `[文件名](.crow-note/assets/a.pdf)`。浏览器预览使用带 MIME 类型的 Data URL。退出输入不会自动删除已导入的文件。
2. `resolveMarkdownImage` 只为显示转换地址。同目录和下级路径相对笔记解析；回到上级只允许指向当前库受管目录的单个文件。未落盘的新笔记以库根目录为基准。[资源协议](src-tauri/tauri.conf.json) 允许隐藏目录下的 `**/.crow-note/assets/*`。保留原始引用、替代文字和可选标题，禁止把缩放比例、临时 URL 或 WebView 地址写回。
3. 旧版 `images` 没有正文位置。[markdownBody](src/lib/markdownIndex.ts) 核对整组路径和解析后的末尾节点。仅在加载编辑器时把可完整呈现的旧图按序追加到内存正文，正文发生变更时才同时提交新内容与空数组。只读、只改元数据或无法转换时保留原字段。新建根目录恢复稿时只换算原件中的受管 Markdown 目标，包括带链接的图。详见[编辑器评估](docs/MARKDOWN_EDITOR.md)。iOS 沙盒路径见[手机入口](#4-iphone-入口)。

普通编辑删除插图或清空旧字段时保留磁盘资源，支持撤销。`cleanup_unused_assets` 的候选仅来自仍有旧图时明确移除的旧项，以及确认永久删除时的旧图与可识别的受管插图。普通文件链接、库外图片和代码示例不应成为候选。清理前重新扫描全库，核对 `images`、正文内联链接及引用定义，包含归档和回收站。扫描或读取不完整、受管链接解码失败时停止。跳过符号链接，只删除规范化后仍在受管目录且无已存笔记引用的文件。保守跳过可能留下孤立资源。

### 2.3 Tauri IPC 命令

命令以[注册入口](src-tauri/src/lib.rs)为准。`cloud_*` 用于同步，其余处理本地库。浏览器和手机演示库不提供同步。

| Command (`src-tauri/src/lib.rs`) | 参数 | 返回值 |
| :--- | :--- | :--- |
| `get_default_vault` | 无 | `Result<String, String>` |
| `load_workspace` | `{ vaultPath }` | `Result<NoteWorkspace, String>` |
| `load_catalog` | `{ vaultPath, check }` | 桌面目录，返回带 `indexed` 与 `cached` 标记的 `NoteCatalog`。索引不可用时回退到完整工作区 |
| `read_notes` | `{ vaultPath, targets: {path, revision}[] }` | 按请求顺序逐篇返回 `{ note: Note }` 或 `{ error: string }` |
| `search_catalog` | `{ vaultPath, keyword }` | 匹配标题、原始 Markdown 和标签的笔记版本 |
| `refresh_catalog` | `{ vaultPath, paths }` | 桌面批量校准指定原件并返回新目录行。遇到删除、移动、不可读或索引不可用时返回空值，由工作区校准全库 |
| `save_note` | `{ vaultPath, payload }` | `Result<Note, String>` |
| `delete_note_forever` | `{ vaultPath, path, revision }` | `Result<(), String>` |
| `empty_trash` | `{ vaultPath, targets: {path, revision}[] }` | `Result<(), String>` |
| `save_labels` | `{ vaultPath, labels }` | `Result<Vec<String>, String>` |
| `rename_label` | `{ vaultPath, oldName, newName }` | `Result<NoteWorkspace, String>` |
| `delete_label` | `{ vaultPath, name }` | `Result<NoteWorkspace, String>` |
| `save_note_image` | `{ vaultPath, fileName, bytes }` | `Result<String, String>` |
| `cloud_status` | `{ vaultPath }` | `Result<Option<String>, String>`，兼容旧版的当前地址查询 |
| `cloud_connect` | `{ vaultPath, url, token }` | `Result<(), String>`，兼容旧版 Worker 连接 |
| `cloud_profiles` | `{ vaultPath }` | `Result<Vec<Profile>, String>`，仅返回 `target, active, manual`。Mac 监听当前库的本地文件变化，自动传输另由连接模式决定 |
| `cloud_configure` | `{ vaultPath, action }` | `Result<(), String>`，`connect` 验证后切换或更新凭据，`mode` 设置同步方式，`forget` 移除未激活的连接 |
| `cloud_disconnect` | `{ vaultPath }` | `Result<(), String>` |
| `cloud_sync` | `{ vaultPath, poll, paths? }` | `Result<Report, String>`，上传、下载和冲突副本数。可选的本机变更路径只用于缩小上传前的扫描范围 |
| `cloud_wait` | `{ vaultPath, target }` | `Result<Signal, String>`，只检查当前自动连接。`changed` 触发增量检查，`timeout` 续订，`idle` 定时再探测，`fallback` 通知不可用时继续探测，`unsupported` 回退到定时增量检查 |
| `cloud_relay` | `{ vaultPath, target, action }` | `Result<Option<String>, String>`，按当前直连目标读取、验证启用或停用通知，最多返回通知服务地址 |
| `cloud_history` | `{ vaultPath, before? }` | `Result<Vec<Version>, String>`，每页最多 30 条 |
| `cloud_restore` | `{ vaultPath, seq, hash }` | `Result<String, String>`，新文件名 |

[连接表单](src/lib/cloud.ts) 生成 `target = {provider, url, region, bucket}`。地址已包含桶和库目录，OSS 另需桶名参与签名。新增时单独传入 `credentials`，切换已保存的目标时省略。凭据只在本机钥匙串和请求过程中使用。连接验证失败时不更改当前选择。切换只影响当前设备和本地库。

[调度](src/hooks/useCloudSync.ts) 每库一个会话。自动模式在打开库、恢复联网、回到前台时检查。两端写入成功后通知调度器，Mac 另监听 `crow-vault-changed` 以发现外部修改。200 毫秒内的写入合并，连续变动最多等待 1.5 秒再排队。忙碌时合并请求，本机检查优先于只读探测。离线、手机后台和文档输入尚未落盘时暂缓自动传输。仅手动模式关闭自动传输，仍可立即同步、读取历史或恢复副本。

编辑中暂缓发布刷新结果。若已开始的下载先写入原件，旧版本保存失败且当前输入已成功写入恢复记录时，允许显示这次下载的版本，旧稿仍可独立恢复。恢复记录写入失败、重新输入或组词时继续保护当前正文。普通文件事件不能替换待重试的输入。

桌面文件事件携带库路径和可定位的变更文件，未启用自动同步时也会校准本机目录。保存完成即返回磁盘回执，随后批量更新索引。只有已知路径的普通笔记修改才可缩小同步扫描范围，仍核对原件、相关附件和云端进度。首次、手动、定时、失败重试、路径不确定、待处理的永久删除或远端写入本机时均保留全库核对。文件事件和目录缓存都不能确认云端写入或触发永久删除。

前台每个会话最多挂起一次通知请求。Worker 在提交时唤醒，直连空闲时每 2 秒探测一次，连续无变化后延长到 5 秒，旧服务回退到每 30 秒检查。所有自动连接每 5 分钟重新核对本机。失败后从 1 秒起退避重试，最长间隔 30 秒。切换目标或退出库时使原监听结果失效。

### 2.4 云同步协议

所有传输都要求 HTTPS，仅本机回环地址允许 HTTP。拒绝跟随重定向、带凭据的地址、查询参数或片段。Azure 的 SAS 参数仅由原生传输层附在出站请求上，错误中去除地址。

**Worker 接口**　[Rust 客户端](src-tauri/src/sync/remote.rs) 每个请求携带 `Authorization: Bearer <令牌>`。首次获取变更时取得库标识 `workspace`，之后通过 `Crow-Workspace` 请求头指定目标库。库标识变化时暂停同步。

| 接口 | 约定 |
| --- | --- |
| `GET /v1/changes?after=N` | 返回 `workspace` 和 `changes`，仅含序号大于 N 的最新记录，严格按序递增，每页最多 100 条。每条含 `seq`、`id`、`hash`，删除标记的 `hash` 为 `null`。满页自动继续请求，较短的非末页须返回 `"more": true`。整页校验通过后才应用变更，拒绝重复、倒序、超长或声明还有数据的空页 |
| `GET /v1/wait?after=N` | 可选。令牌和库标识均须匹配。已有更新时立即返回，否则等到提交成功或 20 秒超时。204 空响应带 `Crow-Workspace` 和 `Crow-Head`。旧服务可返回 404 |
| `GET /v1/versions/{seq}` | 读取对应版本的原始 JSON 字节。文档含相对路径 `path`、原文 `text`、文件名到内容指纹的映射 `assets`，路径最长 1024 个 UTF-16 代码单元 |
| `HEAD`、`GET`、`PUT /v1/assets/{hash}` | 按 SHA-256 检查、下载或上传二进制附件。先上传缺少的附件，再提交引用它们的文档 |
| `PUT`、`DELETE /v1/items/{id}` | 笔记键为原笔记 ID 的 SHA-256，标签顺序使用固定键 `labels`，该键只接受 PUT。新建带 `If-None-Match: *`，修改和删除带 `If-Match: "上次序号"`。版本不符返回 412，成功返回新记录 |
| `GET /v1/history?before=N` | 返回序号小于 N 的旧笔记版本，排除当前版本及标签记录，按序号倒序，每页最多 30 条。首页省略 `before`。恢复时按序号下载并校验内容 |

**存储扩展边界**　[连接预设](src/lib/cloud.ts) 集中定义表单字段、凭据类型与地址规则。兼容已有协议的服务可直接使用自定义端点，或添加复用已有驱动的预设。原生端在 [Endpoint](src-tauri/src/sync/commands.rs) 装配连接。自有版本服务实现 [Backend](src-tauri/src/sync/remote.rs)，键值型服务实现 [ObjectStore](src-tauri/src/sync/objects.rs) 的限长读取、存在性检查、原子创建与幂等删除，复用 Objects 的提交、历史与回收。适配器随应用编译，凭据留在原生端，不执行外部插件脚本。

**直连对象和 WebDAV**　客户端以 HTTPS 的 GET、HEAD、PUT、DELETE 访问独立前缀。连接时在随机探测对象上核对首次创建、第二次禁止覆盖、原内容、删除及删除后不可见。OSS、COS、OBS 每次发布前再确认禁止覆盖仍有效。服务商签名与条件头见[配置指南](docs/CLOUD_SYNC.md)。

1. 仅显式添加连接可初始化 `crow-v1.json`，内容是库 UUID。后续对象统一以 `crow-v1-<UUID>-` 开头。库标识丢失或变化时停止，禁止自动另建库。
2. 一轮先上传独立 UUID 的正文与附件对象，再写入以 SHA-256 命名的索引。索引包含当前文档、历史、附件引用与删除标记，最大 16 MiB。最后只允许一端创建该轮 `commit-<代次>`，内容为索引指纹和最大序号。竞争失败的客户端重新读取后再合并。未发布的对象不会作为已同步内容下载。
3. 代次连续递增，序号为代次乘 1,000,000 再加批内序号。根据本机进度先倍增再二分定位最新提交，免列举远端对象。空闲轮询只检查库标识和小型提交记录。读取索引、正文、附件均校验指纹。上一份索引保留到废弃对象回收成功，重试时可继续清理。提交记录保留供离线设备定位。
4. 每份已验证的索引按需建立一次按序号排序的当前版本表，供增量分页和正文定位共用。提交新版本后使该表失效，只在当前同步轮次内使用，不增加本地或云端持久化格式。

**共同约束**　文档指纹按提交的原始字节计算。上传前记录待确认的指纹，重试时可辨认已成功但未收到响应的写入。按序处理下载，进度回退就暂停。Worker 单项提交可穿插其他设备的写入，只在拉取时推进游标。直连整批提交成功后，本机在一个 SQLite 事务内确认合并基线与游标。

**变更提示**　首次同步成功后才监听。原生端在锁内取得当前自动连接、库标识与已落盘进度，释放数据库和同步锁后等待。版本服务可实现 `Backend::wait`，直连适配器可实现 `ObjectStore::wait`，默认仅检查下一代提交标记是否存在。提示不带正文、不改变本地文件和游标。收到提示仍从本机已确认进度按序拉取，定期核对库标识、当前代次与本机文件，覆盖断线和未读完的一批变更。

等待请求可带 `Crow-Listener`，由进程内随机值和库标识或提交键生成 64 位小写十六进制指纹。重连时服务端结束同主题、同标识的旧等待，返回普通超时响应，避免代理延迟断开占用名额。应用重启或更换主题时标识改变。省略此头的旧客户端仍按独立请求处理。

**直连的可选通知**　地址与独立令牌随该目标的凭据保存在钥匙串。向配置的 HTTPS 服务发送下一代提交键的 SHA-256 和通知令牌，等待请求另带临时监听标识。`HEAD /v1/signals` 校验接口，成功返回 204 和 `Crow-Signal: v1`。发布成功后 `POST /v1/signals/{指纹}`，等候端 `GET` 同一路径，204 响应头 `Crow-Signal` 为 `changed` 或 `timeout`。通知服务仅在内存中短暂保留提示。收到通知仍向存储核对标记。等待最长 5 秒后再探测，以兼容未开通知的其他设备。通知失败不回滚上传，也不阻止正常同步。

- **本机状态**　Mac 按库规范路径、iPhone 按本机库固定标识决定 `sync/<指纹>.sqlite` 与钥匙串账户，iOS 容器 UUID 改变不影响进度。凭据再按完整目标区分。旧 Worker 沿用原地址与账户，旧表 `profile/entries` 在事务内迁至 `targets/records`。一个库最多激活一个连接，每个目标独立保存标识、进度、基线、待确认上传与永久删除。断开或移除删除凭据并隐藏连接，保留本地文件和进度。重新添加时若云端为空或标识不同则重建该目标基线。
- **合并**　同步相对路径、Markdown 原文和受管附件清单。文件头逐字段比较，更新时间取较新值。正文两端各有不同修改时尝试[三方合并](src-tauri/src/sync/merge.rs)。基线、本机或云端任一份正文超过 512 KiB 或 2048 行，就跳过差异合并。无法合并或从历史恢复时创建独立 ID 的副本。仅同步确认的永久删除，扫描时缺少文件不推导删除。接收删除时隔离原件，保护未同步修改。
- **部署边界**　服务端可以读取正文和附件。单篇含同步信息上限 1 MiB，单附件 16 MiB。每篇保留最近 20 个版本，含当前。详见[同步配置与恢复](docs/CLOUD_SYNC.md)。[实时编辑提案](docs/proposals/SYNC_PLAN.md)不属于现有接口。

## 3. 状态、编辑和恢复

### 本机存储

Mac 窗口加载时只读系统的滚动条偏好。用户明确选择始终显示时，在页面根元素标记 `data-scrollbars-always`。该显示偏好不写入工作区，浏览器预览无需原生命令。

以下 `localStorage` 键均带 `crow-note:` 前缀。界面偏好与恢复记录本身不写入正式笔记，也不参加同步。

| 键后缀 | 含义 |
| --- | --- |
| `last-vault` | 上次成功加载的笔记库路径。iOS 按当前沙盒重新定位 |
| `theme`、`view` | 主题 `light` / `dark` 同步到根元素的 `data-theme` 与 `colorScheme`。桌面视图 `grid`（默认卡片）或 `split`（列表），旧值 `list` 回落到卡片。放大不改偏好 |
| `sidebar`、`index` | [useSidebar](src/hooks/useSidebar.ts) 分别保存宽度与收展。预览和拖动中间值不持久化，窗口变窄时保留首选宽度 |
| `drafts-v1:<库键>` | 兼容旧草稿。当前每个编辑会话最多保留一份恢复记录。桌面以库路径为键，手机用 `ios-demo` / `ios-device` |
| `draft-positions-v1:<库键>` | 旧版位置记录，内容恢复完成后清理 |
| `browser-workspace-v1` | 仅浏览器，序列化的 `NoteWorkspace`，初始路径 `/local/Crow Note`。一次操作只提交一次修改，和内存工作区共用笔记替换与标签补齐规则。无磁盘指纹时，单篇和批量永久删除均比对确认时的记录 |
| `ios-library`、`ios-appearance` | 保留旧版模拟器库选择和外观偏好，未设外观时跟随系统 |

桌面 URL 与路由双向同步。旧地址只在解析时兼容，工作区只保留有效路由。`#home` 是首页，`#label/<encoded>` 是标签，`#archive` 和 `#trash` 分别为归档与回收站。`#search` 兼容旧搜索地址，`#notes`、`#reminders`、空地址和无法解码的标签回首页。切换路由清理筛选与选择，标签页将标题设为 `<标签> · Crow Note`，其他页为 `Crow Note`。[可见范围](FEATURES.md#13-在-mac-找回笔记)由 [noteQuery.ts](src/lib/noteQuery.ts) 计算。文本、类型、标签和颜色是同一份查询条件，显示排序独立保留。工作区发布时按默认顺序排列，查询时从同一遍筛选得到置顶、普通与搜索归档分区。卡片、目录、键盘导航和手机共用分区顺序拼成的 `visibleNotes`。

### 大库浏览

桌面网格和目录保留完整的分区顺序，只有视口与缓冲区内的卡片、目录行及当前交互项创建界面元素。置顶、普通和归档分区共用一个滚动监听和绘制层，跨区跳转时沿用上一帧已经画好的内容，等目标卡片和位置一起更新。分区按自身在整页的偏移量计算可见范围，折叠或尺寸变化时重新测量。卡片位置由列宽、列间距、预估高度与已测高度计算。快速跳转按位置查找，框选复用相同坐标，选中集合独立于卡片挂载。视口上方的测量变化用可见卡片校正滚动位置，普通编辑仍保留原卡槽。

[useScrollWindow](src/hooks/useScrollWindow.ts) 统一跟踪网格和目录的可见范围、移动方向与跨屏跳转。系统可能先移动画面再发出滚动通知，WebKit 也可能只保留可见区域的像素。因此预读范围和画面可移动距离分别计算。每次滚动都校正 CSS 粘性定位的边界，通知到达前只让已绘制的画面移动一小段。滚动跨过预读阈值时同步更新卡片和位置。搜索合并分区等布局变化只重新测量，避免在尺寸通知中强制重排。分区高度、框选和键盘定位始终使用完整布局。

[CardGrid](src/components/CardGrid.tsx) 在可见区两侧先铺真实标题与原文开头。已显示的卡片沿用原位置和排版，移动方向多留一段文字。连续滑动可以预读附近原文，跨屏跳转期间不批量读正文。新卡即使命中缓存也先遵守绘制预算，停稳后按可见区优先分批升级为完整预览。小幅滑动也会延后排版，直到手势停下。保留焦点、选区和已开菜单所在的卡片，只复用离屏的纯文字展示容器。复用时保持笔记顺序，避免鼠标按下后挪走正在点击的卡片。点击打开的读取优先于批量预取。正文、结构化预览与后台解析树各自按估算字节数限制缓存，预算分别为 24、12 和 24 MiB。

卡片与编辑器使用相同的 Markdown 解释规则。收起的卡片只渲染用于预览的内容和阅读操作。打开时取得当前笔记的完整版本，编辑、复制全文和任务修改均以完整原文为准。派生数据按库、路径和版本隔离，不能用预览替代正文。目录和预览缓存可丢弃重建，不能代替恢复记录或同步进度。

桌面端的 SQLite 索引位于应用缓存目录，以实际目录和用户选择的路径共同区分。目录行保存的是用户所选路径下的绝对文件名，同一库通过不同入口打开时各自建索引，避免把旧入口交给正文读取。目录行沿用原有元数据，省去 `content`，另含原文开头 `excerpt`、长度 `contentLength`、类型候选 `candidates`。目录行不能传入保存接口。文件大小、修改时间和文件标识用于跳过未变化的文件，版本核对仍使用原件摘要。缓存命中后先展示目录，后台校验。读取某一篇失败不影响其他笔记。库变更、手动刷新、同步下载及缓存失效均按原件校准，缺失文件不会据此生成云端删除记录。浏览器预览和手机沿用完整工作区。

### 自动保存与恢复

- **长文输入**　[documentMarkdown](src/lib/documentMarkdown.ts) 记录载入的文档结构和原始 Markdown。撤销回原结构时复用原文与原图片字段。修改一个独立段落、标题或代码块时，若原文区间、类型、数量和分隔符都能核实，只用 Milkdown 转换该块。列表项、引文或表格单元格内的单段修改，另须核对行列、原段转换结果与原文逐字一致、新内容不改变容器语法。否则转换整篇。整篇输出能从顶层块逐字还原时，后续单块修改继续复用未变的块。跨块和结构变化重新核对整篇。
- **后台刷新**　[useNoteVault](src/hooks/useNoteVault.ts) 收到文件变更或同步结果时，由 [noteReader](src/lib/noteReader.ts) 优先读取已打开且版本变化的原件。路径、身份和版本核对通过后，正文和版本一起更新。单篇预读失败时沿用该篇上次的记录，跳过这次换版，其余笔记照常更新。发布前再次检查库、编辑状态和期间完成的本机写入。
- **重开与撤销**　重开最近改过的同一版本时，以保存前的文档数据恢复一步撤销，不保留关闭的编辑界面。切库、换版或旧图迁移时不复用这一步。
- **写入**　卡片、列表和手机共用 [useDocumentSave](src/hooks/useDocumentSave.ts)。停笔 450 ms、页面隐藏或离开时提交。每篇同时只允许一次写入，重复提交同一输入复用结果。按最后成功保存的内容比较字段，撤销回载入时的文档结构时复用原文，避免因 Markdown 写法变化误保存。自动保存后撤销需要写回撤销结果。创建后沿用返回的路径和版本。只阅读或输入空白新卡不写入。新建期间清空已落盘的内容，结束时通过原有软删除和撤销流程处理。
- **恢复**　[useRecovery](src/hooks/useRecovery.ts) 按库备份已确认输入，只有最新输入成功写入才清理对应记录。进入库时只处理启动时已存在的旧稿和恢复记录。将受管链接换算到库根，使用独立 ID 创建副本，原件不变。`recoveryId` 用于中断后去重，不新增实体或文件头字段。旧位置与源文件路径不随副本写入。
- **增量记录**　短稿沿用完整恢复记录。长稿先在原恢复记录中落下可独立恢复的完整正文和本次基准标识，后续按笔记写入绑定该标识的有界文本替换序列。重放不读取原件。整合时先提交新基准再移除旧增量。输入法候选不进入恢复记录。无法可靠记录增量时改写完整快照，遇到损坏记录保留原始数据并告警。
- **网格**　编辑时顶部新笔记的 ID 暂时不参加网格查询。卡片浮层打开时保留背景快照，原卡隐去并保留占位。正文编辑后沿用本轮浏览的排序键和高度。排序键相同时沿用打开前的显示顺序，只在内存中记录位置。筛选与写入使用最新记录。导航、刷新或显式排序后恢复常规布局。
- **外部更新**　普通文档在输入法组词、等待保存和写盘期间持有同步暂停标记。已在途的下载仍须核对磁盘版本。发布工作区前再次检查暂停状态和读取期间的本机写入。仅外部修订更新编辑器内容，尽量保留焦点与选区，避免把刷新当成用户输入。手机按 ID 读取当前笔记，归档、移入回收站或删除后退出全文。

### 共享 Markdown 编辑器

[NoteMilkdown](src/components/NoteMilkdown.tsx) 统一 ProseMirror 文档、列表、图片与 CodeMirror 配置。外层负责宽度、预览截断、工具与保存时机。关闭 Crepe 的 `BlockEdit`、`ImageBlock`、`ListItem`、`Cursor`、`TopBar`、`Latex` 和临时文件上传。所有视图使用 CommonMark 的 `image` 节点，缩放、按钮和预览只在 DOM 中存在。下划线通过 `<u>…</u>` 往返。相邻内容块间的临时输入段落排除在变更检测和序列化之外，选区映射回原文，已有空段落保留。

- **预览**　[useMarkdownPreview](src/hooks/useMarkdownPreview.ts) 调度 [MarkdownPreview](src/components/MarkdownPreview.tsx)，折叠卡片不创建编辑器。短文可直接解析，长文在 [Worker](src/lib/preview.worker.ts) 中先解析全文，解析引用定义和链接后再截取最多 2048 个字符、180 个节点与 20 行内容。超长代码和表格按原文位置复制全块。桌面搜索用 CSS 高亮范围，不改原文和选区。
- **打开**　鼠标打开卡片先阅读，改标题无需创建 Milkdown。键盘 Enter / F2 可直接编辑，回收站始终只读。[OpeningText](src/components/OpeningText.tsx) 在读盘或解析期间只备份已确认的文字。摘录只供显示，不能进入保存队列。读取失败和中途退出见[浮层读写规则](FEATURES.md#12-在-mac-记下和续写)。
- **接管输入**　从阅读切入编辑时立即记录版本和操作，让同一次操作发起的附件导入也能等待编辑器就绪。等输入法结束组词后，先移除阅读层和临时输入框，再还原选区、切换目标任务、执行排队命令并插入已确认的文字。[NoteComposer](src/components/NoteComposer.tsx) 保存或退出前必须等这些操作完成。
- **按需排版**　[ReadingBody](src/components/ReadingBody.tsx) 可先复用卡片预览，长文在后台解析全文和跨段引用，只在编辑时取回原解析树。[ReadingBlocks](src/components/ReadingBlocks.tsx) 在最近的正文滚动区内为屏幕外的内容预留高度，保留章节导航、文末位置与选区。找不到滚动区时直接显示内容。超长列表、引文、表格和代码分段显示，列表续排原编号，表格保留列对齐，整块复制使用完整内容。
- **放大编辑**　[editorBlocks](src/lib/editorBlocks.ts) 按文档结构延后创建远处的块和行，保留已访问或选中的内容。长文在首次排版前用 Milkdown 的生成器填好顶层标题锚点，同名、嵌套和改名仍由原插件处理。补齐上方内容时保持可见的光标行位置，并为表格操作预留高度。补行复用原表格，段落内的文字替换跳过全表对齐扫描，增删行列和对齐命令仍由原插件处理。文档、撤销历史和保存路径始终只有一份。
- **点击定位**　[阅读排版](src/lib/markdownPreview.ts)与[编辑器定位](src/lib/readingPosition.ts)按同一顺序给文字块编号。单元格各自计数，空列表项、空引用、空脚注定义及以标题、代码或子列表开头的列表项，须计入编辑器补出的空段落。块内偏移按 UTF-16 计，行内图片、硬换行和原样 HTML 标签各占一个位置。任务按全文中的任务序号定位。切入编辑时保持所点行相对滚动区的位置，图片补齐后继续校正，直到用户滚动、点击、输入或离开编辑器。换版或定位失败时停止插入，保留已确认的文字。
- **收起**　[CardOverlay](src/components/CardOverlay.tsx) 确认无需保存或保存成功后，先结束模态状态，再停用浮层交互并显示原卡。收起动画期间辅助功能无需在已停用的内容中查找活动弹窗。保存失败时弹窗继续接收键盘和鼠标操作。[退出动画](src/lib/motion.ts) 在桌面和手机共用可见性规则，页面隐藏时无需等待下一帧。
- **任务**　[markdownTasks](src/lib/markdownTasks.ts) 处理列表项的 `checked` 属性，普通段落、任务和代码维持原序。[markdownIndex](src/lib/markdownIndex.ts) 负责筛选，两者共用原文标记识别。Mac 卡片直接勾选时只替换正文中目标标记的一个字符，保留旧清单标志和提醒值，由 [useCardTasks](src/hooks/useMarkdownPreview.ts) 按上次返回的版本串行写入。复用预览节点维持焦点。回收站和手机卡片禁用此入口。旧 `isChecklist` 仍用于清单筛选，进入编辑器修改正文时转为普通 Markdown。
- **代码和表格**　[MarkdownTools](src/components/MarkdownTools.tsx) 在正文外挂载控件，Base UI 将菜单定位在滚动区外。从阅读切入编辑或桌面长文中的代码块先保持静态分页展示，切入编辑时同步挂载可见块并复用缓存的高亮结果、换行与横向滚动位置。鼠标或键盘进入时 [lazyCodeBlock](src/lib/lazyCodeBlock.ts) 启用原有 CodeMirror 视图并在可见范围内按行排版。替换行的过程中保留文档高度，避免 WebKit 把滚动位置推回上方。语言仅改目标块属性，参与撤销和保存。复制与换行不写入。[markdownCode](src/lib/markdownCode.ts) 共用语言解析器、主题与有界高亮缓存，[markdownLayout](src/lib/markdownLayout.ts) 统一离屏块高度估算与已加载图片固有尺寸缓存。
- **工具**　[DocumentToolbar](src/components/DocumentToolbar.tsx) 共用段落、历史、文字和块命令。绿色加号和空段落的斜杠共用 [InsertMenu](src/components/InsertMenu.tsx)。只有确认命令才替换输入，业务内容仍由编辑事务序列化，按键与菜单状态不进文件。图片筛选与网址摘要按 Markdown 语法树识别，原文检索不变。
- **长文**　[useDocumentOutline](src/hooks/useDocumentOutline.ts) 从当前渲染的非空标题建树，文档名可回到开头。折叠关系使用真实标题级别，[DocumentRail](src/components/DocumentRail.tsx) 只显示两档缩进。当前章节随滚动、图片加载和标题编辑更新，章节位置不进文件。

排版和图标参考 T3 Code `bc0f04da94f6` 的 `FileMarkdownPreview`、`ChatMarkdown` 和 `index.css`，运行时无需安装或连接 T3 Code。许可见 [T3 Code](public/licenses/t3-code.txt)、[Pierre](public/licenses/pierre-trees.txt)、[Lucide](public/licenses/lucide.txt)。

## 4. iPhone 入口

以下为原型记录，用户明确启动手机端前暂停执行。

[工程](ios/CrowNote.xcodeproj)的 `CrowNote` scheme 独立打包 [手机页面](src/ios/index.html)，链接同一份 `crow_note_lib` 静态库。[iOS 配置](src-tauri/tauri.ios.conf.json)覆盖移动端窗口与构建选项。模拟器和真机都用内嵌资源，无需开发服务器。

- **库隔离**　真机使用沙盒 `Documents/Crow Note`。仅模拟器编译 [ios_demo.rs](src-tauri/src/commands/vault/ios_demo.rs)，首次初始化 `app_data_dir()/Demo`。已有目录即使为空也不补种。升级时重新定位当前容器，[ios_assets.rs](src-tauri/src/commands/vault/ios_assets.rs) 只映射可确认属于同库的旧受管图片。只读打开不迁移文件，也不转换旧清单标记。
- **启动和阅读**　手机回到首页路由，按 `useNoteVault.visibleNotes` 展示非归档、非回收站笔记，旧哈希和视图偏好不能重新显示管理页或给新稿带入标签。卡片不主动下载远程正文图片。卡片和正文静态引用同一编辑器模块。首次读取失败可重新定位当前库并重试。笔记库就绪才显示底部记录栏，点按时在同一次用户手势内挂载并聚焦新稿。打开已有笔记不自动弹键盘或写盘。
- **读写**　[useDraft](src/ios/useDraft.ts) 通过 `useNoteVault` 自动提交。粘贴插图沿用同一 Markdown 插入事务，按正文里的图片节点顺序预览。完成、返回或侧滑等待保存成功。返回还原卡片流位置，新建成功后定位到新卡。
- **系统交互**　[useViewport](src/ios/useViewport.ts) 跟随可视视口和软键盘。[main.swift](ios/main.swift) 处理启动标志、外观、触觉与系统预览，只接收主页面的设备消息。网页链接仅允许带主机名且不含账号或密码的 HTTP(S) 地址。附件预览只接收当前库标识和受管文件名，拒绝任意路径、其他协议和符号链接。
