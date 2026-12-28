import { useEditorMarkdown } from '../hooks/useMarkdownPreview'
import { NoteImages } from './ImagePreview'
import { useAttachmentInputs, type AttachmentProps } from '../hooks/useAttachmentInputs'
import { CardLinks } from './CardLinks'
import type { useCardDrafts } from '../hooks/useCardDrafts'
import { DocumentRail } from './DocumentRail'
import { DocumentInfo, DocumentStatus, DocumentTitle, DocumentToolbar } from './DocumentToolbar'
import {
  Archive,
  ArchiveRestore,
  Baseline,
  BookmarkPlus,
  CheckSquare,
  ChevronUp,
  Ellipsis,
  Image as ImageIcon,
  Layers,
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
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react'
import {
  draftSummaries,
  getNoteSurface,
  hasCardContent,
  stripMarkdownSyntax,
} from '../lib/notes'
import { useCardPopover } from '../hooks/usePopover'
import { focusToolbarFirstButton, formatShortcut, hasPrimaryModifier, isComposing, isEditorMenuTarget, isTaskShortcut } from '../lib/shortcuts'
import type { SaveNotePayload } from '../types/note'
import { NoteMilkdown, type EditorFormat, type NoteEditorHandle } from './NoteMilkdown'
import { ColorPalettePopover, LabelPickerPopover } from './NotePopovers'
import { LabelStrip } from './LabelStrip'
import { Button } from './ui/button'

export interface NoteComposerHandle {
  focus: () => void
}

interface NoteComposerProps extends AttachmentProps {
  draftPosition?: number
  places: ReturnType<typeof useCardDrafts>['places']
  draft: SaveNotePayload
  drafts: SaveNotePayload[]
  onChange: (patch: Partial<SaveNotePayload>) => void
  onSwitch: (index: number) => void
  onDiscard: () => void
  onCloseInline?: () => void
  inlineChanged: boolean
  saveEmphasis?: 'primary' | 'secondary'
  onActivate: () => void
  onCollapse?: () => void
  onSave: (nextBlank?: boolean, archive?: boolean) => void
  pending: 'save' | 'upload' | 'blocked' | null
  compact: boolean
  onExpand: () => void
  fullscreen: boolean
  onFullscreen: (value: boolean) => void
  listPage?: boolean
  indexExpanded: boolean
  autoFocus: boolean
  allLabels: string[]
  onCreateLabel: (label: string) => Promise<void>
  onUploadChange: (uploading: boolean) => void
}

type Popover = 'color' | 'more' | 'labels' | 'drafts'

export const NoteComposer = forwardRef<NoteComposerHandle, NoteComposerProps>(
  function NoteComposer(
    {
      draftPosition, places, draft, drafts, onChange, onSwitch, onDiscard, onSave, pending,
      onCloseInline, inlineChanged, saveEmphasis, onActivate, onCollapse, compact, onExpand, fullscreen, onFullscreen, listPage, indexExpanded, autoFocus,
      allLabels, onCreateLabel, onAttachFile, onUploadChange,
    },
    ref,
  ) {
    const { title, content, color, pinned, labels } = draft
    const markdown = useEditorMarkdown(draft)
    const page = fullscreen || listPage
    const inline = Boolean(onCloseInline)
    const hasDraft = hasCardContent(draft)
    const [format, setFormat] = useState<EditorFormat>()
    const [formatBarOpen, setFormatBarOpen] = useState(false)
    const busy = pending !== null
    const [focusOnMount, setFocusOnMount] = useState(autoFocus)
    const scroll = useRef<HTMLDivElement>(null)
    const containerRef = useRef<HTMLDivElement>(null)
    const overflowTrigger = useRef<HTMLElement | null>(null)
    const [popover, setPopover] = useCardPopover<Popover>(containerRef, overflowTrigger)
    const [historyVisible, setHistoryVisible] = useState(false)
    useLayoutEffect(() => {
      if (popover !== 'labels') overflowTrigger.current = null
    }, [popover])
    const editorRef = useRef<NoteEditorHandle>(null)

    const [resume] = useState(() => draftPosition == null ? undefined : places.read(draftPosition))
    const rememberPlace = useRef<() => void>(undefined)
    useLayoutEffect(() => {
      const editor = containerRef.current
      const history = editor?.closest('.cn-main')
      if (!inline || !editor || !history) return
      // Reflow can move a card to another row. Don't scroll away from a
      // paragraph in view when the editor grows or Markdown finishes mounting.
      const observer = new ResizeObserver(() => {
        if (!editor.contains(document.activeElement)) return
        const card = editor.getBoundingClientRect()
        const pane = history.getBoundingClientRect()
        if (card.bottom < pane.top || card.top > pane.bottom) {
          editor.scrollIntoView({ block: 'nearest' })
        }
      })
      observer.observe(history)
      observer.observe(editor)
      return () => observer.disconnect()
    }, [inline])

    useLayoutEffect(() => {
      const body = scroll.current
      if (!body || draftPosition == null) return
      const remember = () => {
        places.save(draftPosition, {
          scroll: body.scrollTop,
          selection: editorRef.current?.selection(),
        })
      }
      rememberPlace.current = remember
      window.addEventListener('pagehide', remember)
      window.addEventListener('blur', remember)
      return () => {
        remember()
        rememberPlace.current = undefined
        window.removeEventListener('pagehide', remember)
        window.removeEventListener('blur', remember)
      }
    }, [draftPosition, places, compact])

    const focus = () => {
      if (compact && !page) {
        if (hasDraft) requestAnimationFrame(() => editorRef.current?.focus())
        else setFocusOnMount(true)
        onExpand()
      } else {
        editorRef.current?.focus()
      }
    }

    useImperativeHandle(ref, () => ({ focus }))

    useEffect(() => {
      if (compact && !page) {
        // Clearing a search can expand the card without leaving the search field.
        if (!hasDraft) setFocusOnMount(false)
        setPopover(null)
      }
    }, [compact, hasDraft, page, setPopover])

    const toggleTasks = () => {
      editorRef.current?.exec('task')
      editorRef.current?.focus()
    }
    const inTask = Boolean(format?.marks.includes('task'))

    const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
      if (isComposing(event.nativeEvent) || isEditorMenuTarget(event.target)) return
      if (inline && event.currentTarget === event.target && (event.key === 'F2' || event.key === 'Enter')) {
        event.preventDefault()
        event.stopPropagation()
        if (!busy) focus()
        return
      }
      if (event.key === 'Escape' && !popover) {
        if (event.target instanceof Element && event.target.closest('.cn-outline, .cn-format-bar')) return
        event.preventDefault()
        event.stopPropagation()
        if (busy) return
        if (onCloseInline) onCloseInline()
        else if (fullscreen) {
          rememberPlace.current?.()
          onFullscreen(false)
        } else if (event.target instanceof HTMLElement) event.target.blur()
        return
      }
      const primary = hasPrimaryModifier(event.nativeEvent)
      if (isTaskShortcut(event.nativeEvent)) {
        event.preventDefault()
        event.stopPropagation()
        toggleTasks()
      }
      if ((event.altKey && event.code === 'F10') || (primary && event.altKey && event.code === 'KeyT')) {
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
      editor: editorRef, disabled: busy, onAttachFile,
      onBusy(uploading) {
        restoreAfterUpload.current = !uploading
        onUploadChange(uploading)
      },
    })

    if (compact && !page && !hasDraft) {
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
    const removeFromCard = (patch: Partial<SaveNotePayload>) => {
      // The remove button unmounts. Keep Esc and save on this card.
      if (inline) containerRef.current?.focus({ preventScroll: true })
      onChange(patch)
    }
    const chips = (labels.length > 0 || !page) && (
      <LabelStrip labels={labels} document={page}
        onRemove={listPage ? undefined : label => removeFromCard({ labels: labels.filter(l => l !== label) })}
        onPick={page ? undefined : trigger => {
          overflowTrigger.current = trigger
          setPopover('labels')
        }} />
    )
    const summaries = popover === 'drafts' ? draftSummaries([draft, ...drafts]) : []
    const draftPicker = drafts.length > 0 && (
      <div className="cn-popover-anchor cn-composer-drafts">
        <Button variant="ghost" size="icon" aria-label="切换草稿"
          title="切换草稿" onClick={() => setPopover(popover === 'drafts' ? null : 'drafts')}
          aria-expanded={popover === 'drafts'}>
          <Layers />
        </Button>
        {popover === 'drafts' && (
          <div className="cn-popover">
            {hasDraft && (
              <div className="cn-popover-title">当前 · {summaries[0]}</div>
            )}
            {drafts.map((item, index) => (
              <button key={index} className="cn-menu-item" type="button" onClick={() => {
                setPopover(null)
                onSwitch(index)
              }}>
                <span title={item.title.trim() || item.content.slice(0, 120)}>{summaries[index + 1]}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    )
    const saveLabel = saveEmphasis ? draft.path ? '保存修改' : '保存新稿' : '保存'
    const saveButton = (
      <Button size="sm" variant={saveEmphasis === 'secondary' ? 'outline' : 'default'}
        disabled={!hasDraft || busy} title={formatShortcut(saveLabel + ' (⌘Enter)')} onClick={() => onSave()}>
        {pending === 'upload' ? '添加中…' : pending === 'save' ? '保存中…' : saveLabel}
      </Button>
    )

    return (
      <div
        className={`cn-composer-wrap${page ? ' is-page' : ''}${inline ? ' is-inline' : ''}`}
        data-note-id={inline ? draft.id : undefined}
        data-expanded={inline || undefined}
        tabIndex={inline ? -1 : undefined}
        role={inline ? 'group' : undefined}
        aria-label={inline ? '原地编辑笔记' : undefined}
        data-stack={compact ? 0 : Math.min(drafts.length, 2)}
        data-collapsed={compact && !page}
        onFocusCapture={onActivate}
        onPointerDownCapture={onActivate}
        ref={containerRef}
        onKeyDownCapture={handleKeyDown}
        onPasteCapture={files.onPaste}
        onDragOverCapture={files.onDragOver}
        onDropCapture={files.onDrop}
        aria-busy={busy}
      >
        {files.inputs}
        {compact && !page && (
          <button type="button" className="cn-composer-collapsed" onClick={focus} aria-label="展开草稿">
            <strong>草稿 · 待保存</strong>
            <span>{title.trim() || stripMarkdownSyntax(content).slice(0, 100) || '图片'}</span>
            展开
          </button>
        )}

        <div
          className={page ? 'cn-composer-expanded cn-editor-page' : 'cn-composer-expanded'}
          inert={busy || (compact && !page)}
          style={page ? undefined : { backgroundColor: getNoteSurface(color) }}
        >
          <div className={page ? 'cn-note-toolbar cn-document-header' : 'cn-note-toolbar cn-composer-tools'}>
            {page ? (
              <DocumentInfo name={title.trim() || draft.path?.split('/').pop() || ''} color={color}
                collapseName={listPage && indexExpanded && Boolean(title.trim())}
                path={draft.path} status={pending === 'save' ? '保存中…' : hasDraft ? '草稿 · 待保存' : '卡片草稿'} />
            ) : (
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
                {formatBarOpen && hasDraft && <span className="cn-document-state">草稿 · 待保存</span>}
                {pinned && (
                  <Button variant="ghost" size="icon" title="取消置顶" aria-label="取消置顶" aria-pressed className="is-pinned"
                    onClick={() => onChange({ pinned: false })}>
                    <Pin />
                  </Button>
                )}
              </div>
            )}
            <div className={page ? 'cn-note-toolbar-actions cn-document-actions' : 'cn-note-toolbar-actions'}>
              {page && !listPage && (
                <>
                  <Button variant="ghost" size="icon" className={pinned ? 'is-pinned' : ''} aria-pressed={pinned}
                    title={pinned ? '取消置顶' : '置顶'} aria-label={pinned ? '取消置顶' : '置顶'}
                    onClick={() => onChange({ pinned: !pinned, archived: false })}>
                    <Pin />
                  </Button>
                  {labelPicker}
                  {draftPicker}
                </>
              )}
              {onCollapse && (
                <Button variant="ghost" size="icon" title="暂时收起" aria-label="暂时收起"
                  onClick={() => {
                    rememberPlace.current?.()
                    onCollapse()
                  }}><ChevronUp /></Button>
              )}
              {listPage ? (
                <Button variant="ghost" size="sm" disabled={busy} onClick={onDiscard}>放弃修改</Button>
              ) : (
                <div className="cn-popover-anchor cn-composer-more">
                  <Button variant="ghost" size="icon" title="更多" aria-label="更多" aria-expanded={Boolean(popover && ['more', 'color'].includes(popover))}
                    onClick={() => setPopover(popover === 'more' ? null : 'more')}>
                    <Ellipsis />
                  </Button>
                  {popover === 'more' && (
                    <div className="cn-popover">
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
                          <button className="cn-menu-item" type="button" onClick={() => {
                            setFormatBarOpen(!formatBarOpen)
                            setPopover(null)
                            focus()
                          }}>
                            <Baseline size={16} />{formatBarOpen ? '隐藏格式栏' : '显示格式栏'}
                          </button>
                        </>
                      )}
                      {!page && !pinned && (
                        <button className="cn-menu-item" type="button" onClick={() => {
                          onChange({ pinned: true, archived: false })
                          setPopover(null)
                        }}>
                          <Pin size={16} />置顶
                        </button>
                      )}
                      <button className="cn-menu-item" type="button" onClick={() => setPopover('color')}>
                        <Palette size={16} />背景色
                      </button>
                      {hasDraft && (
                        <>
                          <button className="cn-menu-item" type="button" onClick={() => {
                            setPopover(null)
                            onSave(false, !draft.archived)
                          }}>
                            {draft.archived ? <ArchiveRestore size={16} /> : <Archive size={16} />}
                            {draft.archived ? '保存并取消归档' : '保存并归档'}
                          </button>
                          <button className="cn-menu-item cn-danger-text" type="button" onClick={() => {
                            setPopover(null)
                            onDiscard()
                          }}>
                            <X size={16} />放弃修改
                          </button>
                        </>
                      )}
                    </div>
                  )}
                  {popover === 'color' && (
                    <ColorPalettePopover currentColor={color} onSelect={(next) => {
                      onChange({ color: next })
                      setPopover(null)
                    }} />
                  )}
                </div>
              )}
              {!listPage && (
                <Button variant="ghost" size="icon" title={fullscreen ? '缩小' : '放大'}
                  aria-label={fullscreen ? '缩小' : '放大'}
                  onClick={() => {
                    rememberPlace.current?.()
                    onFullscreen(!fullscreen)
                    focus()
                  }}>
                  {fullscreen ? <Minimize /> : <Maximize />}
                </Button>
              )}
              {page && saveButton}
            </div>
          </div>

          {(page || formatBarOpen) && (
            <DocumentToolbar editor={editorRef} format={format} onHistoryVisible={setHistoryVisible}
              onImage={files.onImage} onFile={files.onFile} />
          )}

          <div className="cn-document">
            {page && <DocumentRail scroll={scroll} />}
            <div ref={scroll} className="cn-composer-body"
              onFocusCapture={event => {
                if (inline && event.target.matches('.cn-note-title-input')) {
                  event.target.scrollIntoView({ block: 'nearest' })
                }
              }} onClick={(event) => {
              if (event.target === event.currentTarget) editorRef.current?.focus('end')
            }}>
              {(page || inline || title) && (
                <DocumentTitle title={title} onChange={next => onChange({ title: next })} onEnter={() => editorRef.current?.focus('start')} />
              )}
              {page && chips}
              <NoteMilkdown
                ref={editorRef}
                insert={files}
                onFormatChange={setFormat}
                notePath={draft.path}
                initialValue={draft.images.length ? markdown.content : content}
                placeholder="记录此刻的想法…"
                autoFocus={focusOnMount}
                resume={resume}
                onChange={(value) => onChange({ content: value, images: markdown.images, isChecklist: false })}
              />
              <NoteImages images={markdown.images} onRemove={images => removeFromCard({ images })} />
            </div>
            {page && <DocumentStatus content={content} />}
          </div>
          {inline && <CardLinks title={title} content={content} />}
          {!page && (
            <div className="cn-composer-footer">
              {labelPicker}{chips}
              {onCloseInline ? (
                <Button variant="ghost" size="sm" title={inlineChanged ? '收起并保留草稿 (Esc)' : '取消编辑 (Esc)'}
                  onClick={onCloseInline}>{inlineChanged ? '收起' : '取消'}</Button>
              ) : draftPicker}
              {saveButton}
            </div>
          )}
        </div>
      </div>
    )
  },
)
