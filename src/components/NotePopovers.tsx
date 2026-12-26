import { ArrowLeft, Check, DropletOff, Plus, Search, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { getReminderPresets, NOTE_COLORS, toDateTimeLocalValue } from '../lib/notes'
import { isComposing } from '../lib/shortcuts'
import type { ThemeMode } from '../types/note'

interface ColorPalettePopoverProps {
  currentColor: string | null
  theme: ThemeMode
  onSelect: (colorId: string) => void
}

export function ColorPalettePopover({
  currentColor,
  theme,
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
          const active = currentColor === swatch.id
          const bg = theme === 'dark' ? swatch.darkBg : swatch.lightBg
          const border = theme === 'dark' ? swatch.darkBorder : swatch.lightBorder
          return (
            <button
              key={swatch.id}
              type="button"
              className={`cn-color-swatch ${active ? 'is-active' : ''}`}
              style={{ backgroundColor: bg, borderColor: border }}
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
  const exact = allLabels.find((label) => label.toLowerCase() === trimmed.toLowerCase())
  const [creating, setCreating] = useState(false)
  const [failed, setFailed] = useState(false)

  const submit = async () => {
    if (!trimmed || creating) return
    if (exact) {
      onToggleLabel(exact)
      setQuery('')
      return
    }
    setCreating(true)
    setFailed(false)
    try {
      await onCreateAndAddLabel(trimmed)
      setQuery('')
    } catch {
      setFailed(true)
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
          <button
            type="button"
            className="cn-icon-btn cn-icon-btn--sm"
            onClick={onBack}
            aria-label="返回"
          >
            <ArrowLeft size={14} />
          </button>
        ) : null}
        <div className="cn-popover-title">为记事添加标签</div>
      </div>

      <div className="cn-label-search-row">
        <input
          type="text"
          className="cn-label-search-input"
          placeholder="输入标签名称"
          value={query}
          aria-label="输入标签名称"
          readOnly={creating}
          onChange={(event) => {
            setFailed(false)
            setQuery(event.target.value)
          }}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || isComposing(event.nativeEvent)) return
            event.preventDefault()
            void submit()
          }}
        />
        <Search size={14} className="cn-label-search-icon" />
      </div>

      <div className="cn-label-options">
        {filtered.map((label) => {
          const checked = selectedLabels.includes(label)
          return (
            <label key={label} className="cn-label-option">
              <input
                type="checkbox"
                checked={checked}
                onChange={() => onToggleLabel(label)}
              />
              <span title={label}>{label}</span>
            </label>
          )
        })}
      </div>

      {failed ? <div className="cn-popover-title cn-danger-text" role="alert">标签创建失败，请重试</div> : null}
      {trimmed && !exact ? (
        <button
          type="button"
          className="cn-label-create-btn"
          disabled={creating}
          onClick={() => void submit()}
        >
          <Plus size={14} />
          <span title={trimmed}>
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
