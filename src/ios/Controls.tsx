import { AlertCircle, X, type LucideIcon } from 'lucide-react'
import type { ComponentProps } from 'react'
import { Button } from '../components/ui/button'
import type { Vault } from './device'

type ButtonProps = ComponentProps<typeof Button>

export function IconButton({ label, icon: Icon, className = '', ...props }: ButtonProps & {
  label: string
  icon: LucideIcon
}) {
  return (
    <Button variant="ghost" size="icon-lg" className={`cn-ios-icon ${className}`} aria-label={label} {...props}>
      <Icon size={21} aria-hidden />
    </Button>
  )
}

// WKWebView can synthesize a second click on the card under a dismissed
// notice. Cancel the gesture at its start, before WKWebView picks that target.
// React's delegated touchstart listener is passive.
function captureNoticeTap(notice: HTMLDivElement | null) {
  if (!notice) return
  const start = (event: TouchEvent) => {
    if ((event.target as Element).closest('button')) event.preventDefault()
  }
  notice.addEventListener('touchstart', start, { passive: false })
  return () => notice.removeEventListener('touchstart', start)
}

export function Notice({ vault }: { vault: Vault }) {
  const { toast, dismissToast, clearError } = vault
  const error = vault.error || vault.recovery.warning
  if (!error && !toast) return null
  return (
    <div ref={captureNoticeTap} className="cn-ios-notice" key={error || toast?.id} role={error ? 'alert' : 'status'}
      onTouchEnd={event => {
        const button = (event.target as Element).closest('button')
        if (!button || event.touches.length || event.changedTouches.length !== 1) return
        const { clientX, clientY } = event.changedTouches[0]
        if (button.contains(document.elementFromPoint(clientX, clientY))) button.click()
      }}>
      {error && <AlertCircle size={20} />}
      <span>{error || toast?.message}</span>
      {!error && toast?.undo && (
        <button onClick={() => { dismissToast(); toast.undo?.() }}>{toast.action}</button>
      )}
      <IconButton label="关闭提示" icon={X} onClick={error ? clearError : dismissToast} />
    </div>
  )
}
