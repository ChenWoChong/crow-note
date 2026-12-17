# AGENTS.md — 仓库级 AI 编程总控铁律

> 本文件是 `crow-note` 仓库所有 AI 编程助手的最高行为约束（`CLAUDE.md` 软链接指向本文件，保持单一数据源）。任何代码修改均须严格遵守以下规则。

---

## 1. 先读后写（强制前置步骤）

在执行任何代码修改、重构或需求设计之前，**必须先读取**根目录以下 3 份规范文档：
1. `FEATURES.md` — 确认功能基线与防回退红线，核查涉及模块是否属于「半成品/待确认」逻辑；
2. `ARCHITECTURE.md` — 确认分层边界、数据契约（TS ↔ Rust ↔ Frontmatter）与系统不变量；
3. `DESIGN.md` — 确认语义化 Token、暗黑模式映射、组件规范与快捷键契约。

若需求与上述文档存在冲突，先向用户明确指出冲突点并等待确认，禁止私自推翻规范。

---

## 2. 改动隔离原则

- **沿用第六套融合版**：修改界面前对照 `DESIGN.md` 的浅深色参考图和组件表。保持浅色纯白工作区、浅灰导航栏、绿色操作与选中态，保留三栏、网格和列表。优先复用 `src/components/ui/` 下的 shadcn/ui Maia 组件。主题与业务样式集中在 `src/styles/app.css`，不要覆盖现有主题或启用全局样式重置。完成后按 `DESIGN.md` 检查受影响的状态。
- **UI / 表现层改动**：修改 `src/components/*`、`src/App.tsx`、`src/styles/app.css` 时，严禁顺手改动 `src/types/note.ts`、`src-tauri/src/models.rs`、Frontmatter Schema 或 Tauri IPC 命令签名；组件严禁绕过 `useNoteVault` 直接调用 `src/lib/tauri.ts` 或 `invoke`。
- **底层 / 持久化层改动**：重构 `src-tauri/src/commands/vault.rs`、`src/lib/tauri.ts` 或 `src/hooks/useNoteVault.ts` 时，必须保持既有对外行为、排序规则与双运行时（Tauri 桌面端 + 浏览器 `localStorage` 预览）兼容。
- **数据契约同步**：经明确批准修改实体字段时，必须同步更新 `src/types/note.ts`、`src-tauri/src/models.rs`、`vault.rs` 序列化/反序列化逻辑、对应单测以及 `ARCHITECTURE.md`。

---

## 3. 防破坏底线

1. **禁止静默删减功能**：不得未经明确指令删除或弱化 `FEATURES.md` 第 1 节列出的任何已实现功能及快捷键。
2. **禁止擅自加依赖**：不得未经用户明确同意在 `package.json` 或 `src-tauri/Cargo.toml` 中引入新的第三方依赖、UI 组件库或 CSS 框架。
3. **禁止硬编码色值**：新增样式必须使用 `DESIGN.md` 中的 `--cn-*` 语义 Token（必要时成对扩展浅/深色 Token），禁止在组件内联或 CSS 中散落新的硬编码色值。
4. **精准局部修改**：优先做最小范围的精准改动，禁止无故整文件重写、无关格式化或顺手清理非本次任务范围内的文件。
5. **保护本地笔记数据安全**：严禁破坏纯文本 `.md` 本地优先原则；严禁取消永久删除与清空回收站的二次确认；严禁在自选外部笔记库触发示例种子写入；严禁允许编辑回收站中的记事。

---

## 4. 校验与修改后自检

### 必须运行的验证命令
- 前端改动：`npm run lint && npm run build`
- 后端改动：`cargo test --manifest-path src-tauri/Cargo.toml`
- 跨前后端改动：同时执行上述两项

### 回复末尾强制自检清单
每次完成代码修改后，**必须在最终回复末尾**逐项明确汇报以下核对结果（未触碰写「无影响」，有变更写明具体变更与原因）：
- [ ] **`FEATURES.md` 基线核对**：是否触碰或影响既有功能/快捷键？若新增或变更功能，是否已同步更新 `FEATURES.md`？
- [ ] **`ARCHITECTURE.md` 不变量核对**：是否遵守分层边界、数据契约、路径稳定性、软/硬删与双运行时兼容？
- [ ] **`DESIGN.md` 契约核对**：是否遵循 `--cn-*` Token、浅/深色模式兼容、无新增硬编码色值与无新增 UI 库？
- [ ] **验证结果**：`npm run lint`、`npm run build`、`cargo test` 的实际执行状态。
