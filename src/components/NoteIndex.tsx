import { isComposing } from '../lib/shortcuts'
import type { useSidebar } from '../hooks/useSidebar'
import { Check, Circle, Pin } from 'lucide-react'
import { stripMarkdownSyntax } from '../lib/notes'
import type { Note } from '../types/note'
import { Button } from './ui/button'

interface NoteIndexProps {
  pane: ReturnType<typeof useSidebar>
  notes: Note[]
  currentPath: string
  focusedId: string | null
  selectedIds: string[]
  editing: ReadonlySet<string>
  onFocusNote: (id: string) => void
  onOpen: (note: Note) => void
  onToggle: (id: string) => void
}

export function NoteIndex({
  pane, notes, currentPath, focusedId, selectedIds, editing, onFocusNote, onOpen, onToggle,
}: NoteIndexProps) {
  return (
    <section className="cn-index" id="cn-index" aria-label="笔记目录"
      onMouseEnter={pane.showPreview} onFocus={pane.showPreview}
      onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget) && !event.currentTarget.matches(':hover')) {
          pane.leavePreview(event.relatedTarget)
        }
      }}>
      {notes.map((note, index) => {
        const selected = selectedIds.includes(note.id)
        const title = note.title.trim()
        const summary = title || stripMarkdownSyntax(note.content).replace(/\s+/g, ' ')
        const fallback = note.images.length ? '图片' : note.fileName
        const caption = title || (summary ? `${summary.match(/^.{1,5}/u)?.[0]}...` : fallback)
        return (
          <div key={note.path} data-note-id={note.id} className="cn-entry"
            onFocus={() => onFocusNote(note.id)}
            onKeyDown={(event) => {
              if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || isComposing(event.nativeEvent)) return
              const destinations: Record<string, number> = {
                ArrowUp: index - 1, k: index - 1,
                ArrowDown: index + 1, j: index + 1,
                Home: 0, End: notes.length - 1,
              }
              const target = destinations[event.key]
              if (target === undefined) return
              event.preventDefault()
              if (notes[target]) onFocusNote(notes[target].id)
            }}
            data-current={note.path === currentPath} data-focused={note.id === focusedId}>
            <button className="cn-entry-content" type="button" aria-current={note.path === currentPath}
              title={summary.slice(0, 100) || caption} onClick={() => onOpen(note)}>
              <span>{caption}</span>
              {note.pinned && <Pin size={14} aria-label="已置顶" />}
            </button>
            {!note.trashed && !editing.has(note.path) && (
              <Button variant="ghost" size="icon-sm" className="cn-entry-select" aria-pressed={selected}
                title={selected ? '取消选择' : '选择笔记'} onClick={() => onToggle(note.id)}>
                {selected ? <Check /> : <Circle />}
              </Button>
            )}
          </div>
        )
      })}
    </section>
  )
}
