import { Attachment } from './ImagePreview'
import { CardLinks } from './CardLinks'
import type { useCardDrafts } from '../hooks/useCardDrafts'
import { DocumentRail } from './DocumentRail'
import { DocumentInfo, DocumentStatus, DocumentTitle, DocumentToolbar } from './DocumentToolbar'
import {
  Archive,
  ArchiveRestore,
  Baseline,
  CheckSquare,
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
  type ClipboardEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react'
import {
  getNoteSurface,
  hasCardContent,
} from '../lib/notes'
import { useCardPopover } from '../hooks/usePopover'
import { focusToolbarFirstButton, formatShortcut, hasPrimaryModifier, isComposing, isEditorMenuTarget, isTaskShortcut } from '../lib/shortcuts'
import type { SaveNotePayload } from '../types/note'
import { FormatBar } from './FormatBar'
import { NoteMilkdown, type EditorFormat, type NoteEditorHandle } from './NoteMilkdown'
import { ColorPalettePopover, LabelPickerPopover } from './NotePopovers'
import { Badge } from './ui/badge'
import { Button } from './ui/button'

export interface NoteComposerHandle {
  focus: () => void
}

interface NoteComposerProps {
  draftPosition?: number
  places: ReturnType<typeof useCardDrafts>['places']
  draft: SaveNotePayload
  drafts: SaveNotePayload[]
  onChange: (patch: Partial<SaveNotePayload>) => void
  onSwitch: (index: number) => void
  onDiscard: () => void
  onCloseInline?: () => void
  onSave: (nextBlank?: boolean, archive?: boolean) => void
  pending: 'save' | 'upload' | 'blocked' | null
  compact: boolean
  onExpand: () => void
  fullscreen: boolean
  onFullscreen: (value: boolean) => void
  listPage?: boolean
  autoFocus: boolean
  allLabels: string[]
  onCreateLabel: (label: string) => Promise<void>
  onAttachImage: (file: File) => Promise<string | null>
  onAttachFile: (file: File) => Promise<string | null>
  onUploadChange: (uploading: boolean) => void
}

type Popover = 'color' | 'more' | 'labels' | 'drafts'

export const NoteComposer = forwardRef<NoteComposerHandle, NoteComposerProps>(
  function NoteComposer(
    {
      draftPosition, places, draft, drafts, onChange, onSwitch, onDiscard, onSave, pending,
      onCloseInline, compact, onExpand, fullscreen, onFullscreen, listPage, autoFocus,
      allLabels, onCreateLabel, onAttachImage, onAttachFile, onUploadChange,
    },
    ref,
  ) {
    const { title, content, color, pinned, labels, images } = draft
    const page = fullscreen || listPage
    const inline = Boolean(onCloseInline)
    const hasDraft = hasCardContent(draft)
    const [format, setFormat] = useState<EditorFormat>()
    const [formatBarOpen, setFormatBarOpen] = useState(false)
    const busy = pending !== null
    const [focusOnMount, setFocusOnMount] = useState(autoFocus)
    const scroll = useRef<HTMLDivElement>(null)
    const containerRef = useRef<HTMLDivElement>(null)
    const [popover, setPopover] = useCardPopover<Popover>(containerRef)
    const imageInput = useRef<HTMLInputElement>(null)
    const fileInput = useRef<HTMLInputElement>(null)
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
        setFocusOnMount(true)
        onExpand()
      } else {
        editorRef.current?.focus()
      }
    }

    useImperativeHandle(ref, () => ({ focus }))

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
      if (inline && event.currentTarget === event.target && (event.key === 'F2' || event.key === 'Enter')) {
        event.preventDefault()
        event.stopPropagation()
        if (!busy) focus()
        return
      }
      if (event.key === 'Escape' && !popover) {
        if (event.target instanceof Element && event.target.closest('.cn-outline')) return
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

    const attach = async (files: File[], asImage: boolean) => {
      if (!files.length || busy) return
      onUploadChange(true)
      try {
        if (asImage) {
          const uploaded: string[] = []
          for (const file of files) {
            const path = await onAttachImage(file)
            if (path) uploaded.push(path)
          }
          if (uploaded.length && containerRef.current) onChange({ images: [...images, ...uploaded] })
        } else {
          const file = files[0]
          const href = await onAttachFile(file)
          if (!href || !containerRef.current) return
          const name = file.name.replace(/[\r\n]/g, ' ')
          editorRef.current?.insertLink(name, href)
        }
      } finally {
        onUploadChange(false)
        requestAnimationFrame(() => {
          if (containerRef.current && document.activeElement === document.body) focus()
        })
      }
    }

    const pasteImages = (event: ClipboardEvent) => {
      const files = Array.from(event.clipboardData.files).filter((file) => file.type.startsWith('image/'))
      if (files.length) {
        event.preventDefault()
        event.stopPropagation()
        void attach(files, true)
      }
    }

    if (compact && !page) {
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
      <div className="cn-composer-chips">
        {labels.map((label) => (
          <Badge key={label} variant="secondary" className="cn-chip" title={label}>
            <span>{label}</span>
            {!listPage && (
              <button type="button" className="cn-chip-remove" aria-label={`移除标签 ${label}`}
                onClick={() => removeFromCard({ labels: labels.filter((l) => l !== label) })}>
                <X size={11} />
              </button>
            )}
          </Badge>
        ))}
      </div>
    )
    const attachments = images.length > 0 && (
      <div className={inline ? 'cn-card-images' : 'cn-note-images'}>
        {images.map((src, idx) => (
          <div key={src + idx} className="cn-note-image-wrap">
            <Attachment src={src} card={inline} />
            <button
              type="button"
              className="cn-image-remove"
              onClick={() => removeFromCard({ images: images.filter((_, i) => i !== idx) })}
              title="移除图片"
              aria-label="移除图片"
            >
              <X size={13} />
            </button>
          </div>
        ))}
      </div>
    )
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
              <div className="cn-popover-title">当前 · {title.trim() || content.trim() || '图片'}</div>
            )}
            {drafts.map((item, index) => (
              <button key={index} className="cn-menu-item" type="button" onClick={() => {
                setPopover(null)
                onSwitch(index)
              }}>
                <span>{item.title.trim() || item.content.trim() || '图片'}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    )
    const saveButton = (
      <Button size="sm" disabled={!hasDraft || busy} title={formatShortcut('保存 (⌘Enter)')} onClick={() => onSave()}>
        {pending === 'upload' ? '添加中…' : pending === 'save' ? '保存中…' : '保存'}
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
        data-stack={Math.min(drafts.length, 2)}
        ref={containerRef}
        onKeyDownCapture={handleKeyDown}
        onPasteCapture={pasteImages}
        aria-busy={busy}
      >
        <input
          ref={imageInput}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(event) => {
            void attach(Array.from(event.target.files ?? []), true)
            event.target.value = ''
          }}
        />
        <input
          ref={fileInput}
          type="file"
          hidden
          onChange={(event) => {
            void attach(Array.from(event.target.files ?? []), false)
            event.target.value = ''
          }}
        />

        <div
          className={page ? 'cn-composer-expanded cn-editor-page' : 'cn-composer-expanded'}
          inert={busy}
          style={page ? undefined : { backgroundColor: getNoteSurface(color) }}
        >
          {inline && attachments}
          <div className={page ? 'cn-note-toolbar cn-document-header' : 'cn-note-toolbar cn-composer-tools'}>
            {page ? (
              <DocumentInfo name={title.trim() || draft.path?.split('/').pop() || ''} color={color}
                path={draft.path} status={pending === 'save' ? '保存中…' : hasDraft ? '草稿 · 待保存' : '卡片草稿'} />
            ) : (
              <div className="cn-note-toolbar-actions">
                <Button variant="ghost" size="icon" title="添加图片" aria-label="添加图片" onClick={() => imageInput.current?.click()}>
                  <ImageIcon />
                </Button>
                <Button variant="ghost" size="icon" title="任务列表" aria-label="任务列表"
                  aria-pressed={inTask} className={inTask ? 'is-active' : ''} disabled={format?.inCode}
                  onMouseDown={event => event.preventDefault()} onClick={toggleTasks}>
                  <CheckSquare />
                </Button>
                <Button variant="ghost" size="icon" title="添加附件" aria-label="添加附件" onClick={() => fileInput.current?.click()}>
                  <Paperclip />
                </Button>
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
                          <div className="cn-composer-history">
                            <Button variant="ghost" size="icon" title="撤销" aria-label="撤销" disabled={!format?.canUndo} onClick={() => editorRef.current?.undo()}>
                              <Undo2 />
                            </Button>
                            <Button variant="ghost" size="icon" title="重做" aria-label="重做" disabled={!format?.canRedo} onClick={() => editorRef.current?.redo()}>
                              <Redo2 />
                            </Button>
                          </div>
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

          {page ? (
            <DocumentToolbar editor={editorRef} format={format}
              onImage={() => imageInput.current?.click()} onFile={() => fileInput.current?.click()} />
          ) : formatBarOpen && (
            <FormatBar inCode={format?.inCode} onAction={(action) => editorRef.current?.exec(action)} />
          )}

          <div className="cn-document">
            {page && <DocumentRail scroll={scroll} />}
            <div ref={scroll} className="cn-composer-body"
              onFocusCapture={event => {
                if (inline && event.target.matches('.cn-note-title-input')) {
                  event.target.scrollIntoView({ block: 'nearest' })
                }
              }} onClick={(event) => {
              if (event.target === event.currentTarget) focus()
            }}>
              {(page || inline || title) && (
                <DocumentTitle title={title} onChange={next => onChange({ title: next })} onEnter={focus} />
              )}
              {page && chips}
              {!inline && attachments}
              <NoteMilkdown
                ref={editorRef}
                onFormatChange={setFormat}
                notePath={draft.path}
                initialValue={content}
                placeholder="记录此刻的想法…"
                autoFocus={focusOnMount}
                resume={resume}
                onChange={(value) => onChange({ content: value, isChecklist: false })}
              />
            </div>
            {page && <DocumentStatus content={content} />}
          </div>
          {inline && <CardLinks title={title} content={content} />}
          {!page && (
            <div className="cn-composer-footer">
              {labelPicker}{chips}
              {onCloseInline ? (
                <Button variant="ghost" size="sm" title="取消编辑，保留草稿 (Esc)" onClick={onCloseInline}>取消</Button>
              ) : draftPicker}
              {saveButton}
            </div>
          )}
        </div>
      </div>
    )
  },
)
