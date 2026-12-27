import { isComposing } from '../lib/shortcuts'
import {
  ArrowLeft, Check, ChevronRight, DropletOff, Plus, Search,
} from 'lucide-react'
import type { Note, SaveNotePayload } from '../types/note'
import { useLayoutEffect, useRef, useState } from 'react'
import { getNoteSurface, NOTE_COLORS } from '../lib/notes'
import { Button } from './ui/button'
import { Checkbox } from './ui/checkbox'

function PanelHeading({ title, onBack }: { title: string; onBack?: () => void }) {
  return (
    <div className="cn-popover-header-row">
      {onBack && (
        <Button variant="ghost" size="icon-sm" onClick={onBack} aria-label="返回">
          <ArrowLeft size={14} />
        </Button>
      )}
      <div className="cn-popover-title">{title}</div>
    </div>
  )
}

interface ColorPalettePopoverProps {
  onBack?: () => void
  currentColor: string | null
  onSelect: (colorId: string) => void
}

export function ColorPalettePopover({
  currentColor,
  onBack,
  onSelect,
}: ColorPalettePopoverProps) {
  return (
    <div
      className="cn-popover cn-color-popover"
      onClick={(event) => event.stopPropagation()}
      role="dialog"
      aria-label="背景色"
    >
      {onBack && <PanelHeading title="背景色" onBack={onBack} />}
      <div className="cn-color-grid">
        {NOTE_COLORS.map((swatch) => {
          const active = currentColor === swatch.id
          return (
            <button
              key={swatch.id}
              type="button"
              className={`cn-color-swatch ${active ? 'is-active' : ''}`}
              style={{ backgroundColor: getNoteSurface(swatch.id) }}
              title={swatch.label}
              aria-label={swatch.label}
              aria-pressed={active}
              autoFocus={active}
              onClick={() => onSelect(swatch.id)}
            >
              {swatch.id === 'default' && !active ? (
                <DropletOff size={15} className="cn-color-default-icon" />
              ) : null}
              {active ? (
                <span className="cn-color-check">
                  <Check size={12} strokeWidth={3} />
                </span>
              ) : null}
            </button>
          )
        })}
      </div>
    </div>
  )
}

interface LabelPickerPopoverProps {
  allLabels: string[]
  selectedLabels: string[]
  onToggleLabel: (label: string) => void
  onCreateAndAddLabel: (label: string) => Promise<void> | void
  onBack?: () => void
}

export function LabelPickerPopover({
  allLabels,
  selectedLabels,
  onToggleLabel,
  onCreateAndAddLabel,
  onBack,
}: LabelPickerPopoverProps) {
  const [query, setQuery] = useState('')
  const trimmed = query.trim()
  const filtered = allLabels.filter((label) =>
    label.toLowerCase().includes(trimmed.toLowerCase()),
  )
  const exactMatch = allLabels.find((label) => label.toLowerCase() === trimmed.toLowerCase())
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState('')

  const chooseLabel = async () => {
    if (!trimmed || creating) return
    if (exactMatch) {
      onToggleLabel(exactMatch)
      setQuery('')
      return
    }
    setCreating(true)
    try {
      await onCreateAndAddLabel(trimmed)
      setQuery('')
    } catch {
      setError('未能创建标签，请重试')
    } finally {
      setCreating(false)
    }
  }

  return (
    <div
      className="cn-popover cn-label-popover"
      onClick={(event) => event.stopPropagation()}
      role="dialog"
      aria-label="修改标签"
    >
      <PanelHeading title="修改标签" onBack={onBack} />

      <div className="cn-label-search-row">
        <input
          type="text"
          className="cn-label-search-input"
          aria-label="标签名称"
          placeholder="搜索或新建标签"
          value={query}
          autoFocus
          readOnly={creating}
          onChange={(event) => {
            setQuery(event.target.value)
            setError('')
          }}
          onKeyDown={(event) => {
            if (isComposing(event.nativeEvent) || event.key !== 'Enter' || event.repeat) return
            event.preventDefault()
            event.stopPropagation()
            void chooseLabel()
          }}
        />
        <Search size={14} className="cn-label-search-icon" />
      </div>

      <div className="cn-label-options">
        {filtered.map((label) => {
          const checked = selectedLabels.includes(label)
          return (
            <label key={label} className="cn-label-option" title={label}>
              <Checkbox
                aria-label={label}
                checked={checked}
                onCheckedChange={() => onToggleLabel(label)}
              />
              <span>{label}</span>
            </label>
          )
        })}
      </div>

      {error && <div className="cn-danger-text" role="alert">{error}</div>}
      {trimmed && !exactMatch ? (
        <button
          type="button"
          className="cn-label-create-btn"
          title={`创建“${trimmed}”`}
          onClick={chooseLabel}
          disabled={creating}
        >
          <Plus size={14} />
          <span>
            创建“<strong>{trimmed}</strong>”
          </span>
        </button>
      ) : null}
    </div>
  )
}

export type NotePanel = 'more' | 'color' | 'labels'

interface NoteMoreMenuProps {
  panel: NotePanel
  onPanel: (panel: NotePanel | null) => void
  note: Note
  allLabels: string[]
  onCreateLabel: (label: string) => Promise<void>
  onPatch: (note: Note, patch: Partial<SaveNotePayload>) => Promise<unknown>
  onDelete: () => void
  onCopyText: () => void
  onToggleArchive: () => void
}

export function NoteMoreMenu({
  panel, onPanel, note, allLabels, onCreateLabel, onPatch,
  onDelete, onCopyText, onToggleArchive,
}: NoteMoreMenuProps) {
  const moreMenu = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (panel !== 'more') return
    moreMenu.current?.querySelector<HTMLElement>('button:enabled')?.focus({ preventScroll: true })
  }, [panel])

  const back = () => onPanel('more')
  const close = () => onPanel(null)
  if (panel === 'color') {
    return <ColorPalettePopover currentColor={note.color} onBack={back} onSelect={color => {
      void onPatch(note, { color })
      close()
    }} />
  }
  if (panel === 'labels') {
    return (
      <LabelPickerPopover
        allLabels={allLabels}
        selectedLabels={note.labels}
        onBack={back}
        onToggleLabel={label => {
          const labels = note.labels.includes(label)
            ? note.labels.filter(l => l !== label)
            : [...note.labels, label]
          void onPatch(note, { labels })
        }}
        onCreateAndAddLabel={async label => {
          await onCreateLabel(label)
          if (!note.labels.includes(label)) await onPatch(note, { labels: [...note.labels, label] })
        }}
      />
    )
  }

  const action = (label: string, run: () => void, danger = false) => (
    <button type="button" className={`cn-menu-item${danger ? ' cn-danger-text' : ''}`} role="menuitem" onClick={() => {
      close()
      run()
    }}>
      {label}
    </button>
  )
  const submenu = (label: string, next: NotePanel) => (
    <button type="button" className="cn-menu-item" role="menuitem" aria-haspopup="dialog"
      onClick={() => onPanel(next)}>
      {label}<ChevronRight size={13} />
    </button>
  )
  return (
    <div ref={moreMenu} className="cn-popover cn-more-menu" onClick={event => event.stopPropagation()} role="menu">
      {submenu('背景色', 'color')}
      {submenu('标签', 'labels')}
      {action('复制', onCopyText)}
      <hr />
      {action(note.archived ? '取消归档' : '归档', onToggleArchive)}
      {action('删除', onDelete, true)}
    </div>
  )
}
