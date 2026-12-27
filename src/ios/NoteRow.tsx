import {
  Archive, ArchiveRestore, ChevronDown, ChevronUp, Circle, CircleCheck, Ellipsis, Pencil, Pin, RotateCcw, Trash2,
} from 'lucide-react'
import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type TouchEvent } from 'react'
import { CardLinks } from '../components/CardLinks'
import { clipPreviewControls, useCardTasks, useMarkdownPreview } from '../hooks/useMarkdownPreview'
import { getNoteSurface, indexTitle, stripMarkdownSyntax } from '../lib/notes'
import { hasPrimaryModifier, isComposing } from '../lib/shortcuts'
import { groupMove } from './feedActions'
import { dayKey } from '../lib/noteDate'
import type { Note } from '../types/note'
import { highlight } from './highlight'
import { IconButton } from './Controls'
import { feedback, type Vault } from './device'
import { PhoneTags } from './PhoneTags'
import { Photos } from './Photos'

const ReadOnlyMarkdown = lazy(() => import('../components/NoteMilkdown').then(module => ({ default: module.NoteMilkdown })))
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
  covered: boolean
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
    const target = event.target as Element
    if (event.touches.length !== 1 || target.closest('button:not(.cn-ios-open), a, img, .cn-markdown-positioner, .table-wrapper, .cm-scroller')) return cancel()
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

export function NoteRow({ vault, note, covered, revealed, reveal, more, confirmDelete }: RowProps) {
  const swipe = useReveal(revealed, reveal, more)
  const { searchQuery } = vault
  const compact = vault.viewMode === 'split'
  const entry = compact ? indexTitle(note) : null
  const selected = vault.selectedIds.includes(note.id)
  const [busy, setBusy] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [clipped, setClipped] = useState<'body' | 'other' | null>(null)
  const card = useRef<HTMLDivElement>(null)
  const open = () => vault.setActiveNoteId(note.id)
  const { bodyRef, renderBody, hasBody } = useMarkdownPreview(note, expanded, searchQuery, covered || compact)
  const toggleTask = useCardTasks(note, vault.patchNote)
  const markdown = expanded ? note.content : note.content.slice(0, maxPreview)
  const plain = stripMarkdownSyntax(note.content.slice(0, 240))
  const [remaining, setRemaining] = useState(0)
  const canExpand = expanded || clipped || note.content.length > maxPreview
  useLayoutEffect(() => {
    if (compact || expanded || !card.current) return
    const title = card.current.querySelector<HTMLElement>('.cn-ios-card-title')
    const body = bodyRef.current
    const measure = () => {
      if (body && !renderBody) return
      if (body) clipPreviewControls(body, true)
      setRemaining(note.isChecklist ? body?.querySelectorAll('.cn-md-task > button[inert]').length ?? 0 : 0)
      setClipped(body && body.scrollHeight > body.clientHeight + 1 ? 'body'
        : title && title.scrollHeight > title.clientHeight + 1 ? 'other' : null)
    }
    const observer = new ResizeObserver(measure)
    if (title) observer.observe(title)
    if (body) {
      observer.observe(body)
      if (body.firstElementChild) observer.observe(body.firstElementChild)
    }
    measure()
    return () => {
      observer.disconnect()
      if (body) clipPreviewControls(body, false)
    }
  }, [compact, expanded, note.title, note.isChecklist, markdown, renderBody, bodyRef])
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

  const rowKey = (event: KeyboardEvent<HTMLElement>) => {
    const { target, currentTarget, nativeEvent, code, key, shiftKey } = event
    if (target !== currentTarget || event.defaultPrevented || event.altKey ||
        hasPrimaryModifier(nativeEvent) || isComposing(nativeEvent) || covered) return
    const run = (action: () => void) => {
      event.preventDefault()
      if (!event.repeat && !busy) action()
    }
    if (!shiftKey && code === 'KeyX' && !note.trashed) return run(() => {
      if (vault.selecting) vault.toggleSelectNote(note.id)
      else {
        vault.beginSelection(note.id)
        currentTarget.focus({ preventScroll: true })
      }
    })
    if (vault.selecting) return
    if (key === 'Enter') return run(!compact && canExpand ? toggleExpanded : open)
    if (note.trashed) return
    if (shiftKey && (code === 'KeyJ' || code === 'KeyK')) {
      const order = groupMove(vault, note)
      if (order) run(() => void perform(async () => {
        await order.move(code === 'KeyJ' ? 1 : -1)
        requestAnimationFrame(() => {
          if (document.activeElement !== document.body && document.activeElement !== currentTarget) return
          currentTarget.focus({ preventScroll: true })
          currentTarget.scrollIntoView({ block: 'nearest' })
        })
      }))
    } else if (key === 'Delete' || key === 'Backspace' || key === '#') {
      run(() => void perform(() => vault.moveToTrash(note)))
    } else if (!shiftKey) {
      if (key === 'F2') run(() => vault.setActiveNoteId(note.id, 'edit'))
      if (code === 'KeyF') run(() => void perform(() => vault.patchNote(note, { pinned: !note.pinned, archived: false })))
      if (code === 'KeyE') run(() => void perform(() => vault.toggleArchive(note)))
    }
  }

  return (
    <article className="cn-ios-swipe" tabIndex={-1} onKeyDown={rowKey} id={'ios-note-' + note.id} data-revealed={revealed} aria-label={note.title || '笔记'}>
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
      {entry ? (
        <div className="cn-ios-entry" inert={vault.selecting} {...swipe}>
          <button type="button" className="cn-ios-open" aria-label={entry.description} onClick={open}>
            <span>{highlight(entry.caption, searchQuery)}</span>
            {note.pinned && <Pin size={15} aria-label="已置顶" />}
          </button>
          {!vault.selecting && <IconButton label="更多操作" icon={Ellipsis} onClick={more} />}
        </div>
      ) : (
        <div ref={card} className="cn-ios-card" data-expanded={expanded} data-clipped={clipped} inert={vault.selecting}
          {...swipe} style={{ backgroundColor: surface, ...swipe.style }}>
          <div className="cn-ios-card-meta">
            <button className="cn-ios-open" onClick={open}
              aria-label={(note.title || plain).slice(0, 60) || (note.images.length ? '图片笔记' : '无标题笔记')}>
              <time>{Number.isFinite(new Date(note.createdAt).getTime()) ? noteTime(note.createdAt) : '时间未知'}</time>
              {note.archived && !note.trashed && <span>已归档</span>}
            </button>
            {!vault.selecting && <>
              {!note.trashed && <>
                <IconButton label={note.pinned ? '取消置顶' : '置顶笔记'} icon={Pin} aria-pressed={note.pinned}
                  className={note.pinned ? 'is-pinned' : ''} disabled={busy}
                  onClick={() => void perform(() => vault.patchNote(note, { pinned: !note.pinned, archived: false }))} />
                <IconButton label="编辑笔记" icon={Pencil} onClick={() => vault.setActiveNoteId(note.id, 'edit')} />
              </>}
              <IconButton label="更多操作" icon={Ellipsis} onClick={more} />
            </>}
          </div>
          {note.images.length > 0 && <Photos images={note.images} preview />}
          <div className="cn-ios-preview" onClick={event => {
            if ((event.target as Element).closest('button, a, img, .cn-markdown-actions, .cn-markdown-positioner')) return
            const selection = window.getSelection()
            if (selection && !selection.isCollapsed && event.currentTarget.contains(selection.anchorNode)) return
            open()
          }}>
            {note.title && <h2 className="cn-ios-card-title">{highlight(note.title, searchQuery)}</h2>}
            {hasBody && (
              <div className="cn-ios-brief" ref={bodyRef}>
                {renderBody ? <div>
                  <Suspense fallback={<p>{highlight(plain, searchQuery)}</p>}>
                    <ReadOnlyMarkdown key={note.path} mobile readOnly initialValue={markdown} notePath={note.path}
                      onToggleTask={note.trashed ? undefined : toggleTask} onChange={() => {}} />
                  </Suspense>
                </div> : <p className="cn-ios-excerpt" aria-hidden>{plain}</p>}
              </div>
            )}
            {!note.title && !hasBody && <p>{note.images.length ? '图片笔记' : '无标题笔记'}</p>}
          </div>
          <CardLinks title={note.title} content={note.content} />
          {(note.labels.length > 0 || canExpand) && (
            <div className="cn-ios-card-footer">
              <PhoneTags labels={note.labels} query={searchQuery}
                choose={label => note.trashed ? open() : vault.setRoute({ kind: 'label', label })} />
              {canExpand && <button className="cn-ios-more" aria-expanded={expanded} onClick={toggleExpanded}
                aria-label={expanded ? '收起' : remaining ? `展开剩余 ${remaining} 项` : '展开'}>
                {expanded ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
              </button>}
            </div>
          )}
        </div>
      )}
      {vault.selecting && <button className="cn-ios-select-note" aria-pressed={selected}
        aria-label={`选择 ${(note.title || plain || '图片笔记').slice(0, 60)}`}
        onClick={() => vault.toggleSelectNote(note.id)}>
        {selected ? <CircleCheck size={23} /> : <Circle size={23} />}
      </button>}
    </article>
  )
}
