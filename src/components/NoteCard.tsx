import { useCardPopover } from '../hooks/usePopover'
import { NoteImages } from './ImagePreview'
import {
  Check,
  ChevronDown,
  MoreHorizontal,
  Pencil,
  Pin,
  RotateCcw,
  Trash2,
} from 'lucide-react'
import { memo, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { clipPreviewControls, searchPattern, useCardTasks, useMarkdownPreview } from '../hooks/useMarkdownPreview'
import { CardLinks } from './CardLinks'
import { getNoteSurface, stripMarkdownSyntax } from '../lib/notes'
import type { Note, SaveNotePayload } from '../types/note'
import { NoteMoreMenu, type NotePanel } from './NotePopovers'
import { NoteMilkdown } from './NoteMilkdown'
import { Badge } from './ui/badge'
import { Button } from './ui/button'

interface NoteCardProps {
  note: Note
  selected: boolean
  bulkMode: boolean
  onSelectOnly: (note: Note) => void
  expanded: boolean
  editing: boolean
  onEdit: (note: Note) => void
  onFocusNote: (id: string) => void
  searchQuery?: string
  allLabels: string[]
  onSelectToggle: (note: Note) => void
  onOpen: (path: string) => void
  onNavigateLabel: (label: string) => void
  onPatch: (note: Note, patch: Partial<SaveNotePayload>) => Promise<Note | null>
  onTogglePin: (note: Note) => Promise<void>
  onToggleArchive: (note: Note) => Promise<void>
  onMoveToTrash: (note: Note) => Promise<void>
  onRestore: (note: Note) => Promise<void>
  onRequestDeleteForever: (note: Note) => void
  onCopyText: (note: Note) => void
  onCreateLabel: (label: string) => Promise<void>
}

const cardControls = 'a, button, input, img, [role="checkbox"], .cn-chip, .cn-popover, .cn-card-action-rail, .cn-card-links'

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

function useCardPreview(note: Note, expanded: boolean, editing: boolean, searchQuery: string) {
  const { bodyRef, hasBody, renderBody, markdown } = useMarkdownPreview(note, expanded, searchQuery)
  const cardRef = useRef<HTMLElement>(null)
  const [clipped, setClipped] = useState(true)
  const previousExpanded = useRef(expanded)
  useEffect(() => {
    if (previousExpanded.current !== expanded) {
      // A card at the right edge can move to the next row to fit both columns.
      cardRef.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      previousExpanded.current = expanded
    }
  }, [expanded])

  useLayoutEffect(() => {
    const card = cardRef.current
    if (!card || expanded) return
    const preview = Array.from(card.querySelectorAll<HTMLElement>('.cn-card-title, .cn-card-body'))
    const body = bodyRef.current
    const measure = () => {
      if (body) clipPreviewControls(body, true)
      if (!body || renderBody) setClipped(preview.some(el => el.scrollHeight > el.clientHeight + 1))
    }
    measure()
    const observer = new ResizeObserver(measure)
    preview.forEach(el => observer.observe(el))
    // Once the preview hits the height cap, the wrapper stops resizing.
    // Watch the actual content too, including delayed image and code layout.
    const markdown = card.querySelector('.cn-milkdown-host')
    if (markdown) observer.observe(markdown)
    return () => {
      observer.disconnect()
      if (body) clipPreviewControls(body, false)
    }
  }, [expanded, note.title, note.content, editing, searchQuery, renderBody, bodyRef])

  return { cardRef, bodyRef, hasBody, renderBody, markdown, clipped }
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

export function PinnedSummary({ note, selected, onSelectToggle, onFocusNote, onOpen, editing }:
  SelectionProps & Pick<NoteCardProps, 'onFocusNote' | 'onOpen' | 'editing'>) {
  const summary = stripMarkdownSyntax(note.content).replace(/\s+/g, ' ').slice(0, 120)
  return (
    <article tabIndex={-1} data-note-id={note.id} data-selectable={!editing || undefined}
      className={`cn-card cn-pinned-summary${selected ? ' is-selected' : ''}`}
      onFocus={() => onFocusNote(note.id)} style={{ backgroundColor: getNoteSurface(note.color) }}>
      {!editing && <SelectCard note={note} selected={selected} onSelectToggle={onSelectToggle} />}
      <button type="button" className="cn-pin-open" aria-expanded={false}
        title="展开已固定的笔记" onClick={() => onOpen(note.path)}>
        <Pin size={14} aria-label="已固定" />
        <strong>{note.title || summary || note.fileName}</strong>
        {note.title && <span>{summary}</span>}
        {editing && <small>有草稿</small>}
        <ChevronDown size={14} />
      </button>
    </article>
  )
}

export const NoteCard = memo(function NoteCard({
  note,
  selected,
  bulkMode,
  onSelectOnly,
  expanded,
  editing,
  onEdit,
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
  const { cardRef, bodyRef, hasBody, renderBody, markdown, clipped } = useCardPreview(note, expanded, editing, searchQuery)
  const toggleLabel = expanded ? '收起笔记' : clipped ? '展开笔记' : '放宽卡片'
  const menuTrigger = useRef<HTMLElement>(null)
  const [popover, setPopover] = useCardPopover<NotePanel>(cardRef, menuTrigger)

  const togglePopover = (trigger: HTMLElement, panel: NotePanel) => {
    const open = popover && menuTrigger.current === trigger
    menuTrigger.current = trigger
    setPopover(open ? null : panel)
  }

  useEffect(() => {
    if (bulkMode) setPopover(null)
  }, [bulkMode, setPopover])

  const canModify = !note.trashed && !editing
  const toggleTask = useCardTasks(note, onPatch)

  return (
    <article
      ref={cardRef}
      tabIndex={-1}
      onFocus={() => onFocusNote(note.id)}
      data-note-id={note.id}
      data-expanded={expanded}
      data-selectable={canModify || undefined}
      className={`cn-card ${selected ? 'is-selected' : ''} ${popover ? 'has-popover' : ''}`}
      style={{ backgroundColor: getNoteSurface(note.color) }}
      onMouseDown={(event) => {
        // A rapid second click should fold the card, even over a word.
        if (event.button === 0 && event.detail > 1 && !(event.target as Element).closest(cardControls)) {
          event.preventDefault()
        }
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
      {!note.trashed && (!editing || selected) ? (
        <SelectCard note={note} selected={selected} onSelectToggle={onSelectToggle} />
      ) : null}

      {canModify && !bulkMode ? (
        <Button
          variant="ghost"
          size="icon"
          className={`cn-card-pin ${note.pinned ? 'is-pinned' : ''}`}
          aria-pressed={note.pinned}
          title={note.pinned ? '取消置顶' : '置顶笔记'}
          aria-label={note.pinned ? '取消置顶' : '置顶笔记'}
          onClick={(event) => {
            event.stopPropagation()
            void onTogglePin(note)
          }}
        >
          <Pin size={16} />
        </Button>
      ) : null}

      {!note.trashed && !bulkMode ? (
        <div className="cn-card-action-rail" onClick={(event) => event.stopPropagation()}>
          <div className="cn-card-side-actions">
            <Button
              variant="ghost"
              size="icon-sm"
              title={editing ? '继续编辑' : '编辑笔记'}
              aria-label={editing ? '继续编辑' : '编辑笔记'}
              onClick={() => {
                setPopover(null)
                onEdit(note)
              }}
            >
              <Pencil size={15} />
            </Button>
            {canModify ? (
              <div className="cn-popover-anchor">
                <Button
                  variant="ghost"
                  size="icon-sm"
                  title="更多"
                  aria-label="更多"
                  aria-haspopup="menu"
                  aria-expanded={Boolean(popover)}
                  onClick={(event) => togglePopover(event.currentTarget, 'more')}
                >
                  <MoreHorizontal size={15} />
                </Button>
                {popover && (
                  <NoteMoreMenu panel={popover} onPanel={setPopover}
                    note={note} allLabels={allLabels} onPatch={onPatch} onCreateLabel={onCreateLabel}
                    onDelete={() => void onMoveToTrash(note)}
                    onCopyText={() => onCopyText(note)}
                    onToggleArchive={() => void onToggleArchive(note)}
                  />
                )}
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      <div className="cn-card-inner">
        {editing && !note.trashed ? (
          <Badge variant="secondary" className="cn-card-editing">有草稿</Badge>
        ) : null}
        {note.title ? (
          <h3 className="cn-card-title" title={expanded ? undefined : note.title}>
            {highlightText(note.title, searchQuery)}
          </h3>
        ) : null}

        {hasBody ? (
          <div className="cn-card-body" ref={bodyRef}>
            {renderBody && <NoteMilkdown
              key={note.path}
              initialValue={markdown.content}
              notePath={note.path}
              readOnly
              onToggleTask={canModify ? toggleTask : undefined}
              onChange={() => {}}
            />}
          </div>
        ) : null}
      </div>

      <NoteImages images={markdown.images} />
      <CardLinks title={note.title} content={note.content} expanded={expanded} />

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
        {bulkMode && canModify && (
          <Button variant="ghost" size="sm" className="cn-card-only"
            title="只选中这篇笔记" onClick={() => onSelectOnly(note)}>仅此篇</Button>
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
        <Button
          variant="ghost"
          size="icon-sm"
          className="cn-card-toggle"
          data-optional={!expanded && !clipped}
          aria-label={toggleLabel}
          aria-expanded={expanded}
          title={toggleLabel}
          onClick={() => onOpen(note.path)}
        >
          <ChevronDown size={15} />
        </Button>
      </div>
    </article>
  )
})
