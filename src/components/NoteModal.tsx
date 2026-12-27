import { Attachment } from './ImagePreview'
import { DocumentRail } from './DocumentRail'
import {
  Clock,
  Maximize2,
  Minimize2,
  Copy,
  Ellipsis,
  Tag,
  Pin,
  RotateCcw,
  Trash2,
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
import { usePopover } from '../hooks/usePopover'
import { useDialogFocus } from '../hooks/useDialogFocus'
import {
  checklistToMarkdown,
  formatEditedTime,
  formatReminderDisplay,
  hasCardContent,
  isReminderOverdue,
  markdownToChecklist,
} from '../lib/notes'
import { focusToolbarFirstButton, formatShortcut, hasPrimaryModifier, isComposing } from '../lib/shortcuts'
import type { Note, SaveNotePayload } from '../types/note'
import { ChecklistEditor } from './ChecklistEditor'
import { DocumentInfo, DocumentStatus, DocumentTitle, DocumentToolbar } from './DocumentToolbar'
import { NoteMilkdown, type NoteEditorHandle, type EditorFormat } from './NoteMilkdown'
import { NoteMoreMenu, type NotePanel } from './NotePopovers'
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
  onOpenShortcuts: () => void
  onCreate?: (payload: SaveNotePayload) => Promise<Note | null>
  onCreated?: (saved: Note) => void
  onRecover: (input: SaveNotePayload | null, previous: SaveNotePayload | null, keepToast?: boolean) => SaveNotePayload | null
  onPatch: (note: Note, patch: Partial<SaveNotePayload>) => Promise<Note | null>
  onToggleArchive: (note: Note) => Promise<Note | null>
  onMoveToTrash: (note: Note) => Promise<Note | null>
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
  onOpenShortcuts,
  onCreate,
  onCreated,
  onRecover,
  onPatch: writeNote,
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
  const recovered = useRef<SaveNotePayload | null>(null)
  const [expanded, setExpanded] = useState(false)
  const [moving, setMoving] = useState(false)
  const [title, setTitle] = useState(note.title)
  const [content, setContent] = useState(note.content)
  const draft = { ...note, title, content }
  const [format, setFormat] = useState<EditorFormat>()
  const menuTrigger = useRef<HTMLButtonElement>(null)
  const [fromLabels, setFromLabels] = useState(false)
  const scroll = useRef<HTMLDivElement>(null)
  const modalRef = useRef<HTMLDivElement>(null)
  const [popover, setPopover] = usePopover<NotePanel>(modalRef, menuTrigger)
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

  const recover = (input: Note | null, keepToast = false) => {
    if (!input && !recovered.current) return
    recovered.current = onRecover(input ? newDocumentFields(input) : null, recovered.current, keepToast)
  }

  const patchNote = async (target: Note, patch: Partial<SaveNotePayload>) => {
    const saved = await writeNote(target, patch)
    if (patch.title !== undefined || patch.content !== undefined) {
      recover(saved ? null : { ...target, ...patch })
    }
    return saved
  }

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
    if (!onCreate || creating.current) return
    if (!hasCardContent(next)) {
      recover(null)
      return
    }

    // A blur or a second edit can arrive before the first write returns a path.
    creating.current = true
    const saved = await onCreate(newDocumentFields(next))
    creating.current = false
    if (!saved) {
      lastSavedTitleRef.current = ''
      lastSavedContentRef.current = ''
      const input = latestNoteRef.current
      recover(hasCardContent(input) ? input : null)
      return
    }
    recover(null)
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
    if (recovered.current || nextTitle !== lastSavedTitleRef.current || nextContent !== lastSavedContentRef.current) {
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
  const moveDocument = async (move: (current: Note) => Promise<Note | null>) => {
    if (moving) return
    setMoving(true)
    await Promise.resolve()
    clearScheduledSave()
    const current = { ...latestNoteRef.current, title: latestTitleRef.current, content: latestContentRef.current }
    lastSavedTitleRef.current = current.title
    lastSavedContentRef.current = current.content
    const saved = await move(current)
    setMoving(false)
    if (saved) {
      recover(null, true)
      if (modalRef.current) onClose()
      return
    }
    // A failed move must leave edits dirty, even if the user already switched documents.
    lastSavedTitleRef.current = latestNoteRef.current.title
    lastSavedContentRef.current = latestNoteRef.current.content
    if (!modalRef.current) await flushDraft()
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
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isComposing(event) && !event.defaultPrevented) {
        const topModal = document.querySelectorAll('[aria-modal="true"]')
        if (topModal.length && topModal[topModal.length - 1] !== modalRef.current) return
        if (popover || (embedded && !expanded && !modalRef.current?.contains(event.target as Node))) return
        event.preventDefault()
        void handleCloseRef.current()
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
    latestContentRef.current = nextContent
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
    if (isComposing(event.nativeEvent) || (event.target as Element).closest('.cn-format-popover')) return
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

  const changed = title !== note.title || content !== note.content || (!note.path && hasCardContent(draft))
  const saved = Boolean(note.path) && !changed && !note.trashed
  const status = note.trashed ? '回收站 · 只读' : changed ? '待保存' : !note.path ? null : (
    <time title={formatEditedTime(note.updatedAt)}>
      已保存 {new Date(note.updatedAt).toLocaleTimeString('zh-CN', { hour12: false })}
    </time>
  )

  return (
    <div
      className={embedded && !expanded ? 'cn-reader' : 'cn-modal-backdrop'}
      onClick={() => void handleClose()}
      role="presentation"
    >
      <div
        ref={modalRef}
        className={embedded && !expanded ? 'cn-modal cn-editor-page cn-page' : 'cn-modal cn-editor-page'}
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

        <div className="cn-note-toolbar cn-note-toolbar--modal cn-document-header">
          <DocumentInfo name={title.trim() || note.fileName || '新建笔记'} color={note.color}
            path={note.path} status={status} saved={saved} />
          <div className="cn-note-toolbar-actions cn-document-actions" onClick={event => event.stopPropagation()}>
            {note.trashed ? (
              <>
                <Button variant="ghost" size="icon" title="彻底删除" aria-label="彻底删除"
                  onClick={() => onRequestDeleteForever(note)}>
                  <Trash2 />
                </Button>
                <Button variant="ghost" size="icon" title="还原" aria-label="还原"
                  onClick={() => {
                    void onRestore(note)
                    onClose()
                  }}>
                  <RotateCcw />
                </Button>
              </>
            ) : (
              <>
                <Button variant="ghost" size="icon" className={note.pinned ? 'is-pinned' : ''} aria-pressed={note.pinned}
                  onClick={() => void onPatch(draft, { pinned: !note.pinned, archived: false })}
                  title={note.pinned ? '取消置顶' : '置顶记事'} aria-label={note.pinned ? '取消置顶' : '置顶记事'}>
                  <Pin />
                </Button>
                <Button variant="ghost" size="icon" title="复制 Markdown 文本" aria-label="复制 Markdown 文本"
                  className="cn-document-copy" onClick={() => onCopyText(draft)}>
                  <Copy />
                </Button>
                <Button variant="ghost" size="icon" title="添加标签" aria-label="添加标签"
                  aria-expanded={fromLabels && Boolean(popover)} onClick={event => {
                    menuTrigger.current = event.currentTarget
                    setFromLabels(true)
                    setPopover(fromLabels && popover ? null : 'labels')
                  }}>
                  <Tag />
                </Button>
                <div className="cn-popover-anchor">
                  <Button variant="ghost" size="icon" title="更多" aria-label="更多"
                    aria-expanded={!fromLabels && Boolean(popover)} aria-haspopup="menu"
                    onClick={event => {
                      menuTrigger.current = event.currentTarget
                      setFromLabels(false)
                      setPopover(!fromLabels && popover ? null : 'more')
                    }}>
                    <Ellipsis />
                  </Button>
                  {popover && (
                    <NoteMoreMenu panel={popover} onPanel={setPopover}
                      note={draft} allLabels={allLabels} onCreateLabel={onCreateLabel} onPatch={onPatch}
                      onAddImage={() => fileInputRef.current?.click()}
                      onToggleArchive={() => moveDocument(onToggleArchive)}
                      onDelete={() => moveDocument(onMoveToTrash)}
                      onDuplicate={() => void onDuplicate(draft)}
                      onCopyText={() => onCopyText(draft)}
                      onToggleChecklist={toggleChecklistMode}
                    />
                  )}
                </div>
              </>
            )}
            {embedded ? (
              <Button variant="ghost" size="icon" onClick={() => setExpanded(!expanded)}
                data-initial-focus
                aria-label={expanded ? '返回列表' : '单独阅读'} title={expanded ? '返回列表' : '单独阅读'}>
                {expanded ? <Minimize2 /> : <Maximize2 />}
              </Button>
            ) : (
              <Button size="sm" onClick={() => void handleClose()} title={formatShortcut('完成修改 (⌘Enter)')}>
                关闭
              </Button>
            )}
          </div>
        </div>
        {!note.trashed && (
          <DocumentToolbar editor={editorRef} format={format} checklist={note.isChecklist}
            onChecklist={toggleChecklistMode} onImage={() => fileInputRef.current?.click()} />
        )}
        <div className="cn-document" inert={moving}>
          {!note.isChecklist && <DocumentRail scroll={scroll} />}
          <div ref={scroll} className="cn-modal-scroll">
            <DocumentTitle title={title} readOnly={note.trashed}
              onEnter={() => {
                if (note.isChecklist) modalRef.current?.querySelector<HTMLInputElement>('.cn-checklist-input')?.focus()
                else editorRef.current?.focus()
              }}
              onChange={next => {
                latestTitleRef.current = next
                setTitle(next)
                scheduleDraftSave()
              }} />

            {note.labels.length > 0 || note.reminder ? (
              <div className="cn-chip-row">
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
                  <Badge key={label} variant="secondary" className="cn-chip" title={label}>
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

            <div className="cn-modal-body" onClick={event => {
              if (!note.trashed && event.target === event.currentTarget) editorRef.current?.focus()
            }}>
              {note.isChecklist ? (
                <ChecklistEditor
                  value={content}
                  readOnly={note.trashed}
                  autoFocusNew={focusEditor}
                  onChange={(next) => {
                    latestContentRef.current = next
                    setContent(next)
                    scheduleDraftSave()
                  }}
                />
              ) : (
                <NoteMilkdown
                  listPage={embedded}
                  ref={editorRef}
                  onFormatChange={setFormat}
                  initialValue={content}
                  notePath={note.path}
                  autoFocus={(!embedded || focusEditor) && !note.trashed}
                  readOnly={note.trashed}
                  onChange={(next) => {
                    latestContentRef.current = next
                    setContent(next)
                    scheduleDraftSave()
                  }}
                />
              )}
            </div>
          </div>
          <DocumentStatus content={content} fileName={note.fileName} onOpenShortcuts={onOpenShortcuts} />
        </div>
      </div>
    </div>
  )
}
