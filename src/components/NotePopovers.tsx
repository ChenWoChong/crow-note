import type { NoteSelection } from '../hooks/useNoteVault'
import { isComposing } from '../lib/shortcuts'
import {
  Archive, ArchiveRestore, ArrowLeft, Check, ChevronRight, Copy,
  Baseline, DropletOff, Palette, Pin, Plus, Search, Tag, Trash2,
} from 'lucide-react'
import type { NoteEntry, SaveNotePayload } from '../types/note'
import { useState } from 'react'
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

export function ColorSwatch({ swatch, active, onClick, className = '' }: {
  swatch: typeof NOTE_COLORS[number]
  active: boolean
  onClick: () => void
  className?: string
}) {
  return (
    <button type="button" className={`cn-color-swatch ${className}`}
      style={{ backgroundColor: getNoteSurface(swatch.id) }}
      title={swatch.label} aria-label={swatch.label} aria-pressed={active} onClick={onClick}>
      {swatch.id === 'default' && !active && <DropletOff size={15} className="cn-color-default-icon" />}
      {active && <span className="cn-color-check"><Check size={12} strokeWidth={3} /></span>}
    </button>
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
      className="cn-popover cn-color-popover" data-scrollbar=""
      onClick={(event) => event.stopPropagation()}
      role="dialog"
      aria-label="背景色"
    >
      {onBack && <PanelHeading title="背景色" onBack={onBack} />}
      <div className="cn-color-grid">
        {NOTE_COLORS.map(swatch => (
          <ColorSwatch key={swatch.id} swatch={swatch} active={currentColor === swatch.id}
            onClick={() => onSelect(swatch.id)} />
        ))}
      </div>
    </div>
  )
}

interface LabelPickerPopoverProps {
  allLabels: string[]
  selectedLabels?: string[]
  selection?: NoteSelection
  selectedFirst?: boolean
  onDone?: () => void
  onToggleLabel: (label: string) => Promise<unknown> | void
  onCreateAndAddLabel: (label: string) => Promise<void> | void
  onBack?: () => void
}

export function LabelPickerPopover({
  allLabels,
  selectedLabels = [],
  selection,
  selectedFirst,
  onDone,
  onToggleLabel,
  onCreateAndAddLabel,
  onBack,
}: LabelPickerPopoverProps) {
  const [query, setQuery] = useState('')
  const trimmed = query.trim()
  const count = selection?.notes.length ?? 1
  const title = selection ? `为 ${count} 篇笔记选标签` : '为这篇笔记选标签'
  // Keep the order stable while the user checks several items.
  const [first] = useState(() => new Set(selectedFirst ? selectedLabels : []))
  const ordered = first.size ? [...first, ...allLabels.filter(label => !first.has(label))] : allLabels
  const filtered = ordered.filter(label => label.toLowerCase().includes(trimmed.toLowerCase()))
  const exactMatch = allLabels.find((label) => label.toLowerCase() === trimmed.toLowerCase())
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const chooseLabel = async (label = exactMatch) => {
    if (saving || (!label && !trimmed)) return
    setSaving(true)
    setError('')
    try {
      if (label) await onToggleLabel(label)
      else await onCreateAndAddLabel(trimmed)
      setQuery('')
    } catch {
      setError('未能保存标签，请重试')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div
      className="cn-popover cn-label-popover" data-scrollbar=""
      onClick={(event) => event.stopPropagation()}
      role="dialog"
      aria-label={title}
      aria-busy={saving}
    >
      <PanelHeading title={title} onBack={onBack} />

      <div className="cn-label-search-row">
        <input
          type="text"
          className="cn-label-search-input"
          aria-label="标签名称"
          placeholder="搜索或新建标签"
          value={query}
          autoFocus
          readOnly={saving}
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

      <div className="cn-label-options" data-scrollbar="">
        {filtered.map((label) => {
          const applied = selection ? selection.labelCounts.get(label) ?? 0 : Number(selectedLabels.includes(label))
          const partial = applied > 0 && applied < count
          const hint = partial ? `${applied}/${count} 篇已有` : undefined
          return (
            <label key={label} className="cn-label-option" title={hint ? label + ' · ' + hint : label}>
              <Checkbox
                aria-label={label}
                aria-description={hint}
                aria-disabled={saving}
                checked={applied === count}
                indeterminate={partial}
                onCheckedChange={() => void chooseLabel(label)}
              />
              <span className="cn-label-name">{label}</span>
              {partial && <small>{hint}</small>}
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
          onClick={() => void chooseLabel()}
          disabled={saving}
        >
          <Plus size={14} />
          <span>
            创建“<strong>{trimmed}</strong>”
          </span>
        </button>
      ) : null}
      {onDone && <Button className="cn-label-done" variant="ghost" size="sm" onClick={onDone}>完成</Button>}
    </div>
  )
}

export type NotePanel = 'more' | 'color' | 'labels'

interface NoteMoreMenuProps {
  panel: NotePanel
  onPanel: (panel: NotePanel | null) => void
  note: NoteEntry
  allLabels: string[]
  onCreateLabel: (label: string) => Promise<void>
  onPatch: (note: NoteEntry, patch: Partial<SaveNotePayload>) => Promise<unknown>
  onDelete: () => void
  onCopyText: () => void
  onToggleArchive: () => void
  onTogglePin: () => void
  formatOpen?: boolean
  onFormat?: () => void
}

export function NoteMoreMenu({
  panel, onPanel, note, allLabels, onCreateLabel, onPatch,
  onDelete, onCopyText, onToggleArchive, onTogglePin, formatOpen, onFormat,
}: NoteMoreMenuProps) {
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
          return onPatch(note, { labels })
        }}
        onCreateAndAddLabel={async label => {
          await onCreateLabel(label)
          if (!note.labels.includes(label)) await onPatch(note, { labels: [...note.labels, label] })
        }}
      />
    )
  }

  const action = (label: string, Icon: typeof Tag, run: () => void) => (
    <button type="button" className="cn-menu-item" role="menuitem" onClick={() => {
      close()
      run()
    }}>
      <Icon size={15} />{label}
    </button>
  )
  const submenu = (label: string, Icon: typeof Tag, next: NotePanel) => (
    <button type="button" className="cn-menu-item" role="menuitem" aria-haspopup="dialog"
      data-opens-panel={next} onClick={() => onPanel(next)}>
      <Icon size={15} />{label}<ChevronRight size={13} />
    </button>
  )
  return (
    <div className="cn-popover cn-more-menu" data-scrollbar="" onClick={event => event.stopPropagation()} role="menu">
      {onFormat && action(formatOpen ? '隐藏格式栏' : '显示格式栏', Baseline, onFormat)}
      {action(note.pinned ? '取消置顶' : '置顶', Pin, onTogglePin)}
      {submenu('标签', Tag, 'labels')}
      {submenu('背景色', Palette, 'color')}
      {action('复制', Copy, onCopyText)}
      <hr />
      {action(note.archived ? '取消归档' : '归档', note.archived ? ArchiveRestore : Archive, onToggleArchive)}
      {action('移至回收站', Trash2, onDelete)}
    </div>
  )
}
