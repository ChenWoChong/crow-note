import { Check, Circle, Pin } from 'lucide-react'
import { formatEditedTime, stripMarkdownSyntax } from '../lib/notes'
import type { Note } from '../types/note'
import { Button } from './ui/button'

interface NoteIndexProps {
  notes: Note[]
  currentPath: string
  focusedId: string | null
  selectedIds: string[]
  onOpen: (note: Note) => void
  onToggle: (id: string) => void
}

export function NoteIndex({ notes, currentPath, focusedId, selectedIds, onOpen, onToggle }: NoteIndexProps) {
  return (
    <section className="cn-index" aria-label="笔记目录">
      {notes.map((note) => {
        const selected = selectedIds.includes(note.id)
        const summary = stripMarkdownSyntax(note.content).replace(/\n+/g, ' / ')
        return (
          <div key={note.path} data-note-id={note.id} className="cn-entry"
            data-current={note.path === currentPath} data-focused={note.id === focusedId}>
            <button className="cn-entry-content" type="button" aria-current={note.path === currentPath}
              onClick={() => onOpen(note)}>
              <strong>{note.title || summary || '无标题笔记'}</strong>
              <span>{note.title && summary ? summary : note.images.length ? '图片' : note.fileName}</span>
              <small>
                <time>{formatEditedTime(note.updatedAt).replace('上次修改时间：', '')}</time>
                <span>{note.labels.join(' · ')}</span>
                {note.pinned && <Pin size={14} aria-label="已置顶" />}
              </small>
            </button>
            {!note.trashed && (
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
