import {
  Bell, ChevronLeft, Ellipsis, Hash, ImagePlus, KeyboardOff, ListChecks, Palette,
  Pin, Redo2, RotateCcw, Trash2, Type, Undo2, X,
} from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { FormatBar } from '../components/FormatBar'
import { NoteMilkdown, type EditorFormat } from '../components/NoteMilkdown'
import { Button } from '../components/ui/button'
import { useModalFocus } from '../hooks/useModalFocus'
import {
  checklistToMarkdown, formatReminderDisplay, getNoteSurface, isReminderOverdue,
  markdownToChecklist, resolveImageSrc,
} from '../lib/notes'
import { hasPrimaryModifier, isComposing } from '../lib/shortcuts'
import type { Note } from '../types/note'
import type { Creation } from './captureActions'
import { BottomBar, IconButton, Sheet } from './Controls'
import { feedback, type Vault } from './device'
import { Metadata } from './Metadata'
import { NoteActions, TrashConfirmation } from './NoteActions'
import { TouchChecklist } from './TouchChecklist'
import { slideOut, useBackSwipe } from './useBackSwipe'
import { useDraft } from './useDraft'
import { useCaretScroll } from './useViewport'

type Panel = 'color' | 'labels' | 'reminder' | 'more' | 'delete' | 'discard' | null

export { QuickComposer } from './QuickComposer'

interface EditorProps extends Creation {
  vault: Vault
  note?: Note
  close: (savedId?: string) => void
}

export function Editor({ vault, note, initial, files, resume, close }: EditorProps) {
  const { draft, editor, read, readOnly, change, status, save, savedNote, images, hasContent } = useDraft(vault, initial, note)
  const [format, setFormat] = useState(false)
  const [converted, setConverted] = useState(false)
  const [selection, setSelection] = useState<EditorFormat>()
  const [panel, setPanel] = useState<Panel>(null)
  const [photo, setPhoto] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const locking = useRef(false)
  const root = useRef<HTMLDivElement>(null)
  const title = useRef<HTMLTextAreaElement>(null)
  const file = useRef<HTMLInputElement>(null)
  const picked = useRef(false)
  const scroll = useCaretScroll()
  const submitting = busy || images.uploading

  useEffect(() => {
    if (!files?.length || picked.current || readOnly) return
    picked.current = true
    images.upload(files)
  }, [files, images, readOnly])

  const finish = async (action: 'back' | 'save' | 'more' | 'discard' | 'recover' = 'back') => {
    if (locking.current || images.uploading) return
    locking.current = true
    setBusy(true)
    const keepDraft = !note && action === 'back' && hasContent
    const commit = action !== 'recover' && (Boolean(note) || action === 'save')
    const ok = commit ? await save() : await images.waitForImages()
    if (ok && action !== 'more' && !(keepDraft && vault.drafts.warning)) {
      if (!note && !commit && !keepDraft) vault.drafts.finish(0)
      if (action === 'discard') setPanel(null)
      if (action === 'recover') vault.clearError()
      if (keepDraft || action === 'recover') vault.showToast('已保留草稿')
      if (!note && commit && savedNote()) feedback('success')
      await slideOut(root.current)
      close(!note && commit ? savedNote()?.id : undefined)
      return
    }
    if (ok && action === 'more' && savedNote()) setPanel('more')
    locking.current = false
    setBusy(false)
  }
  useModalFocus(() => void finish(), root)
  const swipe = useBackSwipe(async () => { if (!panel && photo === null) await finish() })

  useLayoutEffect(() => {
    const field = title.current
    if (!field) return
    const measure = () => {
      field.style.height = '0'
      field.style.height = `${field.scrollHeight}px`
    }
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [draft.title])

  const focusBody = () => {
    if (draft.isChecklist) scroll.current?.querySelector<HTMLTextAreaElement>('.cn-ios-task-group textarea')?.focus()
    else editor.current?.focus()
  }

  const convert = () => {
    const { isChecklist, content } = read()
    setConverted(true)
    change({
      content: isChecklist ? checklistToMarkdown(content) : markdownToChecklist(content),
      isChecklist: !isChecklist,
    })
    setFormat(false)
  }

  const summary = readOnly ? '回收站 · 只读' : images.uploading ? '正在添加图片…'
    : status === 'failed' ? '未保存' : status === 'pending' || status === 'saving' ? '正在保存…'
    : !note && !savedNote() ? (vault.drafts.warning ? '未暂存' : hasContent ? '已暂存' : '新建记事') : '已保存'
  const hasMetadata = draft.labels.length > 0 || draft.reminder

  return (
    <>
      <div className="cn-ios-editor" ref={root} role="dialog" aria-modal="true" tabIndex={-1}
        aria-label={readOnly ? '查看记事' : note ? '编辑记事' : '新建记事'}
        onPasteCapture={readOnly ? undefined : images.onPaste} {...swipe}
        onKeyDown={(event) => {
          if (isComposing(event.nativeEvent) || !hasPrimaryModifier(event.nativeEvent)) return
          if (event.key === 'Enter' || event.code === 'KeyS') {
            event.preventDefault()
            if (note || hasContent) void finish('save')
          }
          if (!readOnly && event.shiftKey && ['Digit8', 'Digit9'].includes(event.code)) {
            event.preventDefault()
            convert()
          }
        }}>
        <header className="cn-ios-header">
          <IconButton label="返回列表" icon={ChevronLeft} onClick={() => void finish()} disabled={submitting} />
          <span className="cn-ios-save-state" role="status">
            {draft.color !== 'default' && <i style={{ backgroundColor: getNoteSurface(draft.color) }} />}
            {summary}
          </span>
          {!readOnly && <>
            <IconButton label={draft.pinned ? '取消置顶' : '置顶'} icon={Pin} aria-pressed={draft.pinned}
              onClick={() => change({ pinned: !draft.pinned, archived: false })} />
            {note ? <IconButton label="记事操作" icon={Ellipsis} disabled={submitting}
              onClick={() => void finish('more')} /> : hasContent &&
              <IconButton label="放弃草稿" icon={Trash2} disabled={submitting} onClick={() => setPanel('discard')} />}
            <Button variant="ghost" size="sm" className="cn-ios-done"
              disabled={submitting || (!note && !hasContent)} onClick={() => void finish('save')}>
              {note ? '完成' : '保存'}
            </Button>
          </>}
        </header>
        {status === 'failed' && (
          <div className="cn-ios-retry">
            <button onClick={() => void finish('save')}>保存失败，点此重试</button>
            {note && !vault.drafts.warning && <button onClick={() => void finish('recover')}>保留副本并返回</button>}
          </div>
        )}
        {vault.drafts.warning && <div role="alert" className="cn-ios-retry">{vault.drafts.warning}</div>}
        <div ref={scroll} className="cn-ios-writing" inert={busy}>
          <div className="cn-ios-paper">
            {readOnly
              ? draft.title && <h1>{draft.title}</h1>
              : <textarea className="cn-ios-title" ref={title} rows={1} aria-label="记事标题"
                  placeholder="标题（可选）" value={draft.title} enterKeyHint="next"
                  onChange={(event) => change({ title: event.target.value })}
                  onKeyDown={(event) => {
                    if (event.key !== 'Enter' || isComposing(event.nativeEvent) || hasPrimaryModifier(event.nativeEvent)) return
                    event.preventDefault()
                    focusBody()
                  }} />}
            {draft.isChecklist ? (
              <TouchChecklist initial={draft.content} autoFocus={!note || converted} readOnly={readOnly}
                onChange={(content) => change({ content })} />
            ) : (
              <NoteMilkdown ref={editor} notePath={note?.path} initialValue={draft.content} resume={resume}
                autoFocus={converted || (!note && !files)} readOnly={readOnly}
                onFormatChange={setSelection}
                placeholder={readOnly ? '' : '写下此刻的想法…'} onChange={(content) => change({ content })} />
            )}
            {draft.images.length > 0 && (
              <div className="cn-ios-photos">
                {draft.images.map((src, index) => (
                  <button key={src + index} aria-label={`查看图片 ${index + 1}`} onClick={() => setPhoto(index)}>
                    <img src={resolveImageSrc(src)} alt="" />
                  </button>
                ))}
              </div>
            )}
            {hasMetadata && (
              <div className="cn-ios-tags">
                {draft.reminder && <button disabled={readOnly} data-overdue={isReminderOverdue(draft.reminder)}
                  onClick={() => setPanel('reminder')}>
                  <span><Bell size={14} />{formatReminderDisplay(draft.reminder)}</span>
                </button>}
                {draft.labels.map((label) => (
                  <button key={label} disabled={readOnly} onClick={() => setPanel('labels')}><span>#{label}</span></button>
                ))}
              </div>
            )}
            {note && (
              <div className="cn-ios-file-info">
                <span>{note.fileName}</span><span>创建于 {new Date(note.createdAt).toLocaleString('zh-CN')}</span>
              </div>
            )}
          </div>
        </div>
        {readOnly && note ? (
          <BottomBar label="回收站操作">
            <button onClick={() => void vault.restoreFromTrash(note)}><RotateCcw size={19} />还原</button>
            <button onClick={() => setPanel('delete')}><Trash2 size={19} />永久删除</button>
          </BottomBar>
        ) : (
          <div className="cn-ios-tools" onMouseDown={(event) => event.preventDefault()}>
            {format && !draft.isChecklist && (
              <div className="cn-ios-format">
                <IconButton label="撤销输入" icon={Undo2} disabled={!selection?.canUndo} onClick={() => editor.current?.undo()} />
                <IconButton label="重做" icon={Redo2} disabled={!selection?.canRedo} onClick={() => editor.current?.redo()} />
                <FormatBar onAction={(action) => { editor.current?.exec(action); focusBody() }} />
              </div>
            )}
            <BottomBar label="编辑工具">
              <IconButton label="标签" icon={Hash} onClick={() => setPanel('labels')} />
              <IconButton label="添加图片" icon={ImagePlus} disabled={images.uploading} onClick={() => file.current?.click()} />
              <IconButton label={draft.isChecklist ? '转为正文' : '转为清单'} icon={ListChecks}
                aria-pressed={draft.isChecklist} onClick={convert} />
              {!draft.isChecklist && <IconButton label="格式" icon={Type} aria-pressed={format}
                onClick={() => setFormat(!format)} />}
              <IconButton label="提醒" icon={Bell} aria-pressed={Boolean(draft.reminder)} onClick={() => setPanel('reminder')} />
              <IconButton label="颜色" icon={Palette} aria-pressed={draft.color !== 'default'} onClick={() => setPanel('color')} />
              <IconButton className="cn-ios-dismiss" label="收起键盘" icon={KeyboardOff}
                onClick={() => (document.activeElement as HTMLElement)?.blur()} />
            </BottomBar>
            <input hidden type="file" accept="image/*" multiple ref={file} onChange={(event) => {
              const picked = Array.from(event.target.files ?? [])
              event.target.value = ''
              if (picked.length) images.upload(picked)
            }} />
          </div>
        )}
      </div>
      {panel === 'delete' && note && <TrashConfirmation vault={vault} note={note} close={() => setPanel(null)} />}
      {panel === 'more' && note && <NoteActions vault={vault} note={savedNote() ?? note} detail close={() => setPanel(null)} />}
      {panel === 'discard' && <ConfirmDialog destructive title="放弃这份草稿？"
        message="草稿中的内容将被移除，已保存的记事不会改变。" confirmLabel="放弃草稿"
        onConfirm={() => void finish('discard')} onCancel={() => setPanel(null)} />}
      {(panel === 'labels' || panel === 'reminder' || panel === 'color') && (
        <Metadata vault={vault} draft={draft} panel={panel} change={change} close={() => setPanel(null)} />
      )}
      {photo !== null && (
        <Sheet title="图片" close={() => setPhoto(null)}>
          <img className="cn-ios-photo" src={resolveImageSrc(draft.images[photo])} alt="记事图片" />
          {!readOnly && <button className="cn-ios-remove-photo" onClick={() => {
            change({ images: draft.images.filter((_, i) => i !== photo) })
            setPhoto(null)
          }}><X size={18} />移除图片</button>}
        </Sheet>
      )}
    </>
  )
}
