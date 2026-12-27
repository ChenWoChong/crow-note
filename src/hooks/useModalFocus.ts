import { useEffectEvent, useLayoutEffect, useRef, type RefObject } from 'react'

import { isComposing } from '../lib/shortcuts'

const tabStops = 'button, input, select, textarea, a[href], [contenteditable="true"], [tabindex]'

export function useModalFocus(onEscape: () => void, target?: RefObject<HTMLDivElement | null>) {
  const fallback = useRef<HTMLDivElement>(null)
  const ref = target ?? fallback
  const escape = useEffectEvent(onEscape)

  useLayoutEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    const opener = document.activeElement
    const isTop = () => Array.from(document.querySelectorAll('[aria-modal="true"]')).at(-1) === dialog
    const focusInside = () => {
      const initial = dialog.querySelector<HTMLElement>('[data-initial-focus]') ?? dialog
      initial.focus({ preventScroll: true })
    }

    const onFocus = (event: FocusEvent) => {
      if (isTop() && !dialog.contains(event.target as Node)) focusInside()
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (!isTop() || isComposing(event)) return
      // A Markdown block menu is portaled into the phone dialog. Let the
      // menu consume Escape and manage Tab before closing the document.
      if (dialog.querySelector('.cn-markdown-positioner')) return
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        escape()
        return
      }
      if (event.key !== 'Tab') return
      const items = Array.from(dialog.querySelectorAll<HTMLElement>(tabStops)).filter(
        (el) => el.tabIndex >= 0 && !el.matches(':disabled') && el.getClientRects().length > 0,
      )
      const active = document.activeElement
      const atEnd = active === (event.shiftKey ? items[0] : items.at(-1))
      if (!atEnd && active !== dialog && dialog.contains(active)) return
      event.preventDefault()
      const next = (event.shiftKey ? items.at(-1) : items[0]) ?? dialog
      next.focus()
    }

    if (isTop()) focusInside()
    document.addEventListener('focusin', onFocus)
    document.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.removeEventListener('focusin', onFocus)
      document.removeEventListener('keydown', onKeyDown, true)
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true })
    }
  }, [ref])

  return ref
}
