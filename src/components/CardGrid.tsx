import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { revealNote, scrollFrame, useNoteRange, useScrollWindow } from '../hooks/useScrollWindow'
import { cardsBetween, layoutCards, promoteCards, windowCards, type CardLayout, type CardStage } from '../lib/cardLayout'
import { contentLength } from '../lib/notes'
import type { NoteEntry } from '../types/note'

interface CardGridProps {
  notes: NoteEntry[]
  focusedId: string | null
  register: (grid: HTMLElement, layout: CardLayout, notes: NoteEntry[]) => () => void
  renderCard: (note: NoteEntry, slot: CardSlotProps) => ReactNode
}

export interface CardSlotProps {
  index: number
  reservedHeight: number
  stage: CardStage
  onMeasure: (index: number, path: string, height: number) => void
}

function estimate(note: NoteEntry) {
  const body = Math.min(360, Math.ceil(contentLength(note) / 18) * 26)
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

const Viewport = createContext<ReturnType<typeof useScrollWindow> | null>(null)

// Keep section headers and all lanes on the same sticky layer. Each section
// retains its own layout coordinates for selection and keyboard navigation.
export function CardViewport({ children }: { children: ReactNode }) {
  const track = useRef<HTMLDivElement>(null)
  const sections = useRef<HTMLDivElement>(null)
  const range = useScrollWindow(track)
  const [extent, setExtent] = useState(0)
  useLayoutEffect(() => {
    const content = sections.current!
    const measure = () => setExtent(content.offsetHeight)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(content)
    return () => observer.disconnect()
  }, [])
  const frame = scrollFrame(range, extent)
  return (
    <div className="cn-notes-container" ref={track} style={frame.track}>
      <div className="cn-scroll-window" style={frame.layer}>
        <div className="cn-card-sections" ref={sections} style={{ top: -frame.origin }}>
          <Viewport value={range}>{children}</Viewport>
        </div>
      </div>
    </div>
  )
}

export function CardGrid({ notes, focusedId, register, renderCard }: CardGridProps) {
  const gridRef = useRef<HTMLDivElement>(null)
  const [geometry, setGeometry] = useState({ columns: 1, width: 0, gap: 0, offset: 0 })
  const { columns, width, gap, offset } = geometry
  const viewport = useContext(Viewport)!
  const range = useNoteRange(viewport, notes, focusedId, offset)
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
      const offset = grid.offsetTop
      if (!width) return
      setGeometry(old => old.width === width && old.columns === tracks.length && old.gap === gap && old.offset === offset
        ? old : { columns: tracks.length, width, gap, offset })
    }
    measure()
    const resize = new ResizeObserver(measure)
    resize.observe(grid)
    // A preceding section may fold or change height without resizing this grid.
    resize.observe(grid.closest('.cn-card-sections')!)
    return () => resize.disconnect()
  }, [notes])

  const onMeasure = useCallback((index: number, path: string, height: number) => {
    if (!height) return
    setSizes(previous => {
      if (previous.notes[index]?.path !== path || previous.heights[index] === height) return previous
      const heights = previous.heights.slice()
      heights[index] = height
      return { notes: previous.notes, heights }
    })
  }, [])

  useLayoutEffect(() => {
    const grid = gridRef.current!
    const pane = grid.closest<HTMLElement>('.cn-main')!
    const old = previous.current
    previous.current = { notes, layout }
    const target = document.activeElement
    if (target instanceof HTMLElement && target.hasAttribute('data-keyboard-anchor') && grid.contains(target)) {
      // Apply the new layout and reveal the destination in the same frame.
      // The first visible card can move independently in a different lane.
      revealNote(target)
    } else if (old?.notes === notes && old.layout.width && pane.scrollTop > 0) {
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

  const [previousWindow, setWindow] = useState(() => windowCards(layout, range, notes))
  const visible = previousWindow.layout === layout && previousWindow.range === range
    ? previousWindow : windowCards(layout, range, notes, previousWindow)
  if (visible !== previousWindow) setWindow(visible)
  useLayoutEffect(() => {
    if (!visible.pending.length) return
    const frame = requestAnimationFrame(() => setWindow(current =>
      current === visible ? promoteCards(current) : current))
    return () => cancelAnimationFrame(frame)
  }, [visible])

  return (
    <div className="cn-masonry" ref={gridRef} style={{ height: layout.height }}>
      {width > 0 && visible.cards.map(({ index: i, key, stage }) => (
        <div className="cn-masonry-cell" key={key}
          style={{ top: layout.top[i], gridColumn: (layout.column[i] + 1) + ' / span 1' }}>
          {renderCard(notes[i], { index: i, reservedHeight: layout.heights[i], stage, onMeasure })}
        </div>
      ))}
    </div>
  )
}
