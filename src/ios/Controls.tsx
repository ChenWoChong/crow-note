import { AlertCircle, X, type LucideIcon } from 'lucide-react'
import { useRef, type ComponentProps, type ReactNode } from 'react'
import { Button } from '../components/ui/button'
import { useModalFocus } from '../hooks/useModalFocus'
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

export function Row({ icon: Icon, children, trailing, danger, ...props }: ButtonProps & {
  icon: LucideIcon
  trailing?: ReactNode
  danger?: boolean
}) {
  return (
    <Button variant={danger ? 'destructive' : 'ghost'} className="cn-ios-row" data-danger={danger || undefined} {...props}>
      <Icon size={20} aria-hidden />
      <span>{children}</span>
      {trailing !== undefined && <span className="cn-ios-trailing">{trailing}</span>}
    </Button>
  )
}

export function Sheet({ title, close, children, brand = false, action }: {
  title: string
  close: () => void
  children: ReactNode
  brand?: boolean
  action?: ReactNode
}) {
  const ref = useModalFocus(close)
  const startY = useRef<number | null>(null)
  const pressed = useRef<Element | null>(null)
  const reset = () => {
    startY.current = null
    ref.current?.style.removeProperty('transform')
  }

  return (
    <div className="cn-ios-backdrop"
      onPointerDownCapture={event => { pressed.current = (event.target as Element).closest('button, .cn-ios-backdrop') }}
      onPointerCancel={() => { pressed.current = null }}
      onClickCapture={event => {
        // Reject a touch released into a newly opened or moving action sheet.
        // Keyboard and assistive clicks have no pointer sequence.
        if (event.detail && pressed.current !== (event.target as Element).closest('button, .cn-ios-backdrop')) {
          event.preventDefault()
          event.stopPropagation()
        }
        pressed.current = null
      }}
      onClick={(event) => { if (event.target === event.currentTarget) close() }}>
      <div className="cn-ios-sheet" ref={ref} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}>
        <div className="cn-ios-sheet-header"
          onTouchStart={(event) => { startY.current = event.touches[0].clientY }}
          onTouchMove={(event) => {
            if (startY.current === null || !ref.current) return
            const delta = Math.max(0, event.touches[0].clientY - startY.current)
            ref.current.style.transform = `translateY(${delta}px)`
          }}
          onTouchCancel={reset}
          onTouchEnd={(event) => {
            if (startY.current !== null && event.changedTouches[0].clientY - startY.current > 68) {
              close()
            }
            reset()
          }}
        >
          <h2>{brand && <span className="cn-logo-mark" />}{title}</h2>
          {action}
          <IconButton label="关闭" icon={X} onClick={close} />
        </div>
        <div className="cn-ios-sheet-body">{children}</div>
      </div>
    </div>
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
  const { toast, error, dismissToast, clearError } = vault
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
        <button onClick={() => { dismissToast(); toast.undo?.() }}>{vault.toastAction}</button>
      )}
      <IconButton label="关闭提示" icon={X} onClick={error ? clearError : dismissToast} />
    </div>
  )
}

export function Empty({ title, hint, icon: Icon, children }: {
  title: string
  hint?: string
  icon?: LucideIcon
  children?: ReactNode
}) {
  return (
    <div className="cn-ios-empty" role="status">
      {Icon ? <Icon size={52} strokeWidth={1.4} /> : <span className="cn-ios-crow" />}
      <strong>{title}</strong>
      {hint && <span>{hint}</span>}
      {children}
    </div>
  )
}

export function BottomBar({ children, label }: { children: ReactNode; label: string }) {
  return <div className="cn-ios-bar" role="group" aria-label={label}>{children}</div>
}
