# iPhone 开发与验收

**手机只有卡片流和正文页。** 从底部开始写或接着写，点旧卡先读全文。数据保存在本地 Markdown 文件里。

[产品范围](../FEATURES.md#16-在-iphone-写和读) · [单栏设计](../DESIGN.md#iphone-单栏) · [原生入口与沙盒](../ARCHITECTURE.md#4-iphone-入口) · [M1 至 M15.1 历史验收](archive/IOS_ACCEPTANCE.md)

## 运行

准备 Apple Silicon Mac、Xcode、iOS 模拟器、Node.js、npm、Rust 和 rustup。从仓库根目录执行 `npm install`。最低系统 iOS 17。首次构建通过 rustup 补齐对应的 arm64 编译目标。

| 目的 | 操作 |
| --- | --- |
| 启动 | `npm run ios`。优先使用已有的 iPhone 16 Pro，否则选可用的新款 Pro 或其他 iPhone |
| 指定模拟器 | 用 `xcrun simctl list devices available` 找到设备，将其 UDID 赋给环境变量 `IOS_SIMULATOR_ID`，再运行 `npm run ios` |
| 只构建 | `npm run ios -- build` 生成模拟器应用。`npm run build:ios` 只构建前端 |
| 使用 Xcode | 打开 [CrowNote.xcodeproj](../ios/CrowNote.xcodeproj)，选择 `CrowNote` scheme。实体 iPhone 安装需要开发团队与签名。未签名 arm64 构建只能验证编译 |

前端随应用打包，可以离线启动。新模拟器默认进入独立演示库，可用「晨跑时听见的城市」试读长卡。初始 11 篇，首页可见 9 篇，归档和回收站各 1 篇。演示目录已存在时，即使为空也不会重新写入样例。升级保留旧库选择与外观。真机使用 `Documents/Crow Note`，可从「文件」查看。本机库首页右上角可以打开[云同步](CLOUD_SYNC.md)，演示库和浏览器预览隐藏这个入口。当前没有外部目录、切换本地库或多窗口入口。

## 怎么验

先对照[当前七张实拍](../assets/design/ios/notes/README.md)，覆盖卡片、正文、草稿、深色、小屏和横屏。

[界面脚本](../scripts/ios-markdown-ui.mjs)用构建好的手机前端和隔离工作区，检查写入失败、旧版升级、窄屏排版等场景。Chrome 和 Playwright 的准备见[回归清单](REGRESSION.md#按改动选检查)。

```sh
npm run build:ios && node --test scripts/ios-markdown-ui.mjs
```

[原生测试](../ios/CrowNoteUITests.swift)检查 WebKit、软键盘、触控、手势与重启。每次 [ios:test](../ios/test.sh) 创建专用临时模拟器，结束时只清理本次设备。按已安装运行时支持的机型依次执行，避免多个设备同时冷启动超时。结果与截图保存在 `ios/build/Acceptance-*.xcresult`，用 Xcode 查看。

```sh
npm run ios:test
npm run ios:test -- 'iPhone SE (3rd generation)'
npm run ios:test -- 'iPhone 18 Pro'
```

| 场景 | 操作和通过条件 |
| --- | --- |
| 冷启动 | 重复冷启动。记录入口出现后点一次即可输入。空稿不能保存，手势或按钮退出不创建文件 |
| 读一篇 | 展开和收起长卡，点旧卡看全文。进入时无键盘、无写入，返回保留位置。滚到末条也能阅读，底部入口不遮挡内容 |
| 写一篇 | 输入中文，确认选词后重启，从底部草稿接上。保存前无新卡，保存后只有一篇。从长列表末尾新建也应看到新卡，已有置顶顺序不变。再重启核对原文、路径及数量 |
| 改一篇 | 点已有正文输入，停笔、切后台、点完成、快速返回或从左缘右滑。重启读回末字。已有标题、颜色、标签、图片和次序保留 |
| 读写混排 | 标题、列表、任务、引用、代码和表格保持原序。卡片不能勾任务，进入正文后可改。点击图片、网页和受管附件各自预览或打开。浏览卡片不请求远程正文图片 |
| 软键盘 | 浅深色、横竖屏、长中文和连续换行。末行在键盘之上，返回和保存可点。小屏核对 44pt 触控区、长标题和宽表格 |
| 升级与异常 | 旧分类链接不能恢复原页面或给新稿带入标签。保存当前稿后能接续上一稿，每份草稿各自恢复选区。暂存或写入失败能看到错误，输入保留，重试成功无重复 |

## 交付记录

- **M16 · `6afcba7`**　收起手机管理功能，保留单栏、正文、旧数据与草稿。修复旧页面给新稿带入标签、不同草稿误用同一选区的问题。lint、两端前端、模拟器构建、手机界面 15 项、桌面 Markdown 35 项与脚本 12 项通过。
- **M16.1 · `d117991`**　冷启动曾出现首次点按仍停在首页的情况。卡片和正文改用同一静态编辑器模块，笔记库就绪才显示记录栏。隔离的 iPhone 16 Pro 模拟器连续三次冷启动都能一次点按进入正文，重启续写、横屏键盘和光标位置通过。
- **M17 · `6c64d2f`**　iOS 27.2 的 SE 第三代、16 Pro 和 18 Pro 模拟器各通过 8 项。补充长列表底部新建和中文选词后重载，手机前端共 17 项通过。桌面、模拟器及未签名 arm64 Release 构建通过。实体机签名、触觉和真实输入法体验未验。

后续改动按[协作规则](../AGENTS.md)和[回归清单](REGRESSION.md)验证。
