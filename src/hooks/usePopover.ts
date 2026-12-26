import { useLayoutEffect, useState, type RefObject } from 'react'
import { isComposing } from '../lib/shortcuts'

export function usePopover<T extends string>(owner: RefObject<HTMLElement | null>) {
  const [open, setOpen] = useState<T | null>(null)

  useLayoutEffect(() => {
    if (!open) return
    const panel = owner.current?.querySelector<HTMLElement>('.cn-popover')
    const anchor = panel?.parentElement
    const trigger = anchor?.querySelector('button')
    if (!panel || !anchor || !trigger) return

    const outside = (event: Event) => {
      if (!anchor.contains(event.target as Node)) setOpen(null)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (isComposing(event)) return
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        setOpen(null)
        trigger.focus({ preventScroll: true })
        return
      }
      if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
      const target = event.target
      if (!(target instanceof HTMLElement) || !anchor.contains(target)) return
      const grid = panel.classList.contains('cn-color-popover')
      const menu = panel.getAttribute('role') === 'menu'
      if (!grid && !menu && !panel.classList.contains('cn-label-popover')) return
      const items = Array.from(panel.querySelectorAll<HTMLElement>('button:enabled, input:enabled'))
      if (!items.length) return
      const index = items.indexOf(target)
      let next: number
      if (event.key === 'ArrowDown') next = index + (grid ? 6 : 1)
      else if (event.key === 'ArrowUp') next = index - (grid ? 6 : 1)
      else if (grid && event.key === 'ArrowLeft') next = index - 1
      else if (grid && event.key === 'ArrowRight') next = index + 1
      else if (target.matches('input[type="text"]')) return
      else if (event.key === 'Home') next = 0
      else if (event.key === 'End') next = items.length - 1
      else return
      event.preventDefault()
      event.stopPropagation()
      items[(next + items.length) % items.length].focus()
    }

    const initial = panel.querySelector<HTMLElement>('.cn-label-search-input, .is-active')
      ?? panel.querySelector<HTMLElement>('button:enabled, input:enabled')
    initial?.focus({ preventScroll: true })
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('focusin', outside)
    window.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('focusin', outside)
      window.removeEventListener('keydown', onKeyDown, true)
      if (panel.contains(document.activeElement)) trigger.focus({ preventScroll: true })
    }
  }, [open, owner])

  return [open, setOpen] as const
}
