import {
  Bold, Hash, ImagePlus, Italic, KeyboardOff, List, ListChecks, ListOrdered, LoaderCircle,
  Maximize2, Plus, Redo2, SendHorizontal, Underline, Undo2,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { NoteMilkdown, type EditorFormat, type NoteFormatAction } from '../components/NoteMilkdown'
import { formatReminderDisplay, stripMarkdownSyntax } from '../lib/notes'
import { hasPrimaryModifier, isComposing } from '../lib/shortcuts'
import { captureActions, type CaptureProps } from './captureActions'
import { IconButton } from './Controls'
import { feedback } from './device'
import { listItemView } from './listItemView'
import { Metadata } from './Metadata'
import { Photos } from './Photos'
import { useDraft } from './useDraft'
import { useCaretScroll } from './useViewport'

type QuickProps = CaptureProps & { reset: () => void }

export function QuickComposer({ editorKey, ...props }: QuickProps & { editorKey: number }) {
  // Resetting a draft must not remove the bottom bar even for one layout pass.
  // At the end of the feed WebKit would clamp scrollTop to the shorter content.
  const [hidden, setHidden] = useState(false)
  return <QuickEditor key={editorKey} {...props} hidden={hidden} setHidden={setHidden} />
}

function QuickEditor({ vault, open, reset, hidden, setHidden }: QuickProps & {
  hidden: boolean
  setHidden: (value: boolean) => void
}) {
  const { create, edit, resume } = captureActions({ vault, open })
  const { draft, editor, change, images, status, hasContent, save } = useDraft(vault, vault.drafts.current)
  const [labels, setLabels] = useState(false)
  const [format, setFormat] = useState(false)
  const [selection, setSelection] = useState<EditorFormat>()
  const card = useRef<HTMLElement>(null)
  const file = useRef<HTMLInputElement>(null)
  const lock = useRef(false)
  const scroll = useCaretScroll()
  const text = stripMarkdownSyntax(draft.content).replace(/^\s*(?:\d+[.)]|[-+])(?:\s+|$)/gm, '').trim()
  const count = Array.from(text).length
  const canSend = Boolean(count || draft.title.trim() || draft.images.length)
  const busy = images.uploading || status === 'saving'
  const extend = () => edit({ scroll: 0, selection: editor.current?.selection() })

  // One capture surface at a time. Once the top card scrolls away, the
  // original bottom bar takes over without discarding the editor's selection.
  useEffect(() => {
    const node = card.current
    if (!node) return
    const observer = new IntersectionObserver(([entry]) => {
      if (node.closest('.cn-ios-stack[inert]')) return
      setHidden(!entry.isIntersecting && !node.contains(document.activeElement))
    }, { root: node.parentElement })
    observer.observe(node)
    return () => observer.disconnect()
  }, [setHidden])

  const apply = (action: NoteFormatAction) => {
    editor.current?.exec(action)
    editor.current?.focus()
  }
  const submit = async () => {
    if (busy || lock.current || !canSend) return
    lock.current = true
    if (await save()) {
      feedback('success')
      vault.showToast('已保存')
      reset()
    } else {
      lock.current = false
    }
  }

  return (
    <>
      <section className="cn-ios-quick" ref={card} aria-label="速记" inert={hidden} data-draft={resume}
        aria-busy={busy} onPasteCapture={images.onPaste}
        onKeyDown={event => {
          if (event.key === 'Enter' && hasPrimaryModifier(event.nativeEvent) && !isComposing(event.nativeEvent)) {
            event.preventDefault()
            void submit()
          }
        }}>
        <div className="cn-ios-quick-corner">
          {resume && <IconButton icon={Plus} label="新建记事" disabled={busy} onClick={() => create()} />}
          <IconButton icon={Maximize2} label={resume ? '继续草稿' : '新建记事'} disabled={busy} onClick={extend} />
          <IconButton icon={KeyboardOff} className="cn-ios-dismiss" label="收起速记键盘"
            onClick={() => (document.activeElement as HTMLElement)?.blur()} />
        </div>
        <div className="cn-ios-quick-body" ref={scroll} inert={status === 'saving'}
          onClick={event => { if (event.target === event.currentTarget) editor.current?.focus() }}
          onFocusCapture={event => {
            if ((event.target as HTMLElement).isContentEditable && card.current?.parentElement) {
              card.current.parentElement.scrollTop = 0
            }
          }}>
          {draft.title && <button className="cn-ios-quick-title" onClick={extend}>{draft.title}</button>}
          <NoteMilkdown ref={editor} listItemView={listItemView} initialValue={draft.content} onFormatChange={setSelection}
            onChange={content => change({ content })} placeholder="记录此刻的想法…" />
          {draft.images.length > 0 && (
            <Photos images={draft.images} remove={index =>
              change({ images: draft.images.filter((_, i) => i !== index) })} />
          )}
          {(draft.labels.length > 0 || draft.reminder) && (
            <div className="cn-ios-tags">
              {draft.labels.map(label => (
                <button key={label} onClick={() => setLabels(true)}><span>#{label}</span></button>
              ))}
              {draft.reminder && <button onClick={extend}><span>{formatReminderDisplay(draft.reminder)}</span></button>}
            </div>
          )}
        </div>
        {vault.drafts.warning && <div role="alert" className="cn-ios-retry">{vault.drafts.warning}</div>}
        <div className="cn-ios-quick-tools" onMouseDown={event => event.preventDefault()}>
          {format && (
            <div className="cn-ios-format" role="group" aria-label="文字格式">
              <IconButton label="粗体" icon={Bold} aria-pressed={!!selection?.marks.includes('strong')} onClick={() => apply('bold')} />
              <IconButton label="斜体" icon={Italic} aria-pressed={!!selection?.marks.includes('emphasis')} onClick={() => apply('italic')} />
              <IconButton label="下划线" icon={Underline} aria-pressed={!!selection?.marks.includes('underline')} onClick={() => apply('underline')} />
              <IconButton label="撤销输入" icon={Undo2} disabled={!selection?.canUndo} onClick={() => editor.current?.undo()} />
              <IconButton label="重做" icon={Redo2} disabled={!selection?.canRedo} onClick={() => editor.current?.redo()} />
            </div>
          )}
          <div className="cn-ios-quick-bar" role="group" aria-label="速记工具">
            <div className="cn-ios-quick-actions">
              <IconButton icon={Hash} label="速记标签" onClick={() => setLabels(true)} />
              <IconButton icon={ImagePlus} label={hasContent ? '速记添加图片' : '从图片新建'}
                disabled={busy} onClick={() => file.current?.click()} />
              <button className="cn-ios-aa" aria-label="速记格式" aria-pressed={format}
                onClick={() => setFormat(!format)}>Aa</button>
              <IconButton icon={List} label="无序列表" aria-pressed={!!selection?.marks.includes('bullet_list')} onClick={() => apply('bullet')} />
              <IconButton icon={ListOrdered} label="有序列表" aria-pressed={!!selection?.marks.includes('ordered_list')} onClick={() => apply('ordered')} />
              <IconButton className="cn-ios-quick-check" icon={ListChecks} label="新建清单" disabled={busy} onClick={() => create(true)} />
              <IconButton className="cn-ios-enlarge" icon={Maximize2} label="放大编辑" disabled={busy} onClick={extend} />
            </div>
            <span className="cn-ios-count">{count || ''}</span>
            <IconButton icon={busy ? LoaderCircle : SendHorizontal} className="cn-ios-send"
              label={status === 'failed' ? '重试保存速记' : '保存速记'} disabled={busy || !canSend}
              onClick={() => void submit()} />
          </div>
        </div>
        <input ref={file} hidden type="file" accept="image/*" multiple onChange={event => {
          const files = Array.from(event.target.files ?? [])
          event.target.value = ''
          if (files.length) images.upload(files)
        }} />
      </section>
      {labels && <Metadata vault={vault} draft={draft} panel="labels" change={change} close={() => setLabels(false)} />}
    </>
  )
}
