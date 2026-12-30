import { useEffect, useRef, useState, type RefObject } from 'react'
import { motionAllowed } from '../lib/motion'

interface Section {
  element: HTMLElement
  title: string
  top: number
  parent: number
  indented: boolean
  level: number
}

// Measure the rendered headings, including changes to wrapping and image heights.
// A document title is a return-to-top anchor, never a synthetic parent heading.
function outline(body: HTMLElement) {
  const sections: Section[] = []
  const headings = body.querySelectorAll<HTMLElement>('.ProseMirror :is(h1,h2,h3,h4,h5,h6)')
  if (!headings.length || body.scrollHeight <= body.clientHeight + 4) return sections
  const origin = body.getBoundingClientRect().top - body.scrollTop + 16
  const title = body.querySelector<HTMLElement>('.cn-document-title, [data-document-title]')
  const name = title?.dataset.title?.trim()
  if (title && name && name !== headings[0]?.textContent?.trim()) {
    sections.push({ element: title, title: name, top: 0, parent: -1, indented: false, level: 0 })
  }
  // A single opening H1 often names the whole article. Its chapters share
  // the left edge. Deeper levels still belong to their true folding parent.
  const lead = headings[0]?.tagName === 'H1' && !Array.from(headings).slice(1).some(el => el.tagName === 'H1')
  const parents: number[] = []
  for (const element of headings) {
    const text = element.textContent?.trim()
    if (!text) continue
    const level = Number(element.tagName[1])
    while (parents.length && sections[parents.at(-1)!].level >= level) parents.pop()
    const parent = parents.at(-1) ?? -1
    parents.push(sections.length)
    sections.push({
      element, title: text, level, parent, indented: parents.length > (lead ? 2 : 1),
      top: Math.max(0, element.getBoundingClientRect().top - origin),
    })
  }
  return parents.length ? sections : []
}

export function useDocumentOutline(scroll: RefObject<HTMLDivElement | null>) {
  const [sections, setSections] = useState<Section[]>([])
  const [active, setActive] = useState(0)
  const [open, setOpen] = useState(false)
  const [folded, setFolded] = useState(new Set<HTMLElement>())
  const endTarget = useRef<HTMLElement | null>(null)
  const destination = useRef<number | null>(null)

  useEffect(() => {
    const body = scroll.current
    if (!body) return
    let frame = 0
    let items: Section[] = []
    let wasAtEnd = false
    const track = () => {
      if (!items.length) return
      if (destination.current !== null && Math.abs(body.scrollTop - destination.current) > 1) return
      destination.current = null
      const bottom = body.scrollTop + body.clientHeight >= body.scrollHeight - 2
      // Several short sections can share the final scroll position.
      if (!bottom && wasAtEnd) endTarget.current = null
      wasAtEnd = bottom
      const selected = bottom && endTarget.current ? items.findIndex(item => item.element === endTarget.current) : -1
      const index = bottom ? (selected < 0 ? items.length - 1 : selected)
        : items.findLastIndex(item => item.top <= body.scrollTop + 3)
      setActive(Math.max(0, index))
    }
    const resumeTracking = () => {
      if (destination.current === null) return
      destination.current = null
      track()
    }
    const schedule = () => {
      if (frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        const next = outline(body)
        const changed = items.length !== next.length || next.some((item, i) =>
          items[i].element !== item.element || items[i].title !== item.title || items[i].level !== item.level || items[i].top !== item.top)
        if (!changed) return
        items = next
        destination.current = null
        setSections(next)
        if (!items.length) setOpen(false)
        setFolded(previous => {
          if (!previous.size) return previous
          const next = new Set(items.map(item => item.element).filter(element => previous.has(element)))
          return next.size === previous.size ? previous : next
        })
        track()
      })
    }
    const resize = new ResizeObserver(schedule)
    resize.observe(body)
    // A card may replace its reading surface with an editor. Observe the
    // current document, including late code and image height changes.
    let host: Element | null = null
    function observeHost() {
      const next = body!.querySelector('.cn-milkdown-host:not([hidden])')
      if (next === host) return
      if (host) resize.unobserve(host)
      host = next
      if (host) resize.observe(host)
    }
    observeHost()
    const mutations = new MutationObserver(changes => {
      for (const change of changes) {
        // Syntax spans and editor tools cannot change headings. The host
        // resize observer still tracks actual changes in code block height.
        if (change.target instanceof Element && change.target.closest('.milkdown-code-block')) continue
        // Ordinary text edits only matter if the content resizes. A heading
        // rename or structural edit may keep the same height.
        if (change.type !== 'characterData' ||
          change.target.parentElement?.closest('h1,h2,h3,h4,h5,h6')) {
          observeHost()
          schedule()
          break
        }
      }
    })
    mutations.observe(body, { subtree: true, childList: true, characterData: true, attributeFilter: ['data-title'] })
    body.addEventListener('load', schedule, true)
    body.addEventListener('scroll', track)
    const interrupts = ['scrollend', 'wheel', 'pointerdown', 'touchstart', 'keydown']
    for (const event of interrupts) body.addEventListener(event, resumeTracking)
    schedule()
    return () => {
      cancelAnimationFrame(frame)
      resize.disconnect()
      mutations.disconnect()
      body.removeEventListener('load', schedule, true)
      body.removeEventListener('scroll', track)
      for (const event of interrupts) body.removeEventListener(event, resumeTracking)
    }
  }, [scroll])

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
    // Keep the chosen row selected while smooth scrolling passes other headings.
    const top = Math.min(section.top, end)
    destination.current = Math.abs(body.scrollTop - top) > 1 ? top : null
    setActive(index)
    body.scrollTo({
      top, behavior: motionAllowed() ? 'smooth' : 'instant',
    })
  }
  return { sections, open, setOpen, folded, visible, current, fold, jump }
}
