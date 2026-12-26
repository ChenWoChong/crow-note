import {
  Archive,
  Baseline,
  Bell,
  Brush,
  CheckSquare,
  Clock,
  Image as ImageIcon,
  MoreVertical,
  Palette,
  Pin,
  Redo2,
  Undo2,
  X,
} from 'lucide-react'
import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react'
import {
  checklistToMarkdown,
  formatReminderDisplay,
  getNoteSurface,
  getReminderPresets,
  isReminderOverdue,
  markdownToChecklist,
  resolveImageSrc,
  toHashRoute,
} from '../lib/notes'
import { usePopover } from '../hooks/usePopover'
import { useImageUpload } from '../hooks/useImageUpload'
import { focusToolbarFirstButton, hasPrimaryModifier, isComposing } from '../lib/shortcuts'
import type { AppRoute, Note, SaveNotePayload, ThemeMode } from '../types/note'
import { ChecklistEditor } from './ChecklistEditor'
import { FormatBar } from './FormatBar'
import { NoteMilkdown, type NoteEditorHandle } from './NoteMilkdown'
import {
  ColorPalettePopover,
  LabelPickerPopover,
  NoteMoreMenu,
  ReminderPopover,
} from './NotePopovers'

export interface NoteComposerHandle {
  openNote: () => void
  openChecklist: () => void
  isExpanded: () => boolean
}

interface NoteComposerProps {
  route: AppRoute
  theme: ThemeMode
  allLabels: string[]
  onSaveNewNote: (payload: SaveNotePayload) => Promise<Note | null>
  onSaveFailed: (route: AppRoute) => void
  onCreateLabel: (label: string) => Promise<void>
  onAttachImage: (file: File) => Promise<string | null>
}

export const NoteComposer = forwardRef<NoteComposerHandle, NoteComposerProps>(
  function NoteComposer(
    {
      route,
      theme,
      allLabels,
      onSaveNewNote,
      onSaveFailed,
      onCreateLabel,
      onAttachImage,
    },
    ref,
  ) {
    const [expanded, setExpanded] = useState(false)
    const [saving, setSaving] = useState(false)
    const [editorInstanceKey, setEditorInstanceKey] = useState(0)
    const [title, setTitle] = useState('')
    const [content, setContent] = useState('')
    const [color, setColor] = useState('default')
    const [pinned, setPinned] = useState(false)
    const [isChecklist, setIsChecklist] = useState(false)
    const [formatBarOpen, setFormatBarOpen] = useState(false)
    const [labels, setLabels] = useState<string[]>([])
    const [reminder, setReminder] = useState<string | null>(null)
    const [images, setImages] = useState<string[]>([])
    const imagesRef = useRef<string[]>([])
    const updateImages = (next: string[]) => {
      imagesRef.current = next
      setImages(next)
    }
    const { upload, onPaste, uploading, waitForImages } = useImageUpload(onAttachImage, (paths) => {
      updateImages([...imagesRef.current, ...paths])
      return true
    })

    const draftRouteRef = useRef(route)
    const savingRef = useRef(false)
    const retryRef = useRef(false)
    const routeKey = toHashRoute(route)
    const canCreate = route.kind === 'home' || route.kind === 'reminders' || route.kind === 'label'

    const containerRef = useRef<HTMLDivElement>(null)
    const [openPopover, setOpenPopover] = usePopover<'color' | 'reminder' | 'more' | 'labels'>(containerRef)
    const fileInputRef = useRef<HTMLInputElement>(null)
    const editorRef = useRef<NoteEditorHandle>(null)

    const resetDraft = () => {
      setTitle('')
      setContent('')
      setColor('default')
      setPinned(false)
      setIsChecklist(false)
      setFormatBarOpen(false)
      setLabels([])
      setReminder(null)
      updateImages([])
      setOpenPopover(null)
      setEditorInstanceKey((k) => k + 1)
    }

    const openComposer = (opts?: { checklist?: boolean; showFormat?: boolean }) => {
      if (expanded || !canCreate) return
      draftRouteRef.current = route
      const defaultLabels = route.kind === 'label' ? [route.label] : []
      setLabels(defaultLabels)
      setIsChecklist(Boolean(opts?.checklist))
      setFormatBarOpen(Boolean(opts?.showFormat))
      setReminder(route.kind === 'reminders' ? getReminderPresets()[0].value : null)
      setExpanded(true)
      setEditorInstanceKey((k) => k + 1)
    }

    useImperativeHandle(ref, () => ({
      openNote() {
        openComposer()
      },
      openChecklist() {
        openComposer({ checklist: true })
      },
      isExpanded() {
        return expanded
      },
    }))

    const commitAndClose = async (forceArchived = false) => {
      if (savingRef.current) return
      const body = editorRef.current?.readMarkdown() ?? content
      savingRef.current = true
      setSaving(true)
      const ready = await waitForImages()
      const attachments = imagesRef.current
      const hasContent = title.trim().length > 0 || body.trim().length > 0 || attachments.length > 0

      let success = ready
      if (ready && hasContent) {
        const saved = await onSaveNewNote({
          title: title.trim(),
          content: body,
          color,
          pinned: forceArchived ? false : pinned,
          archived: forceArchived,
          trashed: false,
          isChecklist,
          labels,
          reminder,
          images: attachments,
        })
        success = Boolean(saved)
      }
      savingRef.current = false
      setSaving(false)
      if (!success) {
        retryRef.current = true
        onSaveFailed(draftRouteRef.current)
        return
      }
      setExpanded(false)
      resetDraft()
    }

    useEffect(() => {
      if (!saving && retryRef.current) {
        retryRef.current = false
        containerRef.current?.querySelector<HTMLElement>('.cn-note-title-input')?.focus()
      }
    })

    const commitRef = useRef(commitAndClose)
    useEffect(() => {
      commitRef.current = commitAndClose
    })

    // Keep the editor mounted through shortcut and hash navigation until its draft is committed.
    useEffect(() => {
      if (expanded && routeKey !== toHashRoute(draftRouteRef.current)) {
        void commitRef.current()
      }
    }, [expanded, routeKey])

    useEffect(() => {
      if (!expanded) return
      const handleOutside = (event: MouseEvent) => {
        if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
          void commitRef.current(false)
        }
      }
      const handleKeyDown = (event: KeyboardEvent) => {
        if (isComposing(event)) return
        if (event.key === 'Escape') void commitRef.current(false)
      }
      document.addEventListener('mousedown', handleOutside)
      window.addEventListener('keydown', handleKeyDown)
      return () => {
        document.removeEventListener('mousedown', handleOutside)
        window.removeEventListener('keydown', handleKeyDown)
      }
    }, [expanded])

    const toggleChecklistMode = () => {
      const body = editorRef.current?.readMarkdown() ?? content
      setContent(isChecklist ? checklistToMarkdown(body) : markdownToChecklist(body))
      setIsChecklist((prev) => !prev)
      setEditorInstanceKey((k) => k + 1)
      setOpenPopover(null)
    }

    const handleExpandedKeyDownCapture = (event: ReactKeyboardEvent<HTMLDivElement>) => {
      if (isComposing(event.nativeEvent)) return
      if (hasPrimaryModifier(event.nativeEvent) && !event.altKey && !event.shiftKey && event.key === 'Enter') {
        event.preventDefault()
        event.stopPropagation()
        queueMicrotask(() => void commitAndClose(false))
        return
      }

      if (
        hasPrimaryModifier(event.nativeEvent) &&
        event.shiftKey &&
        !event.altKey &&
        (event.code === 'Digit8' || event.code === 'Digit9')
      ) {
        event.preventDefault()
        event.stopPropagation()
        queueMicrotask(toggleChecklistMode)
        return
      }

      if (
        (event.altKey && event.code === 'F10') ||
        (hasPrimaryModifier(event.nativeEvent) && event.altKey && event.code === 'KeyT')
      ) {
        event.preventDefault()
        event.stopPropagation()
        focusToolbarFirstButton(containerRef.current)
      }
    }

    const handleImagePick = (event: ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0]
      event.target.value = ''
      if (!file) return
      if (!expanded) openComposer()
      upload([file])
    }

    if (!canCreate && !expanded) return null
    const surface = getNoteSurface(color, theme)

    return (
      <div className="cn-composer-wrap" ref={containerRef}>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          hidden
          onChange={(event) => void handleImagePick(event)}
        />

        {!expanded ? (
          <div className="cn-composer-collapsed">
            <button type="button" className="cn-composer-placeholder" onClick={() => openComposer()}>
              添加记事…
            </button>
            <div className="cn-composer-quick-actions">
              <button
                type="button"
                className="cn-icon-btn cn-icon-btn--lg"
                title="新建清单 (L)"
                onClick={() => openComposer({ checklist: true })}
              >
                <CheckSquare size={19} />
              </button>
              <button
                type="button"
                className="cn-icon-btn cn-icon-btn--lg"
                title="新建带格式记事"
                onClick={() => openComposer({ checklist: false, showFormat: true })}
              >
                <Brush size={19} />
              </button>
              <button
                type="button"
                className="cn-icon-btn cn-icon-btn--lg"
                title="新建含图片的记事"
                onClick={() => fileInputRef.current?.click()}
              >
                <ImageIcon size={19} />
              </button>
            </div>
          </div>
        ) : (
          <div
            className="cn-composer-expanded"
            aria-busy={saving || uploading}
            inert={saving}
            style={{ backgroundColor: surface.background, borderColor: surface.borderColor }}
            onKeyDownCapture={handleExpandedKeyDownCapture}
            onPasteCapture={onPaste}
          >
            <div className="cn-composer-scroll">
              {images.length > 0 ? (
                <div className="cn-note-images">
                  {images.map((src, idx) => (
                    <div key={`${src}-${idx}`} className="cn-note-image-wrap">
                      <img src={resolveImageSrc(src)} alt="" className="cn-note-image" />
                      <button
                        type="button"
                        className="cn-image-remove"
                        onClick={() => updateImages(images.filter((_, i) => i !== idx))}
                        title="移除图片"
                      >
                        <X size={13} />
                      </button>
                    </div>
                  ))}
                </div>
              ) : null}

              <div className="cn-composer-title-row">
                <input
                  type="text"
                  className="cn-note-title-input"
                  placeholder="标题"
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  onKeyDown={(event) => {
                    if (isComposing(event.nativeEvent) || event.key !== 'Enter') return
                    event.preventDefault()
                    if (isChecklist) containerRef.current?.querySelector<HTMLInputElement>('.cn-checklist-input')?.focus()
                    else editorRef.current?.focus()
                  }}
                />
                <button
                  type="button"
                  className={`cn-icon-btn ${pinned ? 'is-pinned' : ''}`}
                  onClick={() => setPinned((prev) => !prev)}
                  aria-pressed={pinned}
                  title={pinned ? '取消置顶' : '置顶记事'}
                >
                  <Pin size={18} />
                </button>
              </div>

              <div className="cn-composer-body">
                {isChecklist ? (
                  <ChecklistEditor value={content} autoFocusNew onChange={setContent} />
                ) : (
                  <NoteMilkdown
                    ref={editorRef}
                    key={`composer-${editorInstanceKey}`}
                    initialValue={content}
                    autoFocus
                    onChange={setContent}
                  />
                )}
              </div>

              {labels.length > 0 || reminder ? (
                <div className="cn-chip-row">
                  {reminder ? (
                    <span
                      className={`cn-chip cn-chip--reminder ${isReminderOverdue(reminder) ? 'cn-chip--overdue' : ''}`}
                      title={reminder}
                    >
                      <Clock size={12} />
                      <span>{formatReminderDisplay(reminder)}</span>
                      <button
                        type="button"
                        className="cn-chip-remove"
                        onClick={() => setReminder(null)}
                        aria-label="移除提醒"
                      >
                        <X size={11} />
                      </button>
                    </span>
                  ) : null}
                  {labels.map((label) => (
                    <span key={label} className="cn-chip">
                      <span>{label}</span>
                      <button
                        type="button"
                        className="cn-chip-remove"
                        onClick={() => setLabels((prev) => prev.filter((l) => l !== label))}
                        aria-label={`移除标签 ${label}`}
                      >
                        <X size={11} />
                      </button>
                    </span>
                  ))}
                </div>
              ) : null}
            </div>

            {!isChecklist && formatBarOpen ? (
              <FormatBar onAction={(action) => editorRef.current?.exec(action)} />
            ) : null}

            <div className="cn-note-toolbar">
              <div className="cn-note-toolbar-actions">
                {!isChecklist ? (
                  <button
                    type="button"
                    className="cn-icon-btn"
                    aria-pressed={formatBarOpen}
                    title="格式设置选项"
                    onClick={() => setFormatBarOpen((prev) => !prev)}
                  >
                    <Baseline size={16} />
                  </button>
                ) : null}

                <div className="cn-popover-anchor">
                  <button
                    type="button"
                    className="cn-icon-btn"
                    title="背景选项"
                    aria-haspopup="dialog"
                    aria-expanded={openPopover === 'color'}
                    onClick={() => setOpenPopover((p) => (p === 'color' ? null : 'color'))}
                  >
                    <Palette size={16} />
                  </button>
                  {openPopover === 'color' ? (
                    <ColorPalettePopover
                      currentColor={color}
                      theme={theme}
                      onSelect={(next) => {
                        setColor(next)
                        setOpenPopover(null)
                      }}
                    />
                  ) : null}
                </div>

                <div className="cn-popover-anchor">
                  <button
                    type="button"
                    className="cn-icon-btn"
                    title="提醒我"
                    aria-haspopup="dialog"
                    aria-expanded={openPopover === 'reminder'}
                    onClick={() => setOpenPopover((p) => (p === 'reminder' ? null : 'reminder'))}
                  >
                    <Bell size={16} />
                  </button>
                  {openPopover === 'reminder' ? (
                    <ReminderPopover
                      reminder={reminder}
                      onChange={setReminder}
                      onClose={() => setOpenPopover(null)}
                    />
                  ) : null}
                </div>

                <button
                  type="button"
                  className="cn-icon-btn"
                  title="添加图片"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <ImageIcon size={16} />
                </button>

                <button
                  type="button"
                  className="cn-icon-btn"
                  title="归档"
                  onClick={() => void commitAndClose(true)}
                >
                  <Archive size={16} />
                </button>

                <div className="cn-popover-anchor">
                  <button
                    type="button"
                    className="cn-icon-btn"
                    title="更多"
                    aria-haspopup="menu"
                    aria-expanded={openPopover === 'more' || openPopover === 'labels'}
                    onClick={() => setOpenPopover((p) => (p === 'more' ? null : 'more'))}
                  >
                    <MoreVertical size={16} />
                  </button>
                  {openPopover === 'more' ? (
                    <NoteMoreMenu
                      isChecklist={isChecklist}
                      canDuplicate={false}
                      canDelete={false}
                      onOpenLabels={() => setOpenPopover('labels')}
                      onToggleChecklist={toggleChecklistMode}
                    />
                  ) : null}
                  {openPopover === 'labels' ? (
                    <LabelPickerPopover
                      allLabels={allLabels}
                      selectedLabels={labels}
                      onBack={() => setOpenPopover('more')}
                      onToggleLabel={(label) =>
                        setLabels((prev) =>
                          prev.includes(label) ? prev.filter((l) => l !== label) : [...prev, label],
                        )
                      }
                      onCreateAndAddLabel={async (label) => {
                        await onCreateLabel(label)
                        setLabels((prev) => (prev.includes(label) ? prev : [...prev, label]))
                      }}
                    />
                  ) : null}
                </div>

                {!isChecklist ? (
                  <>
                    <button
                      type="button"
                      className="cn-icon-btn"
                      title="撤销"
                      onClick={() => editorRef.current?.undo()}
                    >
                      <Undo2 size={16} />
                    </button>
                    <button
                      type="button"
                      className="cn-icon-btn"
                      title="重做"
                      onClick={() => editorRef.current?.redo()}
                    >
                      <Redo2 size={16} />
                    </button>
                  </>
                ) : null}
              </div>

              <button
                type="button"
                className="cn-close-btn"
                onClick={() => void commitAndClose(false)}
                title="完成修改 (⌘Enter)"
              >
                {saving ? '保存中…' : '关闭'}
              </button>
            </div>
          </div>
        )}
      </div>
    )
  },
)
