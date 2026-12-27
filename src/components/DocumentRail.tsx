import { ChevronRight } from 'lucide-react'
import { useEffect, useId, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { isComposing } from '../lib/shortcuts'

interface Section {
  element: HTMLElement
  title: string
  top: number
  parent: number
  depth: number
  level: number
}

// Measure the rendered headings, including changes to wrapping and image heights.
// A document title is a return-to-top anchor, never a synthetic parent heading.
function outline(body: HTMLElement) {
  const sections: Section[] = []
  if (body.scrollHeight <= body.clientHeight + 4) return sections
  const origin = body.getBoundingClientRect().top - body.scrollTop + 16
  const headings = body.querySelectorAll<HTMLElement>('.ProseMirror :is(h1,h2,h3,h4,h5,h6)')
  const title = body.querySelector<HTMLElement>('.cn-document-title')
  const name = title?.dataset.title?.trim()
  if (title && name && name !== headings[0]?.textContent?.trim()) {
    sections.push({ element: title, title: name, top: 0, parent: -1, depth: 0, level: 0 })
  }
  const parents: number[] = []
  for (const element of headings) {
    const text = element.textContent?.trim()
    if (!text) continue
    const level = Number(element.tagName[1])
    while (parents.length && sections[parents.at(-1)!].level >= level) parents.pop()
    const parent = parents.at(-1) ?? -1
    parents.push(sections.length)
    sections.push({
      element, title: text, level, parent, depth: parents.length - 1,
      top: Math.max(0, element.getBoundingClientRect().top - origin),
    })
  }
  return parents.length ? sections : []
}

export function DocumentRail({ scroll }: { scroll: RefObject<HTMLDivElement | null> }) {
  const [sections, setSections] = useState<Section[]>([])
  const [active, setActive] = useState(0)
  const [open, setOpen] = useState(false)
  const [folded, setFolded] = useState(new Set<HTMLElement>())
  const nav = useRef<HTMLElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const panelId = useId()
  const closeTimer = useRef<number | undefined>(undefined)
  const endTarget = useRef<HTMLElement | null>(null)

  useEffect(() => {
    const body = scroll.current
    if (!body) return
    let frame = 0
    let items: Section[] = []
    let wasAtEnd = false
    const track = () => {
      if (!items.length) return
      const bottom = body.scrollTop + body.clientHeight >= body.scrollHeight - 2
      // Several short sections can share the final scroll position.
      if (!bottom && wasAtEnd) endTarget.current = null
      wasAtEnd = bottom
      const selected = bottom && endTarget.current ? items.findIndex(item => item.element === endTarget.current) : -1
      const index = bottom ? (selected < 0 ? items.length - 1 : selected)
        : items.findLastIndex(item => item.top <= body.scrollTop + 3)
      setActive(Math.max(0, index))
    }
    const schedule = () => {
      if (frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        const next = outline(body)
        const changed = items.length !== next.length || next.some((item, i) =>
          items[i].element !== item.element || items[i].title !== item.title || items[i].top !== item.top)
        if (!changed) return
        items = next
        setSections(next)
        if (!items.length) setOpen(false)
        track()
      })
    }
    const resize = new ResizeObserver(schedule)
    resize.observe(body)
    const mutations = new MutationObserver(schedule)
    mutations.observe(body, { subtree: true, childList: true, characterData: true, attributeFilter: ['data-title'] })
    body.addEventListener('load', schedule, true)
    body.addEventListener('scroll', track)
    schedule()
    return () => {
      cancelAnimationFrame(frame)
      resize.disconnect()
      mutations.disconnect()
      body.removeEventListener('load', schedule, true)
      body.removeEventListener('scroll', track)
    }
  }, [scroll])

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
  }, [open])

  const visible = sections.map(section => {
    let ancestor = section.parent
    while (ancestor >= 0) {
      if (folded.has(sections[ancestor].element)) return false
      ancestor = sections[ancestor].parent
    }
    return true
  })
  let current = active
  while (current >= 0 && !visible[current]) current = sections[current]?.parent ?? -1

  useLayoutEffect(() => {
    const list = panel.current
    if (!list || list.contains(document.activeElement)) return
    const row = list.querySelector<HTMLElement>('[aria-current="location"]')
    if (row) row.scrollIntoView({ block: 'nearest' })
  }, [open, current])

  if (!sections.length) return null
  const fold = (element: HTMLElement) => {
    setFolded(previous => {
      const next = new Set(previous)
      if (!next.delete(element)) next.add(element)
      return next
    })
  }
  const jump = (section: Section, index: number) => {
    const body = scroll.current
    if (!body) return
    const end = body.scrollHeight - body.clientHeight
    endTarget.current = section.top >= end - 2 ? section.element : null
    if (endTarget.current && body.scrollTop >= end - 2) setActive(index)
    body.scrollTo({
      top: section.top, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    })
  }
  const tickCount = Math.min(32, sections.length)
  const tick = Math.floor(active * tickCount / sections.length)
  return (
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
  )
}
