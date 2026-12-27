import { Attachment } from './ImagePreview'
import { DocumentRail } from './DocumentRail'
import {
  Copy,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react'
import {
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent as ReactClipboardEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react'
import { useDocumentSave } from '../hooks/useDocumentSave'
import { formatEditedTime, hasCardContent } from '../lib/notes'
import { focusToolbarFirstButton, hasPrimaryModifier, isComposing, isEditorMenuTarget, isTaskShortcut } from '../lib/shortcuts'
import type { Note, SaveNotePayload } from '../types/note'
import { DocumentInfo, DocumentStatus, DocumentTitle, DocumentToolbar } from './DocumentToolbar'
import { NoteMilkdown, type NoteEditorHandle, type EditorFormat } from './NoteMilkdown'
import { Badge } from './ui/badge'
import { Button } from './ui/button'

interface NoteModalProps {
  note: Note
  onClose: () => void
  onSave: (note: SaveNotePayload, patch?: Partial<SaveNotePayload>) => Promise<Note | null>
  onCreated?: (saved: Note) => void
  onRecover: (input: SaveNotePayload | null, previous: SaveNotePayload | null) => SaveNotePayload | null
  onRestore: (note: Note) => Promise<void>
  onRequestDeleteForever: (note: Note) => void
  onCopyText: (note: Note) => void
  onAttachImage: (file: File) => Promise<string | null>
  onAttachFile: (file: File) => Promise<string | null>
}

export function NoteModal({
  note,
  onClose,
  onSave,
  onCreated,
  onRecover,
  onRestore,
  onRequestDeleteForever,
  onCopyText,
  onAttachImage,
  onAttachFile,
}: NoteModalProps) {
  const [focusEditor] = useState(!note.path)
  const [format, setFormat] = useState<EditorFormat>()
  const scroll = useRef<HTMLDivElement>(null)
  const modalRef = useRef<HTMLDivElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const imageInputRef = useRef<HTMLInputElement>(null)
  const editorRef = useRef<NoteEditorHandle>(null)
  const { draft: input, change, flush, status: saveState } = useDocumentSave({
    note, initial: note, onSave, onRecover,
    onCreated: saved => { if (modalRef.current) onCreated?.(saved) },
  })
  const { title, content } = input
  const draft = { ...note, ...input }

  const handleClose = async () => {
    await flush()
    const active = document.activeElement
    if (active instanceof HTMLElement && modalRef.current?.contains(active)) active.blur()
  }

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
      void flush()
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
    change(current => ({ images: [...current.images, ...images] }))
    return flush()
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

  const changed = title !== note.title || content !== note.content ||
    (note.path ? saveState !== 'clean' && draft.images !== note.images : hasCardContent(draft))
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
          if (!event.currentTarget.contains(event.relatedTarget)) void flush()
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
              onChange={title => change({ title })} />

            {note.labels.length > 0 ? (
              <div className="cn-chip-row">
                {note.labels.map((label) => (
                  <Badge key={label} variant="secondary" className="cn-chip" title={label}>
                    <span>{label}</span>
                  </Badge>
                ))}
              </div>
            ) : null}

            {draft.images.length > 0 ? (
              <div className="cn-note-images">
                {draft.images.map((src, idx) => (
                  <div key={`${src}-${idx}`} className="cn-note-image-wrap">
                    <Attachment src={src} />
                    {!note.trashed ? (
                      <button
                        type="button"
                        className="cn-image-remove"
                        onClick={() => {
                          change({ images: draft.images.filter((_, i) => i !== idx) })
                          void flush()
                        }}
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
                onChange={content => change({ content })}
              />
            </div>
          </div>
          <DocumentStatus content={content} fileName={note.fileName} />
        </div>
      </div>
    </div>
  )
}
