import { useEditorMarkdown } from '../hooks/useMarkdownPreview'
import { NoteImages } from './ImagePreview'
import { useAttachmentInputs, type AttachmentProps } from '../hooks/useAttachmentInputs'
import { DocumentRail } from './DocumentRail'
import { Copy, RotateCcw, Trash2 } from 'lucide-react'
import { useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { usePopover } from '../hooks/usePopover'
import { useDocumentSave } from '../hooks/useDocumentSave'
import { formatEditedTime, hasCardContent } from '../lib/notes'
import { focusToolbarFirstButton, hasPrimaryModifier, isComposing, isEditorMenuTarget, isTaskShortcut } from '../lib/shortcuts'
import type { Note, SaveNotePayload } from '../types/note'
import { DocumentInfo, DocumentStatus, DocumentTitle, DocumentToolbar } from './DocumentToolbar'
import { NoteMilkdown, type NoteEditorHandle, type EditorFormat } from './NoteMilkdown'
import { LabelStrip } from './LabelStrip'
import { Button } from './ui/button'

interface NoteModalProps extends AttachmentProps {
  note: Note
  indexExpanded: boolean
  externalVersion?: number
  holdSync: () => () => void
  onClose: () => void
  draftWarning: string
  onSave: (note: SaveNotePayload, patch?: Partial<SaveNotePayload>,
    onFailure?: (message: string) => void) => Promise<Note | null>
  onCreated?: (saved: Note) => void
  onRecover: (input: SaveNotePayload | null, previous: SaveNotePayload | null, lateFailure?: string) => SaveNotePayload | null
  onRestore: (note: Note) => Promise<void>
  onRequestDeleteForever: (note: Note) => void
  onCopyText: (note: Note) => void
}

function WriteFailure({ message, recovered, warning, retry }: {
  message: string
  recovered: boolean
  warning: string
  retry: () => Promise<boolean>
}) {
  const anchor = useRef<HTMLSpanElement>(null)
  const [details, setDetails] = usePopover<'cause'>(anchor)
  const status = !recovered ? '未写入' : warning ? '未写入 · 未暂存' : '未写入 · 已留草稿'
  return (
    <span className="cn-write-failure">
      <span className="cn-popover-anchor" ref={anchor}>
        <Button size="sm" variant="ghost" aria-expanded={Boolean(details)}
          aria-label={status + '，查看原因'} title="查看未写入原因" onClick={() => setDetails(details ? null : 'cause')}>
          <span role="alert">{status}</span>
        </Button>
        {details && <span className="cn-popover" role="status">
          {message || '无法写入笔记，请重试。'}
          {recovered && !warning && ' 可从卡片草稿继续编辑。'}
        </span>}
      </span>
      <Button size="sm" variant="outline" onClick={() => void retry()}>重试</Button>
    </span>
  )
}

export function NoteModal({
  note,
  externalVersion,
  indexExpanded,
  holdSync,
  onClose,
  onSave,
  draftWarning,
  onCreated,
  onRecover,
  onRestore,
  onRequestDeleteForever,
  onCopyText,
  onAttachFile,
}: NoteModalProps) {
  const [focusEditor] = useState(!note.path)
  const [format, setFormat] = useState<EditorFormat>()
  const scroll = useRef<HTMLDivElement>(null)
  const modalRef = useRef<HTMLDivElement>(null)
  const editorRef = useRef<NoteEditorHandle>(null)
  const writeError = useRef('')
  const [failure, setFailure] = useState({ message: '', recovered: false })
  const { draft: input, change, flush, status: saveState, composition } = useDocumentSave({
    note, initial: note, externalVersion, holdSync,
    onSave: (value, patch) => onSave(value, patch, message => { writeError.current = message }),
    onRecover: (value, previous) => {
      const message = writeError.current
      const backup = onRecover(value, previous, modalRef.current ? undefined : message)
      if (value && modalRef.current) setFailure({ message, recovered: Boolean(backup) })
      return backup
    },
    onCreated: saved => { if (modalRef.current) onCreated?.(saved) },
  })
  const { title, content } = input
  const draft = { ...note, ...input }
  const markdown = useEditorMarkdown(draft, note, externalVersion)

  const handleClose = async () => {
    await flush()
    const active = document.activeElement
    if (active instanceof HTMLElement && modalRef.current?.contains(active)) active.blur()
  }

  const handleModalKeyDownCapture = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (isComposing(event.nativeEvent) || isEditorMenuTarget(event.target)) return
    if (event.key === 'Escape') {
      if (event.target instanceof Element && event.target.closest('.cn-outline, .cn-format-bar')) return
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

  const files = useAttachmentInputs({
    editor: editorRef, disabled: note.trashed, onAttachFile, holdSync,
    onInserted(afterLeave) {
      if (afterLeave !== undefined) change({ content: afterLeave, images: markdown.images })
      void flush()
    },
  })

  const changed = title !== note.title || content !== note.content ||
    (note.path ? saveState !== 'clean' && draft.images !== note.images : hasCardContent(draft))
  const status = note.trashed ? '回收站 · 只读' : saveState === 'failed' ? (
    <WriteFailure message={failure.message} recovered={failure.recovered}
      warning={draftWarning} retry={flush} />
  ) : saveState === 'saving' ? '保存中…' : changed ? '待保存' : !note.path ? null : (
    <time title={formatEditedTime(note.updatedAt)}>
      已保存 {new Date(note.updatedAt).toLocaleTimeString('zh-CN', { hour12: false })}
    </time>
  )

  return (
    <div className="cn-reader">
      <div
        ref={modalRef}
        {...composition}
        className="cn-modal cn-editor-page cn-page"
        onBlurCapture={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) void flush()
        }}
        onKeyDownCapture={handleModalKeyDownCapture}
        onPasteCapture={note.trashed ? undefined : files.onPaste}
        onDragOverCapture={files.onDragOver}
        onDropCapture={files.onDrop}
        role="region"
        aria-label={title || '编辑笔记'}
      >
        {files.inputs}

        <div className="cn-note-toolbar cn-note-toolbar--modal cn-document-header">
          <DocumentInfo name={title.trim() || note.fileName || '新建笔记'} color={note.color}
            collapseName={indexExpanded && Boolean(title.trim())} path={note.path} status={status} />
          <div className="cn-note-toolbar-actions cn-document-actions">
            {note.trashed ? (
              <>
                <Button variant="ghost" size="icon" title="永久删除" aria-label="永久删除"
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
            onImage={files.onImage} onFile={files.onFile} />
        )}
        <div className="cn-document">
          <DocumentRail scroll={scroll} />
          <div ref={scroll} className="cn-modal-scroll">
            <DocumentTitle title={title} readOnly={note.trashed}
              onEnter={() => editorRef.current?.focus('start')}
              onChange={title => change({ title })} />

            {note.labels.length > 0 && <LabelStrip labels={note.labels} document />}

            <div className="cn-modal-body" onClick={event => {
              if (!note.trashed && event.target === event.currentTarget) editorRef.current?.focus('end')
            }}>
              <NoteMilkdown
                ref={editorRef}
                insert={files}
                onFormatChange={setFormat}
                initialValue={markdown.content}
                externalVersion={externalVersion}
                notePath={note.path}
                autoFocus={focusEditor && !note.trashed}
                readOnly={note.trashed}
                onChange={content => change({ content, images: markdown.images })}
              />
            </div>
            <NoteImages images={markdown.images} onRemove={note.trashed ? undefined : images => {
              change({ images })
              void flush()
            }} />
          </div>
          <DocumentStatus content={content} fileName={note.fileName} />
        </div>
      </div>
    </div>
  )
}
