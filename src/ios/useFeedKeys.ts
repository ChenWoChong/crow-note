import { useEffect, useEffectEvent, type RefObject } from 'react'
import { hasPrimaryModifier, isComposing, isEditableTarget, settingsShortcut } from '../lib/shortcuts'
import { captureActions, type CaptureProps } from './captureActions'
import { searchFeed } from './feedActions'

interface KeyProps extends CaptureProps {
  list: RefObject<HTMLElement | null>
  canCreate: boolean
  changeView: (value: 'grid' | 'split') => void
  settings: (target: 'settings' | 'keys') => void
}

function focusRow(feed: HTMLElement, current: HTMLElement, key: string) {
  const rows = Array.from(feed.querySelectorAll('article'))
  if (!rows.length) return
  const index = rows.indexOf(current)
  const back = key === 'KeyK' || key === 'ArrowUp'
  const next = key === 'Home' ? 0 : key === 'End' ? rows.length - 1
    : index < 0 ? (back ? rows.length - 1 : 0) : (index + (back ? -1 : 1) + rows.length) % rows.length
  const target = rows[next]
  target.focus({ preventScroll: true })
  target.scrollIntoView({ block: 'nearest' })
}

// Handle navigation even before the first card has focus. Only the focused row
// can act on a single note. Modal dialogs, editors and IMEs own their own keys.
export function useFeedKeys({ vault, list, open, canCreate, settings, changeView }: KeyProps) {
  const handle = useEffectEvent((event: KeyboardEvent) => {
    const { target, code, key, shiftKey } = event
    const feed = list.current
    if (!feed || !(target instanceof HTMLElement) || event.defaultPrevented || event.altKey ||
        isComposing(event) || isEditableTarget(target) || target.closest('.cm-editor') ||
        document.querySelector('[aria-modal="true"], .cn-markdown-positioner, .cn-ios [aria-busy="true"]')) return

    const run = (action: () => void) => {
      event.preventDefault()
      if (!event.repeat) action()
    }
    const primary = hasPrimaryModifier(event)
    const page = settingsShortcut(event)
    if (page || key === '?') return run(() => settings(page === 'general' ? 'settings' : 'keys'))
    if (primary && shiftKey) return
    if (primary && code === 'KeyA' && vault.route.kind !== 'trash' && vault.visibleNotes.length) {
      return run(() => {
        if (vault.selectedIds.length === vault.visibleNotes.length) vault.finishSelection()
        else {
          if (!vault.selecting) vault.beginSelection()
          vault.selectVisibleNotes()
        }
      })
    }
    if (!vault.selecting) {
      if (primary && code === 'KeyG') return run(() => changeView(vault.viewMode === 'grid' ? 'split' : 'grid'))
      if ((primary && code === 'KeyK') || (!primary && key === '/')) return run(() => {
        const input = document.querySelector<HTMLInputElement>('.cn-ios-query input')
        if (input) input.focus()
        else searchFeed(vault)
      })
      if (canCreate && !shiftKey && (primary ? code === 'KeyN' : code === 'KeyC' || code === 'KeyL')) {
        return run(() => {
          const body = feed.querySelector<HTMLElement>('.cn-ios-quick:not([inert]) .ProseMirror')
          if (body && code === 'KeyC') body.focus()
          else captureActions({ vault, open }).create(code === 'KeyL')
        })
      }
    }
    if (primary) return
    if (key === 'Escape') {
      if (vault.selecting) run(() => vault.finishSelection())
      else if (target.closest('article')) run(() => target.blur())
      else if (vault.route.kind === 'search' || vault.hasSearchCriteria) run(vault.exitSearchMode)
      return
    }
    if (!shiftKey && ['KeyJ', 'KeyK', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(code)) {
      event.preventDefault()
      focusRow(feed, target, code)
      return
    }
    if (!vault.selecting || !vault.selectedIds.length) return
    const command = key === 'Delete' || key === 'Backspace' || key === '#' ? 'trash'
      : !shiftKey && code === 'KeyE' ? 'archive' : !shiftKey && code === 'KeyF' ? 'pin' : null
    if (command) run(() => document.querySelector<HTMLButtonElement>('[data-batch="' + command + '"]')?.click())
  })

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => handle(event)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}
