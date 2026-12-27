# Crow Note 品牌图标

Mac 应用图标固定用黑底珍珠白。侧栏用透明图，浏览器标签页与侧栏随应用主题切换。空状态用单色剪影。布局与操作规范见[设计文档](../../DESIGN.md)。

| macOS 应用 | 深色侧栏 | 浅色侧栏 |
| :---: | :---: | :---: |
| <img src="../../src-tauri/icons/128x128.png" width="96" alt="保留桌面留白的黑底珍珠白乌鸦"> | <img src="../../public/crow-dark.png" width="96" alt="透明底珍珠白乌鸦"> | <img src="../../public/crow.png" width="96" alt="透明底彩色乌鸦"> |

## 改哪一份源文件

| 要改的地方 | 源文件 | 使用方式 |
| --- | --- | --- |
| macOS 应用、深色标签页 | [珍珠白原图](originals/crow-pearl.jpg)和[裁切模板](crow-app.svg) | 黑底、黑眼睛。模板控制底板圆角和应用图标的外侧留白，移动时保留与原图的相对路径 |
| 浅色侧栏、浅色标签页 | [彩色原图](originals/crow-color.png) | 透明底、白眼睛。与文档插图 `crow-color.png` 同名，来源不同 |
| 深色侧栏、深底插图 | [珍珠白矢量稿](crow-pearl.svg) | 透明背景，黑眼睛为实色。调整后不会改变黑底应用图标 |
| 通用图标、浅底插图 | [彩色矢量母版](crow-master.svg) | 用于通用网页图标、README 和文档插图 |
| 单色标志 | [镂空矢量稿](crow-mono.svg) | 眼睛、鸟喙和双羽分界镂空。内联时用 `currentColor`，外链时用主题色填充 CSS 蒙版，直接引用，无需导出 |

### 文档和宣传材料

| [浅底彩色版](crow-color.png) | [深底珍珠白版](crow-pearl.png) | [单色印刷或蒙版](crow-mono.svg) |
| :---: | :---: | :---: |
| <img src="crow-color.png" alt="彩色透明版" width="112"> | <img src="crow-pearl.png" alt="珍珠白透明版" width="112"> | <img src="crow-mono.svg" alt="单色镂空版" width="112"> |

彩色与珍珠白 SVG 都是独立的路径和渐变，画布及导出的透明 PNG 均为 2000 × 2000。改轮廓时一起核对鸟喙、眼睛和双羽尖的间隙。

## 应用中的尺寸与文件

| 位置 | 文件与规格 |
| --- | --- |
| 侧栏和空状态 | [浅色](../../public/crow.png)与[深色](../../public/crow-dark.png)均为 192px 方图。[app.css](../../src/styles/app.css) 通过 `--cn-brand-icon` 显示为 27px，距品牌名 7px。「全部笔记」用 Lucide `FileText`。首页空状态用 96px 单色蒙版，`--cn-text-muted`、35% 不透明度。其他页保留功能图标 |
| 网页默认图标 | [index.html](../../index.html) 声明 [SVG](../../public/favicon.svg) 和 [64px PNG](../../public/favicon.png)。另提供 [ICO](../../public/favicon.ico) 的 16、24、32、48、64、256px 版本。[项目标志](../logo.png)为 512px |
| 主题标签页 | [App.tsx](../../src/App.tsx) 挂载后替换默认图标。浅色为透明彩色 [16px](../../public/favicon-light-16.png) / [32px](../../public/favicon-light-32.png)，深色为黑底珍珠白 [16px](../../public/favicon-dark-16.png) / [32px](../../public/favicon-dark-32.png) |
| Mac 应用包 | [打包配置](../../src-tauri/tauri.conf.json) 使用 [32px](../../src-tauri/icons/32x32.png)、[128px](../../src-tauri/icons/128x128.png)、[256px](../../src-tauri/icons/128x128@2x.png)、[1024px](../../src-tauri/icons/icon.png) 和 [ICNS](../../src-tauri/icons/icon.icns)。ICNS 含 16、32、128、256、512pt 的 1× / 2× 图 |
| iPhone | [应用图标](../../ios/Assets.xcassets/AppIcon.appiconset/Crow.png) 1024px。[启动标志](../../ios/Assets.xcassets/LaunchMark.imageset/)有浅深两套 192px 资源，跟随系统外观。首页顶栏与空库用 30px、76px 单色蒙版 |

## 重新导出和检查

在 macOS 安装项目依赖后，从仓库根目录运行。脚本使用项目内 Tauri CLI 和系统 `iconutil`，会覆盖导出文件。iPhone 的 Xcode 资产目录单独维护。

```sh
bash assets/brand/export.sh
git status --short -- assets/brand assets/logo.png public src-tauri/icons
```

1. 在浅深背景检查透明边缘、眼睛和双羽间隙。
2. 切换应用主题，检查侧栏无底板、空状态保持单色、两种尺寸的标签页图标正确切换。
3. 若修改桌面图标，运行 `npm run tauri:build -- --debug --bundles app`，检查应用包中的图标和留白。
