# ARCHITECTURE.md — 技术架构、数据契约与系统不变量

> 本文档定义 Crow Note 的技术分层、精确数据结构、存储格式及不可违背的系统不变量。所有架构改动必须先更新本文档再落地代码。

---

## 1. 技术栈与目录职责

### 技术栈（以 `package.json` / `src-tauri/Cargo.toml` 为准）
- **桌面壳与后端**：Tauri v2 (`tauri 2`, `tauri-plugin-dialog 2`), Rust (edition 2021), `serde` + `serde_json`
- **前端**：React 19, TypeScript 7 (`tsc -b`), Vite 8, Oxlint
- **富文本与图标**：`@milkdown/crepe ^7.23.0`（含 ProseMirror / remark）, `lucide-react ^1.72.0`
- **样式**：单文件原生 CSS（`src/styles/app.css`），无 CSS 框架或第三方组件库

### iOS 入口

`ios/CrowNote.xcodeproj` 的 CrowNote scheme 将 `src/ios/index.html` 独立打包，并链接同一份 `crow_note_lib` 静态库。`src-tauri/tauri.ios.conf.json` 只覆盖移动端的窗口和构建选项。模拟器和真机均使用内嵌资源与 Tauri 的移动入口，不依赖热更新服务器。桌面和浏览器仍使用根目录的 `index.html`。

`src/ios/` 只负责编排单栏触控页面和设备界面行为。与桌面共用 `useNoteVault`、领域函数、语义 Token、IPC 和磁盘格式。原生层只负责启动及系统界面适配。iOS 的默认库位于应用沙盒的 Documents/Crow Note，加载时根据当前沙盒定位，不能假定应用升级后容器的绝对路径不变。

仅 iOS 模拟器编入 `commands/vault/ios_demo.rs` 的演示数据。Rust 启动时仅对固定的 `app_data_dir()/Demo` 做一次性初始化，已有目录（包括空目录）永不补种。这个目录和 Documents 平级隔离，创建入口不接收前端路径。iOS 前端按当前容器解析选中的库，复用原有命令读取纯文本文件。真机、macOS、浏览器都不创建演示库。

### 目录职责与边界
| 路径 | 职责 | 边界限制 |
| :--- | :--- | :--- |
| `src/main.tsx` | React 挂载入口与全局样式引入 | 仅做根节点挂载，不承载业务逻辑 |
| `src/App.tsx` | 应用主壳、瀑布流分列计算、全局快捷键调度、弹窗编排 | 不直接调用 Tauri IPC 或操作存储 |
| `src/components/` | 纯表现与局部交互组件（Header/Sidebar/Card/Composer/Modal/Popovers/Editors） | 通过 Props 接收数据与回调，严禁直接 import `lib/tauri.ts` 或调用 `invoke` |
| `src/hooks/useNoteVault.ts` | 前端唯一状态容器与业务编排（加载、筛选、排序、CRUD、批量、Undo、路由、主题） | 唯一允许调用 `src/lib/tauri.ts` 的业务层 |
| `src/lib/brand.ts` | 前端品牌名称和工程标识 | 统一定义存储键前缀 |
| `src/lib/tauri.ts` | 运行环境适配层（Tauri `invoke` / 浏览器 `localStorage` 模拟实现） | 只做协议转发与浏览器回退，不包含 React 状态 |
| `src/lib/notes.ts` | 无状态领域纯函数（调色板映射、Hash 路由解析、清单序列化、链接提取、高度估算、图片 URL 转换） | 除 `convertFileSrc`/`isTauri` 外保持纯函数 |
| `src/lib/shortcuts.ts` | 快捷键清单常量与键盘事件判定工具 | 无状态纯函数与常量 |
| `src/types/note.ts` | 前端核心数据契约类型定义 | 必须与 `src-tauri/src/models.rs` 的 camelCase 序列化严格对齐 |
| `src/styles/app.css` | 全部视觉 Token、主题映射与组件样式 | 单一样式真源 |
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
- **浏览器 WebView 持久化 (`localStorage`)**：
  - `crow-note:last-vault`：上次打开的笔记库路径
  - `crow-note:theme`：`"light" | "dark"`
  - `crow-note:view`：`"grid" | "list"`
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
1. **视图层零 I/O**：`src/components/*` 与 `src/App.tsx` 严禁直接调用 `@tauri-apps/api/core` 的 `invoke` 或直接读写 `localStorage`（唯一例外：`lib/notes.ts` 的 `resolveImageSrc` 使用 `convertFileSrc` 转换本地文件路径用于 `<img>` 展示）。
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
