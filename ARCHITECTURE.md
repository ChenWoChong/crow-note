# ARCHITECTURE.md — 技术架构、数据契约与系统不变量

> 本文档定义 Crow Note 的技术分层、精确数据结构、存储格式及不可违背的系统不变量。所有架构改动必须先更新本文档再落地代码。

---

## 1. 技术栈与目录职责

### 技术栈（以 `package.json` / `src-tauri/Cargo.toml` 为准）
- **桌面壳与后端**：Tauri v2 (`tauri 2`, `tauri-plugin-dialog 2`), Rust (edition 2021), `serde` + `serde_json`
- **前端**：React 19, TypeScript 7 (`tsc -b`), Vite 8, Oxlint
- **富文本与图标**：`@milkdown/crepe ^7.23.0`（含 ProseMirror / remark）, `lucide-react ^1.72.0`
- **样式**：融合版沿用 shadcn/ui Maia 基础组件源码（Base UI + Tailwind CSS 4），由 Vite 插件编译。应用布局、主题与编辑器样式保留在 `src/styles/app.css`。
- **编辑器光标**。正文与代码块使用浏览器原生插入光标。在相邻内容块之间定位时，编辑器临时提供可输入的空段落。序列化和变更检测排除该空段落，草稿记录原文中的位置。已有空段落照常保留。

### 目录职责与边界
| 路径 | 职责 | 边界限制 |
| :--- | :--- | :--- |
| `src/main.tsx` | React 挂载入口与全局样式引入 | 仅做根节点挂载，不承载业务逻辑 |
| `src/App.tsx` | 应用主壳、列表选中路径与内嵌编辑、卡片展开与草稿切换、全局快捷键调度、弹窗编排 | 不直接调用 Tauri IPC 或操作存储 |
| `src/components/` | 纯表现与局部交互组件（Header/Sidebar/Card/Composer/Modal/Popovers/Editors） | 通过 Props 接收数据与回调，严禁直接 import `lib/tauri.ts` 或调用 `invoke` |
| `src/components/ui/` | Maia 基础组件，使用 `src/lib/utils.ts` 的 `cn` 合并样式 | 不依赖笔记、路由或存储，组件只接收属性与回调 |
| `src/hooks/useNoteVault.ts` | 笔记库状态与业务编排（加载、筛选、排序、CRUD、批量、Undo、路由、主题） | 唯一允许调用 `src/lib/tauri.ts` 的业务层 |
| `src/hooks/useCardDrafts.ts` | 按库读写本机草稿，管理切换、去重和恢复 | 不写正式文件，提交复用 useNoteVault |
| `src/lib/brand.ts` | 前端品牌名称和工程标识 | 统一定义存储键前缀 |
| `src/lib/tauri.ts` | 运行环境适配层（Tauri `invoke` / 浏览器 `localStorage` 模拟实现） | 只做协议转发与浏览器回退，不包含 React 状态 |
| `src/lib/notes.ts` | 无状态领域纯函数（调色板映射、Hash 路由解析、清单序列化、链接提取、空卡判定、图片 URL 转换） | 除 `convertFileSrc`/`isTauri` 外保持纯函数 |
| `src/lib/shortcuts.ts` | 快捷键清单常量与键盘事件判定工具 | 无状态纯函数与常量 |
| `src/types/note.ts` | 前端核心数据契约类型定义 | 必须与 `src-tauri/src/models.rs` 的 camelCase 序列化严格对齐 |
| `src/styles/app.css` | 全部视觉 Token、Tailwind 主题映射与业务组件样式 | 颜色和主题的唯一来源，禁用全局 Preflight 重置 |
| `src-tauri/src/lib.rs` | Tauri Builder 初始化与 IPC Command 注册 | 仅做插件与命令装配 |
| `src-tauri/src/models.rs` | Rust 侧 IPC DTO（`#[serde(rename_all = "camelCase")]`） | 仅定义结构，不含 I/O |
| `src-tauri/src/commands/vault.rs` | 本地文件系统读写、Frontmatter 解析/序列化、标签与图片资源管理 | 全部磁盘 I/O 收敛于此 |

---

## 2. 核心数据模型与存储结构

### 2.1 前后端共享实体（精确字段契约）

#### `Note` (`src/types/note.ts` ↔ `src-tauri/src/models.rs`)
| 前端字段 (TS) | Rust 字段 (`camelCase`) | 类型 | 说明 |
| :--- | :--- | :--- | :--- |
| `id` | `id` | `string` / `String` | 唯一标识；新建默认为 `note-<now_ms>`，解析缺省时取文件 stem |
| `path` | `path` | `string` / `String` | 磁盘绝对路径（浏览器模式为 `/local/Crow Note/<id>.md`） |
| `fileName` | `file_name` | `string` / `String` | 文件名（含扩展名） |
| `title` | `title` | `string` / `String` | 记事标题，可为空字符串 |
| `content` | `content` | `string` / `String` | Markdown 正文（清单模式下为 `- [ ]` / `- [x]` 行） |
| `color` | `color` | `NoteColorId \| string` / `String` | 背景色 ID，缺省为 `"default"` |
| `pinned` | `pinned` | `boolean` / `bool` | 是否置顶 |
| `archived` | `archived` | `boolean` / `bool` | 是否归档 |
| `trashed` | `trashed` | `boolean` / `bool` | 是否位于回收站 |
| `isChecklist` | `is_checklist` | `boolean` / `bool` | 是否以清单编辑器渲染 |
| `labels` | `labels` | `string[]` / `Vec<String>` | 所属标签名列表 |
| `reminder` | `reminder` | `string \| null` / `Option<String>` | 结构化提醒时间（默认 `YYYY-MM-DD HH:mm`，兼容旧中文文案） |
| `images` | `images` | `string[]` / `Vec<String>` | 图片绝对路径（桌面）或 Data URL（浏览器） |
| `order?` | `order` | `number \| null` / `Option<i64>` | 自定义排序权重（越小越靠前；缺省按 `-updatedAt` 排序） |
| `createdAt` | `created_at` | `number` / `u64` | Unix 毫秒时间戳 |
| `updatedAt` | `updated_at` | `number` / `u64` | Unix 毫秒时间戳 |

#### `NoteWorkspace`
- `vaultPath: string` (`vault_path`)
- `labels: string[]` (`labels`)
- `notes: Note[]` (`notes`)

#### `SaveNotePayload`
- 与 `Note` 对应，其中 `id?`、`path?`、`order?`、`createdAt?` 为可选；不含 `fileName` 与 `updatedAt`（由写入层计算）。

### 2.2 磁盘文件与 Frontmatter 存储结构
```text
<vaultPath>/                        # 默认 ~/Documents/Crow Note
├── <slug>.md                       # 记事正文 + YAML Frontmatter（重名追加 -2, -3...）
└── .crow-note/
    ├── labels.json                 # JSON string[]，保存标签展示顺序
    └── assets/
        └── <slug>-<ms>.<ext>       # 通过 save_note_image 写入的图片附件
```

- **应用与存储**：Crow Note 的应用标识为 `com.wochong.crownote`，浏览器和桌面端使用 `crow-note:*` 存储键。优先打开上次成功加载的库。没有有效记录时，在系统文档目录下打开或创建 `Crow Note`，无法定位文档目录时回退到应用数据目录。自选库保留原路径，附件和标签元数据写入该库的 `.crow-note/`。
- **Markdown 文件格式**：由 `serialize_note_markdown` 生成，头部为 `---\n...\n---\n`，字段顺序固定：`id`、`title`、`color`、`pinned`、`archived`、`trashed`、`isChecklist`、`labels`（行内数组）、按需写入 `reminder` / `images` / `order`、`createdAt`、`updatedAt`，后接正文并以 `\n` 结尾。
- **Frontmatter 解析兼容性**：`parse_frontmatter_lines` 同时兼容 `isChecklist`/`is_checklist`、`createdAt`/`created_at`、`updatedAt`/`updated_at`；无 Frontmatter 的普通 `.md` 文件若首行为 `# <title>`，自动提取为 `title` 并将余下内容作为 `content`。
- **图片显示与保存**：应用导入的图片继续使用 `images` 数组。macOS 资源协议显式匹配 `**/.crow-note/assets/*`，无需开放其他隐藏目录。正文相对图片由 `resolveMarkdownImage` 按文档所在目录转换显示地址，仅支持该目录及子目录。保留原 Markdown 路径和非数字图片说明，旧版数值比例仍可读取。编辑器在文档变化时同步草稿，应用合并 450ms 内的写入，切换文件时提交待保存内容。
- **浏览器 WebView 持久化 (`localStorage`)**：
  - `crow-note:last-vault`：上次打开的笔记库路径
  - `crow-note:theme`：`"light" | "dark"`
  - `crow-note:sidebar` 由 useSidebar 保存本机侧栏宽度和折叠偏好。临时预览和拖动中间值不写入存储，窗口变窄时保留首选宽度。
  - `crow-note:index` 独立保存列表目录的宽度和折叠偏好。章节和阅读进度从当前渲染内容计算，不写入 Markdown。
  - `crow-note:view`：`grid` 卡片（首次默认）和 `split` 列表。旧单列 `list` 回落卡片。卡片放大只改变编辑布局，保留历史滚动位置与视图偏好。
  - `crow-note:drafts-v1:<vaultPath>`：由 useNoteVault 下的 useCardDrafts 按库保存当前卡片和后进先出的草稿栈。文本、标签、提醒、图片引用等沿用 SaveNotePayload。首次输入不会创建 Markdown 文件。草稿不参与正式笔记的搜索和排序，存储失败须提示。历史编辑按路径去重，提交前核对原件存在、未删除且与工作区最近加载的版本一致，放弃修改只移除草稿。
  - 草稿的 `draftPosition` 仅用于保持右侧刻度的相对顺序。旧草稿按原栈顺序补齐。切换和恢复仍按最近使用顺序，提交前移除该字段，不进入正式笔记。
  - `crow-note:draft-positions-v1:<vaultPath>` 按草稿位置独立记忆光标、选区、清单行与滚动位置。切换或离开窗口时记录，草稿结束后清理，恢复失败不阻塞正文。
  - 列表普通文档沿用 450ms 自动保存。存在卡片草稿时共享草稿并提示显式保存，避免覆盖已保存版本。附件通过已有资源写入接口保存，通用文件在正文中引用为相对 Markdown 链接，不随草稿丢弃自动删除，浏览器预览使用 Data URL。
  - `crow-note:browser-workspace-v1`：仅非 Tauri 浏览器预览模式存储序列化后的 `NoteWorkspace`
  - `crow-note:notified-reminders`：已触发过到期通知的提醒键（`<noteId>::<reminder>`）集合，随活跃提醒自动裁剪

### 2.3 Tauri IPC 命令协议（9 个命令）
| Command (`src-tauri/src/lib.rs`) | 参数 | 返回值 |
| :--- | :--- | :--- |
| `get_default_vault` | 无 | `Result<String, String>` |
| `load_workspace` | `{ vaultPath }` | `Result<NoteWorkspace, String>` |
| `save_note` | `{ vaultPath, payload }` | `Result<Note, String>` |
| `delete_note_forever` | `{ vaultPath, path }` | `Result<(), String>` |
| `empty_trash` | `{ vaultPath }` | `Result<(), String>` |
| `save_labels` | `{ vaultPath, labels }` | `Result<Vec<String>, String>` |
| `rename_label` | `{ vaultPath, oldName, newName }` | `Result<NoteWorkspace, String>` |
| `delete_label` | `{ vaultPath, name }` | `Result<NoteWorkspace, String>` |
| `save_note_image` | `{ vaultPath, fileName, bytes }` | `Result<String, String>` |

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
[Rust 领域与持久化层] src-tauri/src/commands/vault.rs + models.rs
    │  全部本地文件系统读写、Frontmatter 序列化与资产写入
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
4. **回收站记事只读**：`note.trashed === true` 时禁止在卡片、弹窗或批量操作中编辑标题、正文、清单、标签、颜色、提醒或置顶（`#trash` 禁止多选与置顶/归档/删除快捷键，`bulkUpdate` 同步过滤 `!n.trashed`）；仅允许还原或永久删除。
5. **前后端排序规则一致**：`useNoteVault.ts` 的 `sortNotes` 与 `vault.rs` 的 `load_all_notes` 必须保持完全一致的排序优先级：`pinned DESC` → `order ?? -updatedAt ASC` → `updatedAt DESC`。
6. **扫描安全边界**：目录递归扫描深度上限固定为 `6` 层，必须跳过 `.` 开头隐藏目录/文件（保护 `.git`、`.crow-note`）、`node_modules` 与 `target`；默认库与自选目录加载时均不写入硬编码示例笔记或默认标签。
7. **Frontmatter 往返与资产清理安全性**：`title`、`labels`、`reminder` 等字符串字段必须经 `yaml_escape` / `yaml_unescape` 处理引号、反斜杠与换行符；孤儿图片清理（`cleanup_unused_assets`）必须基于规范化路径校验目标严格位于 `<vault>/.crow-note/assets/` 且无任何存活记事引用，并维持 Rust 单元测试持续通过。
8. **已知局限（修改时须知，未重构前勿假设具备）**：
   - 当前 Frontmatter 解析器为简化实现，保存时会丢弃未知 YAML 字段与注释；
   - 当前写入使用直接 `fs::write`，无原子写入与外部文件变更监听（无冲突检测）；
   - 当前多文件操作（标签重命名/删除、清空回收站）为顺序逐文件写入，不具备事务回滚能力。
