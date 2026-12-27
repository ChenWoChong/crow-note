# <img src="assets/logo.png" width="36" height="36" alt=""> Crow Note

基于 **Tauri v2 + Rust + Milkdown** 构建的本地优先（Local-first）Markdown 记事应用，所有记事均以带 YAML Frontmatter 的纯文本 `.md` 文件保存在本地目录（新库默认 `~/Documents/Crow Note`）。

首次启动会打开或创建默认笔记库。点击侧栏底部「默认库」可选择已有的 Markdown 目录，之后启动时会优先打开上次使用的库。切换目录不会移动笔记或附件。

## 核心特性

- **个人云同步**默认关闭。在 macOS 的「设置 → 云同步」中填写服务地址与令牌，即可在多台 Mac 间同步已保存的笔记、标签和应用导入的附件。离线仍可编辑，冲突时保留副本。服务端可读取内容，首次试用建议选择独立目录。详见 [Cloudflare 部署、试用与换云说明](cloudflare/README.md)。
- **卡片**为首次启动的默认视图。打开即可写正文。输入自动暂存在本机，按笔记库隔离，重启可继续。点击保存或按 ⌘Enter / ⌘S 写入 Markdown 文件，⌘N 保存后另起一张。
- **调整工作区**。搜索框左侧切换卡片和列表。鼠标移到侧栏右边缘，单击箭头收展，按住拖动调宽。收起时悬停图标栏可临时展开。列表目录也可单独调整，双击分隔线恢复默认宽度。长文左侧的短刻度在悬停或聚焦时显示章节目录，点击标题跳转。
- **设置**在侧栏左下角，也可按 ⌘, 打开。切换或刷新笔记库、切换深色模式、调整布局都在常规页。按 ⌘/ 查阅快捷键。
- **查阅与修改**。在左上搜索或筛选历史卡片。单击卡片原地放大阅读，再点一下收起。点右侧悬浮铅笔或聚焦后按 F2 进入编辑，顶部输入区仍保留自己的草稿。点「取消」或按 Esc 保留草稿，按 ⌘S 保存到原文件。阅读时点底部箭头收起卡片。点击顶部输入区右侧的刻度，或在刻度上滚动可切换草稿。放大可专注写作，缩小返回原位。双击顶栏空白处或左上角品牌可切换窗口全屏。
- **列表**用 ⌘G 切换，左侧单行目录，右侧文档自动保存。已有卡片草稿时继续编辑草稿，需主动保存。未填写标题时目录显示正文前五字。
- **交互与富文本**：
  - 在卡片间的留白处按住左键拖动可框选，在文字上先按住片刻再拖动。按住 Shift 可追加选择，按 Esc 退出多选。
  - 卡片底部的标签与收展箭头共用一行。通过「…」修改背景色和标签、复制、归档或删除。归档和删除后可以撤销。
  - 列表与卡片共用 **Milkdown Crepe** 编辑器。点任务列表图标或按 ⌘⇧8 切换当前段落的复选框。按 Enter 继续一项，在空项再按 Enter 回到普通正文。可以在卡片上直接勾选。
  - 桌面端通过添加或粘贴导入的图片保存至本地 `.crow-note/assets/`，标签顺序保存至 `.crow-note/labels.json`，每篇笔记保存为标准 `.md` 文件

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

### iPhone

在装有 Xcode、iOS 模拟器、Node.js 和 Rust 的 Apple Silicon Mac 上，从仓库根目录执行 `npm run ios`。首次构建会通过 rustup 补齐所需的 iOS 编译目标。可指定 `IOS_SIMULATOR_ID`，或在 Xcode 中打开 `ios/CrowNote.xcodeproj`，选择 `CrowNote` scheme 和 iPhone 模拟器。支持 iOS 17 及以上版本。

模拟器首次打开独立的演示库。通过左上角导航 → 设置 → 本机库切换到空白库。真机仅使用本机库，可在「文件」中查看 Markdown。应用内置前端资源，启动无需 Vite 服务。安装到真机需在 Xcode 选择签名团队。

在首页直接输入，点绿色箭头保存，或点放大进入完整编辑器。向下浏览时底部记录栏会接续草稿。点左上角导航中的热力图可按天回看，在「全部笔记」下拉菜单里可切换排序或多选。左滑、长按和卡片上的「…」都有快捷操作。

用 `npm run ios -- build` 仅构建。`npm run ios:test` 在临时 iPhone 16 Pro 上执行界面测试。也可以用 `npm run ios:test -- 'iPhone SE (3rd generation)'` 复测小屏。测试只创建和清理专用模拟器，`ios/build/` 中会保留带截图的测试结果。详见 [iPhone 开发和验收账本](IOS_PLAN.md)。

### 本机测试安装

确认可以替换本机应用并退出 Crow Note 后，运行 `npm run install:local`。该命令把已验证的 release 构建安装到 `/Applications`，成功后自动导入「排版精选 10」及 12 张本地配图。调试构建用 `CROW_NOTE_PROFILE=debug npm run install:local`。正式安装包不含测试数据。

样本只放在 `~/Documents/Crow Note/Crow-Note-10`，重复安装保留已有内容。用 `npm run samples -- delete` 把这一组移到废纸篓，后续安装也会跳过。用 `npm run samples -- import` 恢复原始样本并重新开启自动导入。应用已打开时，刷新默认库即可查看。若默认库已开启云同步，样本笔记也可能同步，脚本仅清理本机。

## 校验

```bash
npm run lint
npm run build
node --test scripts/sample-notes.test.mjs
cargo test --manifest-path src-tauri/Cargo.toml
```

常规 Rust 测试会跳过需要同步服务的双设备用例。按 [本地验证](cloudflare/README.md#本地验证) 启动临时 Worker，可一起验证接口、并发写入和两台设备之间的同步。
