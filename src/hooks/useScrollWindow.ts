import { useLayoutEffect, useMemo, useState, type RefObject } from 'react'
import { flushSync } from 'react-dom'

// WebKit can discard pixels just beyond the viewport even when the DOM
// already contains several screens of cards. Bound unreported movement
// separately from the larger buffer used to fetch and render those cards.
const paintMargin = 32

export function scrollFrame({ top, height }: { top: number, height: number }, extent: number) {
  const size = Math.min(height, extent)
  const origin = Math.max(0, Math.min(top, extent - size))
  return {
    origin,
    track: { height: extent, gridTemplateRows: origin + 'px minmax(0, 1fr)' },
    layer: { height: size },
  }
}

// During a jump the browser can still be holding the previous window at
// the edge. Measure against its normal grid row for keyboard navigation.
// Restore the sticky bounds before paint, including for a second jump.
export function revealNote(target: HTMLElement) {
  const layer = target.closest<HTMLElement>('.cn-scroll-window')
  const bounds = layer?.style.insetBlock
  if (layer && bounds) layer.style.insetBlock = 'auto'
  target.scrollIntoView({ block: 'nearest' })
  if (layer && bounds) layer.style.insetBlock = bounds
}

// A single pane can include pinned, regular and archived groups. All groups
// move together, even when a fling crosses more than one section at once.
export function useScrollWindow(ref: RefObject<HTMLElement | null>) {
  const [range, setRange] = useState({
    start: 0, end: 0, top: 0, height: 0, direction: 0, moving: false, jumping: false, keep: [] as string[],
  })
  useLayoutEffect(() => {
    const track = ref.current
    const pane = track?.closest<HTMLElement>('[data-scrollbar]')
    const layer = track?.querySelector<HTMLElement>('.cn-scroll-window')
    if (!track || !pane || !layer) return
    const style = getComputedStyle(pane)
    let previous = 0
    let previousHeight = 0
    let resume: number | undefined
    let settled: typeof range | undefined
    const schedulePreview = () => {
      window.clearTimeout(resume)
      if (!settled) return
      resume = window.setTimeout(() => {
        if (settled) setRange(settled)
        settled = undefined
      }, 70)
    }
    const measure = (event?: Event) => {
      const height = pane.clientHeight
      const top = track === pane ? pane.scrollTop
        : pane.getBoundingClientRect().top - track.getBoundingClientRect().top
      const buffer = Math.max(320, height * .7)
      const distance = Math.abs(previous - top)
      const update = previousHeight !== height || distance >= buffer / 3
      // Recenter the sticky limits even between React commits. Keep both
      // edges relative to the last painted rows, excluding the pane's padding.
      const offset = Math.max(0, update ? top : previous) - top
      const start = offset - paintMargin - parseFloat(style.paddingTop)
      const end = -offset - paintMargin - parseFloat(style.paddingBottom)
      layer.style.insetBlock = start + 'px ' + end + 'px'
      if (!update) {
        // Short deltas still belong to the same gesture. Don't replace
        // the visible excerpts until the last scroll event has settled.
        if (event && settled) schedulePreview()
        return
      }
      // ResizeObserver can fire when the composer or a section folds. Only
      // commit synchronously for scrolling to avoid a resize feedback loop.
      const moving = event?.type === 'scroll' && previousHeight > 0 && distance >= buffer / 3
      const direction = moving ? Math.sign(top - previous) : 0
      const jumping = moving && distance > buffer
      previous = top
      previousHeight = height
      const keep: string[] = []
      const selection = window.getSelection()
      if (selection && !selection.isCollapsed) {
        for (const node of [selection.anchorNode, selection.focusNode]) {
          const item = node?.parentElement?.closest<HTMLElement>('[data-note-id]')
          if (item && track.contains(item)) keep.push(item.dataset.noteId!)
        }
      }
      for (const item of track.querySelectorAll<HTMLElement>('[data-note-id]:is(:focus-within,:active,.has-popover,[data-lifted])')) {
        keep.push(item.dataset.noteId!)
      }
      const next = { start: top - buffer, end: top + height + buffer, top, height, direction, keep, moving, jumping }
      // Commit new coordinates together with their content. A scrollbar
      // jump can leave every mounted row behind, so narrow the range first.
      if (moving) flushSync(() => setRange(jumping
        ? { ...next, start: top - buffer / 3, end: top + height + buffer / 3 } : next))
      else setRange(next)
      settled = moving ? { ...next, moving: false, jumping: false } : undefined
      schedulePreview()
    }
    measure()
    const observer = new ResizeObserver(() => measure())
    observer.observe(pane)
    if (pane !== track) observer.observe(track)
    pane.addEventListener('scroll', measure, { passive: true })
    return () => {
      observer.disconnect()
      window.clearTimeout(resume)
      pane.removeEventListener('scroll', measure)
    }
  }, [ref])
  return range
}

export function useNoteRange(viewport: ReturnType<typeof useScrollWindow>, notes: { id: string }[],
  focusedId: string | null, offset = 0) {
  const byId = useMemo(() => new Map(notes.map((note, i) => [note.id, i])), [notes])
  return useMemo(() => {
    const retained = new Set<number>()
    for (const id of [...viewport.keep, focusedId]) {
      const index = id && byId.get(id)
      if (typeof index === 'number') retained.add(index)
    }
    const { start, end, top } = viewport
    return { ...viewport, start: start - offset, end: end - offset, top: top - offset, retained }
  }, [viewport, byId, focusedId, offset])
}
