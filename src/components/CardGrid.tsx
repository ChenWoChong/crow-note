import { useLayoutEffect, useRef, type ReactNode } from 'react'
import type { Note } from '../types/note'

interface CardGridProps {
  notes: Note[]
  expandedPaths: ReadonlySet<string>
  renderCard: (note: Note) => ReactNode
}

export function CardGrid({ notes, expandedPaths, renderCard }: CardGridProps) {
  const gridRef = useRef<HTMLDivElement>(null)

  // Measure natural card heights, including late-loading images. CSS handles
  // column count and two-column spans without moving cards between parents.
  useLayoutEffect(() => {
    const grid = gridRef.current
    if (!grid) return
    const observer = new ResizeObserver((entries) => {
      const rowHeight = parseFloat(getComputedStyle(grid).gridAutoRows)
      for (const { target, contentRect } of entries) {
        if (target instanceof HTMLElement && contentRect.height > 0) {
          // Three empty tracks leave 12px vertically, independent of the side toolbar.
          const rows = Math.ceil(contentRect.height / rowHeight) + 3
          target.style.gridRowEnd = `span ${rows}`
        }
      }
    })
    for (const cell of grid.children) observer.observe(cell)
    return () => observer.disconnect()
  }, [notes])

  return (
    <div className="cn-masonry" ref={gridRef}>
      {notes.map((note) => (
        <div className="cn-masonry-cell" key={note.path} data-expanded={expandedPaths.has(note.path)}>
          {renderCard(note)}
        </div>
      ))}
    </div>
  )
}
