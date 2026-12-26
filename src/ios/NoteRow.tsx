import {
  Archive, ArchiveRestore, Bell, CheckSquare, Ellipsis, Pin, RotateCcw, Square, Trash2,
} from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode, type TouchEvent } from 'react'
import {
  formatReminderDisplay, getNoteSurface, isReminderOverdue, parseChecklist,
  resolveImageSrc, stripMarkdownSyntax,
} from '../lib/notes'
import type { Note } from '../types/note'
import { IconButton } from './Controls'
import { feedback, type Vault } from './device'

function noteTime(timestamp: number) {
  const date = new Date(timestamp)
  const today = new Date()
  const yesterday = new Date(today)
  yesterday.setDate(today.getDate() - 1)
  const clock = date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })
  if (date.toDateString() === today.toDateString()) return `今天 ${clock}`
  if (date.toDateString() === yesterday.toDateString()) return `昨天 ${clock}`
  const year = date.getFullYear() === today.getFullYear() ? '' : `${date.getFullYear()} 年 `
  return `${year}${date.getMonth() + 1} 月 ${date.getDate()} 日  ${clock}`
}

function highlight(value: string, term: string) {
  const needle = term.trim().toLowerCase()
  if (!needle) return value
  const text = value.toLowerCase()
  const parts: ReactNode[] = []
  let offset = 0
  for (let i = text.indexOf(needle); i !== -1; i = text.indexOf(needle, offset)) {
    parts.push(value.slice(offset, i), <mark key={i}>{value.slice(i, i + needle.length)}</mark>)
    offset = i + needle.length
  }
  parts.push(value.slice(offset))
  return parts
}

interface RowProps {
  note: Note
  vault: Vault
  revealed: boolean
  reveal: (open: boolean) => void
  more: () => void
  confirmDelete: () => void
}

const revealWidth = 152

function useReveal(revealed: boolean, reveal: RowProps['reveal'], more: () => void) {
  const start = useRef<{ x: number; y: number; dx: number; sliding: boolean } | null>(null)
  const hold = useRef<number | undefined>(undefined)
  const ignoreClickUntil = useRef(0)
  const [offset, setOffset] = useState<number | null>(null)
  useEffect(() => () => window.clearTimeout(hold.current), [])

  const cancel = () => {
    window.clearTimeout(hold.current)
    start.current = null
    setOffset(null)
  }
  const onTouchStart = (event: TouchEvent) => {
    if (event.touches.length !== 1) return cancel()
    const point = event.touches[0]
    start.current = { x: point.clientX, y: point.clientY, dx: 0, sliding: false }
    hold.current = window.setTimeout(() => {
      ignoreClickUntil.current = performance.now() + 800
      feedback('impact')
      more()
      cancel()
    }, 480)
  }
  const onTouchMove = (event: TouchEvent) => {
    const gesture = start.current
    if (!gesture) return
    const dx = event.touches[0].clientX - gesture.x
    const dy = event.touches[0].clientY - gesture.y
    if (!gesture.sliding) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 9) return
      window.clearTimeout(hold.current)
      if (Math.abs(dx) <= Math.abs(dy) || (!revealed && dx > 0)) return cancel()
      gesture.sliding = true
    }
    gesture.dx = dx
    setOffset(Math.min(0, Math.max(-revealWidth, dx - (revealed ? revealWidth : 0))))
  }
  const onTouchEnd = () => {
    const gesture = start.current
    if (gesture?.sliding) {
      ignoreClickUntil.current = performance.now() + 350
      const open = revealed ? gesture.dx < 38 : gesture.dx < -48
      if (open !== revealed) feedback('tap')
      reveal(open)
    }
    cancel()
  }
  return {
    onTouchStart, onTouchMove, onTouchEnd, onTouchCancel: cancel,
    onClickCapture(event: React.MouseEvent) {
      if (revealed || performance.now() < ignoreClickUntil.current) {
        event.stopPropagation()
        event.preventDefault()
        reveal(false)
      }
    },
    style: {
      transform: `translateX(${offset ?? (revealed ? -revealWidth : 0)}px)`,
      transition: offset === null ? undefined : 'none',
    },
  }
}

export function NoteRow({ vault, note, revealed, reveal, more, confirmDelete }: RowProps) {
  const swipe = useReveal(revealed, reveal, more)
  const { searchQuery } = vault
  const [busy, setBusy] = useState(false)
  const open = () => vault.setActiveNoteId(note.id)
  const tasks = note.isChecklist ? parseChecklist(note.content) : []
  const content = note.isChecklist ? '' : stripMarkdownSyntax(note.content)
  const primary = note.trashed ? '还原' : note.archived ? '取消归档' : '归档'
  const ActionIcon = note.trashed ? RotateCcw : note.archived ? ArchiveRestore : Archive
  const surface = note.color === 'default' ? undefined : getNoteSurface(note.color)
  const perform = async (operation: () => Promise<unknown>) => {
    if (busy) return
    setBusy(true)
    reveal(false)
    try { await operation() } finally { setBusy(false) }
  }

  return (
    <article className="cn-ios-swipe" id={'ios-note-' + note.id} data-revealed={revealed} aria-label={note.title || '记事'}>
      <div className="cn-ios-swipe-options" inert={!revealed} aria-hidden={!revealed}>
        <button disabled={busy} onClick={() => void perform(() => note.trashed
          ? vault.restoreFromTrash(note) : vault.toggleArchive(note))}>
          <ActionIcon size={20} />{primary}
        </button>
        <button disabled={busy} onClick={() => {
          if (note.trashed) { reveal(false); confirmDelete() }
          else void perform(() => vault.moveToTrash(note))
        }}>
          <Trash2 size={20} />{note.trashed ? '永久删除' : '回收站'}
        </button>
      </div>
      <div className="cn-ios-card" {...swipe} style={{ backgroundColor: surface, ...swipe.style }}>
        <div className="cn-ios-card-meta">
          {note.pinned && <Pin size={15} fill="currentColor" aria-label="已置顶" />}
          <time>{Number.isFinite(new Date(note.createdAt).getTime()) ? noteTime(note.createdAt) : '时间未知'}</time>
          {note.archived && !note.trashed && <span>已归档</span>}
          <IconButton label="更多操作" icon={Ellipsis} onClick={more} />
        </div>
        <div className="cn-ios-preview" role="button" tabIndex={0}
          onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') open() }}
          onClick={open}>
          {note.title && <h2>{highlight(note.title, searchQuery)}</h2>}
          {content && <p>{highlight(content.replace(/\n{2,}/g, '\n'), searchQuery)}</p>}
          {!note.title && !content && !note.images.length && <p>{tasks.length ? '清单' : '无标题记事'}</p>}
          {note.images.length > 0 && (
            <div className="cn-ios-thumbs">
              {note.images.slice(0, 3).map((src, i) => (
                <img key={src + i} loading="lazy" src={resolveImageSrc(src)} alt={`图片 ${i + 1}`} />
              ))}
              {note.images.length > 3 && <span>+{note.images.length - 3}</span>}
            </div>
          )}
        </div>
        {tasks.slice(0, 4).map((item, index) => (
          <button key={item.id} className="cn-ios-task" aria-pressed={item.checked}
            disabled={busy || note.trashed} onClick={() => void perform(() => vault.toggleNoteTask(note, index))}>
            {item.checked ? <CheckSquare size={19} /> : <Square size={19} />}
            <span>{highlight(item.text || '空白项', searchQuery)}</span>
          </button>
        ))}
        {tasks.length > 4 && <button className="cn-ios-more" onClick={open}>还有 {tasks.length - 4} 项</button>}
        {(note.labels.length > 0 || note.reminder) && (
          <div className="cn-ios-tags">
            {note.reminder && <button data-overdue={isReminderOverdue(note.reminder)} onClick={open}>
              <span><Bell size={14} />{formatReminderDisplay(note.reminder)}</span>
            </button>}
            {note.labels.map((label) => (
              <button key={label} onClick={() => note.trashed ? open() : vault.setRoute({ kind: 'label', label })}>
                <span>#{highlight(label, searchQuery)}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </article>
  )
}
