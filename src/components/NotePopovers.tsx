import { isComposing } from '../lib/shortcuts'
import {
  Archive, ArchiveRestore, ArrowLeft, Bell, Check, CheckSquare, ChevronRight, Copy,
  DropletOff, Files, Image as ImageIcon, Palette, Plus, Search, Tag, Trash2, X,
} from 'lucide-react'
import type { Note, SaveNotePayload } from '../types/note'
import { useMemo, useState } from 'react'
import { getNoteSurface, getReminderPresets, NOTE_COLORS, toDateTimeLocalValue } from '../lib/notes'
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
      aria-label="背景选项"
    >
      {onBack && <PanelHeading title="背景选项" onBack={onBack} />}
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
      aria-label="添加标签"
    >
      <PanelHeading title="为记事添加标签" onBack={onBack} />

      <div className="cn-label-search-row">
        <input
          type="text"
          className="cn-label-search-input"
          placeholder="输入标签名称"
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

interface ReminderPopoverProps {
  onBack?: () => void
  reminder: string | null
  onChange: (nextReminder: string | null) => void
  onClose: () => void
}

function requestBrowserNotificationPermission() {
  if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
    void Notification.requestPermission().catch(() => {
      // Ignore denied or unsupported notification permission requests
    })
  }
}

export function ReminderPopover({
  onBack,
  reminder,
  onChange,
  onClose,
}: ReminderPopoverProps) {
  const [customValue, setCustomValue] = useState(() => toDateTimeLocalValue(reminder))
  const presets = useMemo(() => getReminderPresets(), [])

  const applyReminder = (value: string) => {
    requestBrowserNotificationPermission()
    onChange(value)
    onClose()
  }

  return (
    <div
      className="cn-popover cn-reminder-popover"
      onClick={(event) => event.stopPropagation()}
      role="dialog"
      aria-label="提醒我"
    >
      <PanelHeading title="提醒" onBack={onBack} />
      <div className="cn-reminder-list">
        {presets.map((preset) => (
          <button
            key={preset.value}
            type="button"
            className="cn-menu-item cn-reminder-item"
            onClick={() => applyReminder(preset.value)}
          >
            <span>{preset.label}</span>
            <span className="cn-reminder-time">{preset.time}</span>
          </button>
        ))}
      </div>

      <div className="cn-reminder-custom">
        <input
          type="datetime-local"
          className="cn-reminder-input"
          aria-label="自定义提醒日期与时间"
          value={customValue}
          onChange={(event) => setCustomValue(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !isComposing(event.nativeEvent) && customValue) {
              event.preventDefault()
              applyReminder(customValue.replace('T', ' '))
            }
          }}
        />
        <button
          type="button"
          className="cn-text-btn"
          disabled={!customValue}
          onClick={() => {
            const clean = customValue.trim()
            if (clean) {
              applyReminder(clean.replace('T', ' '))
            }
          }}
        >
          保存
        </button>
      </div>

      {reminder ? (
        <button
          type="button"
          className="cn-menu-item cn-danger-text"
          onClick={() => {
            onChange(null)
            onClose()
          }}
        >
          <X size={14} />
          <span>清除提醒</span>
        </button>
      ) : null}
    </div>
  )
}

export type NotePanel = 'more' | 'color' | 'reminder' | 'labels'

interface NoteMoreMenuProps {
  panel: NotePanel
  onPanel: (panel: NotePanel | null) => void
  note: Note
  allLabels: string[]
  onCreateLabel: (label: string) => Promise<void>
  onPatch: (note: Note, patch: Partial<SaveNotePayload>) => Promise<unknown>
  onDelete: () => void
  onDuplicate: () => void
  onToggleChecklist: () => void
  onCopyText: () => void
  onAddImage: () => void
  onToggleArchive: () => void
}

export function NoteMoreMenu({
  panel, onPanel, note, allLabels, onCreateLabel, onPatch,
  onDelete, onDuplicate, onToggleChecklist, onCopyText, onAddImage, onToggleArchive,
}: NoteMoreMenuProps) {
  const back = () => onPanel('more')
  const close = () => onPanel(null)
  if (panel === 'color') {
    return <ColorPalettePopover currentColor={note.color} onBack={back} onSelect={color => {
      void onPatch(note, { color })
      close()
    }} />
  }
  if (panel === 'reminder') {
    return <ReminderPopover reminder={note.reminder} onBack={back} onClose={close}
      onChange={reminder => void onPatch(note, { reminder })} />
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

  const action = (label: string, Icon: typeof Bell, run: () => void) => (
    <button type="button" className="cn-menu-item" role="menuitem" onClick={() => {
      close()
      run()
    }}>
      <Icon size={15} />{label}
    </button>
  )
  const submenu = (label: string, Icon: typeof Bell, next: NotePanel) => (
    <button type="button" className="cn-menu-item" role="menuitem" aria-haspopup="dialog"
      onClick={() => onPanel(next)}>
      <Icon size={15} />{label}<ChevronRight size={13} />
    </button>
  )
  return (
    <div className="cn-popover cn-more-menu" onClick={event => event.stopPropagation()} role="menu">
      {submenu('提醒我', Bell, 'reminder')}
      {submenu('背景选项', Palette, 'color')}
      {submenu('添加标签', Tag, 'labels')}
      {action('添加图片', ImageIcon, onAddImage)}
      {action(note.isChecklist ? '隐藏复选框' : '显示复选框', CheckSquare, onToggleChecklist)}
      <hr />
      {action('复制 Markdown 文本', Copy, onCopyText)}
      {note.path && action('制作副本', Files, onDuplicate)}
      {note.path && action(note.archived ? '取消归档' : '归档', note.archived ? ArchiveRestore : Archive, onToggleArchive)}
      {note.path && action('删除记事', Trash2, onDelete)}
    </div>
  )
}
