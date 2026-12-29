import { Check, ChevronDown, CirclePlus, Ellipsis, Redo2, Undo2 } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { documentLength } from '../lib/documentText'
import { isTextFormat } from '../lib/markdown'
import { getColorLabel, getNoteSurface } from '../lib/notes'
import { formatShortcut, hasPrimaryModifier, isComposing } from '../lib/shortcuts'
import type { EditorFormat, NoteEditorHandle } from './NoteMilkdown'
import { InsertMenu } from './InsertMenu'
import { blocks, clear, codeBlock, divider, link, listTools, quote, table, task, textTools, type Tool } from './formatTools'
import { Button } from './ui/button'

interface DocumentInfoProps {
  name: string
  color: string
  status: ReactNode
  path?: string
  collapseName?: boolean
}

export function DocumentInfo({ name, color, path, status, collapseName }: DocumentInfoProps) {
  const info = useRef<HTMLDivElement>(null)
  const [titleVisible, setTitleVisible] = useState(false)
  useLayoutEffect(() => {
    const title = info.current?.closest('.cn-editor-page')?.querySelector('.cn-document-title')
    if (!collapseName || !title) return
    const observer = new IntersectionObserver(([entry]) => setTitleVisible(entry.intersectionRatio >= .999),
      { root: title.parentElement, threshold: [.999] })
    observer.observe(title)
    return () => observer.disconnect()
  }, [collapseName])
  return (
    <div className="cn-document-info" ref={info} title={path || name}>
      {color && color !== 'default' && (
        <span className="cn-paper-swatch" title={getColorLabel(color)}
          style={{ backgroundColor: getNoteSurface(color) }} />
      )}
      {name && !(collapseName && titleVisible) && <span className="cn-document-name" title={path || name}>{name}</span>}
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
  onHistoryVisible?: (visible: boolean) => void
}

type Menu = 'insert' | 'heading' | 'overflow'

export function DocumentToolbar({ editor, format, onImage, onFile, onHistoryVisible }: DocumentToolbarProps) {
  const toolbar = useRef<HTMLDivElement>(null)
  const [menu, setMenu] = useState<Menu | null>(null)
  const [width, setWidth] = useState(0)
  const showHistory = width >= 284
  useLayoutEffect(() => {
    onHistoryVisible?.(showHistory)
  }, [onHistoryVisible, showHistory])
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
    const bar = toolbar.current
    if (!popover || !button || !bar) return
    const region = bar.closest('.cn-main')
    const position = () => {
      const anchor = bar.getBoundingClientRect()
      const bounds = region?.getBoundingClientRect()
      const above = anchor.top - (bounds?.top ?? 0) - 10
      const below = (bounds?.bottom ?? innerHeight) - anchor.bottom - 10
      const up = below < popover.scrollHeight && above > below
      popover.style.maxHeight = Math.min(400, Math.max(0, up ? above : below)) + 'px'
      popover.style.top = up ? -popover.offsetHeight - 3 + 'px' : 'calc(100% + 2px)'
      popover.style.left = Math.max(6, Math.min(button.offsetLeft, width - popover.offsetWidth - 8)) + 'px'
    }
    position()
    region?.addEventListener('scroll', position)
    window.addEventListener('resize', position)
    if (menu !== 'insert' && button.matches(':focus-visible')) {
      popover.querySelector('button')?.focus({ preventScroll: true })
    }
    return () => {
      region?.removeEventListener('scroll', position)
      window.removeEventListener('resize', position)
    }
  }, [menu, width])

  useEffect(() => {
    if (!menu) return
    const outside = (event: Event) => {
      if (!toolbar.current?.contains(event.target as Node)) setMenu(null)
    }
    const navigate = (event: KeyboardEvent) => {
      if (isComposing(event) || event.defaultPrevented) return
      if (event.key !== 'Escape') {
        if (menu === 'insert' || hasPrimaryModifier(event) || event.altKey || event.shiftKey) return
        const buttons = Array.from(panel.current?.querySelectorAll<HTMLButtonElement>('button:enabled') ?? [])
        const index = buttons.findIndex(el => el === event.target)
        const count = buttons.length
        const moves: Record<string, number> = {
          Home: 0, End: count - 1, ArrowDown: (index + 1) % count, ArrowUp: index <= 0 ? count - 1 : index - 1,
        }
        const item = buttons[moves[event.key]]
        if (!item) return
        event.preventDefault()
        event.stopPropagation()
        item.focus({ preventScroll: true })
        item.scrollIntoView({ block: 'nearest' })
        return
      }
      event.preventDefault()
      event.stopPropagation()
      setMenu(null)
      trigger.current?.focus({ preventScroll: true })
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('focusin', outside)
    document.addEventListener('keydown', navigate, true)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('focusin', outside)
      document.removeEventListener('keydown', navigate, true)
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
    if (action === 'link') return editor.current?.openLink()
    const current = editor.current
    if (action === 'undo' || action === 'redo') current?.[action]()
    else current?.exec(action)
    current?.focus()
  }

  const tool = ({ action, icon: Icon, title, mark, disabled }: Tool, inMenu = false) => {
    const active = mark ? format?.marks.includes(mark) : undefined
    return (
      <Button key={action} data-tool={inMenu ? undefined : action} size={inMenu ? 'sm' : 'icon'} variant="ghost"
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
      onKeyDown={event => {
        if (menu || isComposing(event.nativeEvent) || hasPrimaryModifier(event.nativeEvent) ||
            event.altKey || event.shiftKey || !(event.target instanceof HTMLButtonElement)) return
        if (!['Escape', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
        event.preventDefault()
        event.stopPropagation()
        if (event.key === 'Escape') return editor.current?.focus()
        const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button:enabled'))
        const index = buttons.indexOf(event.target)
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1
          : index + (event.key === 'ArrowRight' ? 1 : -1)
        buttons[(next + buttons.length) % buttons.length]?.focus({ preventScroll: true })
      }}
      onMouseDown={event => {
        if (!(event.target instanceof HTMLInputElement)) event.preventDefault()
      }}>
      <Button variant="ghost" size="icon" className="cn-insert" aria-label="插入" title="插入"
        aria-expanded={menu === 'insert'} onClick={event => toggle(event.currentTarget, 'insert')}>
        <CirclePlus />
      </Button>
      {group([
        { action: 'undo', title: '撤销', icon: Undo2, disabled: !format?.canUndo },
        { action: 'redo', title: '重做', icon: Redo2, disabled: !format?.canRedo },
        clear,
      ], 284)}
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
        <div ref={panel} className="cn-popover cn-format-popover" data-scrollbar="" data-panel={menu}
          onClick={event => event.stopPropagation()}>
          {menu === 'insert' && <InsertMenu inCode={format?.inCode} run={run} />}
          {menu === 'overflow' && overflow.map(item => tool(item, true))}
          {menu === 'heading' && blocks.map((action, index) => {
            const label = index ? '标题 ' + index : '正文'
            return (
              <button type="button" key={action} className="cn-menu-item" onClick={() => run(action)}>
                {label}{format?.block === label && <Check size={14} />}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
