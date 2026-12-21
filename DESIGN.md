# DESIGN.md — Crow Note 融合版视觉与交互规范

**第六套融合版是当前基线。** 参考语雀的绿色、Notion 的正文留白、Linear 的紧凑控件和 macOS 原生窗口。浅色工作区保持纯白，左栏浅灰，中栏和右栏用一条细线分隔。绿色标记主操作、当前导航和当前文档。标签圆点可以带少量辅助色。默认纸张保持白色，用户主动选择的笔记颜色照常显示。

| 浅色 | 深色 |
| --- | --- |
| [![融合版浅色首页](assets/design/fusion-light.png)](assets/design/fusion-light.png) | [![融合版深色首页](assets/design/fusion-dark.png)](assets/design/fusion-dark.png) |

两张图由同一组示例笔记在 1160 × 816 的浏览器环境中渲染。左上角留给 macOS 原生窗口按钮。示例仅用于文档，不随应用写入笔记库。

## 1. 以后修改 UI 时

1. **找相似的现有界面。** 导航看 `AppSidebar`，中栏看 `NoteIndex`，顶栏和搜索看 `AppHeader`，卡片和标签看 `NoteCard`，编辑器看 `NoteComposer`、`NoteModal`，危险操作看 `ConfirmDialog`。保留现有布局、事件、焦点与快捷键。
2. **先复用基础组件。** [src/components/ui/](src/components/ui/) 保存按需精简的 shadcn/ui Maia（`base-maia`）组件源码。Base UI 处理按钮、输入和勾选交互，Lucide 提供图标。共用尺寸和状态直接扩展组件的 `variant` 或 `size`，避免再包一层同义组件。未经同意不引入其他 UI 库或 CSS 框架。
3. **样式按职责放置。** Tailwind CSS 4 仅扫描 `src/components/ui/`。基础组件使用主题工具类，通过 `cn()` 合并类名。页面和业务组件在 [app.css](src/styles/app.css) 中使用 `cn-*` 类。不要开启 Tailwind 全局样式重置（Preflight），以免覆盖 Milkdown、清单和原生表单。
4. **颜色只在主题中定义。** 复用第 2 节的 `--cn-*` 变量。确有新语义时同时定义浅色和深色，基础组件需要时再映射到 `@theme inline`。禁止在 JSX、业务样式或工具类中写具体色值。不要用生成器覆盖本地组件、主题或全局样式。
5. **按改动范围核对两套主题。** 检查下方相关状态。若经确认更改了视觉基线，同步更新本页对应规则和受影响的参考图。

### 组件选用

| 场景 | 现有用法 | 必须保留 |
| --- | --- | --- |
| 工具栏 | `<Button variant="ghost" size="icon">` | 图标按钮有可访问名称，悬停显示淡底，置顶或启用时变绿 |
| 关闭、完成、取消、删除 | `Button` 的 `sm` 尺寸，分别用默认、默认、`ghost`、`destructive` | 危险动作保留二次确认和键盘焦点 |
| 侧栏笔记库 | `<Button variant="ghost">` | 长名称省略，悬停显示路径 |
| 标签与提醒 | `Badge` 的 `secondary`、`warning`、`destructive` | 使用淡色标签，侧栏圆点色按顺序循环，不写入笔记。提醒保留时钟，过期后变红 |
| 清单和标签选择 | `Checkbox` 的 `checked`、`onCheckedChange`、`disabled` | 复选框获得焦点时不触发全局单键操作，回收站禁用编辑 |
| 顶部搜索 | `Input` 放在 `.cn-search-box` 内 | 整组共享一个焦点环。标题、清单行、文件和日期输入沿用原生控件 |

### 视觉回归检查

- 用默认窗口和最小窗口检查导航展开、折叠和悬停展开，确认搜索与右侧操作不重叠。
- 对比三栏、网格、列表和空状态。用图片、长标题、长标签、清单、提醒检查换行、截断、悬停工具栏及焦点。默认卡片白底、细边和轻阴影。
- 检查三栏快速切换、单独阅读、图片重开、搜索筛选、创建、详情、浮层和二次确认。确认键盘可见焦点、弹层关闭顺序和只读状态。快捷键见第 5 节。
- 运行 `npm run lint && npm run build`。以实际测试覆盖范围说明结果。

## 2. 颜色与主题

[app.css](src/styles/app.css) 中的 `:root` 和 `:root[data-theme='dark']` 是颜色的唯一来源。应用切换根节点的 `data-theme`，基础组件和 Milkdown 的 `--crepe-*` 变量一起更新。

| 用途 | 语义变量 | 浅色 | 深色 |
| --- | --- | --- | --- |
| 工作区与顶栏 | `--cn-bg` | `#ffffff` | `#1c1e22` |
| 侧栏与对应顶栏区域 | `--cn-side` | `#f6f7f8` | `#17191c` |
| 默认纸张、浮层 | `--cn-surface` | `#fff` | `#23262b` |
| 导航选中背景 | `--cn-side-active` | `#ddf2e9` | `#254637` |
| 搜索背景 | `--cn-search-bg` | `#f3f4f5` | `#2c2f35` |
| 标题、编辑正文 | `--cn-text` | `#21242a` | `#ecedec` |
| 卡片正文 | `--cn-copy` | `#484e58` | `#c2c5c3` |
| 次要文字和图标 | `--cn-text-secondary` | `#555e69` | `#b5bbb7` |
| 新建、勾选、焦点 | `--cn-primary` | `#00ae70` | `#40d89a` |
| 完成、分区标题、置顶 | `--cn-strong` | `#007f52` | `#5adfa8` |
| 提醒文字 | `--cn-reminder` | `#925200` | `#f4c475` |
| 删除、错误、过期 | `--cn-danger` | `#b31412` | `#ff9f97` |
| 正文链接 | `--cn-link` | `#0b68c9` | `#82bfff` |

- 工具类 `bg-primary` 映射到 `--cn-strong`，文字用 `text-primary-foreground`。勾选用 `bg-accent`，键盘焦点用 `ring-ring`，两者跟随 `--cn-primary`。
- 菜单、弹窗、常态卡片和悬停卡片分别使用 `--cn-shadow-popover`、`--cn-shadow-modal`、`--cn-sheet-shadow` 和 `--cn-shadow-card-hover`。选中及键盘聚焦用绿色边界和淡绿外圈，不改变卡片尺寸。
- [NOTE_COLORS](src/lib/notes.ts) 维护 12 种颜色的 ID、名称和顺序。使用 `getNoteSurface(id)` 取得 `var(--cn-paper-<id>)`，未知值回退到 `default`。卡片、弹窗、创建栏、调色板、搜索共用这套颜色。调色只改 CSS，保持 Markdown 中的颜色 ID 稳定。

## 3. 排版、尺寸、圆角与层级规范

### 排版

正文使用 `--cn-font`（系统字体，中文优先苹方），代码与键帽使用 `--cn-mono`。

| 角色 | 字号 / 字重 | 行高或细节 |
| --- | --- | --- |
| 品牌名、路由标题 | 18px / 650、19px / 620 | 单行，长路由标题省略 |
| 三栏标题、正文 | 30px / 640、16px / 400 | 46px、约 31px，段间距 16px |
| 卡片标题、正文 | 17px / 610、14px / 400 | 均为 24px，标题右侧给置顶图标留位 |
| 导航、分区标题 | 14px / 440、14px / 600 | 导航选中加粗至 600 |
| 创建栏占位、搜索、菜单 | 14px、14px、13px | 辅助操作降低文字对比度 |
| 标签与提醒、元数据 | 12px | 标签和提醒高 23px |

### 布局尺寸与间距
- **窗口**：默认 `1340 × 860`，最小 `820 × 560`（`src-tauri/tauri.conf.json`）
- **顶栏**高 64px。左侧给原生红黄绿按钮留位，保留拖动区。中间显示路由标题与三段视图切换，右侧是搜索、刷新和设置。
- **侧栏**展开 196px、折叠 72px，导航高 39px。品牌标志下方用绿色新建按钮，库名在底部。
- **三栏**中栏宽度随窗口从 222px 变化到 306px，窗口宽度不超过 960px 时收至 210px。条目由标题、单行摘要和元数据组成。当前文档淡绿底，键盘焦点用描边，多选用勾选标记。
- **阅读区**左右留白随窗口调整，正文最宽 760px。依次展示标题、时间与标签、附件、Markdown 或清单、文件信息。底栏固定，工具浮层向上展开。附件按原始尺寸居中，大图等比缩小至栏宽以内，高度最多为窗口的 56%。目录和正文分别滚动，切换笔记不抢键盘焦点。
- **编辑**三栏直接编辑，右下角可单独阅读。网格和列表沿用详情弹窗。创建栏、详情弹窗和单列列表最宽 600px。三栏创建栏收起时使用紧凑样式，展开时浮在内容上方。
- **瀑布流网格**：单列宽 `240px`，列间距/行间距 `16px`，列数 `1–5`（由 `ResizeObserver` 动态计算）
- **图标按钮**：常规 `34px`（`icon`）、小号 `26px`（`icon-sm`）、大号 `44px`（`icon-lg`）

### 圆角规范

- 卡片、展开的创建栏和浮层用 `--cn-radius-panel`（13px）。卡片内容上留 17px、左右各 18px，图片顶部跟随卡片圆角。
- 详情、确认、快捷键和标签弹窗用 `--cn-radius-modal`（16px）。
- 搜索、收起的创建栏、导航选中底和菜单项用 `--cn-radius-pill`。导航底色左右内缩 12px、上下 2px，保留整行点击范围。
- 按钮和输入框用 `rounded-lg`，标签用 `rounded-md`，复选框为 16px 方形、6px 圆角。色块与多选圆点保持正圆。

### Z-Index 层级约定
- `4–5`：卡片内悬浮控件（pin / select）
- `15`：创建栏（`.cn-composer-wrap`，三栏展开时为 80）
- `25`：顶栏（`.cn-header`）
- `35`：打开 Popover 的卡片（`.cn-card.has-popover`）
- `45`：折叠侧边栏悬停浮层（`.cn-sidebar.is-hover-overlay`）
- `80`：Popover 浮层（`.cn-popover`）
- `100`：常规弹窗遮罩（`.cn-modal-backdrop`）
- `120`：左下角 Snackbar（`.cn-snackbar`）
- `140`：二次确认弹窗遮罩（`.cn-modal-backdrop--confirm`）

---

## 4. 图标与组件体系

- **通用图标**由彩色矢量母版导出。网页通过 `index.html` 声明 `/favicon.png` 和 `/favicon.svg`，并在站点根路径提供 `/favicon.ico`。应用挂载后移除静态声明，保留当前主题的两种尺寸。项目文档用 `assets/logo.png`。
- **应用图标**：macOS 桌面固定使用图 1 的黑底珍珠白乌鸦。浏览器标签页的 16px 和 32px 图标跟随应用内主题，深色使用图 1，浅色使用图 4 的透明底彩色乌鸦。
- **侧栏品牌**通过 `--cn-brand-icon` 切换透明的「乌鸦停驻便签」标志。浅色用墨黑乌鸦、暖米色便签和绿色折角，深色用象牙白乌鸦、浅暖色便签和绿色折角。标志 27 × 27px，与 Crow Note 相隔 7px。底部显示库名，悬停显示完整路径。
- **导航与空状态**：侧栏「全部笔记」使用 `FileText`。首页空状态使用 `crow-mono.svg` 作为 96px 的 CSS 蒙版，以 `--cn-text-muted` 填充，透明度为 35%。其他路由沿用对应的 Lucide 图标。
- **矢量资源**：`assets/brand/` 下的 `crow-perched-light.svg` 和 `crow-perched-dark.svg` 是侧栏正式 Logo，均采用 200 × 200 画布和相同的乌鸦、便签、绿色折角结构。`crow-mono.svg` 仍以 `currentColor` 填充，作为空状态单色剪影使用。
- **资源导出**：在 macOS 安装项目依赖后，从仓库根目录运行 `bash assets/brand/export.sh`。脚本将彩色和珍珠白矢量稿分别导出为同目录的 `crow-color.png` 和 `crow-pearl.png`（2000 × 2000 透明底）。深色侧栏的 `public/crow-dark.png` 由 `crow-pearl.svg` 导出。浅色侧栏、浏览器标签页和桌面图标沿用 `originals/` 中的原图，`crow-app.svg` 控制黑底图标的圆角与留白。详见[品牌图标使用指南](assets/brand/README.md)。
- **图标库**：统一使用 `lucide-react`，常用尺寸为 `10–13px`（胶囊/内联小图标）、`14–16px`（卡片/弹窗/菜单工具栏）、`18–20px`（顶栏/侧边栏主图标）、`96px`（`strokeWidth={1.1}` 空状态占位图标）。
- **核心交互模式**：
  - 浮层关闭：点击外部或按 `Esc` 关闭；Popover 优先级高于外层创建栏/详情（先按 `Esc` 关 Popover，再按 `Esc` 关容器）。
  - 危险操作：删除标签、永久删除单条记事、清空回收站均必须复用 `ConfirmDialog` 并设置 `destructive`。
  - 反馈提示：可逆状态变更（归档、移至回收站、批量变更）须通过 `showToast(msg, undo)` 弹出 Snackbar。

---

## 5. 全局与编辑器快捷键契约

| 作用域 | 快捷键 | 行为 | 所在源码 |
| :--- | :--- | :--- | :--- |
| 全局 | `⌘/` 或 `?`（非编辑态） | 打开/关闭快捷键帮助弹窗 | `App.tsx` |
| 全局 | `⌘K` / `Ctrl+K` | 进入搜索并聚焦搜索框 | `AppHeader.tsx` |
| 列表态（非弹窗） | `⌘G` / `Ctrl+G` | 切换网格 / 列表，三栏进入网格 | `App.tsx` |
| 列表态（非输入） | `⌘A` / `Ctrl+A` | 全选 / 取消全选当前可见记事 | `App.tsx` |
| 全局（无弹窗） | `⌘N` / `Ctrl+N` | 新建笔记 | `App.tsx` |
| 列表态（非输入） | `c` / `l` | 打开创建栏（普通记事 / 清单记事） | `App.tsx` |
| 列表态（非输入） | `/` | 进入搜索并聚焦搜索框 | `App.tsx` |
| 列表态（非输入） | `j` / `k` | 焦点移至下一条 / 上一条记事 | `App.tsx` |
| 列表态（非输入） | `Shift + j / k` | 在当前分区内上下移动聚焦记事顺序 | `App.tsx` |
| 列表态（非输入） | `Enter` | 打开聚焦记事详情弹窗 | `App.tsx` |
| 列表态（非输入） | `x` | 切换聚焦记事选中态 | `App.tsx` |
| 列表态（非输入） | `f` | 置顶 / 取消置顶（多选或聚焦记事） | `App.tsx` |
| 列表态（非输入） | `e` | 归档 / 取消归档（多选或聚焦记事） | `App.tsx` |
| 列表态（非输入） | `#` / `Delete` / `Backspace` | 移至回收站（多选或聚焦记事） | `App.tsx` |
| 列表态（非输入） | `Esc` | 依次取消多选 → 取消卡片聚焦 → 退出搜索 | `App.tsx` |
| 编辑器（创建栏/详情） | `Esc` / `⌘Enter` | 关闭浮层或保存并结束编辑，三栏保留正文 | `NoteComposer.tsx`, `NoteModal.tsx` |
| 编辑器（创建栏/详情） | `⌘⇧8` / `⌘⇧9` | 切换清单模式与普通 Markdown 模式 | `NoteComposer.tsx`, `NoteModal.tsx` |
| 编辑器（创建栏/详情） | `⌥F10` / `⌘⌥T` | 焦点移至工具栏首个可用按钮 | `NoteComposer.tsx`, `NoteModal.tsx` |
| 富文本编辑器 | `⌘B` / `⌘I` / `⌘U` | 粗体 / 斜体 / 下划线 | `NoteMilkdown.tsx`（含 Crepe 内置） |
| 富文本编辑器 | `⌘⌥0` / `⌘⌥1` / `⌘⌥2` | 普通文本 / 1 级标题 / 2 级标题 | `NoteMilkdown.tsx` |
| 富文本编辑器 | `⌘]` / `⌘[` / `⌘\` | 缩进 / 减少缩进 / 清除格式 | `NoteMilkdown.tsx` |
| 清单编辑器 | `⌘O` / `⌘P` | 焦点移至下一项 / 上一项 | `ChecklistEditor.tsx` |
| 清单编辑器 | `⌘⇧O` / `⌘⇧P` | 上下移动未完成清单项 | `ChecklistEditor.tsx` |
| 清单编辑器 | `Enter` / 空行 `Backspace` / `↑` `↓` | 插入新项 / 删除空项 / 上下切换焦点 | `ChecklistEditor.tsx` |
