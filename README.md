# <img src="assets/logo.png" width="36" height="36" alt=""> Crow Note

Crow Note 是一款本地优先的 Markdown 笔记应用。**在 Mac 上，用卡片随手记，用列表接着写。** 在 iPhone 上，点底部就能写，点卡片就能读。两端都能离线使用，笔记各自保存在本机。

## 在 Mac 上试写一篇

1. **记下**　首次打开应用，在顶部卡片输入「周六去河口看白鹭」。不必填标题。点「保存」或按 ⌘Enter / ⌘S 写入文件。没写完就离开，重启还能续写。
2. **找回**　按 ⌘K 搜「白鹭」，点卡片展开阅读。点铅笔或聚焦后按 F2，补一句「带上望远镜」。按 Esc 暂时退出，原件显示「有草稿」，修改仍在草稿里。
3. **接着写**　按 ⌘G 切到列表，在目录中选中这篇笔记。看到「草稿 · 待保存」时，点「保存」把修改写回原文件。接着写「沿河走到桥头」，停笔约半秒就会自动保存。
4. **整理**　切回卡片，清除搜索。在卡片的「… → 标签」里创建或勾选「观鸟」，再点「… → 归档」。笔记从首页移走后，仍可从搜索、标签页或归档找到。误删可撤销或从回收站还原。

[看这篇笔记从草稿到归档的四张实拍](FEATURES.md#11-先分清暂存和保存) · [查看快捷键](DESIGN.md#快捷键)

**一张卡片就是一篇 Markdown。** 在两段话之间粘贴一张照片，切到列表后，照片仍在原处。也可以拖入图片，或在空段落输入 `/图片`。卡片只露出常用工具，点「更多 → 显示格式栏」可用全文的格式命令。长文左侧的短线展开为[章节目录](assets/design/document-outline.png)。

![Mac 卡片工作区，顶部写新笔记，下方浏览历史记录](assets/design/fusion-light.png)

## 在 iPhone 上写和读

点底部记录栏开始写。点「保存」回到新卡片。写到一半返回，底部会显示草稿。点旧卡先读全文，点文字才弹出键盘。修改已有笔记会自动保存，返回时尽量保留原来的浏览位置。本机库可从右上角的云图标连接与 Mac 相同的存储位置。[查看手机实拍](assets/design/ios/notes/README.md)

## 笔记存在哪里

- **Mac**　默认使用 `~/Documents/Crow Note`。点侧栏左下角的齿轮或按 `⌘,` 打开「设置」，在「常规 → 笔记库」查看路径、切换目录或刷新。切换不会搬动笔记，下次优先打开上次的库。按 ⌘/ 查快捷键。
- **iPhone**　真机使用应用的本机库，可在「文件」中查看 Markdown。模拟器首次打开独立演示库，已有库保留原内容。
- **浏览器**　仅用 `localStorage` 保存预览数据，不读写电脑上的笔记目录。
- **可选同步**　Mac 在「设置 → 云同步」、iPhone 本机库在首页右上角选择[存储服务](docs/CLOUD_SYNC.md)。可直连 Amazon S3、阿里云 OSS、Cloudflare R2、腾讯云 COS、华为云 OBS、Google Cloud Storage、Azure Blob、其他 S3 兼容服务或 WebDAV，也可沿用个人 Worker。默认关闭。可保存多个连接，每次只启用一个，支持自动和仅手动同步。首次同步会双向合并，服务端可读取内容，未提交的草稿留在原设备。
- **实时通知**　自动同步时，Mac 列表和 iPhone 可在打开的笔记里看到对方已保存的修改。新版 Worker 内置通知。直连存储默认定时检查，也可以[单独启用通知服务](docs/CLOUD_SYNC.md#直连存储的实时通知)。

**打开已有 Markdown 目录前，建议先备份整个目录，包括隐藏的 `.crow-note/`。** 未启用同步时，打开和刷新只读取笔记。保存笔记、全库改名或删除标签会重建相关文件的 YAML 文件头，可能丢失自定义字段和注释。全库标签操作还会影响回收站里的匹配文件。[查看已知限制](FEATURES.md#2-已知限制与待确认事项)。

导入的图片和文件放在 `.crow-note/assets/`，正文就地写入 `![湖面](.crow-note/assets/lake.png)` 或 `[资料](.crow-note/assets/notes.pdf)`。已有的 `![湖面](./images/lake.png)` 仍相对该篇文档解析，移动文档时请同时移动配图。旧版独立图片按原序显示在正文后，打开不会改写文件。[查看同一篇笔记的卡片和全文，以及旧图处理规则](docs/MARKDOWN_EDITOR.md)

## 从源码运行

在仓库根目录用 `npm install` 安装依赖。前端使用 Node.js 和 npm，原生应用还需要 Rust 和 macOS 开发工具。iPhone 构建需 Apple Silicon Mac、完整 Xcode 及 iOS 模拟器，支持 iOS 17 及以上版本。

| 目的 | 命令 |
| --- | --- |
| 浏览器预览 | `npm run dev` |
| 启动 macOS 原生应用 | `npm run tauri:dev` |
| 构建 Mac 应用和 DMG | `npm run tauri:build` |
| 在 iPhone 模拟器安装运行 | `npm run ios` |
| 只构建 iPhone 模拟器版本 | `npm run ios -- build` |

## 按问题查文档

| 想了解什么 | 去哪里看 |
| --- | --- |
| 哪些行为必须保留，什么时候保存，归档后去哪找 | [产品与功能基线](FEATURES.md) |
| 界面如何布局，浅深色、组件、快捷键怎么用 | [设计与交互规范](DESIGN.md) · [品牌图标](assets/brand/README.md) |
| 数据如何流转，Markdown、IPC、同步接口如何约定 | [技术架构与数据契约](ARCHITECTURE.md) · [同步配置与恢复](docs/CLOUD_SYNC.md) · [Worker 部署](cloudflare/README.md) |
| 如何改动、测试、安装本机测试包和管理排版样本 | [协作规则](AGENTS.md) · [回归清单](docs/REGRESSION.md) · [iPhone 开发与验收](docs/IOS_PLAN.md) |

**历史与提案**　[Mac 功能盘点](docs/archive/FEATURE_INVENTORY.md)及[决策表](docs/archive/FEATURE_DECISIONS.csv)、[界面走查](docs/archive/UX_AUDIT.md)、[历次 iPhone 验收](docs/archive/IOS_ACCEPTANCE.md)用于追溯。跨端[实时编辑方案](docs/proposals/SYNC_PLAN.md)仍待评审。
