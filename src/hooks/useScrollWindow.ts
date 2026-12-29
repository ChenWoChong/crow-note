import { useLayoutEffect, useMemo, useState, type RefObject } from 'react'
import { flushSync } from 'react-dom'

// Track the viewport in the coordinate space of a single section. The outer
// buffer lets native scrolling run without a React update for every pixel.
export function useScrollWindow(ref: RefObject<HTMLElement | null>, notes: { id: string }[], focusedId: string | null) {
  const [range, setRange] = useState({ start: 0, end: 0, keep: [] as string[], jumping: false })
  useLayoutEffect(() => {
    const section = ref.current
    const pane = section?.closest<HTMLElement>('[data-scrollbar]')
    if (!section || !pane) return
    let previous = -Infinity
    let previousHeight = 0
    let resume: number | undefined
    const measure = () => {
      const height = pane.clientHeight
      const top = section === pane ? pane.scrollTop
        : pane.getBoundingClientRect().top - section.getBoundingClientRect().top
      const buffer = Math.max(320, height * .7)
      const distance = Math.abs(previous - top)
      if (previousHeight === height && distance < buffer / 3) return
      // A resize callback can see a new scroll position before the scroll
      // event, especially as the first previews replace their estimates.
      const jump = !!previousHeight && distance > buffer
      previous = top
      previousHeight = height
      const keep: string[] = []
      const selection = window.getSelection()
      if (selection && !selection.isCollapsed) {
        for (const node of [selection.anchorNode, selection.focusNode]) {
          const item = node?.parentElement?.closest<HTMLElement>('[data-note-id]')
          if (item && section.contains(item)) keep.push(item.dataset.noteId!)
        }
      }
      for (const item of section.querySelectorAll<HTMLElement>('[data-note-id]:is(:focus-within,.has-popover)')) {
        keep.push(item.dataset.noteId!)
      }
      const next = { start: top - buffer, end: top + height + buffer, keep, jumping: false }
      window.clearTimeout(resume)
      // A scrollbar drag can leave every mounted card behind in one frame.
      // Commit real titles and excerpts before paint. Read bodies only at rest.
      if (!jump) return setRange(next)
      flushSync(() => setRange({ start: top - buffer / 3, end: top + height + buffer / 3, keep, jumping: true }))
      resume = window.setTimeout(() => setRange(next), 80)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(pane)
    if (pane !== section) {
      observer.observe(section)
      // An earlier section (e.g. pinned notes) can move this one without resizing it.
      if (section.parentElement?.parentElement) observer.observe(section.parentElement.parentElement)
    }
    pane.addEventListener('scroll', measure, { passive: true })
    return () => {
      observer.disconnect()
      window.clearTimeout(resume)
      pane.removeEventListener('scroll', measure)
    }
  }, [ref])
  // The parent can focus a distant Home/End target immediately after commit.
  const byId = useMemo(() => new Map(notes.map((note, i) => [note.id, i])), [notes])
  const retained = new Set<number>()
  for (const id of [...range.keep, focusedId]) {
    const index = id && byId.get(id)
    if (typeof index === 'number') retained.add(index)
  }
  return { start: range.start, end: range.end, retained, jumping: range.jumping }
}
