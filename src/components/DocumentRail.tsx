import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'

interface Section {
  title: string
  level: number
  top: number
}

// Only observe the rendered document. Attachments, wrapping and font metrics all
// affect heading positions and cannot be inferred from the Markdown source.
export function DocumentRail({ scroll }: { scroll: RefObject<HTMLDivElement | null> }) {
  const [sections, setSections] = useState<Section[]>([])
  const [active, setActive] = useState(0)
  const nav = useRef<HTMLElement>(null)

  useEffect(() => {
    const body = scroll.current
    if (!body) return
    let frame = 0
    let items: Section[] = []
    function track() {
      if (!body || !items.length) return
      const index = body.scrollTop + body.clientHeight >= body.scrollHeight - 2
        ? items.length - 1 : items.findLastIndex(item => item.top <= body.scrollTop + 3)
      setActive(Math.max(0, index))
    }
    function measure() {
      if (!body) return
      const range = body.scrollHeight - body.clientHeight
      const origin = body.getBoundingClientRect().top - body.scrollTop + 16
      items = []
      if (range > 4) {
        const headings = Array.from(body.querySelectorAll<HTMLElement>('.ProseMirror :is(h1,h2,h3,h4,h5,h6)'))
          .filter(el => el.textContent?.trim())
        if (headings.length > 1) {
          items = headings.map(el => ({
            title: el.textContent!.trim(), level: Number(el.tagName[1]),
            top: Math.max(0, el.getBoundingClientRect().top - origin),
          }))
        } else if (range >= body.clientHeight) {
          const steps = Math.min(10, Math.ceil(range / body.clientHeight))
          items = Array.from({ length: steps + 1 }, (_, i) => ({
            title: Math.round(100 * i / steps) + '%', level: 1, top: range * i / steps,
          }))
        }
      }
      setSections(items)
      track()
    }
    const schedule = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(measure)
    }
    const resize = new ResizeObserver(schedule)
    resize.observe(body)
    const mutations = new MutationObserver(schedule)
    mutations.observe(body, { subtree: true, childList: true, characterData: true })
    body.addEventListener('load', schedule, true)
    body.addEventListener('scroll', track)
    return () => {
      cancelAnimationFrame(frame)
      resize.disconnect()
      mutations.disconnect()
      body.removeEventListener('load', schedule, true)
      body.removeEventListener('scroll', track)
    }
  }, [scroll])

  useLayoutEffect(() => {
    const rail = nav.current
    const button = rail?.children[active]
    if (!rail || !(button instanceof HTMLElement) || rail.contains(document.activeElement)) return
    if (button.offsetTop < rail.scrollTop) rail.scrollTop = button.offsetTop
    else if (button.offsetTop + button.offsetHeight > rail.scrollTop + rail.clientHeight) {
      rail.scrollTop = button.offsetTop + button.offsetHeight - rail.clientHeight
    }
  }, [active, sections.length])

  function jump(index: number) {
    const item = sections[index]
    if (!item) return
    scroll.current?.scrollTo({
      top: item.top, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    })
  }

  if (!sections.length) return null
  return (
    <nav className="cn-outline cn-ticks" ref={nav} aria-label="文内导航"
      onWheel={event => {
        if (event.ctrlKey || !event.deltaY) return
        event.stopPropagation()
        const rail = event.currentTarget
        const target = rail.scrollHeight > rail.clientHeight ? rail : scroll.current
        target?.scrollBy(0, event.deltaY * (event.deltaMode === 1 ? 24 : 1))
      }}
      onKeyDown={event => {
        const el = event.target as HTMLButtonElement
        const i = Array.prototype.indexOf.call(event.currentTarget.children, el)
        const keys: Record<string, number> = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: sections.length - 1 }
        if (event.key === 'Escape') {
          event.stopPropagation()
          event.preventDefault()
          el.blur()
          return
        }
        if (keys[event.key] === undefined) return
        event.preventDefault()
        event.currentTarget.querySelectorAll('button')[keys[event.key]]?.focus()
      }}>
      {sections.map(({ title, level }, i) => (
        <button key={i} type="button" aria-current={active === i} tabIndex={active === i ? 0 : -1}
          onMouseDown={e => e.preventDefault()} onClick={() => jump(i)} aria-label={title} title={title}>
          <span style={{ paddingLeft: (level - 1) * 10 }}>{title}</span>
        </button>
      ))}
    </nav>
  )
}
