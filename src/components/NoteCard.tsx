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
  MoreVertical,
  Palette,
  Pin,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type ReactNode } from 'react'
import {
  checklistToMarkdown,
  extractLinks,
  formatReminderDisplay,
  getNoteSurface,
  isReminderOverdue,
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
import { Badge } from './ui/badge'
import { Button } from './ui/button'
import { Checkbox } from './ui/checkbox'

interface NoteCardProps {
  note: Note
  selected: boolean
  focused?: boolean
  searchQuery?: string
  allLabels: string[]
  onSelectToggle: (id: string) => void
  onOpen: (id: string) => void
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

export function NoteCard({
  note,
  selected,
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
  const fileInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!popover) return
    const onOutside = (event: MouseEvent) => {
      if (cardRef.current && !cardRef.current.contains(event.target as Node)) {
        setPopover(null)
      }
    }
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setPopover(null)
      }
    }
    document.addEventListener('mousedown', onOutside)
    window.addEventListener('keydown', onEscape)
    return () => {
      document.removeEventListener('mousedown', onOutside)
      window.removeEventListener('keydown', onEscape)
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
      data-note-id={note.id}
      className={`cn-card ${selected ? 'is-selected' : ''} ${focused ? 'is-keyboard-focused' : ''} ${popover ? 'has-popover' : ''}`}
      style={{ backgroundColor: getNoteSurface(note.color) }}
      onClick={() => onOpen(note.id)}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        hidden
        onChange={(event) => void handleImagePick(event)}
      />

      {!note.trashed ? (
        <button
          type="button"
          className={`cn-card-select ${selected ? 'is-selected' : ''}`}
          title={selected ? '取消选择' : '选择记事'}
          aria-label="选择记事"
          onClick={(event) => {
            event.stopPropagation()
            onSelectToggle(note.id)
          }}
        >
          <Check size={13} strokeWidth={3} />
        </button>
      ) : null}

      {!note.trashed ? (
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

      {note.images.length > 0 ? (
        <div className="cn-card-images">
          {note.images.map((src, idx) => (
            <img key={`${src}-${idx}`} src={resolveImageSrc(src)} alt="" className="cn-card-image" />
          ))}
        </div>
      ) : null}

      <div className="cn-card-inner">
        {note.title ? (
          <h3 className="cn-card-title">{highlightText(note.title, searchQuery)}</h3>
        ) : null}

        {note.isChecklist ? (
          <div className="cn-card-checklist">
            {unchecked.slice(0, 10).map(({ item, idx }) => (
              <div
                key={item.id}
                className="cn-card-check-item"
                onClick={(event) => event.stopPropagation()}
              >
                <Checkbox
                  aria-label={item.text || '清单项'}
                  className="cn-checkbox"
                  checked={false}
                  disabled={note.trashed}
                  onCheckedChange={() => void onToggleTask(note, idx)}
                />
                <span className="cn-card-check-text">
                  {renderInlineTextWithLinks(item.text, searchQuery)}
                </span>
              </div>
            ))}
            {unchecked.length > 10 ? (
              <div className="cn-card-more-hint">还有 {unchecked.length - 10} 项…</div>
            ) : null}

            {checked.length > 0 ? (
              <div className="cn-card-completed" onClick={(event) => event.stopPropagation()}>
                <button
                  type="button"
                  className="cn-card-completed-toggle"
                  onClick={() => setCompletedExpanded((prev) => !prev)}
                >
                  {completedExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                  <span>{checked.length} 个已完成的清单项</span>
                </button>
                {completedExpanded
                  ? checked.slice(0, 6).map(({ item, idx }) => (
                      <div key={item.id} className="cn-card-check-item is-checked">
                        <Checkbox
                          aria-label={item.text || '清单项'}
                          className="cn-checkbox"
                          checked
                          disabled={note.trashed}
                          onCheckedChange={() => void onToggleTask(note, idx)}
                        />
                        <span className="cn-card-check-text">
                          {renderInlineTextWithLinks(item.text, searchQuery)}
                        </span>
                      </div>
                    ))
                  : null}
                {completedExpanded && checked.length > 6 ? (
                  <div className="cn-card-more-hint">还有 {checked.length - 6} 项…</div>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : plainBody ? (
          <div className="cn-card-body">{renderInlineTextWithLinks(plainBody, searchQuery)}</div>
        ) : null}

        {note.reminder || note.labels.length > 0 ? (
          <div className="cn-chip-row cn-chip-row--card">
            {note.reminder ? (
              <Badge
                variant={isReminderOverdue(note.reminder) ? 'destructive' : 'warning'}
                className="cn-chip cn-chip--reminder cn-chip--clickable"
                title={note.reminder}
                onClick={(event) => {
                  event.stopPropagation()
                  if (!note.trashed) {
                    setPopover((p) => (p === 'reminder' ? null : 'reminder'))
                  }
                }}
              >
                <Clock size={11} />
                <span>{formatReminderDisplay(note.reminder)}</span>
                {!note.trashed ? (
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
                className="cn-chip cn-chip--clickable"
                onClick={(event) => {
                  event.stopPropagation()
                  onNavigateLabel(label)
                }}
                title={`查看标签“${label}”`}
              >
                <span>{label}</span>
                {!note.trashed ? (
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
        ) : (
          <div className="cn-card-toolbar-actions">
            <div className="cn-popover-anchor">
              <Button
                variant="ghost"
                size="icon"
                title="提醒我"
                onClick={() => setPopover((p) => (p === 'reminder' ? null : 'reminder'))}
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
                onClick={() => setPopover((p) => (p === 'color' ? null : 'color'))}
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

            <div className="cn-popover-anchor">
              <Button
                variant="ghost"
                size="icon"
                title="更多"
                onClick={() => setPopover((p) => (p === 'more' ? null : 'more'))}
              >
                <MoreVertical size={15} />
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
          </div>
        )}
      </div>
    </article>
  )
}
