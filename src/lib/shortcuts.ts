interface ShortcutGroup {
  title: string
  items: { keys: string; desc: string }[]
}

export function formatShortcut(text: string) {
  if (/Mac|iPhone|iPad|iPod/.test(navigator.platform)) return text
  return text.replaceAll('⌘ ', 'Ctrl ').replaceAll('⌘', 'Ctrl+')
    .replaceAll('⌥', 'Alt+').replaceAll('Option', 'Alt')
}

export const SHORTCUT_GROUPS: ShortcutGroup[] = [
  {
    title: '导航',
    items: [
      { keys: '↑ / ↓ / Home / End', desc: '在侧栏、目录、卡片或菜单中定位' },
      { keys: '↓ / ↑', desc: '从搜索框转到第一条或最后一条结果' },
      { keys: 'j / k', desc: '转到下一条或上一条笔记' },
      { keys: 'Enter', desc: '打开卡片或列表文档' },
      { keys: 'Shift + j / k', desc: '默认排序下调整分区内的笔记顺序' },
      { keys: '← / →', desc: '聚焦分隔线后调整侧栏或目录宽度' },
    ],
  },
  {
    title: '应用',
    items: [
      { keys: 'c', desc: '聚焦输入卡片或新建文档' },
      { keys: '⌘ + n', desc: '保存当前卡片，开始新笔记' },
      { keys: 'l', desc: '新建任务列表' },
      { keys: '/, ⌘ + k', desc: '搜索笔记' },
      { keys: '⌘ + a', desc: '全选或取消全选' },
      { keys: '⌘ + ,', desc: '打开设置' },
      { keys: '?, ⌘ + /', desc: '查看快捷键' },
    ],
  },
  {
    title: '操作',
    items: [
      { keys: 'F2', desc: '编辑当前卡片' },
      { keys: 'e', desc: '归档或取消归档，支持多选' },
      { keys: '#, Delete, Backspace', desc: '移至回收站' },
      { keys: 'f', desc: '置顶或取消置顶，支持多选' },
      { keys: 'x', desc: '选中或取消选中当前笔记' },
      { keys: 'Shift + 拖动', desc: '保留已选卡片，继续框选' },
      { keys: '⌘ + g', desc: '切换卡片与列表' },
      { keys: 'Esc', desc: '依次退出多选、卡片聚焦和搜索' },
    ],
  },
  {
    title: '清单',
    items: [
      { keys: '空格', desc: '勾选或取消聚焦的任务' },
      { keys: '↑ / ↓', desc: '在任务之间移动' },
      { keys: 'Enter / Backspace', desc: '新建任务或退出空任务' },
      { keys: '⌘ + o / p', desc: '下一项或上一项' },
      { keys: '⌘ + Shift + o / p', desc: '下移或上移任务' },
    ],
  },
  {
    title: '编辑器',
    items: [
      { keys: 'Esc', desc: '关闭最上层菜单或保存并结束编辑' },
      { keys: '/', desc: '空段落中快捷插入，↑ ↓ 选择，Enter 确认' },
      { keys: '⌘ + s', desc: '立即保存，不离开编辑器' },
      { keys: '⌘ + Enter', desc: '结束编辑，新建卡片时继续写下一篇' },
      { keys: '⌘ + Shift + 8 / 9', desc: '切换任务列表' },
      { keys: '⌘ + ] / [', desc: '增加或减少列表缩进' },
      { keys: '⌘ + b', desc: '粗体' },
      { keys: '⌘ + i', desc: '斜体' },
      { keys: '⌘ + u', desc: '加下划线' },
      { keys: '⌘ + Option + 0', desc: '普通文本' },
      { keys: '⌘ + Option + 1', desc: '1 级标题' },
      { keys: '⌘ + Option + 2', desc: '2 级标题' },
      { keys: '⌘ + \\', desc: '清除格式' },
      { keys: 'Option + F10, ⌘ + Option + t', desc: '将焦点移到工具栏' },
    ],
  },
]

// A portalled menu can be visible for a frame before it receives focus.
// During that frame Escape still belongs to it, not to the editor behind it.
export function textSelectionIn(element: Element) {
  const selection = window.getSelection()
  if (selection && !selection.isCollapsed && selection.containsNode(element, true)) return selection
}

export function isEditorMenuTarget(target: EventTarget | null) {
  return target instanceof Element && !!target.closest('.cn-popover, .cn-markdown [aria-expanded="true"]')
}

export function isComposing(event: KeyboardEvent): boolean {
  // WebKit can clear isComposing before the keydown that commits the candidate.
  return event.isComposing || event.keyCode === 229
}

export function hasPrimaryModifier(event: KeyboardEvent): boolean {
  return event.metaKey || event.ctrlKey
}

export type ComposerCommand = 'save' | 'close' | 'new'

export function composerShortcut(event: KeyboardEvent): ComposerCommand | undefined {
  if (!hasPrimaryModifier(event) || event.altKey || event.shiftKey) return
  if (event.code === 'KeyS') return 'save'
  if (event.code === 'KeyN') return 'new'
  if (event.key === 'Enter') return 'close'
}

export function isTaskShortcut(event: KeyboardEvent) {
  return hasPrimaryModifier(event) && event.shiftKey && !event.altKey
    && (event.code === 'Digit8' || event.code === 'Digit9')
    && !(event.target instanceof Element && event.target.closest('.cm-editor'))
}

export function settingsShortcut(event: KeyboardEvent) {
  if (!hasPrimaryModifier(event) || event.altKey || event.shiftKey) return
  if (event.code === 'Slash' || event.key === '/') return 'shortcuts'
  if (event.code === 'Comma' || event.key === ',') return 'general'
}

export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true
  return target.isContentEditable || Boolean(target.closest('.ProseMirror, [role="checkbox"]'))
}

export function focusToolbarFirstButton(container: HTMLElement | null): boolean {
  if (!container) return false
  const btn = container.querySelector<HTMLButtonElement>('.cn-format-bar button:enabled') ??
    container.querySelector<HTMLButtonElement>('.cn-note-toolbar button:enabled')
  if (!btn) return false
  btn.focus()
  return true
}
