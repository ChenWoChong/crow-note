# DESIGN.md — 视觉 Token、组件规范与交互契约

> 本文档从 `src/styles/app.css`、`src/lib/notes.ts` 与 `src/lib/shortcuts.ts` 提取当前视觉与交互契约。后续所有 UI 开发必须复用本文档定义的语义化 Token 与现有组件体系。

---

## 1. 强制视觉约束

1. **禁止引入第二套 UI 库 / CSS 框架**：当前界面仅使用原生 CSS（`src/styles/app.css`）、`lucide-react` 图标与 `@milkdown/crepe` 富文本编辑器；严禁未经允许引入 Tailwind、Ant Design、MUI、shadcn/Radix 等额外 UI 套件。
2. **严禁新增硬编码色值**：所有新增样式必须引用 `:root` / `:root[data-theme='dark']` 下的 `--cn-*` 语义化变量（或通过 `NOTE_COLORS` 查询卡片表面色）。若现有 Token 无法覆盖新语义（如报错红、成功绿、品牌黄），必须先在 `:root` 与暗黑模式下成对补充语义 Token，再在选择器中引用。
3. **类名前缀统一**：全部自定义样式类与 CSS 变量统一使用 `cn-` / `--cn-` 前缀。
4. **窗口拖动区兼容 macOS Overlay 标题栏**：顶部 Header（`64px`）左侧须保留 `76px` 左内边距以避让 macOS 红绿灯按钮，并维持 `data-tauri-drag-region` 可拖拽区域。

---

## 2. 语义化颜色 Token 与暗黑模式映射

### 2.1 应用级 Token（`src/styles/app.css`）
| 语义 Token | 浅色模式 (`:root`) | 深色模式 (`[data-theme='dark']`) | 用途 |
| :--- | :--- | :--- | :--- |
| `--cn-brand-icon` | `url('/crow.png')` | `url('/crow-dark.png')` | 首页顶栏的透明主题图标 |
| `--cn-bg` | `#ffffff` | `#202124` | 页面/顶栏/侧边栏主背景 |
| `--cn-surface` | `#ffffff` | `#2d2e30` | 浮层、弹窗、搜索探索卡片表面 |
| `--cn-search-bg` | `#f1f3f4` | `rgba(241, 243, 244, 0.24)` | 搜索框默认背景 |
| `--cn-search-focus-bg` | `#ffffff` | `#303134` | 搜索框聚焦背景 |
| `--cn-text` | `#202124` | `#e8eaed` | 主文字、卡片标题与正文 |
| `--cn-text-secondary` | `#5f6368` | `#9aa0a6` | 次级文字、图标默认色、元数据 |
| `--cn-text-muted` | `#80868b` | `#80868b` | 弱化提示、空态图标、页脚 |
| `--cn-border` | `#e0e0e0` | `#5f6368` | 卡片、弹窗、创建栏描边 |
| `--cn-divider` | `#dadce0` | `#3c4043` | 顶栏底线、分割线、快捷键边框 |
| `--cn-hover` | `rgba(60, 64, 67, 0.08)` | `rgba(232, 234, 237, 0.08)` | 图标按钮/导航/菜单悬停底色 |
| `--cn-pill-active` | `#eeedfa` | `#353451` | 左侧导航选中态蓝紫色胶囊背景 |
| `--cn-pill-active-text` | `#48438a` | `#d9d6ff` | 左侧导航选中态文字与图标色 |
| `--cn-chip-bg` | `rgba(0, 0, 0, 0.08)` | `rgba(255, 255, 255, 0.12)` | 标签/提醒/搜索筛选胶囊底色 |
| `--cn-reminder-overdue-bg` | `rgba(217, 48, 37, 0.12)` | `rgba(242, 139, 130, 0.18)` | 已到期提醒胶囊背景色 |
| `--cn-reminder-overdue-text` | `#b31412` | `#f28b82` | 已到期提醒胶囊文字与图标色 |
| `--cn-link` | `#1a73e8` | `#8ab4f8` | 强调链接、主确认按钮、键盘聚焦环 |
| `--cn-shadow-composer` | `0 1px 2px 0 rgba(60,64,67,.3), 0 2px 6px 2px rgba(60,64,67,.15)` | `0 1px 2px 0 rgba(0,0,0,.6), 0 2px 6px 2px rgba(0,0,0,.3)` | 创建栏阴影 |
| `--cn-shadow-card-hover` | `0 1px 2px 0 rgba(60,64,67,.3), 0 1px 3px 1px rgba(60,64,67,.15)` | `0 1px 2px 0 rgba(0,0,0,.6), 0 1px 3px 1px rgba(0,0,0,.3)` | 卡片悬停阴影 |
| `--cn-shadow-popover` | `0 1px 2px 0 rgba(60,64,67,.3), 0 2px 6px 2px rgba(60,64,67,.15)` | `0 1px 2px 0 rgba(0,0,0,.6), 0 2px 6px 2px rgba(0,0,0,.3)` | 弹出菜单/调色板阴影 |
| `--cn-shadow-modal` | `0 1px 3px 0 rgba(60,64,67,.3), 0 4px 8px 3px rgba(60,64,67,.15)` | `0 4px 16px rgba(0,0,0,.55)` | 弹窗对话框阴影 |
| `--cn-code-bg` | `var(--cn-search-bg)` | `var(--cn-surface)` | 编辑器代码块与行号底色 |
| `--cn-text-selection` | 链接色 22% | 链接色 32% | 文字选区 |

> Milkdown Crepe 编辑器在 `.cn-milkdown-host .milkdown` 内同步维护了 `--crepe-color-*` 与 `--crepe-font-*` 覆盖 Token。`--crepe-color-secondary` 和 `--crepe-color-on-secondary` 直接引用导航选中态的背景与文字 Token。

### 2.2 12 色记事表面调色板（`NOTE_COLORS` in `src/lib/notes.ts`）
| ID | 中文名 | 浅色背景 / 边框 | 深色背景 / 边框 |
| :--- | :--- | :--- | :--- |
| `default` | 默认 | `#ffffff` / `#e0e0e0` | `#202124` / `#5f6368` |
| `coral` | 珊瑚红 | `#faafa8` | `#77172e` |
| `peach` | 桃色 | `#f39f76` | `#692b17` |
| `sand` | 沙色 | `#fff8b8` | `#7c4a03` |
| `mint` | 薄荷绿 | `#e2f6d3` | `#264d3b` |
| `sage` | 鼠尾草绿 | `#b4ddd3` | `#0c625d` |
| `fog` | 雾色 | `#d4e4ed` | `#256377` |
| `storm` | 暴风蓝 | `#aeccdc` | `#284255` |
| `dusk` | 暮光紫 | `#d3bfdb` | `#472e5b` |
| `blossom` | 花朵粉 | `#f6e2dd` | `#6c394f` |
| `clay` | 陶土棕 | `#e9e3d4` | `#4b443a` |
| `chalk` | 粉笔灰 | `#efeff1` | `#232427` |

### 2.3 现状硬编码色值清单（历史遗留，后续修改建议逐步抽为 Token）
- Snackbar 撤销强调黄：`#fbbc04`、搜索高亮 `rgba(251, 188, 4, 0.42)`
- 危险/错误红：`#d93025`（危险操作按钮）、`#b31412` + `rgba(217, 48, 37, 0.1)`（顶部错误横幅）
- Snackbar 底色：`#323232` / 文字 `#ffffff`
- 搜索类型磁贴蓝：浅色 `#e8f0fe`（hover `#d2e3fc`）/ 文字 `#1967d2`；深色 `rgba(138, 180, 248, 0.14)`（hover `0.22`）/ 文字 `#8ab4f8`

---

## 3. 排版、尺寸、圆角与层级规范

### 字体族
- **正文字体 (`--cn-font`)**：`-apple-system, BlinkMacSystemFont, 'PingFang SC', 'Helvetica Neue', Arial, sans-serif`
- **等宽字体 (`--cn-mono`)**：`'SF Mono', ui-monospace, Menlo, Monaco, Consolas, monospace`

### 字号阶梯
| 角色 | 字号 / 字重 / 行高 | 典型元素 |
| :--- | :--- | :--- |
| 首页品牌名 Crow Note | `20px` / `500` | `.cn-brand-title` |
| 路由标题 | `22px` / `400` | `.cn-route-title` |
| 弹窗标题 / H1 / 空态文案 | `20px` / `500` (标题) / `400` (空态) | `.cn-note-title-input--modal`, `.ProseMirror h1`, `.cn-empty-text` |
| 弹窗页眉 / 选中计数 | `18px` / `500` | `.cn-shortcuts-header`, `.cn-selection-count` |
| 确认框标题 / H2 | `17px` / `500` | `.cn-confirm-title`, `.ProseMirror h2` |
| 卡片标题 / 创建栏标题 | `16px` / `500` / `22-24px` | `.cn-card-title`, `.cn-note-title-input` |
| 搜索输入 / 创建栏占位 | `15px` / `400-500` | `.cn-search-input`, `.cn-composer-placeholder` |
| 正文 / 导航 / 清单 / 按钮 | `14px` / `400-500` / `20-22px` | `.cn-card-body`, `.cn-nav-item`, `.cn-checklist-input`, `.cn-snackbar` |
| 菜单项 / 弹窗提示 / 快捷键项 | `13px` / `400-500` | `.cn-menu-item`, `.cn-popover-title`, `.cn-shortcut-item-row` |
| 元数据 / 筛选胶囊 / 链接主机 | `12px` / `400-500` | `.cn-modal-meta`, `.cn-search-chip`, `.cn-vault-pill` |
| 分区标题 / 卡片胶囊 / 链接路径 | `11px` / `500` | `.cn-section-heading`, `.cn-chip`, `.cn-link-preview-url` |

### 布局尺寸与间距
- **窗口**：默认 `1340 × 860`，最小 `820 × 560`（`src-tauri/tauri.conf.json`）
- **顶栏 Header**：高 `64px`，内边距 `8px 16px 8px 76px`，右侧操作按钮随窗口宽度在 `34–44px` 间调整。
- **搜索框**高 `46px`，与创建栏共用 `600px` 最大宽度。桌面首页两栏沿主内容区中线对齐，随侧栏一起移动。进入搜索后，若可用宽度不足 `400px`，搜索框向左扩展，给筛选条件和输入框留出空间，与左侧标题至少间隔 `12px`。
- **侧边栏 Sidebar**：展开 `280px`，折叠 `72px`，导航项高 `48px`
- **主内容区**：内边距 `28px 24px 80px`，容器最大宽 `1264px`
- **创建栏 & 详情弹窗 & 列表视图**：最大宽 `600px`
- **瀑布流网格**：单列宽 `240px`，列间距/行间距 `16px`，列数 `1–5`（由 `ResizeObserver` 动态计算）
- **图标按钮**：常规 `34px`（`.cn-icon-btn`）、小号 `26px`（`--sm`）、大号 `44px`（`--lg`）

### 圆角规范
- `50%` / `999px`：图标按钮、颜色圆点、选中圆点、折叠导航项、库名胶囊
- `0 25px 25px 0`：展开态侧边栏导航项
- `12px` / `13px`：标签/提醒/搜索筛选胶囊
- `8px`：卡片、创建栏、详情弹窗、确认框、快捷键框、搜索框、Popover
- `4px`：文字按钮（关闭/对话按钮）、格式栏按钮、快捷键 `<kbd>`、Snackbar、修改标签弹窗

### Z-Index 层级约定
- `4–5`：卡片内悬浮控件（pin / select）
- `15`：创建栏（`.cn-composer-wrap`）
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
- **首页顶栏**通过 `--cn-brand-icon` 切换透明标志。浅色使用图 4，深色使用图 1 的珍珠白矢量透明版。标志为 `36 × 36px`，与品牌名 Crow Note 相隔 `8px`。品牌名保持单行，首页左侧区域最大宽度为 `204px`。右侧默认笔记库显示「默认库」，自选库显示目录名，悬停显示完整路径。
- **导航与空状态**：侧栏「记事」使用 `StickyNote`。首页空状态使用 `crow-mono.svg` 作为 96px 的 CSS 蒙版，以 `--cn-text-muted` 填充，透明度为 35%。其他路由沿用对应的 Lucide 图标。
- **矢量资源**：`assets/brand/` 下的 `crow-master.svg`（彩色）和 `crow-pearl.svg`（珍珠白）均为独立矢量稿。两者采用相同的 2000 × 2000 画布和外轮廓，改动轮廓时同步核对两份路径。`crow-mono.svg` 以 `currentColor` 填充，眼睛、鸟喙与羽毛分界镂空，适用于内联 SVG 或 CSS 蒙版。
- **资源导出**：在 macOS 安装项目依赖后，从仓库根目录运行 `bash assets/brand/export.sh`。脚本将彩色和珍珠白矢量稿分别导出为同目录的 `crow-color.png` 和 `crow-pearl.png`（2000 × 2000 透明底）。深色顶栏的 `public/crow-dark.png` 由 `crow-pearl.svg` 导出。浅色顶栏、浏览器标签页和桌面图标沿用 `originals/` 中的原图，`crow-app.svg` 控制黑底图标的圆角与留白。详见[品牌图标使用指南](assets/brand/README.md)。
- **图标库**：统一使用 `lucide-react`，常用尺寸为 `10–13px`（胶囊/内联小图标）、`14–16px`（卡片/弹窗/菜单工具栏）、`18–20px`（顶栏/侧边栏主图标）、`96px`（`strokeWidth={1.1}` 空状态占位图标）。
- **控件反馈** 采用 `--cn-link` 焦点环，高亮开关和调色板勾选采用导航选中色。按压、聚焦不改变布局，系统要求减少动态效果时关闭桌面过渡动画。
- **核心交互模式**：
  - 浮层关闭：点击外部或按 `Esc` 关闭；Popover 优先级高于外层创建栏/弹窗（先按 `Esc` 关 Popover，再按 `Esc` 关容器）。设置与更多菜单支持 ↑/↓ 和 Home/End，调色板可用四向键，标签选择器可用 ↑/↓。按 Esc 后归还触发按钮焦点。
  - 危险操作：删除标签、永久删除单条记事、清空回收站均必须复用 `ConfirmDialog` 并设置 `destructive`。
  - 反馈提示：可逆状态变更（归档、移至回收站、批量变更）须通过 `showToast(msg, undo)` 弹出 Snackbar。

---

## 5. 全局与编辑器快捷键契约

| 作用域 | 快捷键 | 行为 | 所在源码 |
| :--- | :--- | :--- | :--- |
| 全局 | `⌘/` 或 `?`（非编辑态） | 打开/关闭快捷键帮助弹窗 | `App.tsx` |
| 全局 | `⌘K` / `Ctrl+K` | 进入搜索并聚焦搜索框 | `AppHeader.tsx` |
| 列表态（非弹窗） | `⌘G` / `Ctrl+G` | 切换网格 / 列表视图 | `App.tsx` |
| 列表态（非输入） | `⌘A` / `Ctrl+A` | 全选 / 取消全选当前可见记事 | `App.tsx` |
| 列表态（非输入） | `c` / `l` | 打开创建栏（普通记事 / 清单记事） | `App.tsx` |
| 列表态（非输入） | `/` | 进入搜索并聚焦搜索框 | `App.tsx` |
| 侧边栏 | `↓` / `↑`、`Home` / `End` | 临时展开并在导航项或首尾间移动焦点，Enter 打开 | `AppSidebar.tsx` |
| 列表态（非输入） | `j` / `k` 或 `↓` / `↑` | 移至下一条 / 上一条记事，方向键保留控件自身操作 | `App.tsx` |
| 列表态（非输入） | `Shift + j / k` | 在当前分区内上下移动聚焦记事顺序 | `App.tsx` |
| 列表态（非输入） | `Enter` | 打开聚焦记事详情弹窗 | `App.tsx` |
| 列表态（非输入） | `x` | 切换聚焦记事选中态 | `App.tsx` |
| 列表态（非输入） | `f` | 置顶 / 取消置顶（多选或聚焦记事） | `App.tsx` |
| 列表态（非输入） | `e` | 归档 / 取消归档（多选或聚焦记事） | `App.tsx` |
| 列表态（非输入） | `#` / `Delete` / `Backspace` | 移至回收站（多选或聚焦记事） | `App.tsx` |
| 列表态（非输入） | `Esc` | 依次取消多选 → 取消卡片聚焦 → 退出搜索 | `App.tsx` |
| 编辑器（创建栏/弹窗） | `Esc` / `⌘Enter` | 关闭 Popover 或保存并关闭编辑器 | `NoteComposer.tsx`, `NoteModal.tsx` |
| 编辑器（创建栏/弹窗） | `⌘⇧8` / `⌘⇧9` | 切换清单模式与普通 Markdown 模式 | `NoteComposer.tsx`, `NoteModal.tsx` |
| 编辑器（创建栏/弹窗） | `⌥F10` / `⌘⌥T` | 焦点移至工具栏首个可用按钮 | `NoteComposer.tsx`, `NoteModal.tsx` |
| 富文本编辑器 | `⌘B` / `⌘I` / `⌘U` | 粗体 / 斜体 / 下划线 | `NoteMilkdown.tsx`（含 Crepe 内置） |
| 富文本编辑器 | `⌘⌥0` / `⌘⌥1` / `⌘⌥2` | 普通文本 / 1 级标题 / 2 级标题 | `NoteMilkdown.tsx` |
| 富文本编辑器 | `⌘]` / `⌘[` / `⌘\` | 缩进 / 减少缩进 / 清除格式 | `NoteMilkdown.tsx` |
| 清单编辑器 | `⌘O` / `⌘P` | 焦点移至下一项 / 上一项 | `ChecklistEditor.tsx` |
| 清单编辑器 | `⌘⇧O` / `⌘⇧P` | 上下移动未完成清单项 | `ChecklistEditor.tsx` |
| 清单编辑器 | `Enter` / 空行 `Backspace` / `↑` `↓` | 插入新项 / 删除空项 / 上下切换焦点 | `ChecklistEditor.tsx` |

## 6. iPhone 触控规范

- 独立的 `.cn-ios` 单栏壳共用本文件的字体、调色板、文本、控件和品牌资源。移动样式收在 `app.css` 的 iPhone 区段。浅深成对的 `--cn-ios-canvas` 用于时间流，`--cn-ios-accent` 和派生的 `--cn-ios-tint` 用于标签与选中反馈，`--cn-ios-primary` / `--cn-ios-on-primary` 用于主操作，`--cn-ios-line`、`--cn-ios-scrim`、`--cn-ios-shadow`、`--cn-ios-card-shadow` 用于分隔与层级。
- 设备安全区随方向计算。触控目标至少 44 × 44 pt，菜单行至少 50 pt。输入控件至少 16px，卡片标题最多两行，正文预览最多七行，详情保留全文。系统开启减少动态效果时缩短动效。
- 短按高亮，关键动作转给 UIKit 触觉反馈。底部面板可下拉标题、点遮罩、关闭按钮或按 Esc 收起。破坏性操作另经共用的 ConfirmDialog 确认。所有手势都有显式按钮入口。
