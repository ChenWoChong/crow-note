import { ChevronDown, ChevronUp, Pin } from 'lucide-react'
import { memo, useLayoutEffect, useRef, useState } from 'react'
import { MarkdownPreview } from '../components/MarkdownPreview'
import { NoteMilkdown } from '../components/NoteMilkdown'
import { useLabelLimit } from '../hooks/useLabelLimit'
import { clipPreviewControls, useMarkdownPreview } from '../hooks/useMarkdownPreview'
import { dayKey } from '../lib/noteDate'
import { noteContainsImages } from '../lib/markdownIndex'
import { getNoteSurface, stripMarkdownSyntax } from '../lib/notes'
import type { Note } from '../types/note'
import { Photos } from './Photos'

function noteTime(timestamp: number) {
  const date = new Date(timestamp)
  const clock = date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })
  return dayKey(date) + ' ' + clock
}

// Do not re-render every preview on each keystroke in a new draft.
export const NoteRow = memo(function NoteRow({ note, covered, open }: {
  note: Note
  covered: boolean
  open: (note: Note) => void
}) {
  const [expanded, setExpanded] = useState(false)
  const [clipped, setClipped] = useState<'body' | 'other' | null>(null)
  const card = useRef<HTMLElement>(null)
  const { bodyRef, preview, hasBody, markdown: body } = useMarkdownPreview(note, expanded, '', covered)
  const plain = stripMarkdownSyntax(note.content).slice(0, 240)
  const { ref: tags, visible, hidden } = useLabelLimit(note.labels, expanded ? 0 : 2)
  const canExpand = expanded || clipped || hidden > 0 || preview?.clipped
  useLayoutEffect(() => {
    if (expanded || !card.current) return
    const title = card.current.querySelector<HTMLElement>('.cn-ios-card-title')
    const body = bodyRef.current
    const measure = () => {
      if (body && !preview) return
      if (body) clipPreviewControls(body, true)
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
  }, [expanded, note.title, preview, bodyRef])
  const toggleExpanded = () => {
    setExpanded(!expanded)
    if (!expanded) return
    const el = card.current
    const feed = el?.closest('main')
    if (el && feed && el.getBoundingClientRect().top < feed.getBoundingClientRect().top) {
      el.scrollIntoView({ block: 'start' })
    }
  }
  const fallback = !note.title && !plain && noteContainsImages(note) ? '图片笔记' : '无标题笔记'
  const label = (note.title || plain).slice(0, 60) || fallback
  return (
    <article className="cn-ios-card" id={'ios-note-' + note.id} ref={card}
      data-expanded={expanded} data-clipped={clipped} style={{ backgroundColor: getNoteSurface(note.color) }}
      onClick={event => {
        if ((event.target as Element).closest('button, a, img')) return
        const selection = window.getSelection()
        if (!selection?.isCollapsed && selection?.anchorNode && event.currentTarget.contains(selection.anchorNode)) return
        open(note)
      }}>
      <button className="cn-ios-open" aria-label={label} onClick={() => open(note)}>
        {note.pinned && <Pin size={14} aria-label="已置顶" />}
        <time>{noteTime(note.createdAt)}</time>
      </button>
      {note.title && <h2 className="cn-ios-card-title">{note.title}</h2>}
      {hasBody && (
        <div className="cn-ios-brief" ref={bodyRef}>
          {expanded
            ? <NoteMilkdown key={note.path} mobile readOnly initialValue={body.content}
                notePath={note.path} onChange={() => {}} />
            : preview ? <MarkdownPreview path={note.path} content={body.content} preview={preview} mobile />
            : <p className="cn-ios-excerpt" aria-hidden>{plain}</p>}
        </div>
      )}
      {body.images.length > 0 && <Photos images={body.images} preview />}
      {!note.title && !hasBody && !note.images.length && <p>{fallback}</p>}
      {(note.labels.length > 0 || canExpand) && <footer className="cn-ios-card-footer">
        {note.labels.length > 0 && <div className="cn-ios-tags cn-fit-labels" ref={tags}>
          {note.labels.map((label, i) => <span key={label} hidden={i >= visible}>{label}</span>)}
          <small hidden={!hidden}>另有 {hidden || note.labels.length} 个</small>
        </div>}
        {canExpand && <button className="cn-ios-more" aria-expanded={expanded} onClick={toggleExpanded}>
          {expanded ? '收起' : '展开'}{expanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
        </button>}
      </footer>}
    </article>
  )
})
