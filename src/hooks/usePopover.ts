import { useLayoutEffect, useState, type RefObject } from 'react'
import { isComposing } from '../lib/shortcuts'

function followTrigger(panel: HTMLElement, trigger: HTMLElement) {
  const edge = 12
  const gap = 4
  const main = trigger.closest('.cn-main')
  const place = () => {
    const rect = trigger.getBoundingClientRect()
    const topLimit = (main?.getBoundingClientRect().top ?? 0) + edge
    const bottomLimit = window.innerHeight - edge
    const rightLimit = window.innerWidth - edge
    const below = bottomLimit - rect.bottom - gap
    const above = rect.top - gap - topLimit
    const flip = below < panel.scrollHeight && above > below
    const room = Math.min(bottomLimit - topLimit, flip ? above : below)
    panel.style.maxHeight = `${Math.max(0, room)}px`
    const width = panel.offsetWidth
    const height = panel.offsetHeight
    const alignRight = panel.classList.contains('cn-settings-menu') || rect.left + width > rightLimit
    const left = alignRight ? rect.right - width : rect.left
    const top = flip ? rect.top - gap - height : rect.bottom + gap
    panel.style.left = `${Math.max(edge, Math.min(left, rightLimit - width))}px`
    panel.style.top = `${Math.max(topLimit, Math.min(top, bottomLimit - height))}px`
  }
  place()
  const observer = new ResizeObserver(place)
  observer.observe(panel)
  observer.observe(trigger)
  if (main) observer.observe(main)
  window.addEventListener('resize', place)
  window.addEventListener('scroll', place, true)
  return () => {
    observer.disconnect()
    window.removeEventListener('resize', place)
    window.removeEventListener('scroll', place, true)
  }
}

export function usePopover<T extends string>(owner: RefObject<HTMLElement | null>) {
  const [open, setOpen] = useState<T | null>(null)

  useLayoutEffect(() => {
    if (!open) return
    const panel = owner.current?.querySelector<HTMLElement>('.cn-popover')
    const anchor = panel?.parentElement
    const trigger = anchor?.querySelector('button')
    if (!panel || !anchor || !trigger) return

    let dismissedOutside = false
    const outside = (event: Event) => {
      if (anchor.contains(event.target as Node)) return
      dismissedOutside = true
      setOpen(null)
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

    const stopFollowing = followTrigger(panel, trigger)
    const initial = panel.querySelector<HTMLElement>('.cn-label-search-input, .is-active')
      ?? panel.querySelector<HTMLElement>('button:enabled, input:enabled')
    initial?.focus({ preventScroll: true })
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('focusin', outside)
    window.addEventListener('keydown', onKeyDown, true)
    return () => {
      stopFollowing()
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('focusin', outside)
      window.removeEventListener('keydown', onKeyDown, true)
      // React may have already removed the focused option before this cleanup.
      if (!dismissedOutside && trigger.isConnected &&
        (document.activeElement === document.body || panel.contains(document.activeElement))) {
        trigger.focus({ preventScroll: true })
      }
    }
  }, [open, owner])

  return [open, setOpen] as const
}
