import { X } from 'lucide-react'
import { useModalFocus } from '../hooks/useModalFocus'
import { SHORTCUT_GROUPS } from '../lib/shortcuts'

interface ConfirmDialogProps {
  title: string
  message: string
  confirmLabel: string
  cancelLabel?: string
  destructive?: boolean
  onConfirm: () => void
  onCancel: () => void
}

export function ConfirmDialog({
  title,
  message,
  confirmLabel,
  cancelLabel = '取消',
  destructive = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const dialogRef = useModalFocus(onCancel)

  return (
    <div
      className="cn-modal-backdrop cn-modal-backdrop--confirm"
      onClick={(event) => {
        event.stopPropagation()
        onCancel()
      }}
      role="presentation"
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="cn-confirm-dialog"
        onClick={(event) => event.stopPropagation()}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="cn-confirm-title"
        aria-describedby="cn-confirm-message"
      >
        <div id="cn-confirm-title" className="cn-confirm-title">
          {title}
        </div>
        <div id="cn-confirm-message" className="cn-confirm-message">{message}</div>
        <div className="cn-confirm-actions">
          <button type="button" className="cn-dialog-btn" data-initial-focus onClick={onCancel}>
            {cancelLabel}
          </button>
          <button
            type="button"
            className={`cn-dialog-btn ${destructive ? 'cn-dialog-btn--danger' : 'cn-dialog-btn--primary'}`}
            onClick={onConfirm}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}

interface ShortcutsModalProps {
  onClose: () => void
}

export function ShortcutsModal({ onClose }: ShortcutsModalProps) {
  const dialogRef = useModalFocus(onClose)

  return (
    <div className="cn-modal-backdrop" onClick={onClose} role="presentation">
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="cn-shortcuts-modal"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="键盘快捷键"
      >
        <div className="cn-shortcuts-header">
          <span>键盘快捷键</span>
          <button
            type="button"
            className="cn-icon-btn"
            onClick={onClose}
            title="关闭"
            aria-label="关闭"
            data-initial-focus
          >
            <X size={18} />
          </button>
        </div>
        <div className="cn-shortcuts-scroll" tabIndex={0}>
          <table className="cn-shortcuts-table" aria-label="键盘快捷键一览表">
            <tbody>
              {SHORTCUT_GROUPS.map((group) => (
                <ShortcutGroupRows key={group.title} title={group.title} items={group.items} />
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}

function ShortcutGroupRows({
  title,
  items,
}: {
  title: string
  items: { keys: string; desc: string }[]
}) {
  return (
    <>
      <tr className="cn-shortcut-group-row">
        <th colSpan={2}>{title}</th>
      </tr>
      {items.map((item) => (
        <tr key={`${title}-${item.keys}`} className="cn-shortcut-item-row">
          <td className="cn-shortcut-desc">{item.desc}</td>
          <td className="cn-shortcut-keys">
            <kbd className="cn-shortcut-kbd">{item.keys}</kbd>
          </td>
        </tr>
      ))}
    </>
  )
}
