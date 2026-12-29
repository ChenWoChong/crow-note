import { useNoteDocument } from '../hooks/useNoteDocument'
import type { NoteReader } from '../lib/noteReader'
import { useCardPopover } from '../hooks/usePopover'
import { NoteImages } from './ImagePreview'
import {
  Check,
  ChevronDown,
  MoreHorizontal,
  Pin,
  RotateCcw,
  Trash2,
} from 'lucide-react'
import { memo, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { clipPreviewControls, searchPattern, useCardTasks, useMarkdownPreview } from '../hooks/useMarkdownPreview'
import { prepareDocument } from '../lib/previewQueue'
import { CardLinks } from './CardLinks'
import { excerpt, getNoteSurface, stripMarkdownSyntax } from '../lib/notes'
import type { Note, NoteEntry, SaveNotePayload } from '../types/note'
import { NoteMoreMenu, type NotePanel } from './NotePopovers'
import { MarkdownPreview } from './MarkdownPreview'
import { Badge } from './ui/badge'
import { Button } from './ui/button'

interface NoteCardProps {
  note: NoteEntry
  reader: NoteReader
  reservedHeight: number
  jumping: boolean
  lifted: boolean
  selected: boolean
  bulkMode: boolean
  onSelectOnly: (note: NoteEntry) => void
  height?: number
  onFocusNote: (id: string) => void
  searchQuery?: string
  allLabels: string[]
  onSelectToggle: (note: NoteEntry) => void
  onOpen: (path: string) => void
  onNavigateLabel: (label: string) => void
  onPatch: (note: NoteEntry, patch: Partial<SaveNotePayload>) => Promise<Note | null>
  onTogglePin: (note: NoteEntry) => Promise<void>
  onToggleArchive: (note: NoteEntry) => Promise<void>
  onMoveToTrash: (note: NoteEntry) => Promise<void>
  onRestore: (note: NoteEntry) => Promise<void>
  onRequestDeleteForever: (note: NoteEntry) => void
  onCopyText: (note: NoteEntry) => void
  onCreateLabel: (label: string) => Promise<void>
}

const cardControls = 'a, button, input, [role="checkbox"], .cn-chip, .cn-popover, .cn-card-pin, .cn-card-links'

function highlightText(text: string, query: string): ReactNode {
  const needle = query.trim()
  if (!needle) return text
  const parts = text.split(searchPattern(needle))
  return parts.map((part, idx) =>
    part.toLowerCase() === needle.toLowerCase() ? (
      <mark key={idx} className="cn-search-highlight">
        {part}
      </mark>
    ) : (
      part
    ),
  )
}

function useCardPreview(note: NoteEntry, searchQuery: string) {
  const { bodyRef, hasBody, preview, markdown } = useMarkdownPreview(note, false, searchQuery)
  const cardRef = useRef<HTMLElement>(null)
  const [clipped, setClipped] = useState(true)
  useLayoutEffect(() => {
    const card = cardRef.current
    if (!card || (hasBody && !preview)) return
    const elements = Array.from(card.querySelectorAll<HTMLElement>('.cn-card-title, .cn-card-body, .cn-card-inner'))
    const body = bodyRef.current
    const measure = () => {
      if (body) clipPreviewControls(body, true)
      setClipped(elements.some(el => el.scrollHeight > el.clientHeight + 1))
    }
    const observer = new ResizeObserver(measure)
    elements.forEach(el => observer.observe(el))
    // Once the preview hits the height cap, the wrapper stops resizing.
    // Watch the actual content too, including delayed image and code layout.
    const markdown = card.querySelector('.cn-milkdown-host')
    if (markdown) observer.observe(markdown)
    return () => {
      observer.disconnect()
      if (body) clipPreviewControls(body, false)
    }
  }, [note, searchQuery, hasBody, preview, bodyRef])

  return { cardRef, bodyRef, hasBody, preview, markdown, clipped: clipped || preview?.clipped }
}

type SelectionProps = Pick<NoteCardProps, 'note' | 'selected' | 'onSelectToggle'>

function SelectCard({ note, selected, onSelectToggle }: SelectionProps) {
  return (
    <button
      type="button"
      className={`cn-card-select ${selected ? 'is-selected' : ''}`}
      title={selected ? '取消选择' : '选择笔记'}
      aria-label={selected ? '取消选择' : '选择笔记'}
      aria-pressed={selected}
      onClick={(event) => {
        event.stopPropagation()
        onSelectToggle(note)
      }}
    >
      {selected && <Check size={13} strokeWidth={3} />}
    </button>
  )
}

export function PinnedSummary({ note, selected, onSelectToggle, onFocusNote, onOpen }:
  SelectionProps & Pick<NoteCardProps, 'onFocusNote' | 'onOpen'>) {
  const summary = stripMarkdownSyntax(excerpt(note)).replace(/\s+/g, ' ').slice(0, 120)
  return (
    <article tabIndex={-1} data-note-id={note.id} data-selectable
      className={`cn-card cn-pinned-summary${selected ? ' is-selected' : ''}`}
      onFocus={() => onFocusNote(note.id)} style={{ backgroundColor: getNoteSurface(note.color) }}>
      <SelectCard note={note} selected={selected} onSelectToggle={onSelectToggle} />
      <button type="button" className="cn-pin-open" aria-expanded={false}
        title="展开已固定的笔记" onClick={() => onOpen(note.path)}>
        <Pin size={14} aria-label="已固定" />
        <strong>{note.title || summary || note.fileName}</strong>
        {note.title && <span>{summary}</span>}
        <ChevronDown size={14} />
      </button>
    </article>
  )
}

export const NoteCard = memo(function NoteCard({
  note: entry,
  reader,
  reservedHeight,
  jumping,
  lifted,
  selected,
  bulkMode,
  onSelectOnly,
  height,
  onFocusNote,
  searchQuery = '',
  allLabels,
  onSelectToggle,
  onOpen,
  onNavigateLabel,
  onPatch,
  onTogglePin,
  onToggleArchive,
  onMoveToTrash,
  onRestore,
  onRequestDeleteForever,
  onCopyText,
  onCreateLabel,
}: NoteCardProps) {
  const { note: full } = useNoteDocument(reader, jumping ? reader.peek(entry) : entry)
  const note = full ?? entry
  const { cardRef, bodyRef, hasBody, preview, markdown, clipped } = useCardPreview(note, searchQuery)
  // A short catalog excerpt must not shrink the lane before the real body
  // arrives. Edited cards retain their original slot even after loading.
  const slot = height ?? (hasBody && !preview ? reservedHeight : undefined)
  const menuTrigger = useRef<HTMLButtonElement>(null)
  const [popover, setPopover] = useCardPopover<NotePanel>(cardRef, menuTrigger)

  useEffect(() => {
    if (bulkMode) setPopover(null)
  }, [bulkMode, setPopover])

  const canModify = !note.trashed
  const toggleTask = useCardTasks(full, onPatch)

  return (
    <article
      ref={cardRef}
      onPointerDown={event => {
        if (event.button !== 0 || (event.target as Element).closest(cardControls)) return
        if (full) void prepareDocument(markdown.content)
        else void reader.read(entry, { urgent: true }).catch(() => {})
      }}
      tabIndex={-1}
      onFocus={() => onFocusNote(note.id)}
      data-note-id={note.id}
      data-lifted={lifted || undefined}
      data-stable={slot != null || undefined}
      data-expanded="false"
      data-selectable={canModify || undefined}
      className={`cn-card ${selected ? 'is-selected' : ''} ${popover ? 'has-popover' : ''}`}
      style={{ backgroundColor: getNoteSurface(note.color), height: slot }}
      onContextMenu={event => {
        const selection = window.getSelection()
        if (!canModify || bulkMode || (event.target as Element).closest(cardControls) ||
          (selection && !selection.isCollapsed && selection.containsNode(event.currentTarget, true))) return
        event.preventDefault()
        setPopover('more')
      }}
      onClick={(event) => {
        if ((event.target as Element).closest(cardControls)) return
        if (popover) {
          setPopover(null)
          return
        }
        const selection = window.getSelection()
        if (selection && !selection.isCollapsed && selection.containsNode(event.currentTarget, true)) return
        onOpen(note.path)
      }}
    >
      {!note.trashed ? (
        <SelectCard note={note} selected={selected} onSelectToggle={onSelectToggle} />
      ) : null}

      {canModify && bulkMode && (
        <Button variant="ghost" size="sm" className="cn-card-only" title="只选中这篇笔记"
          onClick={() => {
            onSelectOnly(note)
            cardRef.current?.focus({ preventScroll: true })
          }}>仅此篇</Button>
      )}

      {canModify && !bulkMode && (!jumping || note.pinned || popover) && (
        <div className="cn-card-pin" onClick={event => event.stopPropagation()}>
          {note.pinned && <Pin className="cn-pin-mark" size={14} aria-label="已置顶" />}
          <Button variant="ghost" size="icon" title="更多" aria-label="更多"
            aria-haspopup="menu" aria-expanded={Boolean(popover)}
            ref={menuTrigger}
            onClick={() => setPopover(popover ? null : 'more')}>
            <MoreHorizontal size={16} />
          </Button>
          {popover && <NoteMoreMenu panel={popover} onPanel={setPopover}
            note={note} allLabels={allLabels} onPatch={onPatch} onCreateLabel={onCreateLabel}
            onDelete={() => void onMoveToTrash(note)}
            onCopyText={() => onCopyText(note)}
            onTogglePin={() => void onTogglePin(note)}
            onToggleArchive={() => void onToggleArchive(note)}
          />}
        </div>
      )}

      <div className="cn-card-inner">
        {note.title.trim() ? (
          <h3 className="cn-card-title" title={note.title}>
            {highlightText(note.title, searchQuery)}
          </h3>
        ) : !hasBody && !markdown.images.length && (
          <div className="cn-card-empty">
            空白笔记
            <span title={note.fileName}>{note.fileName}</span>
          </div>
        )}

        {hasBody ? (
          <div className="cn-card-body" ref={bodyRef}>
            {preview
              ? <MarkdownPreview path={note.path} content={markdown.content} preview={preview}
                  onToggle={canModify ? toggleTask : undefined} />
              : <p className="cn-card-excerpt">{stripMarkdownSyntax(excerpt(note).slice(0, 320))}</p>}
          </div>
        ) : null}
      </div>

      <NoteImages images={markdown.images} inCard />
      <CardLinks preview={preview} />

      <div className="cn-card-toolbar">
        {note.labels.length > 0 && (
          <div className="cn-chip-row cn-chip-row--card">
            {note.labels.map((label) => (
              <Badge
                key={label}
                variant="secondary"
                className="cn-chip"
                title={`查看标签“${label}”`}
              >
                <button type="button" className="cn-card-chip-action" onClick={() => onNavigateLabel(label)}>
                  {label}
                </button>
              </Badge>
            ))}
          </div>
        )}
        {note.trashed ? (
          <div className="cn-card-toolbar-actions">
            <Button
              variant="ghost"
              size="icon"
              className="cn-card-delete" title="永久删除" aria-label="永久删除"
              onClick={() => onRequestDeleteForever(note)}
            >
              <Trash2 size={15} />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              title="还原"
              onClick={() => void onRestore(note)}
            >
              <RotateCcw size={15} />
            </Button>
          </div>
        ) : null}
        {clipped && !jumping && <Button variant="ghost" size="icon-sm" className="cn-card-toggle"
          aria-label="打开全文" title="打开全文" onClick={() => onOpen(note.path)}>
          <ChevronDown size={15} />
        </Button>}
      </div>
    </article>
  )
})
