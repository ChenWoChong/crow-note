import {
  Archive, ArchiveRestore, Ellipsis, ImagePlus, KeyboardOff, Layers, List, ListChecks, ListOrdered, LoaderCircle,
  Maximize2, Palette, Paperclip, Pin, PinOff, Plus, SquareCheck, Tag, Trash2,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { Button } from '../components/ui/button'
import { NoteMilkdown, type EditorFormat, type NoteFormatAction } from '../components/NoteMilkdown'
import { documentLength } from '../lib/documentText'
import { getNoteSurface, stripMarkdownSyntax } from '../lib/notes'
import { hasPrimaryModifier } from '../lib/shortcuts'
import { captureActions, type CaptureProps } from './captureActions'
import { IconButton, Row, Sheet } from './Controls'
import { feedback } from './device'
import { allowEditorShortcut } from './feedActions'
import { Metadata } from './Metadata'
import { Photos } from './Photos'
import { PhoneTags } from './PhoneTags'
import { usePhoneFormat } from './PhoneFormat'
import { useDraft } from './useDraft'
import { useDraftPlace } from './useDraftPlace'
import { useCaretScroll } from './useViewport'

type QuickProps = CaptureProps & { reset: () => void; covered: boolean }

export function QuickComposer({ editorKey, ...props }: QuickProps & { editorKey: number }) {
  // Resetting a draft must not remove the bottom bar even for one layout pass.
  // At the end of the feed WebKit would clamp scrollTop to the shorter content.
  const [hidden, setHidden] = useState(false)
  return <QuickEditor key={editorKey} {...props} hidden={hidden} setHidden={setHidden} />
}

function QuickEditor({ vault, open, reset, covered, hidden, setHidden }: QuickProps & {
  hidden: boolean
  setHidden: (value: boolean) => void
}) {
  const { create, edit, resume } = captureActions({ vault, open })
  const { draft, editor, change, images, attach, attaching, status, hasContent, save, savedNote } = useDraft(vault, vault.drafts.current)
  const [panel, setPanel] = useState<'labels' | 'color' | 'more' | 'discard' | null>(null)
  const closePanel = () => setPanel(null)
  const [format, setFormat] = useState(false)
  const [selection, setSelection] = useState<EditorFormat>()
  const card = useRef<HTMLElement>(null)
  const file = useRef<HTMLInputElement>(null)
  const lock = useRef(false)
  const scroll = useCaretScroll()
  const { place, remember } = useDraftPlace(vault.drafts, editor, scroll, { paused: covered })
  const text = stripMarkdownSyntax(draft.content).replace(/^\s*(?:\d+[.)]|[-+])(?:\s+|$)/gm, '').trim()
  const canSend = hasContent && Boolean(text || draft.title.trim() || draft.images.length)
  const count = canSend ? documentLength(draft.content) : 0
  const busy = images.uploading || attaching || status === 'saving'
  const tools = usePhoneFormat({ editor, selection, photo: file, attach, busy })
  const extend = () => edit({ scroll: scroll.current?.scrollTop ?? 0, selection: editor.current?.selection() })
  const switchDrafts = () => {
    remember()
    closePanel()
    vault.showDrafts()
  }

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
  const submit = async (archive?: boolean, another = false) => {
    if (busy || lock.current || !canSend) return
    lock.current = true
    closePanel()
    if (archive !== undefined) change({ archived: archive, pinned: false })
    if (await save()) {
      feedback('success')
      const saved = savedNote()
      if (saved?.archived) vault.showToast('已保存并归档', () => void vault.toggleArchive(saved))
      else vault.showToast('已保存')
      reset()
      if (another) create()
    } else {
      lock.current = false
    }
  }

  return (
    <>
      <section className="cn-ios-quick" ref={card} aria-label="速记" inert={hidden} data-draft={resume}
        data-stack={Math.min(2, Math.max(0, vault.drafts.cards.length - 1))}
        style={{ backgroundColor: getNoteSurface(draft.color) }} aria-busy={busy} onPasteCapture={images.onPaste}
        onKeyDown={event => {
          if (!allowEditorShortcut(event.nativeEvent)) return
          if (event.key === 'Escape' && event.target instanceof HTMLElement) {
            event.preventDefault()
            event.target.blur()
          }
          if (!hasPrimaryModifier(event.nativeEvent) || busy) return
          const another = event.code === 'KeyN'
          if (event.key === 'Enter' || event.code === 'KeyS' || another) {
            event.preventDefault()
            if (event.repeat) return
            if (another && !canSend) create()
            else void submit(undefined, another)
          }
        }}>
        <div className="cn-ios-quick-header" role="group" aria-label="速记插入与操作"
          onMouseDown={event => event.preventDefault()}>
          <IconButton icon={ImagePlus} label={hasContent ? '速记添加图片' : '从图片新建'}
            disabled={busy} onClick={() => file.current?.click()} />
          <IconButton icon={SquareCheck} label="速记任务列表" disabled={busy || selection?.inCode}
            aria-pressed={!!selection?.marks.includes('task')} onClick={() => apply('task')} />
          <IconButton icon={Paperclip} label="速记添加附件" disabled={busy || selection?.inCode} onClick={tools.pickFile} />
          {resume && <IconButton className="cn-ios-drafts" icon={Layers} label="切换草稿"
            disabled={busy} onClick={switchDrafts} />}
          {draft.pinned && <IconButton icon={Pin} className="is-pinned" label="取消速记置顶"
            disabled={busy} onClick={() => change({ pinned: false })} />}
          <div className="cn-ios-quick-corner">
            {resume && <IconButton icon={Plus} className="cn-ios-new" label="新建笔记" disabled={busy} onClick={() => create()} />}
            <IconButton icon={Ellipsis} label="更多速记操作" aria-expanded={panel === 'more'}
              disabled={busy} onClick={() => setPanel('more')} />
            <IconButton icon={Maximize2} className="cn-ios-continue" label={resume ? '继续草稿' : '新建笔记'}
              disabled={busy} onClick={extend} />
            <IconButton icon={Maximize2} className="cn-ios-enlarge" label="放大编辑" disabled={busy} onClick={extend} />
            <IconButton icon={KeyboardOff} className="cn-ios-dismiss" label="收起速记键盘"
              onClick={() => (document.activeElement as HTMLElement)?.blur()} />
          </div>
        </div>
        <div className="cn-ios-quick-body" ref={scroll} inert={status === 'saving' || attaching}
          onClick={event => { if (event.target === event.currentTarget) editor.current?.focus() }}
          onFocusCapture={event => {
            if ((event.target as HTMLElement).isContentEditable && card.current?.parentElement) {
              card.current.parentElement.scrollTop = 0
            }
          }}>
          {draft.title && <button className="cn-ios-quick-title" onClick={extend}>{draft.title}</button>}
          {draft.images.length > 0 && (
            <Photos images={draft.images} remove={index =>
              change({ images: draft.images.filter((_, i) => i !== index) })} />
          )}
          <NoteMilkdown ref={editor} mobile initialValue={draft.content} resume={place} onFormatChange={setSelection}
            onChange={content => change({ content })} placeholder="记录此刻的想法…" />
          <PhoneTags labels={draft.labels} choose={() => setPanel('labels')} />
        </div>
        {vault.drafts.warning && <div role="alert" className="cn-ios-retry">{vault.drafts.warning}</div>}
        <div className="cn-ios-quick-tools" onMouseDown={event => event.preventDefault()}>
          {format && tools.bar}
          <div className="cn-ios-quick-bar" role="group" aria-label="速记工具">
            <div className="cn-ios-quick-actions">
              <IconButton icon={Tag} label="速记标签" onClick={() => setPanel('labels')} />
              <button className="cn-ios-aa" aria-label="速记格式" aria-pressed={format}
                onClick={() => setFormat(!format)}>Aa</button>
              <IconButton icon={List} label="无序列表" disabled={selection?.inCode} aria-pressed={!!selection?.marks.includes('bullet_list')} onClick={() => apply('bullet')} />
              <IconButton icon={ListOrdered} label="有序列表" disabled={selection?.inCode} aria-pressed={!!selection?.marks.includes('ordered_list')} onClick={() => apply('ordered')} />
              <IconButton className="cn-ios-quick-check" icon={ListChecks} label="新建清单" disabled={busy} onClick={() => create(true)} />
            </div>
            <span className="cn-ios-count" data-long={count >= 10000}>{count || ''}</span>
            <Button size="sm" className="cn-ios-send" aria-label={status === 'failed' ? '重试保存速记' : '保存速记'}
              disabled={busy || !canSend} onClick={() => void submit()}>
              {busy ? <LoaderCircle size={18} /> : status === 'failed' ? '重试' : '保存'}
            </Button>
          </div>
        </div>
        <input ref={file} hidden type="file" accept="image/*" multiple onChange={event => {
          const files = Array.from(event.target.files ?? [])
          event.target.value = ''
          if (files.length) images.upload(files)
        }} />
      </section>
      {tools.panels}
      {panel === 'more' && (
        <Sheet title="速记操作" close={closePanel}>
          {resume && <Row icon={Layers} onClick={switchDrafts}>切换草稿</Row>}
          <Row icon={draft.pinned ? PinOff : Pin} onClick={() => {
            change({ pinned: !draft.pinned, archived: false })
            closePanel()
          }}>{draft.pinned ? '取消置顶' : '置顶'}</Row>
          <Row icon={Palette} onClick={() => setPanel('color')}>背景色</Row>
          {hasContent && <>
            <Row icon={draft.archived ? ArchiveRestore : Archive} disabled={!canSend} onClick={() => void submit(!draft.archived)}>
              {draft.archived ? '保存并取消归档' : '保存并归档'}
            </Row>
            <Row icon={Trash2} danger onClick={() => setPanel('discard')}>放弃草稿</Row>
          </>}
        </Sheet>
      )}
      {panel === 'discard' && <ConfirmDialog destructive title="放弃这份草稿？"
        message="草稿中的内容将被移除，已保存的笔记不会改变。" confirmLabel="放弃草稿"
        onConfirm={() => { vault.drafts.finish(0); reset() }} onCancel={closePanel} />}
      {(panel === 'labels' || panel === 'color') && (
        <Metadata vault={vault} draft={draft} panel={panel} change={change} close={closePanel} />
      )}
    </>
  )
}
