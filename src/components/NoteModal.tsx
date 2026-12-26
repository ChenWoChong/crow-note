import {
  Archive,
  ArchiveRestore,
  Baseline,
  Bell,
  Clock,
  Image as ImageIcon,
  MoreVertical,
  Palette,
  Pin,
  Redo2,
  RotateCcw,
  Trash2,
  Undo2,
  X,
} from 'lucide-react'
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react'
import {
  checklistToMarkdown,
  formatEditedTime,
  formatReminderDisplay,
  getNoteSurface,
  isReminderOverdue,
  markdownToChecklist,
  resolveImageSrc,
} from '../lib/notes'
import { usePopover } from '../hooks/usePopover'
import { useImageUpload } from '../hooks/useImageUpload'
import { useModalFocus } from '../hooks/useModalFocus'
import { focusToolbarFirstButton, hasPrimaryModifier, isComposing } from '../lib/shortcuts'
import type { Note, SaveNotePayload, ThemeMode } from '../types/note'
import { ChecklistEditor } from './ChecklistEditor'
import { FormatBar } from './FormatBar'
import { NoteMilkdown, type NoteEditorHandle } from './NoteMilkdown'
import {
  ColorPalettePopover,
  LabelPickerPopover,
  NoteMoreMenu,
  ReminderPopover,
} from './NotePopovers'

interface NoteModalProps {
  note: Note
  error: string | null
  theme: ThemeMode
  allLabels: string[]
  onClose: () => void
  onPatch: (note: Note, patch: Partial<SaveNotePayload>) => Promise<Note | null>
  onToggleArchive: (note: Note) => Promise<boolean>
  onMoveToTrash: (note: Note) => Promise<boolean>
  onRestore: (note: Note) => Promise<boolean>
  onRequestDeleteForever: (note: Note) => void
  onDuplicate: (note: Note) => Promise<void>
  onCopyText: (note: Note) => void
  onCreateLabel: (label: string) => Promise<void>
  onAttachImage: (file: File) => Promise<string | null>
}

export function NoteModal({
  note,
  error,
  theme,
  allLabels,
  onClose,
  onPatch,
  onToggleArchive,
  onMoveToTrash,
  onRestore,
  onRequestDeleteForever,
  onDuplicate,
  onCopyText,
  onCreateLabel,
  onAttachImage,
}: NoteModalProps) {
  const [title, setTitle] = useState(note.title)
  const [content, setContent] = useState(note.content)
  const [closing, setClosing] = useState(false)
  const [formatBarOpen, setFormatBarOpen] = useState(false)
  const [editorResetKey, setEditorResetKey] = useState(0)

  const fileInputRef = useRef<HTMLInputElement>(null)
  const editorRef = useRef<NoteEditorHandle>(null)
  const latestNoteRef = useRef(note)
  const latestTitleRef = useRef(title)
  const latestContentRef = useRef(content)
  const pendingSaveRef = useRef<Promise<Note | null> | null>(null)
  const closingRef = useRef(false)
  const saveTimerRef = useRef<number | null>(null)

  useEffect(() => {
    latestNoteRef.current = note
  }, [note])

  useEffect(() => {
    latestTitleRef.current = title
  }, [title])

  useEffect(() => {
    latestContentRef.current = content
  }, [content])

  const readDraft = () => ({
    title: latestTitleRef.current,
    content: editorRef.current?.readMarkdown() ?? latestContentRef.current,
  })

  const flushDraft = (patch?: Partial<SaveNotePayload>) => {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current)
      saveTimerRef.current = null
    }
    const draft = readDraft()
    // A metadata action must build on the last completed write, including any pending autosave.
    const save = async () => {
      const target = latestNoteRef.current
      if (target.trashed) return target
      if (!patch && draft.title === target.title && draft.content === target.content) return target
      const saved = await onPatch(target, { ...draft, ...patch })
      if (saved) latestNoteRef.current = saved
      return saved
    }
    const pending = pendingSaveRef.current
    const result = pending ? pending.then(save) : save()
    pendingSaveRef.current = result
    void result.finally(() => {
      if (pendingSaveRef.current === result) pendingSaveRef.current = null
    })
    return result
  }

  const { upload, onPaste, uploading, waitForImages } = useImageUpload(onAttachImage, async (paths) => {
    const images = [...latestNoteRef.current.images, ...paths]
    return Boolean(await flushDraft({ images }))
  })

  const scheduleDraftSave = () => {
    if (note.trashed || closingRef.current) return
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current)
    }
    saveTimerRef.current = window.setTimeout(() => {
      void flushDraft()
    }, 450)
  }

  const handleClose = async (action?: (saved: Note) => Promise<boolean>) => {
    if (closingRef.current) return
    closingRef.current = true
    setClosing(true)
    const saved = await waitForImages() && await flushDraft()
    if (!saved || (action && !(await action(saved)))) {
      closingRef.current = false
      setClosing(false)
      return
    }
    onClose()
  }

  const flushDraftRef = useRef(flushDraft)
  useEffect(() => {
    flushDraftRef.current = flushDraft
  })

  useLayoutEffect(() => {
    return () => {
      if (!closingRef.current) void flushDraftRef.current()
    }
  }, [])

  const modalRef = useModalFocus(() => void handleClose())
  const [popover, setPopover] = usePopover<'color' | 'reminder' | 'more' | 'labels'>(modalRef)

  const toggleChecklistMode = async () => {
    if (note.trashed) return
    const nextContent = note.isChecklist
      ? checklistToMarkdown(content)
      : markdownToChecklist(editorRef.current?.readMarkdown() ?? content)
    const saved = await flushDraft({ isChecklist: !note.isChecklist, content: nextContent })
    if (!saved) return
    setContent(nextContent)
    setEditorResetKey((k) => k + 1)
    setPopover(null)
  }

  const handleModalKeyDownCapture = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (isComposing(event.nativeEvent)) return
    if (hasPrimaryModifier(event.nativeEvent) && !event.altKey && !event.shiftKey && event.key === 'Enter') {
      event.preventDefault()
      event.stopPropagation()
      queueMicrotask(() => void handleClose())
      return
    }

    if (
      !note.trashed &&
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
      !note.trashed &&
      ((event.altKey && event.code === 'F10') ||
        (hasPrimaryModifier(event.nativeEvent) && event.altKey && event.code === 'KeyT'))
    ) {
      event.preventDefault()
      event.stopPropagation()
      focusToolbarFirstButton(modalRef.current)
    }
  }

  const handleImagePick = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (file && !note.trashed) upload([file])
  }

  const surface = getNoteSurface(note.color, theme)

  return (
    <div
      className="cn-modal-backdrop"
      onClick={() => void handleClose()}
      role="presentation"
    >
      <div
        ref={modalRef}
        tabIndex={-1}
        className="cn-modal"
        inert={closing}
        aria-busy={closing || uploading}
        style={{ backgroundColor: surface.background, borderColor: surface.borderColor }}
        onClick={(event) => event.stopPropagation()}
        onKeyDownCapture={handleModalKeyDownCapture}
        onPasteCapture={note.trashed ? undefined : onPaste}
        role="dialog"
        aria-modal="true"
        aria-label={title || '编辑记事'}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          hidden
          onChange={(event) => void handleImagePick(event)}
        />

        {error ? (
          <div className="cn-error-banner" role="alert">{error}。请重试。</div>
        ) : null}

        <div className="cn-modal-scroll">
          {note.images.length > 0 ? (
            <div className="cn-note-images">
              {note.images.map((src, idx) => (
                <div key={`${src}-${idx}`} className="cn-note-image-wrap">
                  <img src={resolveImageSrc(src)} alt="" className="cn-note-image" />
                  {!note.trashed ? (
                    <button
                      type="button"
                      className="cn-image-remove"
                      onClick={() =>
                        void flushDraft({
                          images: note.images.filter((_, i) => i !== idx),
                        })
                      }
                      title="移除图片"
                    >
                      <X size={13} />
                    </button>
                  ) : null}
                </div>
              ))}
            </div>
          ) : null}

          <div className="cn-modal-title-row">
            <input
              type="text"
              className="cn-note-title-input cn-note-title-input--modal"
              placeholder={note.trashed ? '' : '标题'}
              value={title}
              readOnly={note.trashed}
              data-initial-focus={note.isChecklist && !note.trashed ? true : undefined}
              onKeyDown={(event) => {
                if (note.trashed || isComposing(event.nativeEvent) || event.key !== 'Enter') return
                event.preventDefault()
                if (note.isChecklist) modalRef.current?.querySelector<HTMLInputElement>('.cn-checklist-input')?.focus()
                else editorRef.current?.focus()
              }}
              onChange={(event) => {
                setTitle(event.target.value)
                scheduleDraftSave()
              }}
            />
            {!note.trashed ? (
              <button
                type="button"
                className={`cn-icon-btn ${note.pinned ? 'is-pinned' : ''}`}
                onClick={() => void flushDraft({ pinned: !note.pinned, archived: false })}
                aria-pressed={note.pinned}
                title={note.pinned ? '取消置顶' : '置顶记事'}
              >
                <Pin size={19} />
              </button>
            ) : null}
          </div>

          <div className="cn-modal-body">
            {note.isChecklist ? (
              <ChecklistEditor
                value={content}
                readOnly={note.trashed}
                onChange={(next) => {
                  setContent(next)
                  scheduleDraftSave()
                }}
              />
            ) : (
              <NoteMilkdown
                ref={editorRef}
                key={`${note.id}-${editorResetKey}`}
                initialValue={content}
                autoFocus={!note.trashed}
                readOnly={note.trashed}
                onChange={(next) => {
                  setContent(next)
                  scheduleDraftSave()
                }}
              />
            )}
          </div>

          {note.labels.length > 0 || note.reminder ? (
            <div className="cn-chip-row">
              {note.reminder ? (
                <span
                  className={`cn-chip cn-chip--reminder ${isReminderOverdue(note.reminder) ? 'cn-chip--overdue' : ''}`}
                  title={note.reminder}
                >
                  <Clock size={12} />
                  <span>{formatReminderDisplay(note.reminder)}</span>
                  {!note.trashed ? (
                    <button
                      type="button"
                      className="cn-chip-remove"
                      onClick={() => void flushDraft({ reminder: null })}
                      aria-label="移除提醒"
                    >
                      <X size={11} />
                    </button>
                  ) : null}
                </span>
              ) : null}
              {note.labels.map((label) => (
                <span key={label} className="cn-chip">
                  <span>{label}</span>
                  {!note.trashed ? (
                    <button
                      type="button"
                      className="cn-chip-remove"
                      onClick={() =>
                        void flushDraft({
                          labels: note.labels.filter((l) => l !== label),
                        })
                      }
                      aria-label={`移除标签 ${label}`}
                    >
                      <X size={11} />
                    </button>
                  ) : null}
                </span>
              ))}
            </div>
          ) : null}

          <div className="cn-modal-meta">
            <span title={note.path}>
              {note.trashed ? '无法在回收站中修改记事' : note.fileName}
            </span>
            <span>{formatEditedTime(note.updatedAt)}</span>
          </div>
        </div>

        {!note.trashed && !note.isChecklist && formatBarOpen ? (
          <FormatBar onAction={(action) => editorRef.current?.exec(action)} />
        ) : null}

        <div className="cn-note-toolbar cn-note-toolbar--modal">
          {note.trashed ? (
            <div className="cn-note-toolbar-actions">
              <button
                type="button"
                className="cn-icon-btn"
                title="彻底删除"
                onClick={() => onRequestDeleteForever(note)}
              >
                <Trash2 size={16} />
              </button>
              <button
                type="button"
                className="cn-icon-btn"
                title="还原"
                onClick={() => void handleClose(onRestore)}
              >
                <RotateCcw size={16} />
              </button>
            </div>
          ) : (
            <div className="cn-note-toolbar-actions" onClick={(e) => e.stopPropagation()}>
              {!note.isChecklist ? (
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
                  aria-expanded={popover === 'color'}
                  onClick={() => setPopover((p) => (p === 'color' ? null : 'color'))}
                >
                  <Palette size={16} />
                </button>
                {popover === 'color' ? (
                  <ColorPalettePopover
                    currentColor={note.color}
                    theme={theme}
                    onSelect={(nextColor) => {
                      void flushDraft({ color: nextColor })
                      setPopover(null)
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
                  aria-expanded={popover === 'reminder'}
                  onClick={() => setPopover((p) => (p === 'reminder' ? null : 'reminder'))}
                >
                  <Bell size={16} />
                </button>
                {popover === 'reminder' ? (
                  <ReminderPopover
                    reminder={note.reminder}
                    onChange={(next) => void flushDraft({ reminder: next })}
                    onClose={() => setPopover(null)}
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
                title={note.archived ? '取消归档' : '归档'}
                onClick={() => void handleClose(onToggleArchive)}
              >
                {note.archived ? <ArchiveRestore size={16} /> : <Archive size={16} />}
              </button>

              <div className="cn-popover-anchor">
                <button
                  type="button"
                  className="cn-icon-btn"
                  title="更多"
                  aria-haspopup="menu"
                  aria-expanded={popover === 'more' || popover === 'labels'}
                  onClick={() => setPopover((p) => (p === 'more' ? null : 'more'))}
                >
                  <MoreVertical size={16} />
                </button>
                {popover === 'more' ? (
                  <NoteMoreMenu
                    isChecklist={note.isChecklist}
                    onDelete={() => void handleClose(onMoveToTrash)}
                    onOpenLabels={() => setPopover('labels')}
                    onDuplicate={() => {
                      void onDuplicate({ ...latestNoteRef.current, ...readDraft() })
                      setPopover(null)
                    }}
                    onCopyText={() => {
                      onCopyText({ ...latestNoteRef.current, ...readDraft() })
                      setPopover(null)
                    }}
                    onToggleChecklist={toggleChecklistMode}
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
                      void flushDraft({ labels: nextLabels })
                    }}
                    onCreateAndAddLabel={async (label) => {
                      await onCreateLabel(label)
                      void flushDraft({
                        labels: note.labels.includes(label) ? note.labels : [...note.labels, label],
                      })
                    }}
                  />
                ) : null}
              </div>

              {!note.isChecklist ? (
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
          )}

          <button
            type="button"
            className="cn-close-btn"
            onClick={() => void handleClose()}
            title="完成修改 (⌘Enter)"
            data-initial-focus={note.trashed ? true : undefined}
          >
            {closing ? '保存中…' : '关闭'}
          </button>
        </div>
      </div>
    </div>
  )
}
