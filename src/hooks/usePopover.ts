import { useLayoutEffect, useState, type RefObject } from 'react'
import { isComposing } from '../lib/shortcuts'

const controls = 'button:enabled, input:enabled, [role="checkbox"]:not([aria-disabled="true"])'

// Placement belongs to the surface (especially the independently scrolling card grid).
export function usePopover<T extends string>(
  owner: RefObject<HTMLElement | null>,
  opener?: RefObject<HTMLElement | null>,
) {
  const [open, setOpen] = useState<T | null>(null)

  useLayoutEffect(() => {
    if (!open) return
    const root = owner.current
    const panel = root?.querySelector<HTMLElement>('.cn-popover:not(.cn-format-popover)')
    const trigger = opener?.current ?? panel?.parentElement?.querySelector('button')
    if (!panel || !trigger) return

    let dismissedOutside = false
    const outside = (event: Event) => {
      const target = event.target as Node
      if (trigger.contains(target) || panel.contains(target)) return
      // WebKit can focus the card on mousedown before its menu button gets
      // the click. A real click on the card itself still closes on pointerdown.
      if (event.type === 'focusin' && target === root) return
      dismissedOutside = true
      setOpen(null)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (isComposing(event) || event.defaultPrevented) return
      const top = Array.from(document.querySelectorAll('[aria-modal="true"]')).at(-1)
      if (top && !top.contains(panel)) return
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        setOpen(null)
        trigger.focus({ preventScroll: true })
        return
      }
      if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
      const target = event.target
      if (!(target instanceof HTMLElement) || (!panel.contains(target) && target !== trigger)) return
      if (target.matches('input[type="datetime-local"]')) return
      const grid = target.closest('.cn-color-grid')
      const items = Array.from((grid ?? panel).querySelectorAll<HTMLElement>(controls))
        .filter(el => el.tabIndex >= 0 && el.getClientRects().length)
      if (!items.length) return
      const index = items.indexOf(target)
      const columns = grid ? getComputedStyle(grid).gridTemplateColumns.split(' ').length : 1
      let next: number
      if (event.key === 'ArrowDown') next = index + columns
      else if (event.key === 'ArrowUp') next = index < 0 ? items.length - 1 : index - columns
      else if (grid && event.key === 'ArrowLeft') next = index - 1
      else if (grid && event.key === 'ArrowRight') next = index + 1
      else if (target.matches('input[type="text"]')) return
      else if (event.key === 'Home') next = 0
      else if (event.key === 'End') next = items.length - 1
      else return
      event.preventDefault()
      event.stopPropagation()
      const item = items[(next + items.length) % items.length]
      item.focus({ preventScroll: true })
      item.scrollIntoView({ block: 'nearest' })
    }

    const initial = panel.querySelector<HTMLElement>('.cn-label-search-input, .is-active, [aria-pressed="true"]')
      ?? panel.querySelector<HTMLElement>('button:enabled:not(.cn-danger-text), input:enabled')
    initial?.focus({ preventScroll: true })
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('focusin', outside)
    window.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('focusin', outside)
      window.removeEventListener('keydown', onKeyDown, true)
      const active = document.activeElement
      if (!dismissedOutside && trigger.isConnected &&
        (active === document.body || active === root || panel.contains(active))) {
        trigger.focus({ preventScroll: true })
      }
    }
  }, [open, owner, opener])

  return [open, setOpen] as const
}
