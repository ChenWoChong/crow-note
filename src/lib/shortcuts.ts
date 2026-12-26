export interface ShortcutItem {
  keys: string
  desc: string
}

export interface ShortcutGroup {
  title: string
  items: ShortcutItem[]
}

export const SHORTCUT_GROUPS: ShortcutGroup[] = [
  {
    title: '导航',
    items: [
      { keys: 'j / k', desc: '转到下一条/上一条记事' },
      { keys: 'Enter', desc: '展开或收起历史卡片，列表打开文档' },
      { keys: 'Shift + j / k', desc: '将记事移至下一个/上一个位置' },
      { keys: '⌘ + o / p', desc: '转至下一个/上一个清单项' },
      { keys: '⌘ + Shift + o / p', desc: '将清单项移至下一个/上一个位置' },
    ],
  },
  {
    title: '应用',
    items: [
      { keys: 'c', desc: '聚焦输入卡片或新建文档' },
      { keys: '⌘ + n', desc: '保存当前卡片，开始新笔记' },
      { keys: 'l', desc: '创建新清单' },
      { keys: '/, ⌘ + k', desc: '搜索记事' },
      { keys: '⌘ + a', desc: '选择所有记事' },
      { keys: '?, ⌘ + /', desc: '打开键盘快捷键帮助' },
    ],
  },
  {
    title: '操作',
    items: [
      { keys: 'e', desc: '将记事归档' },
      { keys: '#, Delete, Backspace', desc: '将记事移到回收站' },
      { keys: 'f', desc: '置顶或取消置顶记事' },
      { keys: 'x', desc: '选择记事' },
      { keys: '⌘ + g', desc: '切换卡片与列表' },
    ],
  },
  {
    title: '编辑器',
    items: [
      { keys: 'Esc', desc: '关闭菜单、缩小或退出输入，保留草稿' },
      { keys: '⌘ + Enter / ⌘ + s', desc: '保存卡片并恢复上一张草稿，或保存列表文档' },
      { keys: '⌘ + Shift + 8 / 9', desc: '切换复选框' },
      { keys: '⌘ + ] / [', desc: '缩进/减少缩进列表项' },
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

export function isComposing(event: KeyboardEvent): boolean {
  // WebKit can clear isComposing before the keydown that commits the candidate.
  return event.isComposing || event.keyCode === 229
}

export function hasPrimaryModifier(event: KeyboardEvent): boolean {
  return event.metaKey || event.ctrlKey
}

export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true
  return target.isContentEditable || Boolean(target.closest('.ProseMirror, [role="checkbox"]'))
}

export function focusToolbarFirstButton(container: HTMLElement | null): boolean {
  if (!container) return false
  const btn = container.querySelector<HTMLButtonElement>(
    '.cn-note-toolbar button:not(:disabled), .cn-format-bar button:not(:disabled)',
  )
  if (!btn) return false
  btn.focus()
  return true
}
