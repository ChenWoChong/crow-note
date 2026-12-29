import { useEffect, useId, useLayoutEffect, useRef, type RefObject } from 'react'
import { useDocumentOutline } from '../hooks/useDocumentOutline'
import { isComposing } from '../lib/shortcuts'

export function DocumentRail({ scroll }: { scroll: RefObject<HTMLDivElement | null> }) {
  const { sections, open, setOpen, folded, visible, current, fold, jump } = useDocumentOutline(scroll)
  const nav = useRef<HTMLElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const panelId = useId()
  const closeTimer = useRef<number | undefined>(undefined)
  const anchor = useRef<{ index: number, y: number } | null>(null)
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
    // Keep the mark under the pointer as the compact overview opens into rows.
    const origin = anchor.current
    anchor.current = null
    if (origin && list.children[origin.index]) {
      const sheet = list.parentElement!
      const target = list.children[origin.index].getBoundingClientRect()
      const y = origin.y - nav.current!.getBoundingClientRect().top
      const rowCenter = target.top - sheet.getBoundingClientRect().top + target.height / 2
      const top = Math.max(0, y - rowCenter, y - sheet.offsetHeight + target.height)
      const scrollTop = rowCenter - (y - top)
      sheet.style.setProperty('--outline-top', top + 'px')
      if (scrollTop > 0) {
        // Near the end, shorten the viewport so even the last row can stay anchored.
        const remaining = list.scrollHeight - scrollTop + sheet.offsetHeight - list.clientHeight
        sheet.style.setProperty('--outline-limit', remaining + 'px')
        list.scrollTop = scrollTop
      }
      return
    }
    const row = list.querySelector<HTMLElement>('[aria-current="location"]')
    if (row) row.scrollIntoView({ block: 'nearest' })
  }, [open, current])

  if (!sections.length) return null
  const indices = sections.flatMap((_, i) => visible[i] ? [i] : [])
  const tickCount = Math.min(32, indices.length)
  const tick = Math.floor(indices.indexOf(current) * tickCount / indices.length)
  return (
    <nav className="cn-outline" ref={nav} aria-label="文内导航"
      onPointerEnter={() => window.clearTimeout(closeTimer.current)}
      onPointerMove={event => {
        // Opening on motion avoids reopening under a stationary pointer after Esc.
        if (event.pointerType !== 'mouse' || event.buttons) return
        if (open) {
          const point = group.current
          if (point && (point.x !== event.clientX || point.y !== event.clientY)) group.current = null
          return
        }
        const mark = Number((event.target as HTMLElement).dataset.tick)
        group.current = null
        if (Number.isInteger(mark)) {
          const start = Math.ceil(mark * indices.length / tickCount)
          const end = Math.ceil((mark + 1) * indices.length / tickCount)
          anchor.current = { index: start, y: event.clientY }
          // A compressed mark can represent several rows. Wait for an explicit pick.
          if (end - start > 1) group.current = { x: event.clientX, y: event.clientY }
        }
        setOpen(true)
      }}
      onWheel={() => { group.current = null }}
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
          if (event.detail) {
            const mark = (event.target as HTMLElement).dataset.tick
            if (mark !== undefined && indices.length === tickCount) {
              const index = indices[Number(mark)]
              jump(sections[index], index)
            }
            return
          }
          requestAnimationFrame(() => panel.current?.querySelector<HTMLButtonElement>('[aria-current]')?.focus())
        }}>
        {!open && Array.from({ length: tickCount }, (_, index) =>
          <i key={index} data-tick={index} data-active={index === tick} />)}
      </button>
      {open && <div className="cn-outline-sheet">
        <div className="cn-outline-panel" ref={panel} id={panelId}>
          {indices.map(i => {
            const section = sections[i]
            const parent = sections[i + 1]?.parent === i
            const collapsed = folded.has(section.element)
            return (
              <div key={i} className="cn-outline-row" data-indented={section.indented}>
                {parent && <button type="button" className="cn-outline-fold" tabIndex={-1}
                  aria-label={(collapsed ? '展开 ' : '收起 ') + section.title}
                  aria-expanded={!collapsed} onClick={() => fold(section.element)} />}
                <button type="button" className="cn-outline-link" title={section.title}
                  tabIndex={-1} aria-current={current === i ? 'location' : undefined}
                  onClick={event => {
                    if (group.current && event.target === event.currentTarget.firstElementChild) {
                      group.current = null
                      return
                    }
                    jump(section, i)
                  }}>
                  <i aria-hidden="true" />
                  <span>{section.title}</span>
                </button>
              </div>
            )
          })}
        </div>
      </div>}
    </nav>
  )
}
