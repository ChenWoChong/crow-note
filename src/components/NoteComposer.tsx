import type { DocumentSnapshot } from '../lib/documentMarkdown'
import { useEditorMarkdown } from '../hooks/useMarkdownPreview'
import { NoteImages } from './ImagePreview'
import { useAttachmentInputs, type AttachmentProps } from '../hooks/useAttachmentInputs'
import { useDocumentSave } from '../hooks/useDocumentSave'
import { asRootDraft } from '../lib/markdownIndex'
import { useDialogFocus } from '../hooks/useDialogFocus'
import type { useNoteVault } from '../hooks/useNoteVault'
import { DocumentRail } from './DocumentRail'
import { DocumentTitle, DocumentToolbar } from './DocumentToolbar'
import {
  Archive,
  Baseline,
  BookmarkPlus,
  CheckSquare,
  Ellipsis,
  Image as ImageIcon,
  Maximize,
  Minimize,
  Palette,
  Paperclip,
  Pin,
  Redo2,
  Tag,
  Undo2,
  X,
} from 'lucide-react'
import {
  forwardRef,
  useEffect,
  useEffectEvent,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react'
import {
  getNoteSurface,
  hasCardContent,
} from '../lib/notes'
import { useCardPopover } from '../hooks/usePopover'
import { composerShortcut, focusToolbarFirstButton, hasPrimaryModifier, isComposing, isEditorMenuTarget, isTaskShortcut,
  type ComposerCommand } from '../lib/shortcuts'
import type { Note } from '../types/note'
import { NoteMilkdown, type EditorFormat, type NoteEditorHandle } from './NoteMilkdown'
import type { OpeningInput } from './OpeningText'
import { ColorPalettePopover, LabelPickerPopover, NoteMoreMenu } from './NotePopovers'
import { LabelStrip } from './LabelStrip'
import { Button } from './ui/button'

export interface NoteComposerHandle {
  id: string
  focus: () => void
  submit: (command: ComposerCommand) => Promise<boolean>
}

interface NoteComposerProps extends AttachmentProps {
  note: Note
  previousDocument?: DocumentSnapshot
  openingInput?: OpeningInput
  readFirst?: boolean
  vault: ReturnType<typeof useNoteVault>
  compact?: boolean
  onExpand?: () => void
  fullscreen?: boolean
  onFullscreen?: (value: boolean) => void
  autoFocus: boolean
  onUploadChange: (uploading: boolean) => void
  onFinish: (saved?: Note, next?: boolean, before?: DocumentSnapshot) => void
  onContent?: (hasContent: boolean) => void
  onCopy?: (note: Note) => void
}

type Popover = 'color' | 'more' | 'labels'

export const NoteComposer = forwardRef<NoteComposerHandle, NoteComposerProps>(
  function NoteComposer(
    {
      note, previousDocument, openingInput, readFirst, vault, compact, onExpand, fullscreen, onFullscreen, autoFocus, onAttachFile,
      onUploadChange, onFinish, onContent, onCopy,
    },
    ref,
  ) {
    const { labels: allLabels, addLabel: onCreateLabel, recovery, cloud, upsertNote } = vault
    const overlay = Boolean(note.path)
    const page = fullscreen || overlay
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    const source = overlay ? note : vault.reader.peek(vault.notes.find(item => item.id === note.id)) ?? note
    const externalVersion = vault.externalEdits.get(note.id)
    const { draft: input, change: onChange, savedNote, flush, finish, saveCopy, composition, status } = useDocumentSave({
      initial: source, note: source, externalVersion, holdSync: cloud.hold,
      onRecover: (value, previous) => recovery.recover(value && asRootDraft(value, vault.vaultPath, note.path), previous),
      onEmpty: vault.discardEmpty,
      onSave: (value, patch) => upsertNote(value, patch, setError),
    })
    const draft = { ...source, ...input }
    const { title, content, color, pinned, labels } = draft
    const markdown = useEditorMarkdown(draft, source, externalVersion)
    const hasContent = overlay || hasCardContent({ ...draft, path: undefined })
    useLayoutEffect(() => onContent?.(hasContent), [onContent, hasContent])
    const [format, setFormat] = useState<EditorFormat>()
    const [formatBarOpen, setFormatBarOpen] = useState(false)
    const [focusOnMount, setFocusOnMount] = useState(autoFocus)
    const scroll = useRef<HTMLDivElement>(null)
    const containerRef = useRef<HTMLDivElement>(null)
    const finishButton = useRef<HTMLButtonElement>(null)
    const overflowTrigger = useRef<HTMLElement | null>(null)
    const [popover, setPopover] = useCardPopover<Popover>(containerRef, overflowTrigger)
    const [historyVisible, setHistoryVisible] = useState(false)
    useLayoutEffect(() => {
      if (popover !== 'labels') overflowTrigger.current = null
    }, [popover])
    const editorRef = useRef<NoteEditorHandle>(null)

    const closing = useRef(false)
    const [copying, setCopying] = useState(false)
    async function recoverCopy() {
      setCopying(true)
      const copied = await saveCopy(value => upsertNote(asRootDraft(value, vault.vaultPath, note.path), {}, setError))
      if (!copied) {
        setCopying(false)
        return
      }
      vault.showToast('已另存为副本，原件未改动')
      onFinish()
    }

    async function submit(command: ComposerCommand = 'close', action?: (current: Note) => Promise<void>) {
      if (command === 'save') {
        await editorRef.current?.pendingInput()
        return openingInput?.text ? false : flush()
      }
      if (busy || copying || closing.current) return false
      closing.current = true
      await editorRef.current?.pendingInput()
      if (openingInput?.text || !await finish()) {
        closing.current = false
        return false
      }
      const current = savedNote()
      if (action && current) await action(current)
      const saved = hasContent && !action ? current : undefined
      const before = overlay && saved ? editorRef.current?.snapshot(saved.content) : undefined
      onFinish(saved, command === 'new', before)
      return true
    }

    useDialogFocus(containerRef, overlay, () => {
      if (!document.querySelector('dialog[open], .cn-popover, .cn-markdown-positioner')) void submit()
    })
    const finishOutside = useEffectEvent((event: MouseEvent) => {
      const target = event.target
      if (!(target instanceof Element) || (!hasContent && !savedNote())) return
      if (overlay) {
        if (target === containerRef.current?.parentElement) void submit()
        return
      }
      if (containerRef.current?.contains(target) || target.closest(
        '.cn-popover, .cn-markdown-positioner, .milkdown-toolbar, dialog, [aria-modal="true"], .cn-create'
      )) return
      void submit()
    })
    useEffect(() => {
      // macOS can consume the press to commit marked text. WKWebView then
      // sends a zero-count mouseup without a click. Only recover finish actions.
      let committed = false
      const reset = () => { committed = false }
      const release = (event: MouseEvent) => {
        const missingClick = committed && event.button === 0 && event.detail === 0
        reset()
        if (!missingClick) return
        const button = finishButton.current
        if (button?.contains(event.target as Node)) button.click()
        else finishOutside(event)
      }
      const controller = new AbortController()
      const options = { capture: true, signal: controller.signal }
      document.addEventListener('compositionend', event => {
        committed = !!containerRef.current?.contains(event.target as Node)
      }, options)
      document.addEventListener('pointerdown', reset, options)
      document.addEventListener('keydown', reset, options)
      document.addEventListener('mouseup', release, options)
      if (!overlay) document.addEventListener('click', finishOutside, options)
      return () => controller.abort()
    }, [overlay])

    const focus = () => {
      if (compact && !page) {
        setFocusOnMount(true)
        onExpand?.()
      } else {
        editorRef.current?.focus()
      }
    }

    useImperativeHandle(ref, () => ({ id: note.id, focus, submit }))

    useEffect(() => {
      if (compact && !page) {
        // Clearing a search can expand the card without leaving the search field.
        setFocusOnMount(false)
        setPopover(null)
      }
    }, [compact, page, setPopover])

    const toggleTasks = () => {
      editorRef.current?.exec('task')
      editorRef.current?.focus()
    }
    const inTask = Boolean(format?.marks.includes('task'))

    const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
      if (isComposing(event.nativeEvent) || isEditorMenuTarget(event.target)) return
      if (overlay && event.key === 'F2' && !note.trashed) {
        event.preventDefault()
        event.stopPropagation()
        editorRef.current?.focus()
        return
      }
      if (event.key === 'Escape' && !popover) {
        if (event.target instanceof Element && event.target.closest('.cn-outline, .cn-format-bar')) return
        if (document.querySelector('dialog[open], .cn-caret-menu, .cn-markdown-positioner, .cn-format-popover')) return
        event.preventDefault()
        event.stopPropagation()
        if (!hasContent && !savedNote() && !page && !content && !title) {
          if (event.target instanceof HTMLElement) event.target.blur()
        } else void submit()
        return
      }
      const command = composerShortcut(event.nativeEvent)
      if (command) {
        event.preventDefault()
        event.stopPropagation()
        if (!event.repeat) void submit(!overlay && command === 'close' ? 'new' : command)
        return
      }
      if (!note.trashed && isTaskShortcut(event.nativeEvent)) {
        event.preventDefault()
        event.stopPropagation()
        toggleTasks()
      }
      if (event.altKey && (event.code === 'F10' || (hasPrimaryModifier(event.nativeEvent) && event.code === 'KeyT'))) {
        event.preventDefault()
        event.stopPropagation()
        focusToolbarFirstButton(containerRef.current)
      }
    }

    const restoreAfterUpload = useRef(false)
    useLayoutEffect(() => {
      if (busy || !restoreAfterUpload.current) return
      restoreAfterUpload.current = false
      if (document.activeElement === document.body) editorRef.current?.focus()
    }, [busy])

    const files = useAttachmentInputs({
      editor: editorRef, disabled: busy || note.trashed, onAttachFile, holdSync: cloud.hold,
      onInserted(afterLeave) {
        if (afterLeave !== undefined) onChange(markdown.edit(afterLeave))
      },
      onBusy(uploading) {
        restoreAfterUpload.current = !uploading
        setBusy(uploading)
        onUploadChange(uploading)
      },
    })

    if (compact && !page && !hasContent) {
      return (
        <div className="cn-composer-wrap" ref={containerRef}>
          <button type="button" className="cn-composer-collapsed" onClick={focus}>
            记录此刻的想法…
          </button>
        </div>
      )
    }

    const labelPicker = (
      <div className="cn-popover-anchor">
        <Button variant="ghost" size="icon" title="标签" aria-label="标签"
          onClick={() => setPopover(popover === 'labels' ? null : 'labels')}
          aria-expanded={popover === 'labels'}>
          <Tag />
        </Button>
        {popover === 'labels' && (
          <LabelPickerPopover
            allLabels={allLabels}
            selectedLabels={labels}
            selectedFirst={Boolean(overflowTrigger.current)}
            onToggleLabel={(label) => onChange({
              labels: labels.includes(label) ? labels.filter((l) => l !== label) : [...labels, label],
            })}
            onCreateAndAddLabel={async (label) => {
              await onCreateLabel(label)
              if (containerRef.current && !labels.includes(label)) onChange({ labels: [...labels, label] })
            }}
          />
        )}
      </div>
    )
    const titleField = (title || (page && !note.trashed)) && (
      <DocumentTitle readOnly={note.trashed} title={title}
        onChange={next => onChange({ title: next })} onEnter={() => editorRef.current?.focus('start')} />
    )
    const chips = (labels.length > 0 || !page) && (
      <LabelStrip labels={labels} document={fullscreen}
        onRemove={note.trashed ? undefined : label => {
          onChange({ labels: labels.filter(l => l !== label) })
          editorRef.current?.focus('resume')
        }}
        onPick={page ? undefined : trigger => {
          overflowTrigger.current = trigger
          setPopover('labels')
        }} />
    )
    const toggleFormat = () => {
      setFormatBarOpen(!formatBarOpen)
      setPopover(null)
      focus()
    }
    return (
      <div
        className={`cn-composer-wrap${page ? ' is-page' : ''}${overlay ? ' cn-card-sheet' : ''}`}
        role={overlay ? 'dialog' : undefined}
        aria-modal={overlay || undefined}
        aria-label={overlay ? title || '编辑笔记' : undefined}
        {...composition}
        ref={containerRef}
        onKeyDownCapture={handleKeyDown}
        onPasteCapture={files.onPaste}
        onDragOverCapture={files.onDragOver}
        onDropCapture={files.onDrop}
        aria-busy={busy}
      >
        {files.inputs}
        <div
          className={page ? 'cn-composer-expanded cn-editor-page' : 'cn-composer-expanded'}
          inert={busy || copying}
          style={page ? undefined : { backgroundColor: getNoteSurface(color) }}
        >
          <div className={page ? 'cn-note-toolbar cn-document-header' : 'cn-note-toolbar cn-composer-tools'}>
            {page ? overlay && titleField : (
              <div className="cn-note-toolbar-actions">
                {!formatBarOpen && <>
                  <Button variant="ghost" size="icon" title="添加图片" aria-label="添加图片" onMouseDown={event => event.preventDefault()} onClick={files.onImage}>
                    <ImageIcon />
                  </Button>
                  <Button variant="ghost" size="icon" title="任务列表" aria-label="任务列表"
                    aria-pressed={inTask} className={inTask ? 'is-active' : ''} disabled={format?.inCode}
                    onMouseDown={event => event.preventDefault()} onClick={toggleTasks}>
                    <CheckSquare />
                  </Button>
                  <Button variant="ghost" size="icon" title="插入链接" aria-label="插入链接" disabled={format?.inCode}
                    onMouseDown={event => event.preventDefault()} onClick={() => editorRef.current?.openLink()}>
                    <BookmarkPlus />
                  </Button>
                  <Button variant="ghost" size="icon" title="添加附件" aria-label="添加附件" onMouseDown={event => event.preventDefault()} onClick={files.onFile}>
                    <Paperclip />
                  </Button>
                </>}
                {pinned && (
                  <Button variant="ghost" size="icon" title="取消置顶" aria-label="取消置顶" aria-pressed className="is-pinned"
                    onClick={() => onChange({ pinned: false })}>
                    <Pin />
                  </Button>
                )}
              </div>
            )}
            <div className={page ? 'cn-note-toolbar-actions cn-document-actions' : 'cn-note-toolbar-actions'}>
              {busy && <span role="status">添加中…</span>}
              {status === 'failed' && <div className="cn-write-failure" role="alert" title={error}>
                未保存
                {overlay && <Button variant="ghost" size="sm" onClick={() => void recoverCopy()}>另存副本</Button>}
                <Button variant="outline" size="sm" onClick={() => void flush()}>重试</Button>
              </div>}
              {fullscreen && labelPicker}
              {note.trashed ? <span>回收站 · 只读</span> : overlay ? (
                <div className="cn-popover-anchor cn-composer-more">
                  <Button variant="ghost" size="icon" title="更多" aria-label="更多" aria-expanded={!!popover}
                    onClick={() => setPopover(popover ? null : 'more')}><Ellipsis /></Button>
                  {popover && <NoteMoreMenu panel={popover} onPanel={setPopover} note={draft}
                    allLabels={allLabels} onCreateLabel={onCreateLabel}
                    onPatch={async (_, patch) => onChange(patch)}
                    onTogglePin={() => onChange({ pinned: !pinned, archived: false })}
                    onToggleArchive={() => void submit('close', vault.toggleArchive)}
                    onCopyText={() => onCopy?.(draft)}
                    formatOpen={formatBarOpen} onFormat={toggleFormat}
                    onDelete={() => void submit('close', vault.moveToTrash)} />}
                </div>
              ) : (
                <div className="cn-popover-anchor cn-composer-more">
                  <Button variant="ghost" size="icon" title="更多" aria-label="更多" aria-expanded={Boolean(popover && ['more', 'color'].includes(popover))}
                    onClick={() => setPopover(popover === 'more' ? null : 'more')}>
                    <Ellipsis />
                  </Button>
                  {popover === 'more' && (
                    <div className="cn-popover" data-scrollbar="">
                      {!page && (
                        <>
                          {(!formatBarOpen || !historyVisible) && <div className="cn-composer-history">
                            <Button variant="ghost" size="icon" title="撤销" aria-label="撤销" disabled={!format?.canUndo} onClick={() => editorRef.current?.undo()}>
                              <Undo2 />
                            </Button>
                            <Button variant="ghost" size="icon" title="重做" aria-label="重做" disabled={!format?.canRedo} onClick={() => editorRef.current?.redo()}>
                              <Redo2 />
                            </Button>
                          </div>}
                          <button className="cn-menu-item" type="button" onClick={toggleFormat}>
                            <Baseline size={16} />{formatBarOpen ? '隐藏格式栏' : '显示格式栏'}
                          </button>
                        </>
                      )}
                      {(!pinned || page) && (
                        <button className="cn-menu-item" type="button" onClick={() => {
                          onChange({ pinned: !pinned, archived: false })
                          setPopover(null)
                        }}>
                          <Pin size={16} />{pinned ? '取消置顶' : '置顶'}
                        </button>
                      )}
                      <button className="cn-menu-item" type="button" aria-haspopup="dialog"
                        data-opens-panel="color" onClick={() => setPopover('color')}>
                        <Palette size={16} />背景色
                      </button>
                      {hasContent && (
                        <button className="cn-menu-item" type="button" onClick={() => {
                          setPopover(null)
                          void submit('close', vault.toggleArchive)
                        }}>
                          <Archive size={16} />归档
                        </button>
                      )}
                    </div>
                  )}
                  {popover === 'color' && (
                    <ColorPalettePopover currentColor={color} onBack={() => setPopover('more')} onSelect={(next) => {
                      onChange({ color: next })
                      setPopover(null)
                    }} />
                  )}
                </div>
              )}
              {overlay ? (
                <Button ref={finishButton} data-initial-focus variant="ghost" size="icon" title="关闭" aria-label="关闭"
                  onClick={() => void submit()}><X /></Button>
              ) : (
                <Button variant="ghost" size="icon" title={fullscreen ? '缩小' : '放大'}
                  aria-label={fullscreen ? '缩小' : '放大'}
                  onClick={() => { onFullscreen?.(!fullscreen); focus() }}>
                  {fullscreen ? <Minimize /> : <Maximize />}
                </Button>
              )}
            </div>
          </div>

          {(fullscreen || formatBarOpen) && (
            <DocumentToolbar editor={editorRef} format={format} onHistoryVisible={setHistoryVisible}
              onImage={files.onImage} onFile={files.onFile} />
          )}

          <div className="cn-document">
            {page && <DocumentRail scroll={scroll} />}
            <div ref={scroll} className="cn-composer-body" data-scrollbar={page ? '' : undefined} onClick={event => {
              if (event.target === event.currentTarget) editorRef.current?.focus('end')
            }}>
              {!overlay && titleField}
              {fullscreen && chips}
              <NoteMilkdown
                ref={editorRef}
                readOnly={note.trashed}
                imageClick={overlay ? 'preview' : 'select'}
                insert={files}
                onFormatChange={setFormat}
                notePath={draft.path}
                initialValue={overlay || draft.images.length ? markdown.content : content}
                placeholder="记录此刻的想法…"
                autoFocus={focusOnMount}
                openingInput={openingInput}
                readFirst={readFirst ? note : undefined}
                previousDocument={previousDocument}
                externalVersion={externalVersion}
                onChange={value => onChange(markdown.edit(value))}
              />
              <NoteImages images={markdown.images} onRemove={note.trashed ? undefined : images => onChange({ images })} />
            </div>
          </div>
          {overlay && chips}
          {!page && (
            <div className="cn-composer-footer">
              {labelPicker}{chips}
              {hasContent && (
                <Button ref={finishButton} type="button" size="sm" className="cn-capture-save" disabled={busy}
                  onClick={() => void submit('new')}>保存</Button>
              )}
            </div>
          )}
        </div>
      </div>
    )
  },
)
