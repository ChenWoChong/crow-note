import {
  ChevronLeft, Copy, Ellipsis, Hash, ImagePlus, KeyboardOff, ListChecks, ListTree, Palette,
  Pin, RotateCcw, Trash2, Type,
} from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { NoteMilkdown, type EditorFormat } from '../components/NoteMilkdown'
import { Button } from '../components/ui/button'
import { useModalFocus } from '../hooks/useModalFocus'
import {
  checklistToMarkdown, getNoteSurface,
  markdownToChecklist,
} from '../lib/notes'
import { copyNoteText, documentLength } from '../lib/documentText'
import { markdownParser } from '../lib/markdownIndex'
import { hasPrimaryModifier, isComposing } from '../lib/shortcuts'
import type { Note } from '../types/note'
import type { Creation } from './captureActions'
import { BottomBar, IconButton } from './Controls'
import { feedback, type OpenMode, type Vault } from './device'
import { Metadata } from './Metadata'
import { NoteActions, TrashConfirmation } from './NoteActions'
import { Photos } from './Photos'
import { PhoneTags } from './PhoneTags'
import { usePhoneFormat } from './PhoneFormat'
import { usePhoneOutline } from './PhoneOutline'
import { TouchChecklist } from './TouchChecklist'
import { slideOut, useBackSwipe } from './useBackSwipe'
import { useDraft } from './useDraft'
import { allowEditorShortcut } from './feedActions'
import { useDraftPlace } from './useDraftPlace'
import { useCaretScroll } from './useViewport'

type Panel = 'color' | 'labels' | 'more' | 'delete' | 'discard' | null

export { QuickComposer } from './QuickComposer'

interface EditorProps extends Creation {
  vault: Vault
  note?: Note
  mode?: OpenMode
  close: (savedId?: string) => void
}

// Only a flat task document can round-trip through the two text areas.
// A legacy frontmatter flag alone says nothing about today's Markdown body.
function flatTasks(text: string) {
  return !!text.trim() && text.trimEnd().split(/\r?\n/).every(line => /^[-*] \[[ xX]\](?: |$)/.test(line))
}

function singlePlainLine(content: string) {
  if (!content.trim()) return true
  if (/[\r\n]/.test(content.trimEnd())) return false
  const [node] = markdownParser.parse(content).children
  return node?.type === 'paragraph' && node.children.every(child => child.type === 'text')
}

export function Editor({ vault, note, initial, files, resume, mode, close }: EditorProps) {
  const { draft, editor, read, readOnly, change, status, save, savedNote, images, attach, attaching, hasContent } = useDraft(vault, initial, note)
  const [format, setFormat] = useState(false)
  const [converted, setConverted] = useState(false)
  const [grouped, setGrouped] = useState(() => !note && initial.isChecklist && flatTasks(initial.content))
  const canGroup = !grouped && flatTasks(draft.content)
  const [selection, setSelection] = useState<EditorFormat>()
  const [panel, setPanel] = useState<Panel>(readOnly || mode === 'edit' ? null : mode ?? null)
  const [busy, setBusy] = useState(false)
  const locking = useRef(false)
  const root = useRef<HTMLDivElement>(null)
  const title = useRef<HTMLTextAreaElement>(null)
  const file = useRef<HTMLInputElement>(null)
  const picked = useRef(false)
  const scroll = useCaretScroll()
  const { place, remember } = useDraftPlace(note || grouped ? undefined : vault.drafts, editor, scroll, {
    paused: busy, resume,
  })
  const outline = usePhoneOutline(scroll)
  const submitting = busy || images.uploading || attaching
  const tools = usePhoneFormat({ editor, selection, photo: file, attach, busy: submitting })

  useEffect(() => {
    if (!files?.length || picked.current || readOnly) return
    picked.current = true
    images.upload(files)
  }, [files, images, readOnly])

  const finish = async (action: 'back' | 'save' | 'more' | 'discard' | 'recover' = 'back') => {
    if (locking.current || images.uploading || attaching) return
    remember()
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
  const swipe = useBackSwipe(async () => { if (!panel && !tools.showing && !outline.open) await finish() })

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
    if (grouped) scroll.current?.querySelector<HTMLTextAreaElement>('.cn-ios-task-group textarea')?.focus()
    else editor.current?.focus()
  }

  const showGroups = (enabled: boolean) => {
    setGrouped(enabled)
    setConverted(true)
    setFormat(false)
  }
  const convert = () => {
    const { content } = read()
    if (grouped) {
      change({ content: checklistToMarkdown(content), isChecklist: false })
      showGroups(false)
    } else if (canGroup) {
      showGroups(true)
    } else if (singlePlainLine(content)) {
      // Keep the one-step phone shortcut for a new or single plain line.
      change({ content: markdownToChecklist(content) || '- [ ] ', isChecklist: true })
      showGroups(true)
    } else {
      editor.current?.exec('task')
      editor.current?.focus()
    }
  }

  const summary = readOnly ? '回收站 · 只读' : attaching ? '正在添加附件…' : images.uploading ? '正在添加图片…'
    : status === 'failed' ? '未保存' : status === 'pending' || status === 'saving' ? '正在保存…'
    : !note && !savedNote() ? (vault.drafts.warning ? '未暂存' : hasContent ? '已暂存' : '新建笔记') : '已保存'
  const count = documentLength(draft.content)
  const copy = !readOnly && <IconButton label="复制" className="cn-ios-copy" icon={Copy}
    disabled={!hasContent} onClick={() => void copyNoteText(read(), vault.showToast)} />

  return (
    <>
      <div className="cn-ios-editor" ref={root} role="dialog" aria-modal="true" tabIndex={-1}
        aria-label={readOnly ? '查看笔记' : note ? '编辑笔记' : '新建笔记'}
        onPasteCapture={readOnly ? undefined : images.onPaste} {...swipe}
        onKeyDown={(event) => {
          if (!allowEditorShortcut(event.nativeEvent) || !hasPrimaryModifier(event.nativeEvent)) return
          if (event.key === 'Enter' || event.code === 'KeyS') {
            event.preventDefault()
            if (!event.repeat && !readOnly && (note || hasContent)) void finish('save')
          }
        }}>
        <header className="cn-ios-header cn-ios-document-header">
          <IconButton label="返回列表" icon={ChevronLeft} onClick={() => void finish()} disabled={submitting} />
          <span className="cn-ios-save-state" role="status">
            {draft.color !== 'default' && <i style={{ backgroundColor: getNoteSurface(draft.color) }} />}
            <span>{summary}</span>
          </span>
          {outline.trigger}
          {copy}
          {!readOnly && <>
            <IconButton label={draft.pinned ? '取消置顶' : '置顶'} icon={Pin} className={draft.pinned ? 'is-pinned' : ''} aria-pressed={draft.pinned}
              onClick={() => change({ pinned: !draft.pinned, archived: false })} />
            {note ? <IconButton label="笔记操作" icon={Ellipsis} disabled={submitting}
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
        <div ref={scroll} className="cn-ios-writing" inert={busy || attaching}>
          <div className="cn-ios-paper">
            {readOnly
              ? draft.title && <h1 data-document-title data-title={draft.title}>{draft.title}</h1>
              : <textarea className="cn-ios-title" data-document-title data-title={draft.title} ref={title} rows={1} aria-label="笔记标题"
                  placeholder="标题（可选）" value={draft.title} enterKeyHint="next"
                  onChange={(event) => change({ title: event.target.value.replace(/[\r\n]+/g, ' ') })}
                  onKeyDown={(event) => {
                    if (event.key !== 'Enter' || isComposing(event.nativeEvent) || hasPrimaryModifier(event.nativeEvent)) return
                    event.preventDefault()
                    focusBody()
                  }} />}
            <PhoneTags labels={draft.labels} choose={readOnly ? undefined : () => setPanel('labels')} />
            {draft.images.length > 0 && (
              <Photos images={draft.images} remove={readOnly ? undefined : index =>
                change({ images: draft.images.filter((_, i) => i !== index) })} />
            )}
            {grouped ? (
              <TouchChecklist initial={draft.content} autoFocus={!note || converted || mode === 'edit'} readOnly={readOnly}
                onChange={(content) => change({ content, isChecklist: true })} />
            ) : (
              <NoteMilkdown ref={editor} mobile notePath={note?.path} initialValue={draft.content} resume={converted ? undefined : place}
                autoFocus={converted || mode === 'edit' || (!note && !files)} readOnly={readOnly}
                onFormatChange={setSelection}
                placeholder={readOnly ? '' : '写下此刻的想法…'} onChange={(content) => change({ content, isChecklist: false })} />
            )}
            <footer className="cn-ios-document-footer">
              <div className="cn-ios-file-info">
                <span aria-label="正文字数">{count} 字</span>
                {note && <><span>{note.fileName}</span><span>创建于 {new Date(note.createdAt).toLocaleString('zh-CN')}</span></>}
              </div>
              {copy}
            </footer>
          </div>
        </div>
        {readOnly && note ? (
          <BottomBar label="回收站操作">
            <button onClick={() => void vault.restoreFromTrash(note)}><RotateCcw size={19} />还原</button>
            <button onClick={() => setPanel('delete')}><Trash2 size={19} />永久删除</button>
          </BottomBar>
        ) : (
          <div className="cn-ios-tools" inert={submitting} onMouseDown={(event) => event.preventDefault()}>
            {format && !grouped && tools.bar}
            <BottomBar label="编辑工具">
              <IconButton label="标签" icon={Hash} onClick={() => setPanel('labels')} />
              <IconButton label="添加图片" icon={ImagePlus} disabled={images.uploading} onClick={() => file.current?.click()} />
              <IconButton label={grouped ? '转为正文' : canGroup ? '按完成状态分组' : '转为清单'} icon={ListChecks}
                aria-pressed={grouped || !!selection?.marks.includes('task')} disabled={!grouped && selection?.inCode}
                onClick={convert} />
              {grouped ? <IconButton label="按原顺序编辑" icon={ListTree} onClick={() => showGroups(false)} />
                : <IconButton label="格式" icon={Type} aria-pressed={format}
                onClick={() => setFormat(!format)} />}
              <IconButton label="背景色" icon={Palette} aria-pressed={draft.color !== 'default'} onClick={() => setPanel('color')} />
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
      {outline.panel}
      {!readOnly && tools.panels}
      {panel === 'delete' && note && <TrashConfirmation vault={vault} note={note} close={() => setPanel(null)} />}
      {panel === 'more' && note && <NoteActions vault={vault} note={savedNote() ?? note} detail close={() => setPanel(null)} />}
      {panel === 'discard' && <ConfirmDialog destructive title="放弃这份草稿？"
        message="草稿中的内容将被移除，已保存的笔记不会改变。" confirmLabel="放弃草稿"
        onConfirm={() => void finish('discard')} onCancel={() => setPanel(null)} />}
      {(panel === 'labels' || panel === 'color') && (
        <Metadata vault={vault} draft={draft} panel={panel} change={change} close={() => setPanel(null)} />
      )}
    </>
  )
}
