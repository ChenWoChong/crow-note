# <img src="assets/logo.png" width="36" height="36" alt=""> Crow Note

基于 **Tauri v2 + Rust + Milkdown** 构建的本地优先（Local-first）Markdown 记事应用，所有记事均以带 YAML Frontmatter 的纯文本 `.md` 文件保存在本地目录（新库默认 `~/Documents/Crow Note`）。

首次启动会打开或创建默认笔记库。点击右上角「默认库」可选择已有的 Markdown 目录，之后启动时会优先打开上次使用的库。切换目录不会移动笔记或附件。

## 核心特性

- **界面与路由**：
  - `64px` 顶部融合标题栏（`#label/<name>` 视图显示标签名，`#home` 显示 Crow Note 标志，居中 `搜索` 框支持关键词与颜色筛选，支持网格/列表视图切换、刷新、深浅色主题切换）
  - `280px` 左侧导航栏（`记事`、`提醒`、标签列表、`修改标签`、`归档`、`回收站`，支持折叠为图标栏，选中项使用 Maia 圆角高亮和绿色文字）
  - `600px` 顶部「添加记事…」创建栏（支持直接新建清单、带格式记事、含图片记事；在 `#label/<name>` 视图下新建自动附带当前标签）
  - `240px` 多列瀑布流网格与 `600px` 列表视图（`已固定` / `其他` 分区）
- **交互与富文本**：
  - 卡片支持悬停多选、置顶、12 色调色板、提醒预设、标签管理、归档/回收站（含左下角「撤销」Snackbar）、链接预览条与卡片内直接勾选清单项
  - 弹窗编辑器内嵌 **Milkdown Crepe** 所见即所得 Markdown 编辑器与可折叠已完成清单编辑器
  - 所有图片保存至本地 `.crow-note/assets/`，标签顺序保存至 `.crow-note/labels.json`，每条记事保存为标准 `.md` 文件

功能基线、技术架构与视觉/交互规范见 [FEATURES.md](FEATURES.md)、[ARCHITECTURE.md](ARCHITECTURE.md)、[DESIGN.md](DESIGN.md)。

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
