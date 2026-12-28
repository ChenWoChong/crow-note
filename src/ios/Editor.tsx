import { useEditorMarkdown } from '../hooks/useMarkdownPreview'
import { useAttachmentInputs } from '../hooks/useAttachmentInputs'
import { ChevronLeft, KeyboardOff } from 'lucide-react'
import { useLayoutEffect, useRef, useState } from 'react'
import { NoteMilkdown } from '../components/NoteMilkdown'
import { useModalFocus } from '../hooks/useModalFocus'
import { dayKey } from '../lib/noteDate'
import { isComposing } from '../lib/shortcuts'
import type { Note, NoteFields } from '../types/note'
import { IconButton } from './Controls'
import { feedback, type Vault } from './device'
import { Photos } from './Photos'
import { slideOut, useBackSwipe } from './useBackSwipe'
import { useDraft } from './useDraft'
import { useDraftPlace } from './useDraftPlace'
import { useCaretScroll } from './useViewport'

interface EditorProps {
  vault: Vault
  note?: Note
  initial: NoteFields
  close: (saved?: Note) => void
}

export function Editor({ vault, note, initial, close }: EditorProps) {
  const { draft, editor, change, status, save, savedNote, hasContent, composition, externalVersion } = useDraft(vault, initial, note)
  const markdown = useEditorMarkdown(draft, note, externalVersion)
  const [original] = useState(initial)
  const root = useRef<HTMLDivElement>(null)
  const title = useRef<HTMLTextAreaElement>(null)
  const scroll = useCaretScroll()
  const [busy, setBusy] = useState(false)
  const [uploading, setUploading] = useState(false)
  const files = useAttachmentInputs({
    editor, disabled: busy, onBusy: setUploading, holdSync: vault.cloud.hold,
    onAttachFile: file => vault.attachFile(file, note?.path),
  })
  const [editing, setEditing] = useState(!note)
  const lock = useRef(false)
  // Saving removes this draft before the closing animation ends. Don't let
  // the outgoing editor write its selection into the next draft.
  const { place, remember } = useDraftPlace(note || busy ? undefined : vault.drafts, editor, scroll)

  const finish = async (submit = false) => {
    if (lock.current || uploading || (!note && !submit && hasContent && vault.drafts.warning)) return
    remember()
    lock.current = true
    setBusy(true)
    if ((note || submit) && !await save()) {
      lock.current = false
      setBusy(false)
      return
    }
    if (!note && !hasContent) vault.drafts.finish(0)
    if (!note && submit) feedback('success')
    await slideOut(root.current)
    close(note || !submit ? undefined : savedNote())
  }
  useModalFocus(() => void finish(), root)
  const swipe = useBackSwipe(() => finish())

  useLayoutEffect(() => {
    const field = title.current
    if (!field) return
    const measure = () => {
      field.style.height = '0'
      field.style.height = field.scrollHeight + 'px'
    }
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [draft.title])

  const changed = draft.content !== original.content || draft.title !== original.title
  const warning = !vault.drafts.warning || vault.drafts.unreadable ? vault.drafts.warning
    : status === 'failed' ? '草稿未暂存，请先点右上角重试。'
    : note ? '恢复稿未暂存，请先完成保存。' : '草稿未暂存，请先点右上角保存。'
  const state = status === 'failed' ? '未保存' : status === 'saving' || status === 'pending' ? '正在保存…'
    : note ? changed ? '已保存' : dayKey(new Date(note.createdAt))
    : !hasContent ? '新笔记' : vault.drafts.warning ? '未暂存' : '已暂存'

  return (
    <div className="cn-ios-editor" ref={root} role="dialog" aria-modal="true" tabIndex={-1}
      aria-label={note ? '笔记全文' : '写笔记'} {...swipe}>
      <header className="cn-ios-header">
        <IconButton label="返回笔记" icon={ChevronLeft} disabled={busy || uploading} onClick={() => void finish()} />
        <span className="cn-ios-state" role="status">{uploading ? '添加中…' : state}</span>
        <IconButton label="收起键盘" className="cn-ios-dismiss" icon={KeyboardOff}
          onClick={() => { if (document.activeElement instanceof HTMLElement) document.activeElement.blur() }} />
        {(editing || changed) && <button className="cn-ios-save" disabled={busy || uploading || (!note && !hasContent)}
          onClick={() => void finish(true)}>
          {status === 'failed' ? '重试' : note ? '完成' : '保存'}
        </button>}
      </header>
      {warning && <div role="alert" className="cn-ios-warning">{warning}</div>}
      <div ref={scroll} className="cn-ios-writing" inert={busy} {...composition}
        onPasteCapture={files.onPaste} onDragOverCapture={files.onDragOver} onDropCapture={files.onDrop}
        onFocusCapture={event => {
          if (event.target.matches('textarea, [contenteditable="true"]')) setEditing(true)
        }}
        onClick={event => { if (event.target === event.currentTarget) editor.current?.focus() }}>
        <div className="cn-ios-paper">
          {initial.title && <textarea ref={title} className="cn-ios-title" rows={1} aria-label="笔记标题"
            placeholder="标题" value={draft.title} enterKeyHint="next"
            onChange={event => change({ title: event.target.value.replace(/[\r\n]+/g, ' ') })}
            onKeyDown={event => {
              if (event.key !== 'Enter' || isComposing(event.nativeEvent)) return
              event.preventDefault()
              editor.current?.focus('start')
            }} />}
          <NoteMilkdown ref={editor} mobile notePath={note?.path} initialValue={markdown.content}
            externalVersion={externalVersion}
            autoFocus={!note} resume={place} placeholder="写下此刻的想法…"
            onChange={content => change({ content, images: markdown.images })} />
          {markdown.images.length > 0 && <Photos images={markdown.images} />}
        </div>
      </div>
    </div>
  )
}
