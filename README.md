# <img src="assets/logo.png" width="36" height="36" alt=""> Crow Note

基于 **Tauri v2 + Rust + Milkdown** 构建的本地优先（Local-first）Markdown 记事应用，所有记事均以带 YAML Frontmatter 的纯文本 `.md` 文件保存在本地目录（新库默认 `~/Documents/Crow Note`）。

首次启动会打开或创建默认笔记库。点击侧栏底部「默认库」可选择已有的 Markdown 目录，之后启动时会优先打开上次使用的库。切换目录不会移动笔记或附件。

## 核心特性

- **个人云同步**默认关闭。在 macOS 的「设置 → 云同步」中填写服务地址与令牌，即可在多台 Mac 间同步已保存的笔记、标签和应用导入的附件。离线仍可编辑，冲突时保留副本。服务端可读取内容，首次试用建议选择独立目录。详见 [Cloudflare 部署、试用与换云说明](cloudflare/README.md)。
- **卡片**为首次启动的默认视图。打开即可写正文，点「记下」生成 Markdown 文件。⌘N 将手头的内容暂存在本机，另开空白卡。顶栏「草稿」可恢复或放弃每份输入，重启后仍可继续。新建卡右侧的刻度支持点击和滚轮切换新稿。
- **调整工作区**。宽窗口左侧新建、右侧看历史，窄窗口上下排列。侧栏、宽屏新建区和列表目录可独立拖动调宽，双击分隔线重置。空白新建区可折叠。长文右侧刻度可跳转章节，双击顶栏空白处或左上角品牌可切换窗口全屏。
- **查阅与修改**。搜索只筛选历史笔记，长卡用箭头展开。双击正文或点铅笔在原位修改，可同时编辑多张。Esc 暂停并保留草稿，点「保存修改」更新原件。⌘Enter / ⌘S 只提交正在输入的卡片。右上角放大进入文档，缩小回到原位。
- **列表**用 ⌘G 切换，左侧单行目录，右侧文档自动保存。已有卡片草稿时继续编辑草稿，需主动保存。未填写标题时目录显示正文前五字。
- **交互与富文本**：
  - 卡片支持悬停多选、置顶、12 色调色板、提醒预设、标签管理、归档/回收站（含左下角「撤销」Snackbar）、链接预览条与卡片内直接勾选清单项
  - 列表与输入卡片共用 **Milkdown Crepe** 所见即所得 Markdown 编辑器与可折叠已完成清单编辑器
  - 桌面端通过添加或粘贴导入的图片保存至本地 `.crow-note/assets/`，标签顺序保存至 `.crow-note/labels.json`，每条记事保存为标准 `.md` 文件

桌面端也可直接打开含相对图片路径的 Markdown 文件，例如 `![湖面](./images/lake.png)`。图片放在文档所在目录或其子目录，移动文档时请一起移动。附件记录在文件头的 `images` 数组中，正文相对链接保留原位置。

![卡片工作区](assets/design/fusion-light.png)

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

## 桌面端 Markdown 测试库

在项目根目录运行 `npm run test-notes -- create`，然后在 Crow Note 桌面端点击侧栏底部库名，选择项目下的 `test-vault.local`。已经打开该库时点刷新即可。浏览器预览使用自己的存储，无法读取这个目录。

共 120 篇，正文从 8 到 2000 字符分为 40 档，每档各有文字、代码、代码与文字混排 1 篇。长度包含 Markdown 标记和换行，不含文件头和末尾换行。可按标签筛选，或搜索「1500 字符」查看单个长代码块。重复创建只补缺失文件。

```bash
npm run test-notes -- delete        # 预览删除数量
npm run test-notes -- delete --yes  # 永久删除样例和配图
```

删除前先切回原笔记库。脚本只删除测试库中匹配预设文件名和笔记 ID 的样例（包括已编辑的样例），以及内容未变的测试配图。其他文件和目录会保留。

## 校验

```bash
npm run lint
npm run build
node --test scripts/sample-notes.test.mjs
cargo test --manifest-path src-tauri/Cargo.toml
```

常规 Rust 测试会跳过需要同步服务的双设备用例。按 [本地验证](cloudflare/README.md#本地验证) 启动临时 Worker，可一起验证接口、并发写入和两台设备之间的同步。
