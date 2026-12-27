import { Attachment } from './ImagePreview'
import { DocumentRail } from './DocumentRail'
import {
  Copy,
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
import {
  formatEditedTime,
  hasCardContent,
} from '../lib/notes'
import { focusToolbarFirstButton, hasPrimaryModifier, isComposing, isEditorMenuTarget, isTaskShortcut } from '../lib/shortcuts'
import type { Note, SaveNotePayload } from '../types/note'
import { DocumentInfo, DocumentStatus, DocumentTitle, DocumentToolbar } from './DocumentToolbar'
import { NoteMilkdown, type NoteEditorHandle, type EditorFormat } from './NoteMilkdown'
import { Badge } from './ui/badge'
import { Button } from './ui/button'

function newDocumentFields(note: Note): SaveNotePayload {
  const { id, title, content, color, pinned, archived, trashed, isChecklist, labels, reminder, images } = note
  return { id, title, content, color, pinned, archived, trashed, isChecklist, labels, reminder, images }
}

interface NoteModalProps {
  note: Note
  onClose: () => void
  onCreate?: (payload: SaveNotePayload) => Promise<Note | null>
  onCreated?: (saved: Note) => void
  onRecover: (input: SaveNotePayload | null, previous: SaveNotePayload | null, keepToast?: boolean) => SaveNotePayload | null
  onPatch: (note: Note, patch: Partial<SaveNotePayload>) => Promise<Note | null>
  onRestore: (note: Note) => Promise<void>
  onRequestDeleteForever: (note: Note) => void
  onCopyText: (note: Note) => void
  onAttachImage: (file: File) => Promise<string | null>
  onAttachFile: (file: File) => Promise<string | null>
}

export function NoteModal({
  note: source,
  onClose,
  onCreate,
  onCreated,
  onRecover,
  onPatch: writeNote,
  onRestore,
  onRequestDeleteForever,
  onCopyText,
  onAttachImage,
  onAttachFile,
}: NoteModalProps) {
  const [focusEditor] = useState(!source.path)
  const [pendingNote, setPendingNote] = useState(source)
  const note = source.path ? source : pendingNote
  const creating = useRef(false)
  const recovered = useRef<SaveNotePayload | null>(null)
  const [title, setTitle] = useState(note.title)
  const [content, setContent] = useState(note.content)
  const draft = { ...note, title, content }
  const [format, setFormat] = useState<EditorFormat>()
  const scroll = useRef<HTMLDivElement>(null)
  const modalRef = useRef<HTMLDivElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const imageInputRef = useRef<HTMLInputElement>(null)
  const editorRef = useRef<NoteEditorHandle>(null)
  const latestNoteRef = useRef(note)
  const latestTitleRef = useRef(title)
  const latestContentRef = useRef(content)
  const lastSavedTitleRef = useRef(note.title)
  const lastSavedContentRef = useRef(note.content)
  const saveTimerRef = useRef<number | null>(null)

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
    // A legacy list becomes an ordinary Markdown note on its first body edit.
    if (target.isChecklist && patch.content !== undefined && patch.content !== target.content) {
      patch = { ...patch, isChecklist: false }
    }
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

  const scheduleDraftSave = () => {
    if (note.trashed) return
    clearScheduledSave()
    saveTimerRef.current = window.setTimeout(() => {
      void flushDraft()
    }, 450)
  }

  const handleClose = async () => {
    await flushDraft()
    const active = document.activeElement
    if (active instanceof HTMLElement && modalRef.current?.contains(active)) active.blur()
  }

  const flushDraftRef = useRef(flushDraft)
  useEffect(() => {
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

  const handleModalKeyDownCapture = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (isComposing(event.nativeEvent) || isEditorMenuTarget(event.target)) return
    if (event.key === 'Escape') {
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

    if (!note.trashed && isTaskShortcut(event.nativeEvent)) {
      event.preventDefault()
      event.stopPropagation()
      editorRef.current?.exec('task')
      editorRef.current?.focus()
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
  const status = note.trashed ? '回收站 · 只读' : changed ? '待保存' : !note.path ? null : (
    <time title={formatEditedTime(note.updatedAt)}>
      已保存 {new Date(note.updatedAt).toLocaleTimeString('zh-CN', { hour12: false })}
    </time>
  )

  return (
    <div className="cn-reader">
      <div
        ref={modalRef}
        className="cn-modal cn-editor-page cn-page"
        onBlurCapture={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) void flushDraft()
        }}
        onKeyDownCapture={handleModalKeyDownCapture}
        onPasteCapture={handlePasteCapture}
        role="region"
        aria-label={title || '编辑笔记'}
      >
        <input
          ref={imageInputRef}
          type="file"
          accept="image/*"
          hidden
          onChange={(event) => void handleImagePick(event)}
        />

        <input ref={fileInputRef} type="file" hidden onChange={async event => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (!file || note.trashed) return
          const href = await onAttachFile(file)
          if (href) editorRef.current?.insertLink(file.name.replace(/[\r\n]/g, ' '), href)
        }} />

        <div className="cn-note-toolbar cn-note-toolbar--modal cn-document-header">
          <DocumentInfo name={title.trim() || note.fileName || '新建笔记'} color={note.color}
            path={note.path} status={status} />
          <div className="cn-note-toolbar-actions cn-document-actions">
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
              <Button variant="ghost" size="icon" title="复制" aria-label="复制"
                className="cn-document-copy" onClick={() => onCopyText(draft)}>
                <Copy />
              </Button>
            )}
          </div>
        </div>
        {!note.trashed && (
          <DocumentToolbar editor={editorRef} format={format}
            onImage={() => imageInputRef.current?.click()} onFile={() => fileInputRef.current?.click()} />
        )}
        <div className="cn-document">
          <DocumentRail scroll={scroll} />
          <div ref={scroll} className="cn-modal-scroll">
            <DocumentTitle title={title} readOnly={note.trashed}
              onEnter={() => editorRef.current?.focus()}
              onChange={next => {
                latestTitleRef.current = next
                setTitle(next)
                scheduleDraftSave()
              }} />

            {note.labels.length > 0 ? (
              <div className="cn-chip-row">
                {note.labels.map((label) => (
                  <Badge key={label} variant="secondary" className="cn-chip" title={label}>
                    <span>{label}</span>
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
              <NoteMilkdown
                ref={editorRef}
                onFormatChange={setFormat}
                initialValue={content}
                notePath={note.path}
                autoFocus={focusEditor && !note.trashed}
                readOnly={note.trashed}
                onChange={(next) => {
                  latestContentRef.current = next
                  setContent(next)
                  scheduleDraftSave()
                }}
              />
            </div>
          </div>
          <DocumentStatus content={content} fileName={note.fileName} />
        </div>
      </div>
    </div>
  )
}
