# <img src="assets/logo.png" width="36" height="36" alt=""> Crow Note

基于 **Tauri v2 + Rust + Milkdown** 构建的本地优先（Local-first）Markdown 记事应用，所有记事均以带 YAML Frontmatter 的纯文本 `.md` 文件保存在本地目录（新库默认 `~/Documents/Crow Note`）。

首次启动会打开或创建默认笔记库。点击侧栏底部「默认库」可选择已有的 Markdown 目录，之后启动时会优先打开上次使用的库。切换目录不会移动笔记或附件。

## 核心特性

- **界面与路由**：
  - 默认使用三栏视图。左侧导航，中间选择笔记，右侧直接阅读与编辑。顶栏可切换网格、列表和三栏，自动记住选择。
  - 浅色模式采用纯白工作区、浅灰侧栏和绿色选中态。侧栏支持折叠、搜索、管理标签、切换笔记库和新建笔记（⌘N）。
  - 最大宽度为 `600px` 的顶部「添加记事…」创建栏（支持直接新建清单、带格式记事、含图片记事；在 `#label/<name>` 视图下新建自动附带当前标签）
  - `240px` 多列瀑布流网格与 `600px` 列表视图（`已固定` / `其他` 分区）
- **交互与富文本**：
  - 卡片支持悬停多选、置顶、12 色调色板、提醒预设、标签管理、归档/回收站（含左下角「撤销」Snackbar）、链接预览条与卡片内直接勾选清单项
  - 三栏详情与弹窗共用 **Milkdown Crepe** 所见即所得 Markdown 编辑器与可折叠已完成清单编辑器
  - 桌面端通过添加或粘贴导入的图片保存至本地 `.crow-note/assets/`，标签顺序保存至 `.crow-note/labels.json`，每条记事保存为标准 `.md` 文件

桌面端也可直接打开含相对图片路径的 Markdown 文件，例如 `![湖面](./images/lake.png)`。图片放在文档所在目录或其子目录，移动文档时请一起移动。附件记录在文件头的 `images` 数组中，正文相对链接保留原位置。

![融合版三栏阅读](assets/design/fusion-light.png)

功能基线、技术架构与视觉/交互规范见 [FEATURES.md](FEATURES.md)、[ARCHITECTURE.md](ARCHITECTURE.md)、[DESIGN.md](DESIGN.md)。

准备精简功能时，可查阅 [macOS 功能实测与裁剪清单](FEATURE_INVENTORY.md)，并在 [裁剪决策表](FEATURE_DECISIONS.csv) 中逐项记录决定。

[品牌图标使用指南](assets/brand/README.md) 提供图标预览、深浅主题对应关系、矢量稿用途和导出步骤。

## 运行与构建

```bash
npm install

# 浏览器预览（使用 localStorage 本地模拟工作区）
npm run dev

# 启动 macOS 原生 Tauri v2 桌面端
npm run tauri:dev

# 构建 macOS Crow Note.app 和 .dmg 安装包
npm run tauri:build
```

## 校验

```bash
npm run lint
npm run build
cargo test --manifest-path src-tauri/Cargo.toml
```
