import { useRef } from 'react'
import { useDialogFocus } from '../hooks/useDialogFocus'
import { Button } from './ui/button'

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
  const dialog = useRef<HTMLDivElement>(null)
  useDialogFocus(dialog, true, onCancel)

  return (
    <div className="cn-modal-backdrop cn-modal-backdrop--confirm" onClick={event => {
      event.stopPropagation()
      onCancel()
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
        <div className="cn-confirm-message" id="cn-confirm-message">{message}</div>
        <div className="cn-confirm-actions">
          <Button variant="ghost" size="sm" onClick={onCancel}>
            {cancelLabel}
          </Button>
          <Button
            variant={destructive ? 'destructive' : 'default'}
            size="sm"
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
