import {
  Archive, ArchiveRestore, Bell, CheckSquare, Circle, CircleCheck, Ellipsis, RotateCcw, Square, Trash2,
} from 'lucide-react'
import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, type TouchEvent } from 'react'
import {
  formatReminderDisplay, getNoteSurface, isReminderOverdue, parseChecklist,
  stripMarkdownSyntax,
} from '../lib/notes'
import { dayKey } from '../lib/noteDate'
import type { Note } from '../types/note'
import { highlight } from './highlight'
import { IconButton } from './Controls'
import { feedback, type Vault } from './device'
import { Photos } from './Photos'

const RichBody = lazy(() => import('./RichBody'))
const maxPreview = 4096

function noteTime(timestamp: number) {
  const date = new Date(timestamp)
  const clock = date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })
  return dayKey(date) + ' ' + clock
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
  const longPressed = useRef(false)
  const ignoreClickUntil = useRef(0)
  const [offset, setOffset] = useState<number | null>(null)
  useEffect(() => () => window.clearTimeout(hold.current), [])

  const cancel = () => {
    window.clearTimeout(hold.current)
    start.current = null
    setOffset(null)
  }
  const onTouchStart = (event: TouchEvent) => {
    longPressed.current = false
    if (event.touches.length !== 1) return cancel()
    const point = event.touches[0]
    start.current = { x: point.clientX, y: point.clientY, dx: 0, sliding: false }
    hold.current = window.setTimeout(() => {
      longPressed.current = true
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
  const onTouchEnd = (event: TouchEvent) => {
    if (longPressed.current) {
      // WebKit may send the synthesized click to the sheet under the finger.
      event.preventDefault()
      longPressed.current = false
      return cancel()
    }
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
  const selected = vault.selectedIds.includes(note.id)
  const [busy, setBusy] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [clipped, setClipped] = useState<'body' | 'other' | null>(null)
  const card = useRef<HTMLDivElement>(null)
  const open = () => vault.setActiveNoteId(note.id)
  const tasks = note.isChecklist ? parseChecklist(note.content) : []
  const markdown = note.isChecklist ? '' : expanded ? note.content : note.content.slice(0, maxPreview)
  const rich = /(^\s*(?:\d+[.)]|[-+>]|#{1,6})\s|[*_`[<])/m.test(markdown)
  const plain = rich ? stripMarkdownSyntax(markdown) : markdown
  const canExpand = expanded || clipped || tasks.length > 4 || (!note.isChecklist && note.content.length > maxPreview)
  useLayoutEffect(() => {
    if (expanded || !card.current) return
    const blocks = Array.from(card.current.querySelectorAll<HTMLElement>('.cn-ios-preview h2, .cn-ios-brief, .cn-ios-task span'))
    const measure = () => {
      const overflow = blocks.filter(node => node.scrollHeight > node.clientHeight + 1)
      const body = overflow.some(node => node.classList.contains('cn-ios-brief'))
      setClipped(body ? 'body' : overflow.length ? 'other' : null)
    }
    const observer = new ResizeObserver(measure)
    for (const block of blocks) {
      observer.observe(block)
      if (block.firstElementChild) observer.observe(block.firstElementChild)
    }
    measure()
    return () => observer.disconnect()
  }, [expanded, note.content, note.title, note.isChecklist, searchQuery])
  const toggleExpanded = () => {
    setExpanded(!expanded)
    if (!expanded) return
    const el = card.current
    const feed = el?.closest('main')
    if (el && feed && el.getBoundingClientRect().top < feed.getBoundingClientRect().top) {
      el.scrollIntoView({ block: 'start' })
    }
  }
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
      <div ref={card} className="cn-ios-card" data-expanded={expanded} data-clipped={clipped} inert={vault.selecting}
        {...swipe} style={{ backgroundColor: surface, ...swipe.style }}>
        <div className="cn-ios-card-meta">
          {note.pinned && <span>置顶 ·</span>}
          <time>{Number.isFinite(new Date(note.createdAt).getTime()) ? noteTime(note.createdAt) : '时间未知'}</time>
          {note.archived && !note.trashed && <span>已归档</span>}
          {!vault.selecting && <IconButton label="更多操作" icon={Ellipsis} onClick={more} />}
        </div>
        <div className="cn-ios-preview" role="button" tabIndex={0}
          aria-label={[note.title, plain].filter(Boolean).join(' ') || (tasks.length ? '清单' : '无标题记事')}
          onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') open() }}
          onClick={open}>
          {note.title && <h2>{highlight(note.title, searchQuery)}</h2>}
          {markdown && (
            <div className="cn-ios-brief">
              <div>
                {rich ? (
                  <Suspense fallback={<p>{highlight(plain, searchQuery)}</p>}>
                    <RichBody markdown={markdown} query={searchQuery} />
                  </Suspense>
                ) : <p>{highlight(plain.replace(/\n{2,}/g, '\n'), searchQuery)}</p>}
              </div>
            </div>
          )}
          {!note.title && !markdown && <p>{tasks.length ? '清单' : note.images.length ? '图片记事' : '无标题记事'}</p>}
        </div>
        {tasks.slice(0, expanded ? undefined : 4).map((item, index) => (
          <button key={item.id} className="cn-ios-task" aria-pressed={item.checked}
            disabled={busy || note.trashed} onClick={() => void perform(() => vault.toggleNoteTask(note, index))}>
            {item.checked ? <CheckSquare size={19} /> : <Square size={19} />}
            <span>{highlight(item.text || '空白项', searchQuery)}</span>
          </button>
        ))}
        {canExpand && <button className="cn-ios-more" aria-expanded={expanded} onClick={toggleExpanded}>
          {expanded ? '收起' : tasks.length > 4 ? `展开剩余 ${tasks.length - 4} 项` : '展开'}
        </button>}
        {note.images.length > 0 && <Photos images={note.images} preview />}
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
      {vault.selecting && <button className="cn-ios-select-note" aria-pressed={selected}
        aria-label={`选择 ${(note.title || plain || '图片记事').slice(0, 60)}`}
        onClick={() => vault.toggleSelectNote(note.id)}>
        {selected ? <CircleCheck size={23} /> : <Circle size={23} />}
      </button>}
    </article>
  )
}
