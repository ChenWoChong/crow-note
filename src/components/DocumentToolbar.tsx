import {
  Bold, Check, CheckSquare, ChevronDown, CirclePlus, Code, CodeXml, Ellipsis, Eraser,
  FileCheck2, Image, IndentDecrease, IndentIncrease, Italic, Keyboard, Link, List,
  ListOrdered, Minus, Paperclip, Quote, Redo2, Strikethrough, Table2, Underline, Undo2,
  type LucideIcon,
} from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { isTextFormat } from '../lib/markdown'
import { getColorLabel, getNoteSurface } from '../lib/notes'
import { formatShortcut, hasPrimaryModifier, isComposing } from '../lib/shortcuts'
import type { EditorFormat, NoteEditorHandle, NoteFormatAction } from './NoteMilkdown'
import { Button } from './ui/button'

interface DocumentInfoProps {
  name: string
  color: string
  status: ReactNode
  saved?: boolean
  path?: string
}

export function DocumentInfo({ name, color, path, status, saved }: DocumentInfoProps) {
  return (
    <div className="cn-document-info">
      {color && color !== 'default' && (
        <span className="cn-paper-swatch" title={getColorLabel(color)}
          style={{ backgroundColor: getNoteSurface(color) }} />
      )}
      {name && <span className="cn-document-name" title={path || name}>{name}</span>}
      {status && <span className="cn-document-state">{status}{saved && <FileCheck2 size={15} />}</span>}
    </div>
  )
}

export function DocumentTitle({ title, readOnly, onChange, onEnter }: {
  title: string
  readOnly?: boolean
  onChange: (title: string) => void
  onEnter: () => void
}) {
  return (
    <div className="cn-document-title" data-title={title}>
      <textarea rows={1} className="cn-note-title-input" aria-label="标题" placeholder={readOnly ? '' : '标题'}
        value={title} readOnly={readOnly}
        onChange={event => onChange(event.target.value.replace(/[\r\n]+/g, ' '))}
        onKeyDown={event => {
          if (readOnly || event.key !== 'Enter' || isComposing(event.nativeEvent) || hasPrimaryModifier(event.nativeEvent)) return
          event.preventDefault()
          onEnter()
        }} />
    </div>
  )
}

export function DocumentStatus({ content, fileName, onOpenShortcuts }: {
  content: string
  fileName?: string
  onOpenShortcuts: () => void
}) {
  return (
    <div className="cn-document-status">
      <span title={fileName}>{content.replace(/\s/g, '').length} 字</span>
      <Button size="icon-lg" variant="ghost" title={formatShortcut('键盘快捷键 (⌘/)')} aria-label="键盘快捷键"
        onClick={onOpenShortcuts}>
        <Keyboard />
      </Button>
    </div>
  )
}

interface DocumentToolbarProps {
  editor: RefObject<NoteEditorHandle | null>
  format?: EditorFormat
  checklist: boolean
  onChecklist: () => void
  onImage: () => void
  onFile?: () => void
}

type Tool = {
  action: NoteFormatAction | 'undo' | 'redo' | 'link' | 'checklist' | 'image' | 'file'
  icon: LucideIcon
  title: string
  mark?: string
  disabled?: boolean
}
type Menu = 'insert' | 'heading' | 'overflow' | 'link'
const blocks = ['paragraph', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6'] as const
const codeBlock: Tool = { action: 'codeBlock', title: '代码块', icon: CodeXml, mark: 'code_block' }
const table: Tool = { action: 'table', title: '插入表格', icon: Table2 }
const divider: Tool = { action: 'divider', title: '分隔线', icon: Minus }
const link: Tool = { action: 'link', title: '插入链接', icon: Link, mark: 'link' }
const clear: Tool = { action: 'clearFormat', title: '清除格式 (⌘\\)', icon: Eraser }
const textTools: Tool[] = [
  { action: 'bold', title: '粗体 (⌘B)', icon: Bold, mark: 'strong' },
  { action: 'italic', title: '斜体 (⌘I)', icon: Italic, mark: 'emphasis' },
  { action: 'strike', title: '删除线', icon: Strikethrough, mark: 'strike_through' },
  { action: 'underline', title: '下划线 (⌘U)', icon: Underline, mark: 'underline' },
  { action: 'code', title: '行内代码', icon: Code, mark: 'inlineCode' },
]
const listTools: Tool[] = [
  { action: 'bullet', title: '无序列表', icon: List, mark: 'bullet_list' },
  { action: 'ordered', title: '有序列表', icon: ListOrdered, mark: 'ordered_list' },
  { action: 'indent', title: '增加缩进 (⌘])', icon: IndentIncrease },
  { action: 'outdent', title: '减少缩进 (⌘[)', icon: IndentDecrease },
]

export function DocumentToolbar({ editor, format, checklist, onChecklist, onImage, onFile }: DocumentToolbarProps) {
  const toolbar = useRef<HTMLDivElement>(null)
  const [menu, setMenu] = useState<Menu | null>(null)
  const [width, setWidth] = useState(0)
  const trigger = useRef<HTMLElement | null>(null)
  const panel = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const bar = toolbar.current
    if (!bar) return
    const observer = new ResizeObserver(() => {
      setWidth(bar.clientWidth)
      setMenu(current => current === 'overflow' ? null : current)
    })
    setWidth(bar.clientWidth)
    observer.observe(bar)
    return () => observer.disconnect()
  }, [])

  useLayoutEffect(() => {
    const popover = panel.current
    const button = trigger.current
    if (!popover || !button) return
    popover.style.left = Math.max(6, Math.min(button.offsetLeft, width - popover.offsetWidth - 8)) + 'px'
    if (menu !== 'link' && button.matches(':focus-visible')) {
      popover.querySelector('button')?.focus({ preventScroll: true })
    }
  }, [menu, width])

  useEffect(() => {
    if (!menu) return
    const outside = (event: Event) => {
      if (!toolbar.current?.contains(event.target as Node)) setMenu(null)
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || isComposing(event)) return
      event.preventDefault()
      event.stopPropagation()
      setMenu(null)
      trigger.current?.focus({ preventScroll: true })
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('focusin', outside)
    document.addEventListener('keydown', escape, true)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('focusin', outside)
      document.removeEventListener('keydown', escape, true)
    }
  }, [menu])

  const toggle = (button: HTMLElement, panel: Menu) => {
    trigger.current = button
    setMenu(menu === panel ? null : panel)
  }
  const run = (action: Tool['action']) => {
    setMenu(null)
    if (action === 'image') return onImage()
    if (action === 'file') return onFile?.()
    if (action === 'checklist') return onChecklist()
    if (action === 'link') return setMenu('link')
    const current = editor.current
    if (action === 'undo' || action === 'redo') current?.[action]()
    else current?.exec(action)
    current?.focus()
  }

  const tool = ({ action, icon: Icon, title, mark, disabled }: Tool, inMenu = false) => {
    const active = mark ? format?.marks.includes(mark) : action === 'checklist' ? checklist : undefined
    return (
      <Button key={action} size={inMenu ? 'sm' : 'icon'} variant="ghost"
        className={inMenu ? 'cn-menu-item' : 'cn-format-btn'} title={formatShortcut(title)} aria-label={formatShortcut(title)}
        aria-pressed={active} disabled={disabled || (format?.inCode && isTextFormat(action))}
        onClick={event => {
          if (!inMenu) trigger.current = event.currentTarget
          run(action)
        }}>
        <Icon size={16} />{inMenu && formatShortcut(title)}
      </Button>
    )
  }

  const files: Tool[] = [{ action: 'image', title: '添加图片', icon: Image }]
  if (onFile) files.push({ action: 'file', title: '添加附件', icon: Paperclip })
  const check: Tool = { action: 'checklist', title: checklist ? '隐藏复选框' : '显示复选框', icon: CheckSquare }
  const inserts = [...files, table, codeBlock, link, divider]
  const endTools: Tool[] = [check, link, { action: 'quote', title: '引用', icon: Quote, mark: 'blockquote' }, divider]
  // Keep one row even when the index and the sidebar are both wide.
  const overflow: Tool[] = []
  const group = (tools: Tool[], min: number, visible = 0) => {
    const count = width < min ? visible : tools.length
    overflow.push(...tools.slice(count))
    return count ? <div className="cn-format-group">{tools.slice(0, count).map(item => tool(item))}</div> : null
  }
  return (
    <div className="cn-format-bar cn-document-toolbar" role="toolbar" aria-label="格式设置" ref={toolbar}
      onMouseDown={event => {
        if (!(event.target instanceof HTMLInputElement)) event.preventDefault()
      }}>
      {checklist ? (
        <>{files.map(item => tool(item))}{tool(check)}</>
      ) : (
        <>
          <Button variant="ghost" size="icon" className="cn-insert" aria-label="插入" title="插入"
            aria-expanded={menu === 'insert'} onClick={event => toggle(event.currentTarget, 'insert')}>
            <CirclePlus />
          </Button>
          <div className="cn-format-group">
            {tool({ action: 'undo', title: '撤销', icon: Undo2, disabled: !format?.canUndo })}
            {tool({ action: 'redo', title: '重做', icon: Redo2, disabled: !format?.canRedo })}
            {tool(clear)}
          </div>
          <div className="cn-format-group">
            <Button variant="ghost" size="sm" className="cn-block-switch" title="段落样式" aria-label="段落样式"
              aria-expanded={menu === 'heading'} onClick={event => toggle(event.currentTarget, 'heading')}>
              {format?.block ?? '正文'}<ChevronDown />
            </Button>
          </div>
          {group(textTools, 480, width >= 366 ? 2 : 0)}
          {group(listTools, 630)}
          {group(endTools, 780)}
          {group([codeBlock, table], 830)}
          {overflow.length > 0 && (
            <Button variant="ghost" size="icon" aria-label="更多格式" title="更多格式"
              aria-expanded={menu === 'overflow'} onClick={event => toggle(event.currentTarget, 'overflow')}>
              <Ellipsis />
            </Button>
          )}
          {menu && (
            <div ref={panel} className="cn-popover cn-format-popover" data-panel={menu}
              onClick={event => event.stopPropagation()}>
              {menu === 'insert' && inserts.map(item => tool(item, true))}
              {menu === 'overflow' && overflow.map(item => tool(item, true))}
              {menu === 'heading' && blocks.map((action, index) => {
                const label = index ? '标题 ' + index : '正文'
                return (
                  <button type="button" key={action} className="cn-menu-item" onClick={() => run(action)}>
                    {label}{format?.block === label && <Check size={14} />}
                  </button>
                )
              })}
              {menu === 'link' && (
                <form onSubmit={event => {
                  event.preventDefault()
                  const href = new FormData(event.currentTarget).get('url') as string
                  editor.current?.insertLink('', href.trim())
                  setMenu(null)
                  editor.current?.focus()
                }}>
                  <input type="url" name="url" autoFocus required placeholder="https://" aria-label="链接地址"
                    pattern="https?://.+" title="输入 http 或 https 链接" />
                  <Button size="sm" type="submit">插入</Button>
                </form>
              )}
            </div>
          )}
        </>
      )}
    </div>
  )
}
