# Crow Note 仓库协作规则

本文件是 `crow-note` 所有 AI 编程助手的最高仓库级规则。`CLAUDE.md` 是指向 `AGENTS.md` 的软链接，只维护本文件。

## 当前工作范围

- **手机端尚未正式启动。** 用户明确启动前，暂停一切手机端适配、开发、构建和测试，包括浏览器模拟手机、模拟器、真机和跨端联测。桌面改动涉及共享代码时也不补做手机端工作。保留已有代码和资料，旧计划与验收记录仅供查阅。
- **耗时测试默认不跑。** 万篇模拟库、性能基准、压力测试、长时间滚动、多轮对比和全量回归等，仅在用户明确要求时运行指定项目。要求“注意性能”“不要影响性能”或常规验证不代表要求压测。不要为跳过这些项目逐次询问。

## 1. 修改前必读

任何代码修改、重构或需求设计前，先读根目录三份规范。需求与规范冲突时，明确指出冲突并等待用户确认，不得自行推翻。

| 文档 | 先核对 |
| --- | --- |
| [FEATURES.md](FEATURES.md) | 第 1 节的产品基线和第 2 节的已知限制、待确认事项 |
| [ARCHITECTURE.md](ARCHITECTURE.md) | 分层边界、TS ↔ Rust ↔ Frontmatter 契约和系统不变量 |
| [DESIGN.md](DESIGN.md) | 第六套融合版参考图、浅深色 Token、组件、状态和快捷键 |

桌面读写入口见下表。调整卡片复用、阅读转编辑或长文写回前，先核对[关键取舍](DECISIONS.md)。

| 改动范围 | 入口 |
| --- | --- |
| 浏览与打开 | [App](src/App.tsx) 编排视图与快捷键，[CardGrid](src/components/CardGrid.tsx) 决定挂载哪些卡片 |
| 浮层与正文 | [CardOverlay](src/components/CardOverlay.tsx) 处理读盘期间的输入，[NoteMilkdown](src/components/NoteMilkdown.tsx) 接管光标、任务和编辑命令 |
| 保存与刷新 | [useDocumentSave](src/hooks/useDocumentSave.ts) 串行保存单篇笔记，[useNoteVault](src/hooks/useNoteVault.ts) 更新工作区 |
| 读写原件 | [tauri.ts](src/lib/tauri.ts) 区分浏览器与原生端，[catalog.rs](src-tauri/src/commands/vault/catalog.rs) 按版本读取，[vault.rs](src-tauri/src/commands/vault.rs) 校验并写回 |

## 2. 改动边界

- **卡片就是 Markdown。** 卡片、放大和列表共用一份正文与相同的内容顺序。工具、可见高度和保存时机可以不同。插图在光标处写入标准 Markdown，禁止另建封面、卡片专用语法或双写图片。旧数据按[编辑器兼容规则](docs/MARKDOWN_EDITOR.md)处理。
- **只改任务所需。** 优先精准局部修改，禁止无故重写整份文件、无关格式化或顺手清理。未经明确指令，不得删除或弱化功能基线及快捷键。功能变化同步更新 `FEATURES.md`。
- **界面改动与契约隔离。** 改 `src/components/`、`src/App.tsx` 或 `src/styles/app.css` 时，不得顺手改实体字段、Frontmatter 或 IPC 签名。组件必须经 `useNoteVault` 访问业务数据，不得直接调用 `src/lib/tauri.ts` 或 `invoke`。
- **保持现有设计。** 修改前对照浅深色参考图和组件表。浅色用浅灰导航、浅灰卡片画布和白色纸张，列表和放大编辑用纯白工作区。保留绿色操作与选中态、桌面卡片网格和三栏列表。优先复用 `src/components/ui/` 的 shadcn/ui Maia。主题和业务样式集中在 `app.css`，新增颜色必须用 `--cn-*` Token，必要时成对扩展浅深色。禁止新增散落的硬编码色值、覆盖现有主题或启用全局样式重置。完成后核对受影响状态。
- **保留底层行为。** 重构 `src-tauri/src/commands/vault.rs`、`src/lib/tauri.ts` 或 `src/hooks/useNoteVault.ts` 时，保持对外行为、排序、Tauri 原生端和浏览器 `localStorage` 预览兼容。
- **数据契约须先获明确批准。** 变更实体字段时，同步更新 `src/types/note.ts`、`src-tauri/src/models.rs`、`vault.rs` 的序列化与反序列化、相关单测及 `ARCHITECTURE.md`。
- **禁止擅自加依赖。** 未经用户明确同意，不得在 `package.json` 或 `src-tauri/Cargo.toml` 引入新第三方依赖、UI 库或 CSS 框架。

## 3. 保护本地数据

保留可独立阅读的纯文本 Markdown 和已有文件路径。不得在自选外部库写入示例。回收站禁止编辑，永久删除和清空回收站必须二次确认。验证使用隔离数据，注意全库标签和第三方文件头的[已知风险](FEATURES.md#2-已知限制与待确认事项)。

## 4. 修改后验证与交付

- 前端改动必须通过 `npm run lint && npm run build`。构建已包含 `npm run typecheck` 的类型检查。
- 后端改动用 `cargo test --manifest-path src-tauri/Cargo.toml <用例名>` 运行直接相关的轻量测试。跨前后端改动分别检查。
- 按[回归清单](docs/REGRESSION.md)只选本次改动相关的轻量桌面用例。混合测试脚本先核对用例范围，按名称筛选，避免连带执行手机或耗时测试。仅改文档时只核对文档。
- 改动阅读定位时用 `node --test --test-name-pattern='^(全文阅读解析|空列表项)' scripts/markdown-preview.test.mjs` 核对块序号。涉及真实点击或输入时，另按[浮层复验](docs/REGRESSION.md#浏览浮层编辑与多选)核对落点、保存与重开结果。

### 本机测试安装

每次桌面部署测试通过后，先按发布标识或安装来源判断本机版本。**开发版、测试版等非正式版默认直接替换，无需询问。正式版或类型不明时必须主动询问，获明确同意后才替换。** 部署失败、测试未完成或未通过，禁止替换。

**更新本机 Crow Note 时直接覆盖安装，不备份旧版应用。** 保留笔记库和已有的笔记备份、恢复记录。

**每次本机测试安装成功后，都必须导入并在已安装的应用中验收测试数据。** 首装、升级、覆盖安装、release 和 debug 测试包均适用。

1. **安装并导入。** 满足替换条件后退出应用，用 `npm run install:local` 安装已验证的 release 包，调试包用 `CROW_NOTE_PROFILE=debug npm run install:local`。两者成功后自动执行样本导入。用其他方式安装本机测试包后，立即运行 `npm run samples -- auto`。正式安装、安装依赖、构建或打开库不得触发导入。
2. **核对文件。** 只用 `scripts/sample-notes.mjs` 管理 `scripts/fixtures/Crow-Note-10.zip`，只写默认库的 `Crow-Note-10`。每次核对 10 篇 Markdown 和 12 张本地配图，缺失时补齐，保留已有修改。混入个人文件、资源被替换或发现符号链接时停止，禁止递归删除。
3. **核对实际显示。** 打开刚安装的 Crow Note，在「设置 → 常规」确认当前库，刷新默认库，进入「排版精选 10」核对 10 篇并打开配图。目录存在、脚本成功或隔离库通过都不能代替这一步。遇到「文稿」权限、库路径、标签或回收站问题时，保留用户数据，排查并明确报告未通过的项目。不得向自选库补写样本。

用户主动执行 `npm run samples -- delete` 后，样本移到 macOS 废纸篓，后续安装尊重停用标记并报告跳过。用户要求恢复时运行 `npm run samples -- import`，重新开启自动导入并按上面步骤验收。

### 回复末尾自检

每次完成代码修改后，最终回复末尾必须逐项汇报。未触及的写「无影响」，有变更的说明内容与原因。

- [ ] **`FEATURES.md` 基线核对**　功能、快捷键及文档同步情况。
- [ ] **`ARCHITECTURE.md` 不变量核对**　分层、数据契约、路径稳定性、软删与硬删、双运行时兼容。
- [ ] **`DESIGN.md` 契约核对**　`--cn-*`、浅深色、无新增硬编码色值与无新增 UI 库。
- [ ] **验证结果**　分别说明 `npm run lint`、`npm run build` 和 `cargo test` 的实际执行状态。
