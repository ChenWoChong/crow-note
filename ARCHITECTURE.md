# ARCHITECTURE.md — 技术架构、数据契约与系统不变量

> 本文档定义 Crow Note 的技术分层、精确数据结构、存储格式及不可违背的系统不变量。所有架构改动必须先更新本文档再落地代码。

---

## 1. 技术栈与目录职责

### 可选的个人云同步

- 桌面端由用户按库启用。前端只调度同步和展示结果，浏览器预览继续本地保存。Rust 的 `sync/` 负责同步决策、HTTP、设备状态和版本合并，`commands/vault.rs` 及其子模块负责笔记和附件落盘。关闭连接后本地文件照常使用。
- 客户端只依赖 [同步服务的 HTTPS 接口](#24-云同步协议)。当前 [Cloudflare 实现](cloudflare/README.md) 将一个个人库的版本、删除标记、附件及引用放在同一个 Durable Object 的 SQLite 中。每次提交在同一个事务内核对当前版本并写入新版本，避免两台设备互相覆盖。
- 访问令牌保存在 macOS 钥匙串，按本地库和服务地址区分。应用数据目录的 `sync/<库路径指纹>.sqlite` 记录云端库标识、下载进度、上次同步的文档和待确认的操作。断开时删除本机令牌并停用连接，保留同步记录。
- 跨设备传递相对路径、Markdown 原文和受管附件清单。正文三方合并，文件头逐字段比较，单独处理更新时间。无法合并时保留原件和独立 ID 的副本。只传播用户确认的永久删除，扫描缺失不能推导删除。收到删除时保护并发修改，原件移到库内隐藏的隔离目录。历史恢复生成新笔记。

### 技术栈（以 `package.json` / `src-tauri/Cargo.toml` 为准）
- **桌面壳与后端**：Tauri v2 (`tauri 2`, `tauri-plugin-dialog 2`), Rust (edition 2021), `serde` + `serde_json`
- **前端**：React 19, TypeScript 7 (`tsc -b`), Vite 8, Oxlint
- **富文本与图标**：`@milkdown/crepe ^7.23.0`（含 ProseMirror / remark）, `lucide-react ^1.72.0`
- **样式**：融合版沿用 shadcn/ui Maia 基础组件源码（Base UI + Tailwind CSS 4），由 Vite 插件编译。应用布局、主题与编辑器样式保留在 `src/styles/app.css`。
- **编辑器光标**。正文与代码块使用浏览器原生插入光标。在相邻内容块之间定位时，编辑器临时提供可输入的空段落。序列化和变更检测排除该空段落，草稿记录原文中的位置。已有空段落照常保留。
- **桌面 Markdown**。卡片预览、展开阅读、原地编辑、输入草稿和全文共用 [NoteMilkdown](src/components/NoteMilkdown.tsx) 的 T3 Code 排版、列表、图片和 CodeMirror 配置。外层决定宽度、截断、工具栏和保存时机。只读与编辑沿用同一份 ProseMirror 文档结构，任务项使用 Markdown 列表节点的 `checked` 属性，与普通段落和代码共存。旧版 `isChecklist` 不决定桌面渲染方式。
  - [NoteCard](src/components/NoteCard.tsx) 只为展开卡和视口附近的折叠卡挂载正文。释放屏外预览前保留实测高度。搜索通过 CSS 高亮文本范围，保留原始文档和选区。只读视图拦截编辑事务，仍可选择文字和复制。卡片勾选根据解析器记录的源文位置只替换任务标记中的一个字符，保留正文格式。同一卡片的连续勾选使用上一次写回的版本依次保存。预览在现有编辑器中应用保存结果，复用任务按钮和代码块，保留键盘焦点。回收站和有编辑草稿的笔记禁止从预览勾选。
  - [MarkdownTools](src/components/MarkdownTools.tsx) 把操作按钮挂在代码块与表格的非正文区域。语言与表格菜单用 Base UI 在滚动容器外定位。切换语言只修改目标代码块的语言属性，参与原有撤销与保存。换行和复制不改动笔记。复制读取 CodeMirror 文本或 ProseMirror 表格节点，避免混入按钮和拖动控件。[markdownCode](src/lib/markdownCode.ts) 复用按需加载的语言解析器，切换主题只更新颜色变量。
  - [useDocumentOutline](src/hooks/useDocumentOutline.ts) 从当前文档真实渲染的标题构建章节层级、测量位置并跟踪当前章节。桌面 [DocumentRail](src/components/DocumentRail.tsx) 在正文左边缘显示，手机以可关闭的单栏目录显示。只监听本篇文档，不建第二套 Markdown 索引。设置统一由侧栏入口打开，笔记库与同步操作经由 `useNoteVault` 提供的回调执行。搜索、分类与焦点仅保存在本次面板会话中。
  - 排版和图标参照 T3 Code `bc0f04da94f6` 的 `FileMarkdownPreview`、`ChatMarkdown` 与 `index.css`。来源与许可见 [T3 Code](public/licenses/t3-code.txt)、[Pierre](public/licenses/pierre-trees.txt) 和 [Lucide](public/licenses/lucide.txt)。本机无需安装 T3 Code 或连接其服务。

### iOS 入口

`ios/CrowNote.xcodeproj` 的 CrowNote scheme 将 `src/ios/index.html` 独立打包，并链接同一份 `crow_note_lib` 静态库。`src-tauri/tauri.ios.conf.json` 只覆盖移动端的窗口和构建选项。模拟器和真机均使用内嵌资源与 Tauri 的移动入口，不依赖热更新服务器。桌面和浏览器仍使用根目录的 `index.html`。

`src/ios/` 只负责编排单栏触控页面和设备界面行为。与桌面共用 `useNoteVault`、领域函数、语义 Token、IPC 和磁盘格式。原生层只负责启动及系统界面适配。iOS 的默认库位于应用沙盒的 Documents/Crow Note，加载时根据当前沙盒定位，不能假定应用升级后容器的绝对路径不变。

手机列表和卡片使用同一个 `useNoteVault.viewMode` 与可见集合，沿用 `grid` / `split` 偏好。手机的列表只挂载单栏索引，不挂载只读编辑器，打开后才进入全文。两端的目录标题由同一函数生成。手机切换视图、进入详情或多选前记录可见记事的相对位置，原列表恢复时以该项定位。

手机端可选的创建日期筛选与时间正序只作用于 `useNoteVault.visibleNotes`，不改变默认排序、文件顺序或版本。创建时间按设备本地日历日匹配，结束日期包含当日，跨月和夏令时不按固定秒数回推。那年今日只包含往年同月同日。

键盘避让由 `useViewport` 依据可视视口高度调整，正文和清单在各自的容器中跟随光标。未缩放且文档高度不超过窗口时，原生层将 WebKit 给整页附加的向上滚动归零，避免收键盘时顶栏滑入状态栏。缩放、图片拖动和内部滚动不受限。

文档字数以正文 Markdown 移除空白后的长度为准。复制只取本次点击时的标题及正文，包括正在编辑的未提交内容。

格式命令和可用操作来自共享的 `formatTools`、`NoteMilkdown` 和选区状态，手机由键盘上方的格式行及选择面板呈现。手机附件与桌面同样通过 `useNoteVault.attachFile` 生成 Markdown 链接。文件选择、添加和本地预览均须明确点按。系统预览只接受当前库受管附件的文件名，不接受任意路径、网络协议或符号链接。

手机速记与详情、桌面卡片与列表共用 [markdownTasks](src/lib/markdownTasks.ts) 的列表节点视图。普通行使用原生 `li`，混合任务的勾选只更新当前节点的 `checked` 属性。选区、历史、命令、Markdown 解析和序列化仍由同一个编辑器管理。

手机与桌面共用 [NoteMilkdown](src/components/NoteMilkdown.tsx) 的文档结构、列表、代码、表格和排版。时间流按视口加载只读文档，滚出预加载范围后保留高度并释放实例，展开、选中或聚焦时保留文档。折叠的超长正文保留预览长度上限，展开时读取全文。卡片不注入 HTML，不在滑动浏览时加载 Markdown 中的远程图片。搜索装饰不改写正文。附件沿用现有路径解析，列表和回收站的看图入口不传移除回调。清单筛选仍通过 [markdownIndex](src/lib/markdownIndex.ts) 识别任务。

手机触控和外接键盘共用 `feedActions`，筛选结果与非默认排序不执行位置写入。默认顺序下，`moveNoteOrder` 只接收与当前项同一固定状态的可见分组。单项与批量动作复用 `useNoteVault`，列表命令不接管输入框、代码编辑器、输入法或模态层的按键。

多选模式沿用 `useNoteVault` 中的 `selectedIds`，全选从当前 `visibleNotes` 一次生成 ID 列表并排除回收站。批量操作调用 `bulkUpdate`，按每条原记录生成最小修改和撤销内容，保留每条未触碰的标签及提交失败的选择。手机页面只负责进入和退出选择状态，不持有第二套选择列表。

首页与编辑器分别打包。启动时先挂载时间流，首帧预加载同一应用包内的编辑器模块。模块就绪后显示记录栏，点击即可同步挂载输入框，保留 WKWebView 调出软键盘所需的用户手势。加载失败提供重试，列表数据保持原样。Swift 只接受 Tauri 主页面发来的设备界面消息。收到首次外观设置后移除启动标识。轻点触发触觉反馈，明确点按文内网页链接或链接摘要时交给系统浏览器，JS 与 Swift 都仅允许带主机的 HTTP(S) 地址，其他协议不交给系统。

仅 iOS 模拟器编入 `commands/vault/ios_demo.rs` 的演示数据。Rust 启动时仅对固定的 `app_data_dir()/Demo` 做一次性初始化，已有目录（包括空目录）永不补种。这个目录和 Documents 平级隔离，创建入口不接收前端路径。iOS 前端按当前容器解析选中的库，复用原有命令读取纯文本文件。真机、macOS、浏览器都不创建演示库。

手机详情在列表上方打开，复用 Milkdown 的即时变更通知、清单解析与序列化。和桌面相同，已有笔记即使带旧版清单标志也按原序打开，实际编辑正文时写回普通 Markdown 模式。新建分组清单以及主动选择按状态分组的扁平任务可用手机专用输入。分组仅接收纯任务，未完成和已完成两组各使用一个原生多行文本区。换行不重置输入框，保留 WebKit 的输入法会话。每次输入按行更新同一份 Markdown 草稿，分组显示不重排原文件。桌面在 Markdown 编辑器里直接增删任务项，保留原始顺序。普通文档合并 450ms 内的修改，退出编辑或进入后台时提交待写入内容。每篇的写入串行执行，后一次使用前一次返回的路径和版本；失败保留编辑内容，回收站不进入写入队列。移动端使用原生安全区与可视视口布局，正文独立滚动。

手机速记与完整编辑器按需加载，共用 `blankCard`、`useDraft` 和 `useCardDrafts`。首页速记、底栏和全屏新建指向同一栈顶草稿。放大时传递 Milkdown 选区和正文滚动位置，退出后从栈顶恢复。单栏草稿列表只读当前库中的非空草稿，切换经 `drafts.activate`，保存成功或明确确认放弃才移出对应草稿。选择位置由共享 `drafts.places` 按 `draftPosition` 管理，正文选区与滚动在切换、页面隐藏和退出时保存。被覆盖的速记卡不会向栈顶写回旧位置。新建时只暂存草稿，明确保存才写入正式库。草稿按稳定的 `ios-demo` 或 `ios-device` 隔离，受管图片相对于当前库保存。已有文档的版本冲突可保留为独立草稿。外观与模拟器的库选择由 `usePhonePreferences` 持久化。切换库会重新挂载工作区，避免带入旧库的编辑、筛选和撤销状态。

本机库可通过 iOS「文件」访问。应用升级后，iOS 只将旧沙盒内同一类库的受管图片重新定位到当前容器里已存在且无符号链接的附件。保留原始 Markdown 版本校验，不因读取而改写文件。模拟器演示库仍放在 Application Support，用户的 Documents 不参与示例初始化。

### 目录职责与边界
| 路径 | 职责 | 边界限制 |
| :--- | :--- | :--- |
| `src/main.tsx` | React 挂载入口与全局样式引入 | 仅做根节点挂载，不承载业务逻辑 |
| `src/App.tsx` | 应用主壳、列表选中路径与内嵌编辑、卡片展开与草稿切换、全局快捷键调度、弹窗编排 | 不直接调用 Tauri IPC 或操作存储 |
| `src/components/` | 纯表现与局部交互组件（Header/Sidebar/Card/Composer/Modal/Popovers/Editors） | 通过 Props 接收数据与回调，严禁直接 import `lib/tauri.ts` 或调用 `invoke` |
| `src/components/ui/` | Maia 基础组件，使用 `src/lib/utils.ts` 的 `cn` 合并样式 | 不依赖笔记、路由或存储，组件只接收属性与回调 |
| `src/hooks/useNoteVault.ts` | 笔记库状态与业务编排（加载、筛选、排序、CRUD、批量、Undo、路由、主题） | 唯一允许调用 `src/lib/tauri.ts` 的业务层 |
| `src/hooks/useCloudSync.ts` | 每个打开的库独立调度文件通知、轮询、重试和刷新 | 由 useNoteVault 注入云端接口，切换库时取消监听 |
| `src/hooks/useCardDrafts.ts` | 按库读写本机草稿，管理切换、去重和恢复 | 不写正式文件，提交复用 useNoteVault |
| `src/hooks/useCardMarquee.ts` | 桌面网格框选、边缘滚动和指针捕获 | 仅管理拖动过程，命中的 ID 交给 useNoteVault 更新现有选择，不写笔记 |
| `src/lib/cardMarquee.ts` | 计算选框范围、卡片相交和边缘滚动距离 | 纯函数，命中范围包含滚出视口的部分 |
| `src/lib/brand.ts` | 前端品牌名称和工程标识 | 统一定义存储键前缀 |
| `src/lib/tauri.ts` | 运行环境适配层（Tauri `invoke` / 浏览器 `localStorage` 模拟实现） | 只做协议转发与浏览器回退，不包含 React 状态 |
| `src/lib/notes.ts` | 无状态领域纯函数（调色板映射、Hash 路由解析、清单序列化、链接提取、空卡判定、图片 URL 转换） | 除 `convertFileSrc`/`isTauri` 外保持纯函数 |
| `src/lib/shortcuts.ts` | 快捷键清单常量与键盘事件判定工具 | 无状态纯函数与常量 |
| `src/types/note.ts` | 前端核心数据契约类型定义 | 必须与 `src-tauri/src/models.rs` 的 camelCase 序列化严格对齐 |
| `src/styles/app.css` | 全部视觉 Token、Tailwind 主题映射与业务组件样式 | 颜色和主题的唯一来源，禁用全局 Preflight 重置 |
| `src-tauri/src/lib.rs` | Tauri Builder 初始化与 IPC Command 注册 | 仅做插件与命令装配 |
| `src-tauri/src/models.rs` | Rust 侧 IPC DTO（`#[serde(rename_all = "camelCase")]`） | 仅定义结构，不含 I/O |
| `src-tauri/src/commands/vault.rs` | 本地文件系统读写、Frontmatter 解析/序列化、标签与图片资源管理 | 与 vault/replica.rs 共同管理笔记库文件 |
| `src-tauri/src/sync/` | 同步、合并、HTTP、SQLite 进度与钥匙串 | 网络等待期间不持有本地文件写锁 |
| `cloudflare/` | 个人同步服务，HTTP 接口和一个 SQLite Durable Object | 每个 Worker 对应一个笔记库，访问令牌用 Worker Secret 配置 |

---

## 2. 核心数据模型与存储结构

### 2.1 前后端共享实体（精确字段契约）

#### `Note` (`src/types/note.ts` ↔ `src-tauri/src/models.rs`)
| 前端字段 (TS) | Rust 字段 (`camelCase`) | 类型 | 说明 |
| :--- | :--- | :--- | :--- |
| `id` | `id` | `string` / `String` | 新建用 UUID，已有文件保留原 ID，缺省时沿用文件 stem |
| `revision?` | `revision` | `string` / `Option<String>` | 桌面端本次读取的原始文件内容指纹，保存时校验，不写入 Markdown |
| `path` | `path` | `string` / `String` | 磁盘绝对路径（浏览器模式为 `/local/Crow Note/<id>.md`） |
| `fileName` | `file_name` | `string` / `String` | 文件名（含扩展名） |
| `title` | `title` | `string` / `String` | 记事标题，可为空字符串 |
| `content` | `content` | `string` / `String` | Markdown 正文，可混排 `- [ ]` / `- [x]` 任务行 |
| `color` | `color` | `NoteColorId \| string` / `String` | 背景色 ID，缺省为 `"default"` |
| `pinned` | `pinned` | `boolean` / `bool` | 是否置顶 |
| `archived` | `archived` | `boolean` / `bool` | 是否归档 |
| `trashed` | `trashed` | `boolean` / `bool` | 是否位于回收站 |
| `isChecklist` | `is_checklist` | `boolean` / `bool` | 兼容旧版纯清单，桌面端以正文的 Markdown 语法为准 |
| `labels` | `labels` | `string[]` / `Vec<String>` | 所属标签名列表 |
| `reminder` | `reminder` | `string \| null` / `Option<String>` | 仅保留旧文件中的值。应用不再显示、调度或请求通知权限 |
| `images` | `images` | `string[]` / `Vec<String>` | 图片绝对路径（桌面）或 Data URL（浏览器） |
| `order?` | `order` | `number \| null` / `Option<i64>` | 自定义排序权重（越小越靠前；缺省按 `-updatedAt` 排序） |
| `createdAt` | `created_at` | `number` / `u64` | Unix 毫秒时间戳 |
| `updatedAt` | `updated_at` | `number` / `u64` | Unix 毫秒时间戳 |

#### `NoteWorkspace`
- `vaultPath: string` (`vault_path`)
- `labels: string[]` (`labels`)
- `notes: Note[]` (`notes`)

#### `SaveNotePayload`
- 与 `Note` 对应，其中 `id?`、`path?`、`revision?`、`order?`、`createdAt?` 为可选；不含 `fileName` 与 `updatedAt`（由写入层计算）。

### 2.2 磁盘文件与 Frontmatter 存储结构
```text
<vaultPath>/                        # 默认 ~/Documents/Crow Note
├── <slug>.md                       # 记事正文 + YAML Frontmatter（重名追加 -2, -3...）
└── .crow-note/
    ├── labels.json                 # JSON string[]，保存标签展示顺序
    ├── removed/                    # 接收云端永久删除时移入的本机原文件，不参与扫描
    └── assets/
        └── <slug>-<ms>.<ext>       # 应用导入的图片和文件附件
```

- **应用与存储**：Crow Note 的应用标识为 `com.wochong.crownote`，浏览器和桌面端使用 `crow-note:*` 存储键。优先打开上次成功加载的库。没有有效记录时，在系统文档目录下打开或创建 `Crow Note`，无法定位文档目录时回退到应用数据目录。自选库保留原路径，附件和标签元数据写入该库的 `.crow-note/`。
- **Markdown 文件格式**：由 `serialize_note_markdown` 生成，头部为 `---\n...\n---\n`，字段顺序固定：`id`、`title`、`color`、`pinned`、`archived`、`trashed`、`isChecklist`、`labels`（行内数组）、按需写入 `reminder` / `images` / `order`、`createdAt`、`updatedAt`，后接正文并以 `\n` 结尾。
- **Frontmatter 解析兼容性**：`parse_frontmatter_lines` 同时兼容 `isChecklist`/`is_checklist`、`createdAt`/`created_at`、`updatedAt`/`updated_at`；无 Frontmatter 的普通 `.md` 文件若首行为 `# <title>`，自动提取为 `title` 并将余下内容作为 `content`。
- **图片显示与保存**：应用导入的图片继续使用 `images` 数组。macOS 资源协议显式匹配 `**/.crow-note/assets/*`，无需开放其他隐藏目录。正文相对图片由 `resolveMarkdownImage` 按文档所在目录转换显示地址，仅支持该目录及子目录。保留原 Markdown 路径和非数字图片说明，旧版数值比例仍可读取。编辑器在文档变化时同步草稿，应用合并 450ms 内的写入，切换文件时提交待保存内容。
- **浏览器 WebView 持久化 (`localStorage`)**：
  - `crow-note:last-vault`：上次打开的笔记库路径
  - `crow-note:theme`：`"light" | "dark"`
  - `crow-note:sidebar` 由 useSidebar 保存本机侧栏宽度和折叠偏好。临时预览和拖动中间值不写入存储，窗口变窄时保留首选宽度。
  - `crow-note:index` 独立保存列表目录的宽度和折叠偏好。章节位置从当前渲染内容计算，不写入 Markdown。
  - `crow-note:view`：`grid` 卡片（首次默认）和 `split` 列表。旧单列 `list` 回落卡片。卡片放大只改变编辑布局，保留历史滚动位置与视图偏好。
  - `crow-note:drafts-v1:<vaultPath>`：由 useNoteVault 下的 useCardDrafts 按库保存当前卡片和后进先出的草稿栈。文本、标签、图片引用等沿用 SaveNotePayload。首次输入不会创建 Markdown 文件。草稿不参与正式笔记的搜索和排序，存储失败须提示。历史编辑按路径去重，提交前核对原件存在、未删除且与工作区最近加载的版本一致，放弃修改只移除草稿。
  - 草稿的 `draftPosition` 仅用于保持右侧刻度的相对顺序。旧草稿按原栈顺序补齐。切换和恢复仍按最近使用顺序，提交前移除该字段，不进入正式笔记。
  - 桌面网格的原地编辑与顶部输入区共用同一草稿栈。顶部占用首位，原地编辑占用紧随其后的独立位置，同一路径只有一份草稿。首次打开原件只在内存中占位，修改后才持久化草稿，切换视图或重启后可从栈中继续。保存、校验版本和确认放弃均针对实际编辑的草稿。两处共用写入与附件操作状态，防止写入期间切换目标。
  - `crow-note:draft-positions-v1:<vaultPath>` 按草稿位置独立记忆光标、选区与滚动位置。切换或离开窗口时记录，草稿结束后清理，恢复失败不阻塞正文。
  - 列表普通文档沿用 450ms 自动保存。存在卡片草稿时共享草稿并提示显式保存，避免覆盖已保存版本。附件通过已有资源写入接口保存，通用文件在正文中引用为相对 Markdown 链接，不随草稿丢弃自动删除，浏览器预览使用 Data URL。
  - `crow-note:browser-workspace-v1`：仅非 Tauri 浏览器预览模式存储序列化后的 `NoteWorkspace`

### 2.3 Tauri IPC 命令协议（15 个命令）
| Command (`src-tauri/src/lib.rs`) | 参数 | 返回值 |
| :--- | :--- | :--- |
| `get_default_vault` | 无 | `Result<String, String>` |
| `load_workspace` | `{ vaultPath }` | `Result<NoteWorkspace, String>` |
| `save_note` | `{ vaultPath, payload }` | `Result<Note, String>` |
| `delete_note_forever` | `{ vaultPath, path, revision }` | `Result<(), String>` |
| `empty_trash` | `{ vaultPath, targets: {path, revision}[] }` | `Result<(), String>` |
| `save_labels` | `{ vaultPath, labels }` | `Result<Vec<String>, String>` |
| `rename_label` | `{ vaultPath, oldName, newName }` | `Result<NoteWorkspace, String>` |
| `delete_label` | `{ vaultPath, name }` | `Result<NoteWorkspace, String>` |
| `save_note_image` | `{ vaultPath, fileName, bytes }` | `Result<String, String>` |
| `cloud_status` | `{ vaultPath }` | `Result<Option<String>, String>`，同步监听当前库 |
| `cloud_connect` | `{ vaultPath, url, token }` | `Result<(), String>` |
| `cloud_disconnect` | `{ vaultPath }` | `Result<(), String>` |
| `cloud_sync` | `{ vaultPath, poll }` | `Result<Report, String>`，上传、下载和冲突副本数 |
| `cloud_history` | `{ vaultPath, before? }` | `Result<Vec<Version>, String>`，每页最多 30 条 |
| `cloud_restore` | `{ vaultPath, seq, hash }` | `Result<String, String>`，新文件名 |

`crow-vault-changed` 事件只传库路径。打开库、网络恢复、手动同步或文件变动停止 1.5 秒后检查本机文件。平时每 30 秒检查云端增量，每 5 分钟重新核对本机。

### 2.4 云同步协议

[Rust 客户端](src-tauri/src/sync/remote.rs) 通过 HTTPS 访问用户配置的地址，仅本机调试允许 HTTP。每个请求携带 `Authorization: Bearer <令牌>`。首次获取变更时取得库标识 `workspace`，之后通过 `Crow-Workspace` 请求头指定目标库。库标识变化时暂停同步。

| 接口 | 约定 |
| --- | --- |
| `GET /v1/changes?after=N` | 返回库标识及序号大于 N 的最新记录，按序号递增，每页最多 100 条。每条含 `seq`、`id`、`hash`，删除标记的 `hash` 为 `null` |
| `GET /v1/versions/{seq}` | 读取对应版本的原始 JSON 字节。文档含相对路径 `path`、原文 `text`、文件名到内容指纹的映射 `assets` |
| `HEAD`、`GET`、`PUT /v1/assets/{hash}` | 按 SHA-256 检查、下载或上传二进制附件。先上传缺少的附件，再提交引用它们的文档 |
| `PUT`、`DELETE /v1/items/{id}` | 笔记键为原笔记 ID 的 SHA-256，标签顺序使用固定键 `labels`。新建带 `If-None-Match: *`，修改和删除带 `If-Match: "上次序号"`。版本不符返回 412，成功返回新记录 |
| `GET /v1/history?before=N` | 返回序号小于 N 的笔记历史，按序号倒序，每页最多 30 条。首页省略 `before`。恢复时按序号下载并校验内容 |

文档指纹按提交的原始字节计算。上传前记录待确认的指纹，重试时可辨认已成功但未收到响应的写入。只有按序处理完的变更才能推动下载进度。检查变更时带上最后一个已知序号，云端进度回退就暂停。用户主动连接空库或不同标识的库时，丢弃旧同步进度，重新比较本机文件。

---

## 3. 分层与单向依赖边界

```text
[表现层] App.tsx / components/*
    │  仅通过 props / hook 返回值交互（禁止直接 import lib/tauri.ts 或 @tauri-apps/api）
    ▼
[状态编排层] hooks/useNoteVault.ts
    │  统一持有 notes/labels/route/filters/selection/toast，负责排序与乐观/回写更新
    ▼
[环境适配层] lib/tauri.ts  (+ 纯工具 lib/notes.ts, lib/shortcuts.ts)
    │  屏蔽 Tauri 桌面端与浏览器 localStorage 差异
    ▼
[Rust 领域与持久化层] commands/vault.rs + models.rs
    ├── 可选的 sync/ 经 vault/replica.rs 读写笔记，使用应用数据目录的 SQLite 和系统钥匙串
    │       └── HTTPS /v1/ → 同步服务
    ▼
[本地磁盘] <vault>/*.md & <vault>/.crow-note/*
```

### 强制依赖规则
1. **视图层零 I/O**：`src/components/*` 与 `src/App.tsx` 严禁直接调用 `@tauri-apps/api/core` 的 `invoke` 或直接读写 `localStorage`（唯一例外：`lib/notes.ts` 的 `resolveImageSrc` 和 `resolveMarkdownImage` 使用 `convertFileSrc` 转换本地文件路径用于附件与 Markdown 正文图片展示）。
2. **双运行时对齐**：`src/lib/tauri.ts` 中每新增或修改一个 IPC 命令，必须同步维护 `!isTauri()` 浏览器回退分支，确保 `npm run dev` 预览模式不崩溃。
3. **契约同步**：修改 `Note`、`NoteWorkspace`、`SaveNotePayload` 任一字段时，必须同步更新 `src/types/note.ts`、`src-tauri/src/models.rs`、`serialize_note_markdown` 及 `parse_frontmatter_lines`。

---

## 4. 核心不变量（Invariants）

1. **纯文本本地优先（Local-first Markdown）**：每条记事必须以人类可读的纯文本 `.md` 文件独立存在，禁止将记事正文迁入私有二进制数据库导致脱离应用不可读。
2. **已有记事路径稳定**：更新已有记事（`payload.path` 非空）时必须原路径覆写，禁止因修改标题而静默重命名或移动文件，避免破坏外部链接或同步工具追踪。
3. **软删优先与硬删二次确认**：归档（`archived`）和回收站（`trashed`）仅修改元数据，严禁删除磁盘文件；真正调用 `fs::remove_file` 的「永久删除」与「清空回收站」必须经过 UI 二次确认（`ConfirmDialog`）。
4. **回收站记事只读**：`note.trashed === true` 时禁止在卡片、弹窗或批量操作中编辑标题、正文、任务、标签、颜色或置顶（`#trash` 禁止多选与置顶/归档/删除快捷键，`bulkUpdate` 同步过滤 `!n.trashed`）；仅允许还原或永久删除。
5. **前后端排序规则一致**：`useNoteVault.ts` 的 `sortNotes` 与 `vault.rs` 的 `load_all_notes` 必须保持完全一致的排序优先级：`pinned DESC` → `order ?? -updatedAt ASC` → `updatedAt DESC`。
6. **扫描安全边界**：目录递归扫描深度上限固定为 `6` 层，必须跳过 `.` 开头隐藏目录/文件（保护 `.git`、`.crow-note`）、`node_modules` 与 `target`；默认库与自选目录加载时均不写入硬编码示例笔记或默认标签。
7. **Frontmatter 往返与资产清理安全性**：`title`、`labels`、`reminder` 等字符串字段必须经 `yaml_escape` / `yaml_unescape` 处理引号、反斜杠与换行符；孤儿图片清理（`cleanup_unused_assets`）必须基于规范化路径校验目标严格位于 `<vault>/.crow-note/assets/` 且无任何存活记事引用，并维持 Rust 单元测试持续通过。
8. **已知局限（修改时须知，未重构前勿假设具备）**：
   - 当前 Frontmatter 解析器为简化实现，保存时会丢弃未知 YAML 字段与注释；
   - 桌面端以同目录临时文件原子替换，启用同步时监听文件变化。外部程序不受进程内写锁约束。
   - 当前多文件操作（标签重命名/删除、清空回收站）为顺序逐文件写入，不具备事务回滚能力。
