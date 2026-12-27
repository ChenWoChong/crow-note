import { Check, ChevronDown, CirclePlus, Ellipsis, Redo2, Undo2 } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { documentLength } from '../lib/documentText'
import { isTextFormat } from '../lib/markdown'
import { getColorLabel, getNoteSurface } from '../lib/notes'
import { formatShortcut, hasPrimaryModifier, isComposing } from '../lib/shortcuts'
import type { EditorFormat, NoteEditorHandle } from './NoteMilkdown'
import { blocks, clear, codeBlock, divider, files, link, listTools, quote, table, task, textTools, type Tool } from './formatTools'
import { Button } from './ui/button'

interface DocumentInfoProps {
  name: string
  color: string
  status: ReactNode
  path?: string
}

export function DocumentInfo({ name, color, path, status }: DocumentInfoProps) {
  return (
    <div className="cn-document-info">
      {color && color !== 'default' && (
        <span className="cn-paper-swatch" title={getColorLabel(color)}
          style={{ backgroundColor: getNoteSurface(color) }} />
      )}
      {name && <span className="cn-document-name" title={path || name}>{name}</span>}
      {status && <span className="cn-document-state">{status}</span>}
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

export function DocumentStatus({ content, fileName }: { content: string; fileName?: string }) {
  return <div className="cn-document-status" title={fileName}>{documentLength(content)} 字</div>
}

interface DocumentToolbarProps {
  editor: RefObject<NoteEditorHandle | null>
  format?: EditorFormat
  onImage: () => void
  onFile: () => void
}

type Menu = 'insert' | 'heading' | 'overflow' | 'link'

export function DocumentToolbar({ editor, format, onImage, onFile }: DocumentToolbarProps) {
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
    const menuPanel = panel.current
    const menuTrigger = trigger.current
    if (!menuPanel || !menuTrigger) return
    const outside = (event: Event) => {
      if (!toolbar.current?.contains(event.target as Node)) setMenu(null)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (isComposing(event)) return
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        setMenu(null)
        trigger.current?.focus({ preventScroll: true })
        return
      }
      if (menu === 'link' || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
      const target = event.target
      if (!(target instanceof HTMLElement) ||
        (!menuPanel.contains(target) && !menuTrigger.contains(target)) ||
        target.matches('input, textarea, select')) return
      const items = Array.from(menuPanel.querySelectorAll<HTMLElement>('button:enabled'))
      if (!items.length) return
      const index = items.indexOf(target)
      let next: number
      if (event.key === 'ArrowDown') next = index < 0 ? 0 : index + 1
      else if (event.key === 'ArrowUp') next = index < 0 ? items.length - 1 : index - 1
      else if (event.key === 'Home') next = 0
      else if (event.key === 'End') next = items.length - 1
      else return
      event.preventDefault()
      event.stopPropagation()
      items[(next + items.length) % items.length].focus({ preventScroll: true })
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('focusin', outside)
    document.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('focusin', outside)
      document.removeEventListener('keydown', onKeyDown, true)
    }
  }, [menu])

  const toggle = (button: HTMLElement, panel: Menu) => {
    trigger.current = button
    setMenu(menu === panel ? null : panel)
  }
  const run = (action: Tool['action']) => {
    setMenu(null)
    if (action === 'image') return onImage()
    if (action === 'file') return onFile()
    if (action === 'link') return setMenu('link')
    const current = editor.current
    if (action === 'undo' || action === 'redo') current?.[action]()
    else current?.exec(action)
    current?.focus()
  }

  const tool = ({ action, icon: Icon, title, mark, disabled }: Tool, inMenu = false) => {
    const active = mark ? format?.marks.includes(mark) : undefined
    return (
      <Button key={action} size={inMenu ? 'sm' : 'icon'} variant="ghost"
        className={inMenu ? 'cn-menu-item' : 'cn-format-btn'} title={formatShortcut(title)} aria-label={formatShortcut(title)}
        role={inMenu ? 'menuitem' : undefined}
        aria-pressed={active} disabled={disabled || (format?.inCode && isTextFormat(action))}
        onClick={event => {
          if (!inMenu) trigger.current = event.currentTarget
          run(action)
        }}>
        <Icon size={16} />{inMenu && formatShortcut(title)}
      </Button>
    )
  }

  const endTools: Tool[] = [{ ...task, disabled: format?.inCode }, link, quote, divider]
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
      <Button variant="ghost" size="icon" className="cn-insert" aria-label="插入" title="插入"
        aria-haspopup="menu" aria-expanded={menu === 'insert'} onClick={event => toggle(event.currentTarget, 'insert')}>
        <CirclePlus />
      </Button>
      <div className="cn-format-group">
        {tool({ action: 'undo', title: '撤销', icon: Undo2, disabled: !format?.canUndo })}
        {tool({ action: 'redo', title: '重做', icon: Redo2, disabled: !format?.canRedo })}
        {tool(clear)}
      </div>
      <div className="cn-format-group">
        <Button variant="ghost" size="sm" className="cn-block-switch" title="段落样式" aria-label="段落样式"
          aria-haspopup="menu" aria-expanded={menu === 'heading'} onClick={event => toggle(event.currentTarget, 'heading')}>
          {format?.block ?? '正文'}<ChevronDown />
        </Button>
      </div>
      {group(textTools, 480, width >= 366 ? 2 : 0)}
      {group(listTools, 630)}
      {group(endTools, 780)}
      {group([codeBlock, table], 830)}
      {overflow.length > 0 && (
        <Button variant="ghost" size="icon" aria-label="更多格式" title="更多格式"
          aria-haspopup="menu" aria-expanded={menu === 'overflow'} onClick={event => toggle(event.currentTarget, 'overflow')}>
          <Ellipsis />
        </Button>
      )}
      {menu && (
        <div ref={panel} className="cn-popover cn-format-popover" data-panel={menu}
          role={menu === 'link' ? 'dialog' : 'menu'}
          aria-label={menu === 'insert' ? '插入' : menu === 'heading' ? '段落样式' : menu === 'overflow' ? '更多格式' : '插入链接'}
          onClick={event => event.stopPropagation()}>
          {menu === 'insert' && files.map(item => tool(item, true))}
          {menu === 'overflow' && overflow.map(item => tool(item, true))}
          {menu === 'heading' && blocks.map((action, index) => {
            const label = index ? '标题 ' + index : '正文'
            return (
              <button type="button" role="menuitem" key={action} className="cn-menu-item" onClick={() => run(action)}>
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
    </div>
  )
}
