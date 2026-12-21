import { ArrowLeft, Check, DropletOff, Plus, Search, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { getNoteSurface, getReminderPresets, NOTE_COLORS, toDateTimeLocalValue } from '../lib/notes'
import { Button } from './ui/button'
import { Checkbox } from './ui/checkbox'

interface ColorPalettePopoverProps {
  currentColor: string
  onSelect: (colorId: string) => void
}

export function ColorPalettePopover({
  currentColor,
  onSelect,
}: ColorPalettePopoverProps) {
  return (
    <div
      className="cn-popover cn-color-popover"
      onClick={(event) => event.stopPropagation()}
      role="dialog"
      aria-label="背景选项"
    >
      <div className="cn-color-grid">
        {NOTE_COLORS.map((swatch) => {
          const active = (currentColor || 'default') === swatch.id
          return (
            <button
              key={swatch.id}
              type="button"
              className={`cn-color-swatch ${active ? 'is-active' : ''}`}
              style={{ backgroundColor: getNoteSurface(swatch.id) }}
              title={swatch.label}
              aria-label={swatch.label}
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
      <div className="cn-popover-header-row">
        {onBack ? (
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={onBack}
            aria-label="返回"
          >
            <ArrowLeft size={14} />
          </Button>
        ) : null}
        <div className="cn-popover-title">为记事添加标签</div>
      </div>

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
            if (event.nativeEvent.isComposing || event.key !== 'Enter' || event.repeat) return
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
            <label key={label} className="cn-label-option">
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
      <div className="cn-popover-title">提醒</div>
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
            if (event.key === 'Enter' && !event.nativeEvent.isComposing && customValue) {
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

interface NoteMoreMenuProps {
  isChecklist: boolean
  canDuplicate?: boolean
  canDelete?: boolean
  onDelete?: () => void
  onOpenLabels: () => void
  onDuplicate?: () => void
  onToggleChecklist: () => void
  onCopyText?: () => void
}

export function NoteMoreMenu({
  isChecklist,
  canDuplicate = true,
  canDelete = true,
  onDelete,
  onOpenLabels,
  onDuplicate,
  onToggleChecklist,
  onCopyText,
}: NoteMoreMenuProps) {
  return (
    <div
      className="cn-popover cn-more-menu"
      onClick={(event) => event.stopPropagation()}
      role="menu"
    >
      {canDelete && onDelete ? (
        <button type="button" className="cn-menu-item" role="menuitem" onClick={onDelete}>
          删除记事
        </button>
      ) : null}
      <button type="button" className="cn-menu-item" role="menuitem" onClick={onOpenLabels}>
        添加标签
      </button>
      {canDuplicate && onDuplicate ? (
        <button type="button" className="cn-menu-item" role="menuitem" onClick={onDuplicate}>
          制作副本
        </button>
      ) : null}
      <button type="button" className="cn-menu-item" role="menuitem" onClick={onToggleChecklist}>
        {isChecklist ? '隐藏复选框' : '显示复选框'}
      </button>
      {onCopyText ? (
        <button type="button" className="cn-menu-item" role="menuitem" onClick={onCopyText}>
          复制 Markdown 文本
        </button>
      ) : null}
    </div>
  )
}
