import { useRef } from 'react'
import { useDialogFocus } from '../hooks/useDialogFocus'
import { Button } from './ui/button'

interface ConfirmDialogProps {
  title: string
  message: string
  subject?: string
  confirmLabel: string
  cancelLabel?: string
  destructive?: boolean
  busy?: boolean
  error?: string
  onConfirm: () => void
  onCancel: () => void
}

export function ConfirmDialog({
  title,
  message,
  subject,
  confirmLabel,
  cancelLabel = '取消',
  destructive = false,
  busy = false,
  error,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const dialog = useRef<HTMLDivElement>(null)
  useDialogFocus(dialog, true, () => { if (!busy) onCancel() })

  return (
    <div className="cn-modal-backdrop cn-modal-backdrop--confirm" onClick={event => {
      event.stopPropagation()
      if (!busy) onCancel()
    }} role="presentation">
      <div
        ref={dialog}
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
        <div className="cn-confirm-message" id="cn-confirm-message">
          {message}
          {subject && (
            <div className="cn-confirm-subject" ref={el => {
              if (el) el.tabIndex = el.scrollHeight > el.clientHeight ? 0 : -1
            }}>{subject}</div>
          )}
          {error && <div role="alert" className="cn-danger-text">{error}</div>}
        </div>
        <div className="cn-confirm-actions">
          <Button variant="ghost" size="sm" disabled={busy} onClick={onCancel} data-initial-focus={destructive || undefined}>
            {cancelLabel}
          </Button>
          <Button
            variant={destructive ? 'destructive' : 'default'}
            size="sm"
            disabled={busy}
            onClick={onConfirm}
            data-initial-focus={destructive ? undefined : true}
          >
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  )
}
