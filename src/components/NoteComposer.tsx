import { Attachment } from './ImagePreview'
import type { useCardDrafts } from '../hooks/useCardDrafts'
import { DocumentRail } from './DocumentRail'
import { DocumentInfo, DocumentStatus, DocumentTitle, DocumentToolbar } from './DocumentToolbar'
import {
  CirclePlus,
  Bell,
  CheckSquare,
  Clock,
  Ellipsis,
  Image as ImageIcon,
  Maximize,
  Minimize,
  Palette,
  Paperclip,
  Pin,
  Tag,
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
import { placeCardMenu } from './placeCardMenu'
import { FormatBar } from './FormatBar'
import { NoteMilkdown, type EditorFormat, type NoteEditorHandle } from './NoteMilkdown'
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
  dirty: boolean
  onChange: (patch: Partial<SaveNotePayload>) => void
  onPause: () => void
  onOpenShortcuts: () => void
  onDiscard: () => void
  onSave: () => void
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

type Popover = 'color' | 'reminder' | 'more' | 'labels' | 'insert' | 'format'

export const NoteComposer = forwardRef<NoteComposerHandle, NoteComposerProps>(
  function NoteComposer(
    {
      draftPosition, places, draft, dirty, onChange, onPause, onDiscard, onSave, saving,
      onOpenShortcuts, compact, onExpand, fullscreen, onFullscreen, listPage, autoFocus,
      allLabels, onCreateLabel, onAttachImage, onAttachFile, onBusyChange,
    },
    ref,
  ) {
    const { title, content, color, pinned, isChecklist, reminder, labels, images } = draft
    const page = fullscreen || listPage
    const hasDraft = hasCardContent(draft)
    const editing = Boolean(draft.path)
    const action = editing ? '保存修改' : '记下'
    const canSave = hasDraft && dirty && !saving
    const [popover, setPopover] = useState<Popover | null>(null)
    const [format, setFormat] = useState<EditorFormat>()
    const [busy, setBusy] = useState(false)
    const [titleTouched, setTitleTouched] = useState(false)
    const [focusOnMount, setFocusOnMount] = useState(autoFocus)
    const scroll = useRef<HTMLDivElement>(null)
    const containerRef = useRef<HTMLDivElement>(null)
    const imageInput = useRef<HTMLInputElement>(null)
    const fileInput = useRef<HTMLInputElement>(null)
    const editorRef = useRef<NoteEditorHandle>(null)

    const [resume] = useState(() => draftPosition == null ? undefined : places.read(draftPosition))
    const row = useRef(resume?.row)
    const rememberPlace = useRef<(() => void) | null>(null)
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
      rememberPlace.current = remember
      window.addEventListener('pagehide', remember)
      window.addEventListener('blur', remember)
      return () => {
        remember()
        rememberPlace.current = null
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

    useLayoutEffect(() => {
      if (!popover || page) return
      const menu = containerRef.current?.querySelector<HTMLElement>('.cn-popover')
      const region = menu?.closest('.cn-main')
      const trigger = menu?.parentElement?.querySelector('button')
      if (menu && region && trigger) return placeCardMenu(menu, region, trigger, () => setPopover(null))
    }, [popover, page])

    useEffect(() => {
      if (!popover) return
      const closeOutside = (event: Event) => {
        if (event.target instanceof Element && !containerRef.current?.querySelector('.cn-popover-anchor:has(.cn-popover)')?.contains(event.target)) {
          setPopover(null)
        }
      }
      const closeOnEscape = (event: KeyboardEvent) => {
        if (event.key !== 'Escape' || event.isComposing) return
        event.preventDefault()
        event.stopPropagation()
        containerRef.current?.querySelector<HTMLButtonElement>('.cn-popover-anchor:has(.cn-popover) > button')?.focus({ preventScroll: true })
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
      if (event.nativeEvent.isComposing || event.target instanceof Element && event.target.closest('.cn-popover')) return
      if (event.key === 'Escape' && !popover) {
        if (event.target instanceof Element && event.target.closest('.cn-outline')) return
        event.preventDefault()
        event.stopPropagation()
        if (fullscreen) {
          rememberPlace.current?.()
          onFullscreen(false)
        }
        else if (editing && !listPage && !busy && !saving) onPause()
        else if (event.target instanceof HTMLElement) event.target.blur()
        return
      }
      const primary = hasPrimaryModifier(event.nativeEvent)
      if (primary && !event.shiftKey && !event.altKey && (event.code === 'KeyS' || event.key === 'Enter')) {
        event.preventDefault()
        event.stopPropagation()
        if (!event.repeat && canSave && !busy && !popover && !document.querySelector('dialog[open], [aria-modal="true"]')) onSave()
        return
      }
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

    const labelPicker = (
      <div className="cn-popover-anchor">
        <Button variant="ghost" size="icon" title="添加标签" aria-label="添加标签"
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
    const chips = (reminder || labels.length > 0) && (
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
    )
    const actions = (
      <div className="cn-commit-actions">
        {(editing || dirty) && (
          <Button variant="ghost" size="sm" disabled={busy || saving} onClick={onDiscard}>取消</Button>
        )}
        <Button size="sm" disabled={!canSave || busy} title={action + ' (⌘Enter)'}
          onClick={event => { if (event.detail < 2) onSave() }}>
          {busy ? '添加中…' : saving ? '保存中…' : action}
        </Button>
      </div>
    )
    const insert = (
      <div className="cn-popover-anchor">
        <Button variant="ghost" size="icon" title="插入" aria-label="插入" aria-expanded={popover === 'insert'}
          onClick={() => setPopover(popover === 'insert' ? null : 'insert')}><CirclePlus /></Button>
        {popover === 'insert' && (
          <div className="cn-popover" role="group" aria-label="插入内容">
            <button type="button" className="cn-menu-item" onClick={() => { setPopover(null); imageInput.current?.click() }}>
              <ImageIcon size={16} />添加图片
            </button>
            <button type="button" className="cn-menu-item" onClick={toggleChecklist}>
              <CheckSquare size={16} />{isChecklist ? '隐藏复选框' : '显示复选框'}
            </button>
            <button type="button" className="cn-menu-item" onClick={() => { setPopover(null); fileInput.current?.click() }}>
              <Paperclip size={16} />添加附件
            </button>
          </div>
        )}
      </div>
    )
    const formatting = !isChecklist && (
      <div className="cn-popover-anchor">
        <Button variant="ghost" size="icon" title="格式" aria-label="格式" aria-expanded={popover === 'format'}
          onClick={() => setPopover(popover === 'format' ? null : 'format')}>Aa</Button>
        {popover === 'format' && (
          <div className="cn-popover cn-card-format">
            <FormatBar canUndo={format?.canUndo} canRedo={format?.canRedo} onAction={command => {
              if (command === 'undo' || command === 'redo') editorRef.current?.[command]()
              else editorRef.current?.exec(command)
              setPopover(null)
              focus()
            }} />
          </div>
        )}
      </div>
    )
    const status = saving ? '保存中…' : dirty && editing && !hasDraft ? '内容为空，原文保留'
      : dirty ? '已暂存' : editing ? '修改笔记' : '新建笔记'

    return (
      <div
        className={`cn-composer-wrap${page ? ' is-page' : ''}`}
        data-editor={draft.path || 'new'}
        data-note-id={editing ? draft.id : undefined}
        data-dirty={dirty}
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
          className={page ? 'cn-composer-expanded cn-editor-page' : 'cn-composer-expanded'}
          inert={saving || busy}
          style={page ? undefined : { backgroundColor: getNoteSurface(color) }}
        >
          <div className={page ? 'cn-note-toolbar cn-document-header' : 'cn-note-toolbar cn-composer-tools'}>
            {page ? (
              <DocumentInfo name={title.trim() || draft.path?.split('/').pop() || ''} color={color}
                path={draft.path} status={dirty && hasDraft ? '已暂存 · 需保存' : status} />
            ) : (
              <div className="cn-card-status">
                {pinned && <Pin size={14} aria-label="已置顶" />}
                {editing && <span>修改笔记</span>}
                {dirty && <span>{status}</span>}
              </div>
            )}
            <div className={page ? 'cn-note-toolbar-actions cn-document-actions' : 'cn-note-toolbar-actions'}>
              {page && (
                <>
                  <Button variant="ghost" size="icon" className={pinned ? 'is-pinned' : ''}
                    title={pinned ? '取消置顶' : '置顶记事'} aria-label={pinned ? '取消置顶' : '置顶记事'}
                    onClick={() => onChange({ pinned: !pinned, archived: false })}>
                    <Pin />
                  </Button>
                  {labelPicker}
                </>
              )}
              <div className="cn-popover-anchor cn-composer-more">
                <Button variant="ghost" size="icon" title="更多" aria-label="更多" aria-expanded={Boolean(popover && ['more', 'color', 'reminder'].includes(popover))}
                  onClick={() => setPopover(popover === 'more' ? null : 'more')}>
                  <Ellipsis />
                </Button>
                {popover === 'more' && (
                  <div className="cn-popover">
                    {!page && (
                      <button className="cn-menu-item" type="button" onClick={() => {
                        onChange({ pinned: !pinned, archived: false })
                        setPopover(null)
                      }}>
                        <Pin size={16} />{pinned ? '取消置顶' : '置顶记事'}
                      </button>
                    )}
                    <button className="cn-menu-item" type="button" onClick={() => setPopover('reminder')}>
                      <Bell size={16} />提醒我
                    </button>
                    <button className="cn-menu-item" type="button" onClick={() => setPopover('color')}>
                      <Palette size={16} />背景选项
                    </button>
                  </div>
                )}
                {popover === 'color' && (
                  <ColorPalettePopover onBack={() => setPopover('more')} currentColor={color} onSelect={(next) => {
                    onChange({ color: next })
                    setPopover(null)
                  }} />
                )}
                {popover === 'reminder' && (
                  <ReminderPopover onBack={() => setPopover('more')} reminder={reminder} onChange={(value) => onChange({ reminder: value })}
                    onClose={() => setPopover(null)} />
                )}
              </div>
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
              {page && actions}
            </div>
          </div>

          {page ? (
            <DocumentToolbar editor={editorRef} format={format} checklist={isChecklist}
              onChecklist={toggleChecklist} onImage={() => imageInput.current?.click()} onFile={() => fileInput.current?.click()} />
          ) : null}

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
              {(page || title || titleTouched) && (
                <DocumentTitle title={title} onEnter={focus} onChange={next => {
                  setTitleTouched(true)
                  onChange({ title: next })
                }} />
              )}
              {page && chips}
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
                  onFormatChange={setFormat}
                  notePath={draft.path}
                  initialValue={content}
                  placeholder="记录此刻的想法…"
                  autoFocus={focusOnMount}
                  resume={resume}
                  onChange={(value) => onChange({ content: value })}
                />
              )}
            </div>
            {page && <DocumentStatus content={content} onOpenShortcuts={onOpenShortcuts} />}
          </div>
          {!page && (
            <>
              {chips}
              <div className="cn-composer-footer">
                <div className="cn-composer-insert">{insert}{formatting}{labelPicker}</div>
                {actions}
              </div>
            </>
          )}
        </div>
      </div>
    )
  },
)
