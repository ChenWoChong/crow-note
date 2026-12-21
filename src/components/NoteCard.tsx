import {
  Archive,
  ArchiveRestore,
  Bell,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  ExternalLink,
  Image as ImageIcon,
  MoreHorizontal,
  Palette,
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
  resolveImageSrc,
  stripMarkdownSyntax,
} from '../lib/notes'
import type { Note, SaveNotePayload } from '../types/note'
import {
  ColorPalettePopover,
  LabelPickerPopover,
  NoteMoreMenu,
  ReminderPopover,
} from './NotePopovers'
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
  focused?: boolean
  searchQuery?: string
  allLabels: string[]
  onSelectToggle: (id: string) => void
  overdue: boolean
  onOpen: (path: string) => void
  onNavigateLabel: (label: string) => void
  onPatch: (note: Note, patch: Partial<SaveNotePayload>) => Promise<unknown>
  onToggleTask: (note: Note, index: number) => Promise<void>
  onToggleArchive: (note: Note) => Promise<void>
  onMoveToTrash: (note: Note) => Promise<void>
  onRestore: (note: Note) => Promise<void>
  onRequestDeleteForever: (note: Note) => void
  onDuplicate: (note: Note) => Promise<void>
  onCopyText: (note: Note) => void
  onCreateLabel: (label: string) => Promise<void>
  onAttachImage: (file: File) => Promise<string | null>
}

function highlightText(text: string, query: string): ReactNode {
  const needle = query.trim()
  if (!needle) return text
  const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const parts = text.split(new RegExp(`(${escaped})`, 'gi'))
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

function renderInlineTextWithLinks(text: string, query: string) {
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

export const NoteCard = memo(function NoteCard({
  overdue,
  note,
  selected,
  expanded,
  editing,
  onEdit,
  onFocusNote,
  focused = false,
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
  const [popover, setPopover] = useState<'color' | 'reminder' | 'more' | 'labels' | null>(null)
  const [completedExpanded, setCompletedExpanded] = useState(true)

  const cardRef = useRef<HTMLElement>(null)
  const menuTrigger = useRef<HTMLElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const previousExpanded = useRef(expanded)

  const togglePopover = (trigger: HTMLElement, kind: 'color' | 'more' | 'reminder') => {
    menuTrigger.current = trigger
    setPopover(current => current === kind || (kind === 'more' && current === 'labels') ? null : kind)
  }

  useEffect(() => {
    if (previousExpanded.current !== expanded) {
      // A card at the right edge can move to the next row to fit both columns.
      cardRef.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      previousExpanded.current = expanded
    }
  }, [expanded])

  useLayoutEffect(() => {
    if (!popover) return
    const menu = cardRef.current?.querySelector<HTMLElement>('.cn-popover')
    const region = menu?.closest('.cn-main')
    const trigger = menuTrigger.current
    if (!menu || !region || !trigger) return

    // The history pane may be shorter than the menu. Keep every action reachable
    // without extending the scroll area or covering the active draft.
    const place = () => {
      const bounds = region.getBoundingClientRect()
      const anchor = trigger.getBoundingClientRect()
      if (!menu.offsetParent || anchor.bottom < bounds.top || anchor.top > bounds.bottom) {
        setPopover(null)
        return
      }
      const top = bounds.top + 10
      const bottom = bounds.bottom - 10
      menu.style.maxHeight = `${Math.max(0, bottom - top)}px`
      const height = menu.offsetHeight
      const width = menu.offsetWidth
      const below = anchor.bottom + 4
      const above = anchor.top - 4 - height
      const y = below + height <= bottom ? below : Math.max(top, above)
      let x = anchor.right - width
      if (y < anchor.bottom && y + height > anchor.top) {
        x = anchor.left - width - 6 >= bounds.left ? anchor.left - width - 6 : anchor.right + 6
      }
      const origin = menu.offsetParent.getBoundingClientRect()
      menu.style.left = `${Math.max(bounds.left + 8, Math.min(bounds.right - width - 8, x)) - origin.left}px`
      menu.style.top = `${y - origin.top}px`
    }
    place()
    const observer = new ResizeObserver(place)
    observer.observe(menu)
    observer.observe(region)
    region.addEventListener('scroll', place)
    const onOutside = (event: Event) => {
      if (!cardRef.current?.contains(event.target as Node)) {
        setPopover(null)
      }
    }
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.isComposing) {
        event.stopPropagation()
        setPopover(null)
        trigger.focus({ preventScroll: true })
      }
    }
    document.addEventListener('mousedown', onOutside)
    document.addEventListener('focusin', onOutside)
    document.addEventListener('keydown', onEscape)
    return () => {
      observer.disconnect()
      region.removeEventListener('scroll', place)
      document.removeEventListener('mousedown', onOutside)
      document.removeEventListener('focusin', onOutside)
      document.removeEventListener('keydown', onEscape)
    }
  }, [popover])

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

  const plainBody = useMemo(() => stripMarkdownSyntax(note.content), [note.content])
  const links = useMemo(() => extractLinks(`${note.title}\n${note.content}`), [note.content, note.title])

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
      className={`cn-card ${selected ? 'is-selected' : ''} ${focused ? 'is-keyboard-focused' : ''} ${popover ? 'has-popover' : ''}`}
      style={{ backgroundColor: getNoteSurface(note.color) }}
      onClick={(event) => {
        if ((event.target as Element).closest('a, button, input, [role="checkbox"]')) return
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
          <Check size={13} strokeWidth={3} />
        </button>
      ) : null}

      {canModify ? (
        <Button
          variant="ghost"
          size="icon"
          className={`cn-card-pin ${note.pinned ? 'is-pinned' : ''}`}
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
        <div className="cn-card-side-actions" onClick={(event) => event.stopPropagation()}>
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
                aria-expanded={popover === 'more' || popover === 'labels'}
                onClick={(event) => togglePopover(event.currentTarget, 'more')}
              >
                <MoreHorizontal size={15} />
              </Button>
              {popover === 'more' ? (
                <NoteMoreMenu
                  isChecklist={note.isChecklist}
                  onDelete={() => {
                    void onMoveToTrash(note)
                    setPopover(null)
                  }}
                  onOpenLabels={() => setPopover('labels')}
                  onDuplicate={() => {
                    void onDuplicate(note)
                    setPopover(null)
                  }}
                  onCopyText={() => {
                    onCopyText(note)
                    setPopover(null)
                  }}
                  onToggleChecklist={() => {
                    void onPatch(note, {
                      isChecklist: !note.isChecklist,
                      content: note.isChecklist
                        ? checklistToMarkdown(note.content)
                        : markdownToChecklist(note.content),
                    })
                    setPopover(null)
                  }}
                />
              ) : null}
              {popover === 'labels' ? (
                <LabelPickerPopover
                  allLabels={allLabels}
                  selectedLabels={note.labels}
                  onBack={() => setPopover('more')}
                  onToggleLabel={(label) => {
                    const nextLabels = note.labels.includes(label)
                      ? note.labels.filter((l) => l !== label)
                      : [...note.labels, label]
                    void onPatch(note, { labels: nextLabels })
                  }}
                  onCreateAndAddLabel={async (label) => {
                    await onCreateLabel(label)
                    void onPatch(note, {
                      labels: note.labels.includes(label) ? note.labels : [...note.labels, label],
                    })
                  }}
                />
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      {note.images.length > 0 ? (
        <div className="cn-card-images">
          {note.images.map((src, idx) => (
            <img key={`${src}-${idx}`} src={resolveImageSrc(src)} alt="" className="cn-card-image" />
          ))}
        </div>
      ) : null}

      <div className="cn-card-inner">
        {editing && !note.trashed ? (
          <Badge variant="secondary" className="cn-card-editing">编辑中</Badge>
        ) : null}
        {note.title ? (
          <h3 className="cn-card-title">{highlightText(note.title, searchQuery)}</h3>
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
                  {renderInlineTextWithLinks(item.text, searchQuery)}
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
                          {renderInlineTextWithLinks(item.text, searchQuery)}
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
        ) : expanded && note.content ? (
          <NoteMilkdown
            key={note.content}
            initialValue={note.content}
            notePath={note.path}
            readOnly
            onChange={() => {}}
          />
        ) : plainBody ? (
          <div className="cn-card-body">{renderInlineTextWithLinks(plainBody, searchQuery)}</div>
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
                {canModify ? (
                  <button
                    type="button"
                    className="cn-chip-remove"
                    onClick={(event) => {
                      event.stopPropagation()
                      void onPatch(note, {
                        labels: note.labels.filter((l) => l !== label),
                      })
                    }}
                    aria-label={`移除标签 ${label}`}
                  >
                    <X size={10} />
                  </button>
                ) : null}
              </Badge>
            ))}
          </div>
        ) : null}
      </div>

      {links.length > 0 ? (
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
      ) : null}

      <div className="cn-card-toolbar" onClick={(event) => event.stopPropagation()}>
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
        ) : canModify ? (
          <div className="cn-card-toolbar-actions">
            <div className="cn-popover-anchor">
              <Button
                variant="ghost"
                size="icon"
                title="提醒我"
                aria-expanded={popover === 'reminder'}
                onClick={(event) => togglePopover(event.currentTarget, 'reminder')}
              >
                <Bell size={15} />
              </Button>
              {popover === 'reminder' ? (
                <ReminderPopover
                  reminder={note.reminder}
                  onChange={(next) => void onPatch(note, { reminder: next })}
                  onClose={() => setPopover(null)}
                />
              ) : null}
            </div>

            <div className="cn-popover-anchor">
              <Button
                variant="ghost"
                size="icon"
                title="背景选项"
                aria-expanded={popover === 'color'}
                onClick={(event) => togglePopover(event.currentTarget, 'color')}
              >
                <Palette size={15} />
              </Button>
              {popover === 'color' ? (
                <ColorPalettePopover
                  currentColor={note.color}
                  onSelect={(nextColor) => {
                    void onPatch(note, { color: nextColor })
                    setPopover(null)
                  }}
                />
              ) : null}
            </div>

            <Button
              variant="ghost"
              size="icon"
              title="添加图片"
              onClick={() => fileInputRef.current?.click()}
            >
              <ImageIcon size={15} />
            </Button>

            <Button
              variant="ghost"
              size="icon"
              title={note.archived ? '取消归档' : '归档'}
              onClick={() => void onToggleArchive(note)}
            >
              {note.archived ? <ArchiveRestore size={15} /> : <Archive size={15} />}
            </Button>
          </div>
        ) : null}
        <Button
          variant="ghost"
          size="icon-sm"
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
