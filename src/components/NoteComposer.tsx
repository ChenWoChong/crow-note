import { Attachment } from './ImagePreview'
import type { useCardDrafts } from '../hooks/useCardDrafts'
import { DocumentRail } from './DocumentRail'
import {
  Archive,
  ArchiveRestore,
  Baseline,
  Bell,
  CheckSquare,
  Clock,
  Ellipsis,
  Image as ImageIcon,
  Layers,
  Maximize,
  Minimize,
  Palette,
  Paperclip,
  Pin,
  Plus,
  Redo2,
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
  checklistToMarkdown,
  formatReminderDisplay,
  getNoteSurface,
  hasCardContent,
  isReminderOverdue,
  markdownToChecklist,
} from '../lib/notes'
import { focusToolbarFirstButton, hasPrimaryModifier } from '../lib/shortcuts'
import type { SaveNotePayload } from '../types/note'
import { ChecklistEditor } from './ChecklistEditor'
import { FormatBar } from './FormatBar'
import { NoteMilkdown, type NoteEditorHandle } from './NoteMilkdown'
import { ColorPalettePopover, LabelPickerPopover, ReminderPopover } from './NotePopovers'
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
  onSave: (nextBlank?: boolean, archive?: boolean) => void
  saving: boolean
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
  onBusyChange: (busy: boolean) => void
}

type Popover = 'color' | 'reminder' | 'more' | 'labels' | 'drafts'

export const NoteComposer = forwardRef<NoteComposerHandle, NoteComposerProps>(
  function NoteComposer(
    {
      draftPosition, places, draft, drafts, onChange, onSwitch, onDiscard, onSave, saving,
      compact, onExpand, fullscreen, onFullscreen, listPage, autoFocus,
      allLabels, onCreateLabel, onAttachImage, onAttachFile, onBusyChange,
    },
    ref,
  ) {
    const { title, content, color, pinned, isChecklist, reminder, labels, images } = draft
    const page = fullscreen || listPage
    const hasDraft = hasCardContent(draft)
    const draftCount = drafts.length + Number(hasDraft)
    const [popover, setPopover] = useState<Popover | null>(null)
    const [formatBarOpen, setFormatBarOpen] = useState(false)
    const [busy, setBusy] = useState(false)
    const [focusOnMount, setFocusOnMount] = useState(autoFocus)
    const scroll = useRef<HTMLDivElement>(null)
    const containerRef = useRef<HTMLDivElement>(null)
    const imageInput = useRef<HTMLInputElement>(null)
    const fileInput = useRef<HTMLInputElement>(null)
    const editorRef = useRef<NoteEditorHandle>(null)

    const [resume] = useState(() => draftPosition == null ? undefined : places.read(draftPosition))
    const row = useRef(resume?.row)
    useLayoutEffect(() => {
      const body = scroll.current
      if (!body || draftPosition == null) return
      const remember = () => {
        const input = row.current == null ? null : body.querySelectorAll<HTMLInputElement>('.cn-checklist-input')[row.current]
        const completed = body.querySelector('.cn-checklist-completed-toggle')
        places.save(draftPosition, {
          scroll: body.scrollTop,
          selection: input ? { anchor: input.selectionStart ?? 0, head: input.selectionEnd ?? 0 }
            : editorRef.current?.selection(),
          row: input ? row.current : undefined,
          completedOpen: completed?.getAttribute('aria-expanded') !== 'false',
        })
      }
      window.addEventListener('pagehide', remember)
      window.addEventListener('blur', remember)
      return () => {
        remember()
        window.removeEventListener('pagehide', remember)
        window.removeEventListener('blur', remember)
      }
    }, [draftPosition, places, compact])

    const focus = () => {
      if (compact && !page) {
        setFocusOnMount(true)
        onExpand()
      } else if (isChecklist) {
        containerRef.current?.querySelector<HTMLInputElement>('.cn-checklist-add-row input')?.focus()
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
    }, [compact, page])

    useEffect(() => {
      if (!popover) return
      const closeOutside = (event: Event) => {
        if (event.target instanceof Element && !event.target.closest('.cn-composer-wrap .cn-popover-anchor:has(.cn-popover)')) {
          setPopover(null)
        }
      }
      const closeOnEscape = (event: KeyboardEvent) => {
        if (event.key !== 'Escape' || event.isComposing) return
        event.preventDefault()
        event.stopPropagation()
        setPopover(null)
      }
      document.addEventListener('mousedown', closeOutside)
      document.addEventListener('focusin', closeOutside)
      document.addEventListener('keydown', closeOnEscape, true)
      return () => {
        document.removeEventListener('mousedown', closeOutside)
        document.removeEventListener('focusin', closeOutside)
        document.removeEventListener('keydown', closeOnEscape, true)
      }
    }, [popover])

    const toggleChecklist = () => {
      onChange({
        content: isChecklist ? checklistToMarkdown(content) : markdownToChecklist(content),
        isChecklist: !isChecklist,
      })
      setFocusOnMount(true)
      setPopover(null)
    }

    const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
      if (event.nativeEvent.isComposing) return
      if (event.key === 'Escape' && !popover) {
        if (event.target instanceof Element && event.target.closest('.cn-outline')) return
        event.preventDefault()
        event.stopPropagation()
        if (fullscreen) onFullscreen(false)
        else if (event.target instanceof HTMLElement) event.target.blur()
        return
      }
      const primary = hasPrimaryModifier(event.nativeEvent)
      if (primary && event.shiftKey && !event.altKey && ['Digit8', 'Digit9'].includes(event.code)) {
        event.preventDefault()
        event.stopPropagation()
        toggleChecklist()
      }
      if ((event.altKey && event.code === 'F10') || (primary && event.altKey && event.code === 'KeyT')) {
        event.preventDefault()
        event.stopPropagation()
        focusToolbarFirstButton(containerRef.current)
      }
    }

    const attach = async (files: File[], asImage: boolean) => {
      if (!files.length || busy || saving) return
      setBusy(true)
      onBusyChange(true)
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
          if (isChecklist) {
            const label = name.replace(/[\\[\]]/g, '\\$&')
            onChange({ content: [content, `- [ ] [${label}](${href})`].filter(Boolean).join('\n') })
          } else {
            editorRef.current?.insertLink(name, href)
          }
        }
      } finally {
        setBusy(false)
        onBusyChange(false)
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

    return (
      <div
        className={`cn-composer-wrap${page ? ' is-page' : ''}`}
        data-stack={Math.min(drafts.length, 2)}
        ref={containerRef}
        onKeyDownCapture={handleKeyDown}
        onPasteCapture={pasteImages}
        aria-busy={saving || busy}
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
          className="cn-composer-expanded"
          inert={saving || busy}
          style={{ backgroundColor: getNoteSurface(color) }}
        >
          <div className="cn-note-toolbar cn-composer-tools">
            <div className="cn-note-toolbar-actions">
              <Button variant="ghost" size="icon" title="添加图片" aria-label="添加图片" onClick={() => imageInput.current?.click()}>
                <ImageIcon />
              </Button>
              <Button variant="ghost" size="icon" title={isChecklist ? '隐藏复选框' : '显示复选框'}
                aria-label="切换清单" aria-pressed={isChecklist} className={isChecklist ? 'is-active' : ''}
                onClick={toggleChecklist}>
                <CheckSquare />
              </Button>
              <Button variant="ghost" size="icon" title="添加附件" aria-label="添加附件" onClick={() => fileInput.current?.click()}>
                <Paperclip />
              </Button>
              {pinned && (
                <Button variant="ghost" size="icon" title="取消置顶" aria-label="取消置顶" className="is-pinned"
                  onClick={() => onChange({ pinned: false })}>
                  <Pin />
                </Button>
              )}
            </div>
            <div className="cn-note-toolbar-actions">
              <div className="cn-popover-anchor cn-composer-more">
                <Button variant="ghost" size="icon" title="更多" aria-label="更多" aria-expanded={Boolean(popover && ['more', 'color', 'reminder'].includes(popover))}
                  onClick={() => setPopover(popover === 'more' ? null : 'more')}>
                  <Ellipsis />
                </Button>
                {popover === 'more' && (
                  <div className="cn-popover">
                    {!isChecklist && (
                      <>
                        <div className="cn-composer-history">
                          <Button variant="ghost" size="icon" title="撤销" aria-label="撤销" onClick={() => editorRef.current?.undo()}>
                            <Undo2 />
                          </Button>
                          <Button variant="ghost" size="icon" title="重做" aria-label="重做" onClick={() => editorRef.current?.redo()}>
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
                    <button className="cn-menu-item" type="button" onClick={() => {
                      onChange({ pinned: !pinned, archived: false })
                      setPopover(null)
                    }}>
                      <Pin size={16} />{pinned ? '取消置顶' : '置顶记事'}
                    </button>
                    <button className="cn-menu-item" type="button" onClick={() => setPopover('color')}>
                      <Palette size={16} />背景选项
                    </button>
                    <button className="cn-menu-item" type="button" onClick={() => setPopover('reminder')}>
                      <Bell size={16} />提醒我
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
                {popover === 'reminder' && (
                  <ReminderPopover reminder={reminder} onChange={(value) => onChange({ reminder: value })}
                    onClose={() => setPopover(null)} />
                )}
              </div>
              {!listPage && (
                <Button variant="ghost" size="icon" title={fullscreen ? '缩小' : '放大'}
                  aria-label={fullscreen ? '缩小' : '放大'}
                  onClick={() => {
                    onFullscreen(!fullscreen)
                    focus()
                  }}>
                  {fullscreen ? <Minimize /> : <Maximize />}
                </Button>
              )}
            </div>
          </div>

          {!isChecklist && formatBarOpen && (
            <FormatBar onAction={(action) => editorRef.current?.exec(action)} />
          )}

          <div className="cn-document">
            {page && !isChecklist && <DocumentRail scroll={scroll} />}
            <div ref={scroll} className="cn-composer-body"
              onFocusCapture={event => {
                if (event.target.matches('.cn-checklist-input')) {
                  row.current = Array.from(event.currentTarget.querySelectorAll('.cn-checklist-input')).indexOf(event.target)
                }
              }} onClick={(event) => {
              if (event.target === event.currentTarget) focus()
            }}>
              {(page || title) && (
                <input
                  type="text"
                  className="cn-note-title-input"
                  aria-label="标题"
                  placeholder="标题"
                  value={title}
                  onChange={(event) => onChange({ title: event.target.value })}
                  onKeyDown={(event) => {
                    if (!event.nativeEvent.isComposing && event.key === 'Enter' && !hasPrimaryModifier(event.nativeEvent)) {
                      event.preventDefault()
                      focus()
                    }
                  }}
                />
              )}
              {images.length > 0 && (
                <div className="cn-note-images">
                  {images.map((src, idx) => (
                    <div key={src + idx} className="cn-note-image-wrap">
                      <Attachment src={src} />
                      <button
                        type="button"
                        className="cn-image-remove"
                        onClick={() => onChange({ images: images.filter((_, i) => i !== idx) })}
                        title="移除图片"
                        aria-label="移除图片"
                      >
                        <X size={13} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
              {isChecklist ? (
                <ChecklistEditor value={content} autoFocusNew={focusOnMount} resume={resume}
                  onChange={(value) => onChange({ content: value })} />
              ) : (
                <NoteMilkdown
                  ref={editorRef}
                  notePath={draft.path}
                  initialValue={content}
                  placeholder="记录此刻的想法…"
                  autoFocus={focusOnMount}
                  resume={resume}
                  onChange={(value) => onChange({ content: value })}
                />
              )}
            </div>
          </div>
          <div className="cn-composer-footer">
            <div className="cn-popover-anchor">
              <Button variant="outline" size="sm" onClick={() => setPopover(popover === 'labels' ? null : 'labels')}
                aria-expanded={popover === 'labels'}>
                <Plus />添加标签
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

            <div className="cn-composer-chips">
              {reminder && (
                <Badge variant={isReminderOverdue(reminder) ? 'destructive' : 'warning'}
                  className="cn-chip cn-chip--reminder" title={reminder}>
                  <Clock size={12} />
                  <span>{formatReminderDisplay(reminder)}</span>
                  <button type="button" className="cn-chip-remove" onClick={() => onChange({ reminder: null })} aria-label="移除提醒">
                    <X size={11} />
                  </button>
                </Badge>
              )}
              {labels.map((label) => (
                <Badge key={label} variant="secondary" className="cn-chip">
                  <span>{label}</span>
                  <button type="button" className="cn-chip-remove" aria-label={`移除标签 ${label}`}
                    onClick={() => onChange({ labels: labels.filter((l) => l !== label) })}>
                    <X size={11} />
                  </button>
                </Badge>
              ))}
            </div>
            {draftCount > 0 && (
              <div className="cn-popover-anchor cn-composer-drafts">
                <Button variant="ghost" size="sm" onClick={() => setPopover(popover === 'drafts' ? null : 'drafts')}
                  aria-expanded={popover === 'drafts'}>
                  <Layers />{listPage ? '卡片草稿 · 需保存' : draftCount + ' 张草稿'}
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
                    {hasDraft && (
                      <button type="button" className="cn-menu-item cn-danger-text" onClick={() => {
                        setPopover(null)
                        onDiscard()
                      }}>
                        放弃修改
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
            <Button size="sm" disabled={!hasDraft || busy || saving} title="保存 (⌘Enter)" onClick={() => onSave()}>
              {busy ? '添加中…' : saving ? '保存中…' : '保存'}
            </Button>
          </div>
        </div>
      </div>
    )
  },
)
