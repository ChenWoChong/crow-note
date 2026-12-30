import { Fragment, useMemo, useRef } from 'react'
import { scrollFrame, useNoteRange, useScrollWindow } from '../hooks/useScrollWindow'
import { isComposing } from '../lib/shortcuts'
import type { useSidebar } from '../hooks/useSidebar'
import { Archive, Check, Circle, Pin } from 'lucide-react'
import type { indexTitles } from '../lib/notes'
import type { NoteEntry } from '../types/note'
import { Button } from './ui/button'

const rowHeight = 44
const headerHeight = 36

interface NoteIndexProps {
  pane: ReturnType<typeof useSidebar>
  notes: NoteEntry[]
  titles: ReturnType<typeof indexTitles>
  currentPath: string
  focusedId: string | null
  selectedIds: ReadonlySet<string>
  onFocusNote: (id: string) => void
  onOpen: (note: NoteEntry) => void
  onToggle: (note: NoteEntry) => void
}

export function NoteIndex({
  pane, notes, titles, currentPath, focusedId, selectedIds, onFocusNote, onOpen, onToggle,
}: NoteIndexProps) {
  const ref = useRef<HTMLElement>(null)
  const viewport = useScrollWindow(ref)
  const range = useNoteRange(viewport, notes, focusedId)
  const { archiveStart, markArchived } = useMemo(() => {
    // Search appends an archive section. Other sorts (e.g. a tag) can interleave it.
    const first = notes.findIndex(note => note.archived && !note.trashed)
    const mixed = first >= 0 && notes.some(note => !note.archived)
    const grouped = mixed && first > 0 && notes.every((note, index) => index < first || note.archived)
    return { archiveStart: grouped ? first : -1, markArchived: mixed && !grouped }
  }, [notes])
  const first = Math.max(0, Math.floor((range.start - headerHeight) / rowHeight))
  const end = Math.min(notes.length, Math.ceil(range.end / rowHeight))
  const rows = new Set(range.retained)
  for (let i = first; i < end; i++) rows.add(i)
  const current = useMemo(() => notes.findIndex(n => n.path === currentPath), [notes, currentPath])
  if (current >= 0) rows.add(current)
  const frame = scrollFrame(range, notes.length * rowHeight + (archiveStart < 0 ? 0 : headerHeight))
  return (
    <section ref={ref} className="cn-index" id="cn-index" aria-label="笔记目录" data-scrollbar=""
      onMouseEnter={pane.showPreview} onFocus={pane.showPreview}
      onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget) && !event.currentTarget.matches(':hover')) {
          pane.leavePreview(event.relatedTarget)
        }
      }}>
      <div className="cn-index-rows" style={frame.track}>
        <div className="cn-scroll-window" style={frame.layer}>
          {[...rows].sort((a, b) => a - b).map(index => {
            const note = notes[index]
            const top = index * rowHeight - frame.origin
            const selected = selectedIds.has(note.id)
            const { caption, description } = titles[index]
            return (
              <Fragment key={note.path}>
                {index === archiveStart && <div className="cn-index-section" style={{ top }}>归档</div>}
                <div data-note-id={note.id} className="cn-entry"
                  style={{ top: top + (archiveStart >= 0 && index >= archiveStart ? headerHeight : 0) }}
                  onFocus={() => onFocusNote(note.id)}
                  onKeyDown={(event) => {
                    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || isComposing(event.nativeEvent)) return
                    const destinations: Record<string, number> = {
                      ArrowUp: index - 1, k: index - 1,
                      ArrowDown: index + 1, j: index + 1,
                    }
                    const target = destinations[event.key]
                    if (target === undefined) return
                    event.preventDefault()
                    if (notes[target]) onFocusNote(notes[target].id)
                  }}
                  data-current={note.path === currentPath} data-focused={note.id === focusedId}>
                  <button className="cn-entry-content" type="button" aria-current={note.path === currentPath}
                    title={description} onClick={() => onOpen(note)}>
                    <span>{caption}</span>
                    {note.pinned && <Pin size={14} aria-label="已置顶" />}
                    {markArchived && note.archived && <Archive size={14} aria-label="已归档" />}
                  </button>
                  {!note.trashed && (
                    <Button variant="ghost" size="icon-sm" className="cn-entry-select" aria-pressed={selected}
                      title={selected ? '取消选择' : '选择笔记'} onClick={() => onToggle(note)}>
                      {selected ? <Check /> : <Circle />}
                    </Button>
                  )}
                </div>
              </Fragment>
            )
          })}
        </div>
      </div>
    </section>
  )
}
