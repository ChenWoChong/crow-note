# Crow Note 品牌图标使用指南

macOS 桌面保留黑色底板。侧栏使用透明标志，和浏览器标签页一起跟随 **应用内主题** 切换。首页空状态始终使用单色剪影。

| macOS 桌面 | 深色侧栏 | 浅色侧栏 |
| :---: | :---: | :---: |
| <img src="../../src-tauri/icons/128x128.png" width="96" alt="带桌面留白的黑底珍珠白乌鸦"> | <img src="../../public/crow-dark.png" width="96" alt="透明底珍珠白乌鸦"> | <img src="../../public/crow.png" width="96" alt="透明底彩色乌鸦"> |
| 图 1，保留图标外侧留白 | 图 1 的珍珠白透明版 | 图 4，保留透明背景 |

## 修改应用中的图标

浅色侧栏使用 [originals/crow-color.png](originals/crow-color.png)。本目录同名的 [crow-color.png](crow-color.png) 供文档和宣传材料使用。

| 源文件 | 作用 |
| --- | --- |
| [originals/crow-pearl.jpg](originals/crow-pearl.jpg) | 图 1。黑底、珍珠白羽毛、黑眼睛。供 macOS 桌面和深色标签页使用。 |
| [originals/crow-color.png](originals/crow-color.png) | 图 4。透明底、彩色羽毛、白眼睛。供浅色侧栏和浅色标签页使用。 |
| [crow-pearl.svg](crow-pearl.svg) | 图 1 的透明矢量重绘稿，供深色侧栏和深色背景插图使用。 |
| [crow-mono.svg](crow-mono.svg) | 首页空状态直接引用的单色蒙版，修改后无需运行导出脚本。 |
| [crow-app.svg](crow-app.svg) | 引用图 1 的裁切模板，控制底板圆角和桌面留白。移动模板时需保留原图的相对路径。 |

### 通用图标

以下资源共用 [彩色矢量母版](crow-master.svg)。网页在 [index.html](../../index.html) 中静态声明 PNG 和 SVG，应用挂载后切换为当前主题的标签页图标。

| 文件 | 尺寸 | 用途 |
| --- | --- | --- |
| [favicon.svg](../../public/favicon.svg) | 矢量 | 网页默认图标，可无损缩放 |
| [favicon.png](../../public/favicon.png) | 64 × 64 | 网页位图备选和通用图标预览 |
| [favicon.ico](../../public/favicon.ico) | 16、24、32、48、64、256 px | 供直接读取站点根路径 `/favicon.ico` 的客户端使用 |
| [logo.png](../logo.png) | 512 × 512 | 项目 README、文档和介绍材料 |

### 界面和浏览器标签页

| 导出文件 | 尺寸 | 显示位置 |
| --- | --- | --- |
| [crow-perched-light.svg](./crow-perched-light.svg) | 200 × 200 | 浅色侧栏，墨黑乌鸦与暖米色便签 |
| [crow-perched-dark.svg](./crow-perched-dark.svg) | 200 × 200 | 深色侧栏，象牙白乌鸦与浅暖色便签 |
| [favicon-light-16.png](../../public/favicon-light-16.png) · [favicon-light-32.png](../../public/favicon-light-32.png) | 16、32 px | 浅色浏览器标签页，浏览器按显示需求选择尺寸 |
| [favicon-dark-16.png](../../public/favicon-dark-16.png) · [favicon-dark-32.png](../../public/favicon-dark-32.png) | 16、32 px | 深色浏览器标签页，保留黑色圆角底板 |

[app.css](../../src/styles/app.css) 通过 `--cn-brand-icon` 为侧栏选择 27 px 的透明「乌鸦停驻便签」标志，与品牌名相隔 7 px。首页空状态用 96 px 单色蒙版，颜色跟随 `--cn-text-muted`，透明度为 35%。[App.tsx](../../src/App.tsx) 根据主题设置标签页图标。侧栏「全部笔记」使用 Lucide 的 `FileText`，其他页面的空状态保留各自的功能图标。

### macOS 应用包

[Tauri 打包配置](../../src-tauri/tauri.conf.json) 引用以下文件。它们共享图 1 的构图。

| 导出文件 | 作用 |
| --- | --- |
| [32x32.png](../../src-tauri/icons/32x32.png) | 32 px 小尺寸应用图标，可用于检查缩小后的辨识度。 |
| [128x128.png](../../src-tauri/icons/128x128.png) · [128x128@2x.png](../../src-tauri/icons/128x128@2x.png) | 128 px 标准版及对应的 256 px 高分辨率版。 |
| [icon.png](../../src-tauri/icons/icon.png) | 1024 × 1024 高清版，适合需要完整桌面图标和外侧留白的展示场景。 |
| [icon.icns](../../src-tauri/icons/icon.icns) | macOS 图标包，包含 16、32、128、256、512 点各自的 1× 和 2× 版本，供 Finder 和 Dock 等位置使用。 |

## 在文档和宣传材料中使用透明标志

| 彩色 | 珍珠白 | 单色 |
| :---: | :---: | :---: |
| <img src="crow-color.png" alt="彩色透明版" width="112"> | <img src="crow-pearl.png" alt="珍珠白透明版" width="112"> | <img src="crow-mono.svg" alt="单色镂空版" width="112"> |
| 适合浅色背景 | 适合深色背景 | 适合单色印刷或界面蒙版 |

- 编辑彩色版用 [crow-master.svg](crow-master.svg)，需要直接插图时用 [crow-color.png](crow-color.png)。
- 编辑珍珠白版用 [crow-pearl.svg](crow-pearl.svg)，需要在自定义深色背景上展示时用 [crow-pearl.png](crow-pearl.png)。透明版只保留乌鸦，黑色眼睛为实色。
- [crow-mono.svg](crow-mono.svg) 的眼睛、鸟喙和羽毛分界均镂空。内联 SVG 可通过 `currentColor` 跟随文字颜色。通过外部文件引用时，可将它作为 CSS 蒙版并使用主题色填充。

彩色和珍珠白 SVG 各自包含完整路径和渐变。调整轮廓时，请同时核对两份稿件的鸟喙、眼睛和双羽尖。各自导出的透明 PNG 均为 2000 × 2000。重新导出珍珠白矢量稿时，深色侧栏的 192 px 图片也会更新。桌面图标保持不变。

## 重新导出和检查

在 macOS 上安装项目依赖后，从仓库根目录运行 [export.sh](export.sh)。

```bash
bash assets/brand/export.sh
git status --short -- assets/brand public src-tauri/icons
```

脚本使用项目内的 Tauri CLI 和系统 `iconutil`，重新生成通用图标、透明标志、界面和标签页图标以及 macOS 应用图标。直接编辑导出文件的改动会在下次导出时被覆盖。单色 SVG 直接使用，无需导出。

1. 修改透明标志后，在浅色和深色背景上检查边缘、眼睛和两片羽毛的间隙。
2. 切换应用主题，检查两种侧栏标志均无底板、首页空状态保持单色，16 px、32 px 标签页图标随主题切换。
3. 修改桌面图标后，运行 `npm run tauri:build -- --debug --bundles app`，检查应用包内的图标和留白。

视觉约定见 [DESIGN.md](../../DESIGN.md)。
