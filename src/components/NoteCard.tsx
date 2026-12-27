import { useCardPopover } from '../hooks/usePopover'
import { Attachment } from './ImagePreview'
import {
  Check,
  ChevronDown,
  ExternalLink,
  MoreHorizontal,
  Pencil,
  Pin,
  RotateCcw,
  Trash2,
} from 'lucide-react'
import { memo, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import {
  extractLinks,
  getNoteSurface,
} from '../lib/notes'
import type { ChangeTask } from '../lib/markdownTasks'
import type { Note, SaveNotePayload } from '../types/note'
import { NoteMoreMenu, type NotePanel } from './NotePopovers'
import { NoteMilkdown } from './NoteMilkdown'
import { Badge } from './ui/badge'
import { Button } from './ui/button'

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
  onOpen: (path: string) => void
  onNavigateLabel: (label: string) => void
  onPatch: (note: Note, patch: Partial<SaveNotePayload>) => Promise<Note | null>
  onToggleArchive: (note: Note) => Promise<Note | null>
  onMoveToTrash: (note: Note) => Promise<Note | null>
  onRestore: (note: Note) => Promise<void>
  onRequestDeleteForever: (note: Note) => void
  onCopyText: (note: Note) => void
  onCreateLabel: (label: string) => Promise<void>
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
  const hasBody = Boolean(note.content)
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
      if (!body) return
      const bottom = body.getBoundingClientRect().bottom
      for (const el of body.querySelectorAll<HTMLElement>('a, .cn-markdown-actions, .cn-md-task > button')) {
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
      body?.querySelectorAll<HTMLElement>('a[inert], .cn-markdown-actions[inert], .cn-md-task > button[inert]').forEach(el => { el.inert = false })
    }
  }, [expanded, note.title, note.content, editing, searchQuery, nearby])

  return { cardRef, bodyRef, hasBody, renderBody: expanded || nearby }
}

export const NoteCard = memo(function NoteCard({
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
  onToggleArchive,
  onMoveToTrash,
  onRestore,
  onRequestDeleteForever,
  onCopyText,
  onCreateLabel,
}: NoteCardProps) {
  const { cardRef, bodyRef, hasBody, renderBody } = useCardPreview(note, expanded, editing, searchQuery)
  const menuTrigger = useRef<HTMLElement>(null)
  const [popover, setPopover] = useCardPopover<NotePanel>(cardRef, menuTrigger)

  const togglePopover = (trigger: HTMLElement, panel: NotePanel) => {
    const open = popover && menuTrigger.current === trigger
    menuTrigger.current = trigger
    setPopover(open ? null : panel)
  }

  const canModify = !note.trashed && !editing
  // Consecutive clicks can arrive before the vault returns a new revision.
  const pendingTask = useRef<Promise<Note | null> | null>(null)
  const toggleTask: ChangeTask = toggle => {
    const previous = pendingTask.current ?? Promise.resolve(note)
    const write = previous.then(current => {
      if (!current || current.trashed) return null
      const content = toggle(current.content)
      return content === current.content ? current : onPatch(current, { content })
    })
    pendingTask.current = write
    void write.finally(() => {
      if (pendingTask.current === write) pendingTask.current = null
    })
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
      {!note.trashed && (!editing || selected) ? (
        <button
          type="button"
          className={`cn-card-select ${selected ? 'is-selected' : ''}`}
          title={selected ? '取消选择' : '选择笔记'}
          aria-label={selected ? '取消选择' : '选择笔记'}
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
          title={note.pinned ? '取消置顶' : '置顶笔记'}
          aria-label={note.pinned ? '取消置顶' : '置顶笔记'}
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
                    onCopyText={() => onCopyText(note)}
                    onToggleArchive={() => void onToggleArchive(note)}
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

        {hasBody ? (
          <div className="cn-card-body" ref={bodyRef}>
            {renderBody && <NoteMilkdown
              key={note.path}
              initialValue={note.content}
              notePath={note.path}
              readOnly
              onToggleTask={canModify ? toggleTask : undefined}
              onChange={() => {}}
            />}
          </div>
        ) : null}
      </div>

      <CardLinks title={note.title} content={note.content} />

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
          <ChevronDown size={15} />
        </Button>
      </div>
    </article>
  )
})
