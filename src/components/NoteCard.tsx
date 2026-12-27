import { useCardPopover } from '../hooks/usePopover'
import { Attachment } from './ImagePreview'
import {
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  ExternalLink,
  MoreHorizontal,
  Pencil,
  Pin,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react'
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type ChangeEvent, type ReactNode } from 'react'
import {
  checklistToMarkdown,
  extractLinks,
  formatReminderDisplay,
  getNoteSurface,
  markdownToChecklist,
  parseChecklist,
} from '../lib/notes'
import type { Note, SaveNotePayload } from '../types/note'
import { NoteMoreMenu, type NotePanel } from './NotePopovers'
import { NoteMilkdown } from './NoteMilkdown'
import { Badge } from './ui/badge'
import { Button } from './ui/button'
import { Checkbox } from './ui/checkbox'

interface NoteCardProps {
  note: Note
  selected: boolean
  expanded: boolean
  editing: boolean
  onEdit: (note: Note) => void
  onFocusNote: (id: string) => void
  searchQuery?: string
  allLabels: string[]
  onSelectToggle: (id: string) => void
  overdue: boolean
  onOpen: (path: string) => void
  onNavigateLabel: (label: string) => void
  onPatch: (note: Note, patch: Partial<SaveNotePayload>) => Promise<unknown>
  onToggleTask: (note: Note, index: number) => Promise<void>
  onToggleArchive: (note: Note) => Promise<Note | null>
  onMoveToTrash: (note: Note) => Promise<Note | null>
  onRestore: (note: Note) => Promise<void>
  onRequestDeleteForever: (note: Note) => void
  onDuplicate: (note: Note) => Promise<void>
  onCopyText: (note: Note) => void
  onCreateLabel: (label: string) => Promise<void>
  onAttachImage: (file: File) => Promise<string | null>
}

const cardControls = 'a, button, input, img, [role="checkbox"], .cn-chip, .cn-popover, .cn-card-action-rail, .cn-card-links'

function searchPattern(needle: string) {
  const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(${escaped})`, 'gi')
}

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

function renderChecklistText(text: string, query: string) {
  const parts = text.split(/(https?:\/\/[^\s)>"'\]`]+)/g)
  return parts.map((part, idx) => {
    if (/^https?:\/\//.test(part)) {
      return (
        <a
          key={idx}
          href={part}
          target="_blank"
          rel="noreferrer"
          className="cn-inline-link"
          onClick={(event) => event.stopPropagation()}
        >
          {highlightText(part, query)}
        </a>
      )
    }
    return <span key={idx}>{highlightText(part, query)}</span>
  })
}

export const CardLinks = memo(function CardLinks({ title, content }: { title: string, content: string }) {
  const links = extractLinks(`${title}\n${content}`)
  if (!links.length) return null
  return (
    <div className="cn-card-links" onClick={(event) => event.stopPropagation()}>
      {links.map((link) => (
        <a
          key={link.url}
          href={link.url}
          target="_blank"
          rel="noreferrer"
          className="cn-link-preview"
          title={link.url}
        >
          <div className="cn-link-preview-text">
            <div className="cn-link-preview-host">{link.host}</div>
            <div className="cn-link-preview-url">{link.display}</div>
          </div>
          <ExternalLink size={13} className="cn-link-preview-icon" />
        </a>
      ))}
    </div>
  )
})

function useCardPreview(note: Note, expanded: boolean, editing: boolean, searchQuery: string) {
  const [clipped, setClipped] = useState(false)
  const [nearby, setNearby] = useState(false)

  const cardRef = useRef<HTMLElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)

  const previousExpanded = useRef(expanded)
  useEffect(() => {
    if (previousExpanded.current !== expanded) {
      // A card at the right edge can move to the next row to fit both columns.
      cardRef.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      previousExpanded.current = expanded
    }
  }, [expanded])

  // Keep full editors off the scroll path for large vaults. Retain measured
  // heights when releasing a preview so the masonry rows stay in place.
  const hasBody = !note.isChecklist && Boolean(note.content)
  useLayoutEffect(() => {
    const body = bodyRef.current
    if (!body) return
    const observer = new IntersectionObserver(entries => {
      const visible = entries.at(-1)?.isIntersecting ?? false
      if (!visible && body.firstElementChild) {
        if (body.matches(':focus-within') || window.getSelection()?.containsNode(body, true)) return
        body.style.setProperty('--cn-preview-height', `${body.getBoundingClientRect().height}px`)
      }
      setNearby(visible)
    }, { root: body.closest('.cn-main'), rootMargin: '600px 0px' })
    observer.observe(body)
    return () => observer.disconnect()
  }, [hasBody])

  // Highlight rendered text, including CodeMirror, without mutating either
  // editor's DOM or putting a mark in the Markdown.
  useEffect(() => {
    const body = bodyRef.current
    const needle = searchQuery.trim()
    if (!body || !needle || !CSS.highlights || !(expanded || nearby)) return
    const matches = CSS.highlights.get('cn-search') ?? new Highlight()
    CSS.highlights.set('cn-search', matches)
    const pattern = searchPattern(needle)
    const ranges: Range[] = []
    const clear = () => {
      for (const range of ranges) matches.delete(range)
      ranges.length = 0
    }
    const update = () => {
      clear()
      const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT)
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (node.parentElement?.closest('.tools, .cn-markdown-actions')) continue
        for (const hit of (node.nodeValue ?? '').matchAll(pattern)) {
          const range = new Range()
          range.setStart(node, hit.index)
          range.setEnd(node, hit.index + hit[0].length)
          matches.add(range)
          ranges.push(range)
        }
      }
    }
    const observer = new MutationObserver(update)
    observer.observe(body, { childList: true, characterData: true, subtree: true })
    update()
    return () => {
      observer.disconnect()
      clear()
    }
  }, [searchQuery, hasBody, expanded, nearby])

  useLayoutEffect(() => {
    const card = cardRef.current
    if (!card || expanded) return
    const preview = Array.from(card.querySelectorAll<HTMLElement>('.cn-card-title, .cn-card-body'))
    const body = bodyRef.current
    const measure = () => {
      setClipped(preview.some(el => el.scrollHeight > el.clientHeight))
      if (!body) return
      const bottom = body.getBoundingClientRect().bottom
      for (const el of body.querySelectorAll<HTMLElement>('a, .cn-markdown-actions')) {
        const rect = el.getBoundingClientRect()
        el.inert = (el.matches('a') ? rect.top : rect.bottom) > bottom + 1
      }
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
      body?.querySelectorAll<HTMLElement>('a[inert], .cn-markdown-actions[inert]').forEach(el => { el.inert = false })
    }
  }, [expanded, note.title, note.isChecklist, note.content, editing, searchQuery, nearby])

  return { cardRef, bodyRef, clipped, hasBody, renderBody: expanded || nearby }
}

export const NoteCard = memo(function NoteCard({
  overdue,
  note,
  selected,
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
  onToggleTask,
  onToggleArchive,
  onMoveToTrash,
  onRestore,
  onRequestDeleteForever,
  onDuplicate,
  onCopyText,
  onCreateLabel,
  onAttachImage,
}: NoteCardProps) {
  const [completedExpanded, setCompletedExpanded] = useState(true)
  const { cardRef, bodyRef, clipped, hasBody, renderBody } = useCardPreview(note, expanded, editing, searchQuery)
  const menuTrigger = useRef<HTMLElement>(null)
  const [popover, setPopover] = useCardPopover<NotePanel>(cardRef, menuTrigger)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const togglePopover = (trigger: HTMLElement, panel: NotePanel) => {
    const open = popover && menuTrigger.current === trigger
    menuTrigger.current = trigger
    setPopover(open ? null : panel)
  }

  const checklistItems = useMemo(
    () => (note.isChecklist ? parseChecklist(note.content) : []),
    [note.content, note.isChecklist],
  )
  const unchecked = useMemo(
    () =>
      checklistItems
        .map((item, idx) => ({ item, idx }))
        .filter(({ item }) => !item.checked),
    [checklistItems],
  )
  const checked = useMemo(
    () =>
      checklistItems
        .map((item, idx) => ({ item, idx }))
        .filter(({ item }) => item.checked),
    [checklistItems],
  )

  const showToggleLabel = expanded || clipped || unchecked.length > 10 || (completedExpanded && checked.length > 6)
  const canModify = !note.trashed && !editing

  const handleImagePick = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    const saved = await onAttachImage(file)
    if (saved) {
      await onPatch(note, { images: [...note.images, saved] })
    }
  }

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
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        hidden
        onChange={(event) => void handleImagePick(event)}
      />

      {!note.trashed && (!editing || selected) ? (
        <button
          type="button"
          className={`cn-card-select ${selected ? 'is-selected' : ''}`}
          title={selected ? '取消选择' : '选择记事'}
          aria-label={selected ? '取消选择' : '选择记事'}
          aria-pressed={selected}
          onClick={(event) => {
            event.stopPropagation()
            onSelectToggle(note.id)
          }}
        >
          {selected && <Check size={13} strokeWidth={3} />}
        </button>
      ) : null}

      {canModify ? (
        <Button
          variant="ghost"
          size="icon"
          className={`cn-card-pin ${note.pinned ? 'is-pinned' : ''}`}
          aria-pressed={note.pinned}
          title={note.pinned ? '取消置顶' : '置顶记事'}
          aria-label={note.pinned ? '取消置顶' : '置顶记事'}
          onClick={(event) => {
            event.stopPropagation()
            void onPatch(note, { pinned: !note.pinned, archived: false })
          }}
        >
          <Pin size={16} />
        </Button>
      ) : null}

      {!note.trashed ? (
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
                    onDuplicate={() => void onDuplicate(note)}
                    onCopyText={() => onCopyText(note)}
                    onAddImage={() => fileInputRef.current?.click()}
                    onToggleArchive={() => void onToggleArchive(note)}
                    onToggleChecklist={() => void onPatch(note, {
                      isChecklist: !note.isChecklist,
                      content: note.isChecklist
                        ? checklistToMarkdown(note.content)
                        : markdownToChecklist(note.content),
                    })}
                  />
                )}
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      {note.images.length > 0 ? (
        <div className="cn-card-images">
          {note.images.map((src, idx) => (
            <Attachment key={idx} src={src} card />
          ))}
        </div>
      ) : null}

      <div className="cn-card-inner">
        {editing && !note.trashed ? (
          <Badge variant="secondary" className="cn-card-editing">编辑中</Badge>
        ) : null}
        {note.title ? (
          <h3 className="cn-card-title" title={expanded ? undefined : note.title}>
            {highlightText(note.title, searchQuery)}
          </h3>
        ) : null}

        {note.isChecklist ? (
          <div className="cn-card-checklist">
            {unchecked.slice(0, expanded ? undefined : 10).map(({ item, idx }) => (
              <div key={item.id} className="cn-card-check-item">
                <Checkbox
                  aria-label={item.text || '清单项'}
                  className="cn-checkbox"
                  checked={false}
                  disabled={!canModify}
                  onCheckedChange={() => void onToggleTask(note, idx)}
                />
                <span className="cn-card-check-text">
                  {renderChecklistText(item.text, searchQuery)}
                </span>
              </div>
            ))}
            {!expanded && unchecked.length > 10 ? (
              <div className="cn-card-more-hint">还有 {unchecked.length - 10} 项…</div>
            ) : null}

            {checked.length > 0 ? (
              <div className="cn-card-completed">
                <button
                  type="button"
                  className="cn-card-completed-toggle"
                  aria-expanded={completedExpanded}
                  onClick={() => setCompletedExpanded((prev) => !prev)}
                >
                  {completedExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                  <span>{checked.length} 个已完成的清单项</span>
                </button>
                {completedExpanded
                  ? checked.slice(0, expanded ? undefined : 6).map(({ item, idx }) => (
                      <div key={item.id} className="cn-card-check-item is-checked">
                        <Checkbox
                          aria-label={item.text || '清单项'}
                          className="cn-checkbox"
                          checked
                          disabled={!canModify}
                          onCheckedChange={() => void onToggleTask(note, idx)}
                        />
                        <span className="cn-card-check-text">
                          {renderChecklistText(item.text, searchQuery)}
                        </span>
                      </div>
                    ))
                  : null}
                {!expanded && completedExpanded && checked.length > 6 ? (
                  <div className="cn-card-more-hint">还有 {checked.length - 6} 项…</div>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : hasBody ? (
          <div className="cn-card-body" ref={bodyRef}>
            {renderBody && <NoteMilkdown
              key={note.content}
              initialValue={note.content}
              notePath={note.path}
              readOnly
              onChange={() => {}}
            />}
          </div>
        ) : null}

        {note.reminder || note.labels.length > 0 ? (
          <div className="cn-chip-row cn-chip-row--card">
            {note.reminder ? (
              <Badge
                variant={overdue ? 'destructive' : 'warning'}
                className="cn-chip cn-chip--reminder"
                title={note.reminder}
              >
                <Clock size={11} />
                <button
                  type="button"
                  disabled={!canModify}
                  className="cn-card-chip-action"
                  onClick={(event) => togglePopover(event.currentTarget, 'reminder')}
                >
                  {formatReminderDisplay(note.reminder)}
                </button>
                {canModify ? (
                  <button
                    type="button"
                    className="cn-chip-remove"
                    onClick={(event) => {
                      event.stopPropagation()
                      void onPatch(note, { reminder: null })
                    }}
                    aria-label="移除提醒"
                  >
                    <X size={10} />
                  </button>
                ) : null}
              </Badge>
            ) : null}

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
        ) : null}
      </div>

      <CardLinks title={note.title} content={note.content} />

      <div className="cn-card-toolbar">
        {note.trashed ? (
          <div className="cn-card-toolbar-actions">
            <Button
              variant="ghost"
              size="icon"
              title="彻底删除"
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
          aria-label={expanded ? '收起笔记' : '展开笔记'}
          aria-expanded={expanded}
          title={expanded ? '收起笔记' : '展开笔记'}
          onClick={() => onOpen(note.path)}
        >
          {showToggleLabel && <span>{expanded ? '收起' : '展开'}</span>}
          <ChevronDown size={15} />
        </Button>
      </div>
    </article>
  )
})
