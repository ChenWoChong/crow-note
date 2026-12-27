import { ChevronRight } from 'lucide-react'
import { useEffect, useId, useLayoutEffect, useRef, type RefObject } from 'react'
import { useDocumentOutline } from '../hooks/useDocumentOutline'
import { isComposing } from '../lib/shortcuts'

function revealInScroller(container: HTMLElement | null, row: HTMLElement | null) {
  if (!container || !row) return
  const view = container.getBoundingClientRect()
  const target = row.getBoundingClientRect()
  if (target.top < view.top) container.scrollTop -= view.top - target.top
  else if (target.bottom > view.bottom) container.scrollTop += target.bottom - view.bottom
}

export function DocumentRail({ scroll }: { scroll: RefObject<HTMLDivElement | null> }) {
  const { sections, active, open, setOpen, folded, visible, current, fold, jump } = useDocumentOutline(scroll)
  const nav = useRef<HTMLElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const widePanel = useRef<HTMLElement>(null)
  const panelId = useId()
  const closeTimer = useRef<number | undefined>(undefined)

  useEffect(() => {
    if (!open) return
    const outside = (event: PointerEvent) => {
      if (!nav.current?.contains(event.target as Node)) setOpen(false)
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || isComposing(event) || event.defaultPrevented) return
      if (nav.current?.contains(event.target as Node)) trigger.current?.focus({ preventScroll: true })
      else if (document.querySelector('[aria-modal="true"]')) return
      event.preventDefault()
      event.stopPropagation()
      setOpen(false)
    }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('keydown', escape, true)
    return () => {
      window.clearTimeout(closeTimer.current)
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('keydown', escape, true)
    }
  }, [open, setOpen])

  useLayoutEffect(() => {
    const list = panel.current
    if (!list || list.contains(document.activeElement)) return
    const row = list.querySelector<HTMLElement>('[aria-current="location"]')
    revealInScroller(list, row)
  }, [open, current])

  useLayoutEffect(() => {
    const list = widePanel.current
    if (!list || list.contains(document.activeElement)) return
    const row = list.querySelector<HTMLElement>('[aria-current="location"]')
    revealInScroller(list, row)
  }, [current])

  if (!sections.length) return null
  const tickCount = Math.min(32, sections.length)
  const tick = Math.floor(active * tickCount / sections.length)
  const renderWideRows = () => sections.map((section, i) => {
    if (!visible[i]) return null
    const parent = sections[i + 1]?.parent === i
    const collapsed = folded.has(section.element)
    return (
      <div
        key={i}
        className="cn-outline-wide-row"
        style={{ paddingInlineStart: 20 + section.depth * 16 }}
      >
        {parent ? (
          <button
            type="button"
            className="cn-outline-wide-fold"
            aria-label={(collapsed ? '展开 ' : '收起 ') + section.title}
            aria-expanded={!collapsed}
            onClick={() => fold(section.element)}
          >
            <ChevronRight size={12} />
          </button>
        ) : null}
        <button
          type="button"
          className="cn-outline-wide-link"
          title={section.title}
          aria-current={current === i ? 'location' : undefined}
          onClick={() => jump(section, i)}
        >
          {section.title}
        </button>
      </div>
    )
  })
  return (
    <>
      <nav className="cn-outline" ref={nav} aria-label="文内导航"
        onPointerEnter={event => {
          window.clearTimeout(closeTimer.current)
          if (event.pointerType === 'mouse' && !event.buttons) setOpen(true)
        }}
        onPointerLeave={() => {
          // Allow a diagonal move from the short marks to a distant heading.
          closeTimer.current = window.setTimeout(() => {
            if (!nav.current?.contains(document.activeElement)) setOpen(false)
          }, 120)
        }}
        onBlur={event => {
          if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false)
        }}
        onMouseDown={event => event.preventDefault()}
        onKeyDown={event => {
          const list = panel.current
          if (!list) return
          const rows = Array.from(list.querySelectorAll<HTMLButtonElement>('.cn-outline-link'))
          const target = event.target as HTMLButtonElement
          const i = target === trigger.current ? rows.findIndex(row => row.hasAttribute('aria-current')) : rows.indexOf(target)
          const keys: Record<string, number> = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: rows.length - 1 }
          if (event.key in keys) {
            rows[Math.min(rows.length - 1, Math.max(0, keys[event.key]))]?.focus()
          } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
            const caret = rows[i]?.previousElementSibling
            if (caret instanceof HTMLButtonElement && (event.key === 'ArrowLeft') === (caret.ariaExpanded === 'true')) caret.click()
          } else return
          event.stopPropagation()
          event.preventDefault()
        }}>
        <button type="button" ref={trigger} className="cn-outline-trigger" aria-label="章节目录"
          aria-expanded={open} aria-controls={open ? panelId : undefined}
          onFocus={() => setOpen(true)}
          onClick={event => {
            setOpen(true)
            if (event.detail) return
            requestAnimationFrame(() => panel.current?.querySelector<HTMLButtonElement>('[aria-current]')?.focus())
          }}>
          {Array.from({ length: tickCount }, (_, index) => <i key={index} data-active={index === tick} />)}
        </button>
        {open && (
          <div className="cn-outline-panel" ref={panel} id={panelId}>
            {sections.map((section, i) => {
              if (!visible[i]) return null
              const parent = sections[i + 1]?.parent === i
              const collapsed = folded.has(section.element)
              return (
                <div key={i} className="cn-outline-row" style={{ paddingInlineStart: 20 + section.depth * 16 }}>
                  {parent && <button type="button" className="cn-outline-fold" tabIndex={-1}
                    aria-label={(collapsed ? '展开 ' : '收起 ') + section.title}
                    aria-expanded={!collapsed} onClick={() => fold(section.element)}>
                    <ChevronRight size={13} />
                  </button>}
                  <button type="button" className="cn-outline-link" title={section.title}
                    tabIndex={-1} aria-current={current === i ? 'location' : undefined}
                    onClick={() => jump(section, i)}>
                    {section.title}
                  </button>
                </div>
              )
            })}
          </div>
        )}
      </nav>
      <nav className="cn-outline-wide" ref={widePanel} aria-label="章节目录">
        <div className="cn-outline-wide-title">目录</div>
        <div className="cn-outline-wide-list">
          {renderWideRows()}
        </div>
      </nav>
    </>
  )
}
