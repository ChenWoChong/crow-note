import { useCallback, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useScrollWindow } from '../hooks/useScrollWindow'
import { cardsBetween, layoutCards, type CardLayout } from '../lib/cardLayout'
import type { NoteEntry } from '../types/note'

interface CardGridProps {
  notes: NoteEntry[]
  focusedId: string | null
  register: (grid: HTMLElement, layout: CardLayout, notes: NoteEntry[]) => () => void
  renderCard: (note: NoteEntry, reservedHeight: number, jumping: boolean) => ReactNode
}

function estimate(note: NoteEntry) {
  const body = Math.min(360, Math.ceil(('content' in note ? note.content.length : note.contentLength) / 18) * 26)
  return Math.max(120, body + (note.title ? 106 : 70))
}

interface Sizes {
  notes: NoteEntry[]
  heights: Float64Array
}

// A change in membership or ordering needs a path lookup. While scrolling,
// the observer can update a compact numeric snapshot directly by position.
function sizesFor(notes: NoteEntry[], previous?: Sizes): Sizes {
  const known = new Map<string, number>()
  previous?.notes.forEach((note, i) => known.set(note.path, previous.heights[i]))
  const heights = new Float64Array(notes.length)
  notes.forEach((note, i) => { heights[i] = known.get(note.path) ?? estimate(note) })
  return { notes, heights }
}

export function CardGrid({ notes, focusedId, register, renderCard }: CardGridProps) {
  const gridRef = useRef<HTMLDivElement>(null)
  const range = useScrollWindow(gridRef, notes, focusedId)
  const [geometry, setGeometry] = useState({ columns: 1, width: 0, gap: 0 })
  const { columns, width, gap } = geometry
  const [sizes, setSizes] = useState(() => sizesFor(notes))
  const current = notes === sizes.notes ? sizes : sizesFor(notes, sizes)
  if (current !== sizes) setSizes(current)
  const layout = useMemo(() => layoutCards(current.heights, columns, width, gap), [current, columns, width, gap])
  const previous = useRef<{ notes: NoteEntry[], layout: CardLayout } | null>(null)

  useLayoutEffect(() => {
    const grid = gridRef.current!
    const measure = () => {
      const style = getComputedStyle(grid)
      const tracks = style.gridTemplateColumns.split(' ')
      const width = parseFloat(tracks[0])
      const gap = parseFloat(style.columnGap)
      if (!width) return
      setGeometry(old => old.width === width && old.columns === tracks.length && old.gap === gap
        ? old : { columns: tracks.length, width, gap })
    }
    measure()
    const resize = new ResizeObserver(measure)
    resize.observe(grid)
    return () => resize.disconnect()
  }, [])

  const cells = useMemo(() => new ResizeObserver(entries => {
    const updates = entries.flatMap(({ target, contentRect: { height } }) => {
      if (!height || target.querySelector('.cn-card-excerpt')) return []
      const { index, path } = (target as HTMLElement).dataset
      return [{ index: Number(index), path, height }]
    })
    if (!updates.length) return
    setSizes(previous => {
      let heights = previous.heights
      for (const { index, path, height } of updates) {
        if (previous.notes[index]?.path !== path || heights[index] === height) continue
        if (heights === previous.heights) heights = heights.slice()
        heights[index] = height
      }
      return heights === previous.heights ? previous : { notes: previous.notes, heights }
    })
  }), [])
  const observe = useCallback((el: HTMLDivElement | null) => {
    if (!el) return
    cells.observe(el)
    return () => cells.unobserve(el)
  }, [cells])

  useLayoutEffect(() => {
    const grid = gridRef.current!
    const pane = grid.closest<HTMLElement>('.cn-main')!
    const old = previous.current
    previous.current = { notes, layout }
    if (old?.notes === notes && old.layout.width && pane.scrollTop > 0) {
      // Keep the first visible note at its old screen coordinate when a
      // previously unknown height above it is replaced by a real measurement.
      const top = pane.getBoundingClientRect().top - grid.getBoundingClientRect().top
      const first = cardsBetween(old.layout, top, top + pane.clientHeight)[0]
      if (first !== undefined && old.layout.top[first] !== layout.top[first]) {
        pane.scrollTop += layout.top[first] - old.layout.top[first]
      }
    }
    return register(grid, layout, notes)
  }, [layout, notes, register])

  const visible = new Set(range.retained)
  for (const index of cardsBetween(layout, range.start, range.end)) visible.add(index)
  return (
    <div className="cn-masonry" ref={gridRef} style={{ height: layout.height }}>
      {width > 0 && [...visible].sort((a, b) => a - b).map(i => (
        <div className="cn-masonry-cell" key={notes[i].path} data-path={notes[i].path} data-index={i} ref={range.jumping ? undefined : observe}
          style={{ top: layout.top[i], gridColumn: (layout.column[i] + 1) + ' / span 1' }}>
          {renderCard(notes[i], layout.heights[i], range.jumping && !range.retained.has(i))}
        </div>
      ))}
    </div>
  )
}
