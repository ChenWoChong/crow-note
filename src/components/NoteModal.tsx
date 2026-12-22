import { Attachment } from './ImagePreview'
import { DocumentRail } from './DocumentRail'
import {
  Archive,
  ArchiveRestore,
  Baseline,
  Bell,
  Clock,
  Maximize2,
  Minimize2,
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
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent as ReactClipboardEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react'
import { useDialogFocus } from '../hooks/useDialogFocus'
import {
  checklistToMarkdown,
  formatEditedTime,
  formatReminderDisplay,
  getNoteSurface,
  hasCardContent,
  isReminderOverdue,
  markdownToChecklist,
} from '../lib/notes'
import { focusToolbarFirstButton, hasPrimaryModifier } from '../lib/shortcuts'
import type { Note, SaveNotePayload } from '../types/note'
import { ChecklistEditor } from './ChecklistEditor'
import { FormatBar } from './FormatBar'
import { NoteMilkdown, type NoteEditorHandle } from './NoteMilkdown'
import {
  ColorPalettePopover,
  LabelPickerPopover,
  NoteMoreMenu,
  ReminderPopover,
} from './NotePopovers'
import { Badge } from './ui/badge'
import { Button } from './ui/button'

function newDocumentFields(note: Note): SaveNotePayload {
  const { id, title, content, color, pinned, archived, trashed, isChecklist, labels, reminder, images } = note
  return { id, title, content, color, pinned, archived, trashed, isChecklist, labels, reminder, images }
}

interface NoteModalProps {
  embedded?: boolean
  note: Note
  allLabels: string[]
  onClose: () => void
  onCreate?: (payload: SaveNotePayload) => Promise<Note | null>
  onCreated?: (saved: Note) => void
  onPatch: (note: Note, patch: Partial<SaveNotePayload>) => Promise<unknown>
  onToggleArchive: (note: Note) => Promise<void>
  onMoveToTrash: (note: Note) => Promise<void>
  onRestore: (note: Note) => Promise<void>
  onRequestDeleteForever: (note: Note) => void
  onDuplicate: (note: Note) => Promise<void>
  onCopyText: (note: Note) => void
  onCreateLabel: (label: string) => Promise<void>
  onAttachImage: (file: File) => Promise<string | null>
}

export function NoteModal({
  embedded = false,
  note: source,
  allLabels,
  onClose,
  onCreate,
  onCreated,
  onPatch: patchNote,
  onToggleArchive,
  onMoveToTrash,
  onRestore,
  onRequestDeleteForever,
  onDuplicate,
  onCopyText,
  onCreateLabel,
  onAttachImage,
}: NoteModalProps) {
  const [focusEditor, setFocusEditor] = useState(!source.path)
  const [pendingNote, setPendingNote] = useState(source)
  const note = source.path ? source : pendingNote
  const creating = useRef(false)
  const [expanded, setExpanded] = useState(false)
  const [title, setTitle] = useState(note.title)
  const [content, setContent] = useState(note.content)
  const draft = { ...note, title, content }
  const [formatBarOpen, setFormatBarOpen] = useState(false)
  const [popover, setPopover] = useState<'color' | 'reminder' | 'more' | 'labels' | null>(null)

  const scroll = useRef<HTMLDivElement>(null)
  const modalRef = useRef<HTMLDivElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const editorRef = useRef<NoteEditorHandle>(null)
  const latestNoteRef = useRef(note)
  const latestTitleRef = useRef(title)
  const latestContentRef = useRef(content)
  const lastSavedTitleRef = useRef(note.title)
  const lastSavedContentRef = useRef(note.content)
  const saveTimerRef = useRef<number | null>(null)

  useDialogFocus(modalRef, !embedded || expanded)

  useEffect(() => {
    if (!source.path) return
    latestNoteRef.current = source
    lastSavedTitleRef.current = source.title
    lastSavedContentRef.current = source.content
  }, [source])

  useEffect(() => {
    latestTitleRef.current = title
  }, [title])

  useEffect(() => {
    latestContentRef.current = content
  }, [content])

  const onPatch = async (target: Note, patch: Partial<SaveNotePayload>) => {
    if (target.path) return patchNote(target, patch)
    const current = latestNoteRef.current
    if (current.path) return patchNote(current, patch)
    const next = {
      ...current,
      title: latestTitleRef.current,
      content: latestContentRef.current,
      ...patch,
    }
    latestNoteRef.current = next
    setPendingNote(next)
    if (!onCreate || creating.current || !hasCardContent(next)) return

    // A blur or a second edit can arrive before the first write returns a path.
    creating.current = true
    const saved = await onCreate(newDocumentFields(next))
    creating.current = false
    if (!saved) {
      lastSavedTitleRef.current = ''
      lastSavedContentRef.current = ''
      return
    }
    const queued = latestNoteRef.current
    const changes = queued === next ? null : newDocumentFields(queued)
    const created = changes ? { ...saved, ...changes } : saved
    latestNoteRef.current = created
    setPendingNote(created)
    if (modalRef.current) onCreated?.(created)
    if (changes) await patchNote(saved, changes)
  }

  const clearScheduledSave = () => {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current)
      saveTimerRef.current = null
    }
  }

  const flushDraft = async () => {
    clearScheduledSave()
    const target = latestNoteRef.current
    if (target.trashed) return
    const nextTitle = latestTitleRef.current
    const nextContent = latestContentRef.current
    if (nextTitle !== lastSavedTitleRef.current || nextContent !== lastSavedContentRef.current) {
      lastSavedTitleRef.current = nextTitle
      lastSavedContentRef.current = nextContent
      const saved = await onPatch(target, {
        title: nextTitle,
        content: nextContent,
      })
      if (saved === null) {
        lastSavedTitleRef.current = target.title
        lastSavedContentRef.current = target.content
      }
    }
  }

  // These actions already write the current text. A second write on unmount
  // would restore the old archive/trash flags.
  const moveDocument = (move: (current: Note) => Promise<void>) => {
    clearScheduledSave()
    lastSavedTitleRef.current = title
    lastSavedContentRef.current = content
    void move(draft)
    onClose()
  }

  const scheduleDraftSave = () => {
    if (note.trashed) return
    clearScheduledSave()
    saveTimerRef.current = window.setTimeout(() => {
      void flushDraft()
    }, 450)
  }

  const handleClose = async () => {
    await flushDraft()
    if (embedded) {
      setExpanded(false)
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    } else onClose()
  }

  const handleCloseRef = useRef(handleClose)
  const flushDraftRef = useRef(flushDraft)
  useEffect(() => {
    handleCloseRef.current = handleClose
    flushDraftRef.current = flushDraft
  })

  useEffect(() => {
    const flush = () => void flushDraftRef.current()
    const onVisibilityChange = () => {
      if (document.hidden) flush()
    }
    window.addEventListener('pagehide', flush)
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => {
      window.removeEventListener('pagehide', flush)
      document.removeEventListener('visibilitychange', onVisibilityChange)
      flush()
    }
  }, [])

  useEffect(() => {
    if (!popover) return
    const closeOutside = (event: PointerEvent) => {
      if (!(event.target instanceof Element) || !event.target.closest('.cn-note-toolbar--modal .cn-popover-anchor')) {
        setPopover(null)
      }
    }
    document.addEventListener('pointerdown', closeOutside)
    return () => document.removeEventListener('pointerdown', closeOutside)
  }, [popover])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.isComposing && !event.defaultPrevented) {
        const topModal = document.querySelectorAll('[aria-modal="true"]')
        if (topModal.length && topModal[topModal.length - 1] !== modalRef.current) return
        if (embedded && !expanded && !popover && !modalRef.current?.contains(event.target as Node)) return
        event.preventDefault()
        if (popover) {
          setPopover(null)
        } else {
          void handleCloseRef.current()
        }
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [embedded, expanded, popover])

  const toggleChecklistMode = () => {
    if (note.trashed) return
    const nextContent = note.isChecklist
      ? checklistToMarkdown(content)
      : markdownToChecklist(content)
    setContent(nextContent)
    setFocusEditor(true)
    void onPatch(draft, {
      title,
      isChecklist: !note.isChecklist,
      content: nextContent,
    })
    setPopover(null)
  }

  const handleModalKeyDownCapture = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Escape' && !popover) {
      if (event.target instanceof Element && event.target.closest('.cn-outline')) return
      event.preventDefault()
      event.stopPropagation()
      void handleClose()
      return
    }
    if (hasPrimaryModifier(event.nativeEvent) && !event.altKey && !event.shiftKey && event.code === 'KeyS') {
      event.preventDefault()
      event.stopPropagation()
      void flushDraft()
      return
    }
    if (hasPrimaryModifier(event.nativeEvent) && !event.altKey && !event.shiftKey && event.key === 'Enter') {
      event.preventDefault()
      event.stopPropagation()
      void handleClose()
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
      toggleChecklistMode()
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

  const appendImages = (images: string[]) => {
    const target = latestNoteRef.current
    return onPatch(target, {
      title: latestTitleRef.current,
      content: latestContentRef.current,
      images: [...target.images, ...images],
    })
  }

  const handleImagePick = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    const saved = await onAttachImage(file)
    if (saved) {
      await appendImages([saved])
    }
  }

  const handlePasteCapture = (event: ReactClipboardEvent<HTMLDivElement>) => {
    if (note.trashed) return
    const items = event.clipboardData?.items
    if (!items) return
    const imageFiles: File[] = []
    for (const item of Array.from(items)) {
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        const file = item.getAsFile()
        if (file) imageFiles.push(file)
      }
    }
    if (imageFiles.length === 0) return
    event.preventDefault()
    event.stopPropagation()
    void (async () => {
      const uploaded: string[] = []
      for (const file of imageFiles) {
        const saved = await onAttachImage(file)
        if (saved) uploaded.push(saved)
      }
      if (uploaded.length > 0) {
        await appendImages(uploaded)
      }
    })()
  }

  return (
    <div
      className={embedded && !expanded ? 'cn-reader' : 'cn-modal-backdrop'}
      onClick={() => void handleClose()}
      role="presentation"
    >
      <div
        ref={modalRef}
        className={embedded && !expanded ? 'cn-modal cn-page' : 'cn-modal'}
        style={{ backgroundColor: getNoteSurface(note.color) }}
        onClick={(event) => {
          event.stopPropagation()
          if (popover) setPopover(null)
        }}
        onBlurCapture={(event) => {
          if (embedded && !event.currentTarget.contains(event.relatedTarget)) void flushDraft()
        }}
        onKeyDownCapture={handleModalKeyDownCapture}
        onPasteCapture={handlePasteCapture}
        role={embedded && !expanded ? 'region' : 'dialog'}
        aria-modal={embedded && !expanded ? undefined : true}
        aria-label={title || '编辑记事'}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          hidden
          onChange={(event) => void handleImagePick(event)}
        />

        <div className="cn-document">
          {!note.isChecklist && <DocumentRail scroll={scroll} />}
          <div ref={scroll} className="cn-modal-scroll">
            <div className="cn-modal-title-row">
              <input
                type="text"
                className="cn-note-title-input cn-note-title-input--modal"
                placeholder={note.trashed ? '' : '标题'}
                value={title}
                readOnly={note.trashed}
                onKeyDown={(event) => {
                  if (note.trashed || event.key !== 'Enter' || event.nativeEvent.isComposing) return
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
                <Button
                  variant="ghost"
                  size="icon"
                  className={note.pinned ? 'is-pinned' : ''}
                  onClick={() => void onPatch(draft, { pinned: !note.pinned, archived: false })}
                  title={note.pinned ? '取消置顶' : '置顶记事'}
                >
                  <Pin size={19} />
                </Button>
              ) : null}
            </div>

            {embedded || note.labels.length > 0 || note.reminder ? (
              <div className="cn-chip-row">
                {embedded && note.path && <time>{formatEditedTime(note.updatedAt)}</time>}
                {note.reminder ? (
                  <Badge
                    variant={isReminderOverdue(note.reminder) ? 'destructive' : 'warning'}
                    className="cn-chip cn-chip--reminder"
                    title={note.reminder}
                  >
                    <Clock size={12} />
                    <span>{formatReminderDisplay(note.reminder)}</span>
                    {!note.trashed ? (
                      <button
                        type="button"
                        className="cn-chip-remove"
                        onClick={() => void onPatch(draft, { reminder: null })}
                        aria-label="移除提醒"
                      >
                        <X size={11} />
                      </button>
                    ) : null}
                  </Badge>
                ) : null}
                {note.labels.map((label) => (
                  <Badge key={label} variant="secondary" className="cn-chip">
                    <span>{label}</span>
                    {!note.trashed ? (
                      <button
                        type="button"
                        className="cn-chip-remove"
                        onClick={() =>
                          void onPatch(draft, {
                            labels: note.labels.filter((l) => l !== label),
                          })
                        }
                        aria-label={`移除标签 ${label}`}
                      >
                        <X size={11} />
                      </button>
                    ) : null}
                  </Badge>
                ))}
              </div>
            ) : null}

            {note.images.length > 0 ? (
              <div className="cn-note-images">
                {note.images.map((src, idx) => (
                  <div key={`${src}-${idx}`} className="cn-note-image-wrap">
                    <Attachment src={src} />
                    {!note.trashed ? (
                      <button
                        type="button"
                        className="cn-image-remove"
                        onClick={() =>
                          void onPatch(draft, {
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

            <div className="cn-modal-body">
              {note.isChecklist ? (
                <ChecklistEditor
                  value={content}
                  readOnly={note.trashed}
                  autoFocusNew={focusEditor}
                  onChange={(next) => {
                    setContent(next)
                    scheduleDraftSave()
                  }}
                />
              ) : (
                <NoteMilkdown
                  ref={editorRef}
                  initialValue={content}
                  notePath={note.path}
                  autoFocus={(!embedded || focusEditor) && !note.trashed}
                  readOnly={note.trashed}
                  onChange={(next) => {
                    setContent(next)
                    scheduleDraftSave()
                  }}
                />
              )}
            </div>

            <div className="cn-modal-meta">
              <span title={note.path}>
                {note.trashed ? '无法在回收站中修改记事' : note.fileName || '新建笔记'}
              </span>
              {embedded ? <span>{content.replace(/\s/g, '').length} 字 · Markdown</span> : <span>{formatEditedTime(note.updatedAt)}</span>}
            </div>
          </div>
        </div>
        {!note.trashed && !note.isChecklist && formatBarOpen ? (
          <FormatBar onAction={(action) => editorRef.current?.exec(action)} />
        ) : null}

        <div className="cn-note-toolbar cn-note-toolbar--modal">
          {note.trashed ? (
            <div className="cn-note-toolbar-actions">
              <Button
                variant="ghost"
                size="icon"
                title="彻底删除"
                onClick={() => onRequestDeleteForever(note)}
              >
                <Trash2 size={16} />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                title="还原"
                onClick={() => {
                  void onRestore(note)
                  onClose()
                }}
              >
                <RotateCcw size={16} />
              </Button>
            </div>
          ) : (
            <div className="cn-note-toolbar-actions" onClick={(e) => e.stopPropagation()}>
              {!note.isChecklist ? (
                <Button
                  variant="ghost"
                  size="icon"
                  className={formatBarOpen ? 'is-active' : ''}
                  title="格式设置选项"
                  onClick={() => setFormatBarOpen((prev) => !prev)}
                >
                  <Baseline size={16} />
                </Button>
              ) : null}

              <div className="cn-popover-anchor">
                <Button
                  variant="ghost"
                  size="icon"
                  title="背景选项"
                  onClick={() => setPopover((p) => (p === 'color' ? null : 'color'))}
                >
                  <Palette size={16} />
                </Button>
                {popover === 'color' ? (
                  <ColorPalettePopover
                    currentColor={note.color}
                    onSelect={(nextColor) => {
                      void onPatch(draft, { color: nextColor })
                      setPopover(null)
                    }}
                  />
                ) : null}
              </div>

              <div className="cn-popover-anchor">
                <Button
                  variant="ghost"
                  size="icon"
                  title="提醒我"
                  onClick={() => setPopover((p) => (p === 'reminder' ? null : 'reminder'))}
                >
                  <Bell size={16} />
                </Button>
                {popover === 'reminder' ? (
                  <ReminderPopover
                    reminder={note.reminder}
                    onChange={(next) => void onPatch(draft, { reminder: next })}
                    onClose={() => setPopover(null)}
                  />
                ) : null}
              </div>

              <Button
                variant="ghost"
                size="icon"
                title="添加图片"
                onClick={() => fileInputRef.current?.click()}
              >
                <ImageIcon size={16} />
              </Button>

              <Button
                variant="ghost"
                size="icon"
                title={note.archived ? '取消归档' : '归档'}
                disabled={!note.path}
                onClick={() => moveDocument(onToggleArchive)}
              >
                {note.archived ? <ArchiveRestore size={16} /> : <Archive size={16} />}
              </Button>

              <div className="cn-popover-anchor">
                <Button
                  variant="ghost"
                  size="icon"
                  title="更多"
                  onClick={() => setPopover((p) => (p === 'more' ? null : 'more'))}
                >
                  <MoreVertical size={16} />
                </Button>
                {popover === 'more' ? (
                  <NoteMoreMenu
                    isChecklist={note.isChecklist}
                    canDelete={Boolean(note.path)}
                    canDuplicate={Boolean(note.path)}
                    onDelete={() => moveDocument(onMoveToTrash)}
                    onOpenLabels={() => setPopover('labels')}
                    onDuplicate={() => {
                      void onDuplicate(draft)
                      setPopover(null)
                    }}
                    onCopyText={() => {
                      onCopyText(draft)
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
                      void onPatch(draft, { labels: nextLabels })
                    }}
                    onCreateAndAddLabel={async (label) => {
                      await onCreateLabel(label)
                      void onPatch(draft, {
                        labels: note.labels.includes(label) ? note.labels : [...note.labels, label],
                      })
                    }}
                  />
                ) : null}
              </div>

              {!note.isChecklist ? (
                <>
                  <Button
                    variant="ghost"
                    size="icon"
                    title="撤销"
                    onClick={() => editorRef.current?.undo()}
                  >
                    <Undo2 size={16} />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    title="重做"
                    onClick={() => editorRef.current?.redo()}
                  >
                    <Redo2 size={16} />
                  </Button>
                </>
              ) : null}
            </div>
          )}

          {embedded ? (
            <Button variant="ghost" size="icon" onClick={() => setExpanded(!expanded)}
              data-initial-focus
              title={expanded ? '返回列表' : '单独阅读'}>
              {expanded ? <Minimize2 /> : <Maximize2 />}
            </Button>
          ) : (
            <Button size="sm" onClick={() => void handleClose()} title="完成修改 (⌘Enter)">
              关闭
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}
