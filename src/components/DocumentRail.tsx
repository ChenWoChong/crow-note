import { useEffect, useId, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { useDocumentOutline } from '../hooks/useDocumentOutline'
import { isComposing } from '../lib/shortcuts'

export function DocumentRail({ scroll }: { scroll: RefObject<HTMLDivElement | null> }) {
  const { sections, open, setOpen, folded, visible, current, fold, jump } = useDocumentOutline(scroll)
  const nav = useRef<HTMLElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const panelId = useId()
  const closeTimer = useRef<number | undefined>(undefined)
  const [hover, setHover] = useState<number | null>(null)
  const start = useRef(0)
  const group = useRef<{ x: number, y: number } | null>(null)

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
      setHover(null)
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

  const indices = sections.flatMap((_, i) => visible[i] ? [i] : [])
  const tickCount = open ? indices.length : Math.min(32, indices.length)
  const currentRow = indices.indexOf(current)
  const tick = Math.floor(currentRow * tickCount / indices.length)

  useLayoutEffect(() => {
    const marks = trigger.current
    if (!marks) return
    // Expanded long outlines scroll inside the same compact strip.
    marks.scrollTop = start.current * (marks.firstElementChild?.clientHeight ?? 0)
    start.current = 0
  }, [open])

  useLayoutEffect(() => {
    const list = panel.current
    if (!list || (hover === null && list.contains(document.activeElement))) return
    const position = hover ?? currentRow
    const mark = trigger.current?.children[position]
    const row = list.children[position]
    if (!mark?.matches(':hover')) mark?.scrollIntoView({ block: 'nearest' })
    if (!row?.matches(':hover')) row?.scrollIntoView({ block: 'nearest' })
  }, [open, currentRow, hover])

  if (!sections.length) return null
  return (
    <nav className="cn-outline" ref={nav} aria-label="文内导航"
      onPointerEnter={() => window.clearTimeout(closeTimer.current)}
      onPointerMove={event => {
        // Opening on motion avoids reopening under a stationary pointer after Esc.
        if (event.pointerType !== 'mouse' || event.buttons) return
        const point = group.current
        if (point && (point.x !== event.clientX || point.y !== event.clientY)) group.current = null
        const target = (event.target as HTMLElement).closest<HTMLElement>('[data-position]')
        const position = Number(target?.dataset.position)
        if (!Number.isInteger(position)) {
          setHover(null)
        } else if (!open && indices.length > tickCount) {
          const first = Math.ceil(position * indices.length / tickCount)
          const end = Math.ceil((position + 1) * indices.length / tickCount)
          start.current = first - position
          group.current = end - first > 1 ? { x: event.clientX, y: event.clientY } : null
          setHover(first)
        } else {
          setHover(position)
        }
        if (!open) setOpen(true)
      }}
      onWheel={() => { group.current = null }}
      onPointerLeave={() => {
        setHover(null)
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
          if (event.detail) {
            const mark = (event.target as HTMLElement).dataset.position
            if (group.current) {
              group.current = null
              return
            }
            if (mark !== undefined && indices.length === tickCount) {
              const index = indices[Number(mark)]
              jump(sections[index], index)
            }
            return
          }
          requestAnimationFrame(() => panel.current?.querySelector<HTMLButtonElement>('[aria-current]')?.focus())
        }}>
        {Array.from({ length: tickCount }, (_, index) =>
          <i key={index} data-position={index} data-hover={open && hover === index} data-active={index === tick} />)}
      </button>
      {open && <div className="cn-outline-sheet">
        <div className="cn-outline-panel" data-scrollbar="" ref={panel} id={panelId}>
          {indices.map((i, position) => {
            const section = sections[i]
            const parent = sections[i + 1]?.parent === i
            const collapsed = folded.has(section.element)
            return (
              <div key={i} className="cn-outline-row" data-position={position} data-hover={hover === position}
                data-indented={section.indented}>
                {parent && <button type="button" className="cn-outline-fold" tabIndex={-1}
                  aria-label={(collapsed ? '展开 ' : '收起 ') + section.title}
                  aria-expanded={!collapsed} onClick={() => fold(section.element)} />}
                <button type="button" className="cn-outline-link" title={section.title}
                  tabIndex={-1} aria-current={current === i ? 'location' : undefined}
                  onClick={() => jump(section, i)}>
                  {section.title}
                </button>
              </div>
            )
          })}
        </div>
      </div>}
    </nav>
  )
}
