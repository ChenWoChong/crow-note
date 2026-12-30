import { isComposing } from '../lib/shortcuts'
import { useEffectEvent, useLayoutEffect, type RefObject } from 'react'

const focusable = 'button, input, textarea, select, a[href], [contenteditable="true"], [tabindex]'

export function useDialogFocus(ref: RefObject<HTMLElement | null>, enabled = true, onEscape?: () => void) {
  const escape = useEffectEvent((event: KeyboardEvent) => {
    if (!onEscape) return
    event.preventDefault()
    event.stopPropagation()
    onEscape()
  })

  useLayoutEffect(() => {
    const dialog = ref.current
    if (!dialog || !enabled) return
    const previous = document.activeElement
    // Focusing a contenteditable after a modal can put the caret at its start.
    const selection = previous instanceof HTMLElement && previous.isContentEditable ? window.getSelection() : null
    const range = selection?.rangeCount ? selection.getRangeAt(0).cloneRange() : null
    const backwards = range && selection?.focusNode === range.startContainer && selection.focusOffset === range.startOffset
    const targets = () => Array.from(dialog.querySelectorAll<HTMLElement>(focusable))
      .filter(el => el.tabIndex >= 0 && !el.matches(':disabled') && !el.closest('[inert]') && el.getClientRects().length)
    const initial = dialog.querySelector<HTMLElement>('[data-initial-focus="editor"]') ??
      dialog.querySelector<HTMLElement>('[data-initial-focus]') ?? targets()[0]
    initial?.focus({ preventScroll: true })

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || isComposing(event) || (event.key !== 'Tab' && event.key !== 'Escape')) return
      // A confirmation can sit above the label editor or the document reader.
      // HTMLDialogElement.close() removes open synchronously, while its
      // close event (and React unmount) can follow the next Escape key.
      const dialogs = document.querySelectorAll('[aria-modal="true"]:not(dialog:not([open]))')
      if (dialogs[dialogs.length - 1] !== dialog) return
      if (event.key === 'Escape') return escape(event)
      const controls = targets()
      const first = controls[0]
      const last = controls[controls.length - 1]
      const active = document.activeElement
      if (!dialog.contains(active) || active === (event.shiftKey ? first : last)) {
        event.preventDefault()
        const next = event.shiftKey ? last : first
        next?.focus()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      // The workspace is still inert while a sheet unmounts. Its owner
      // restores the card after commit, when focus can actually move.
      if (!(previous instanceof HTMLElement) || previous === document.body || !previous.isConnected || previous.closest('[inert]')) return
      previous.focus({ preventScroll: true })
      if (selection && range && previous.contains(range.commonAncestorContainer)) {
        const { startContainer, startOffset, endContainer, endOffset } = range
        if (backwards) selection.setBaseAndExtent(endContainer, endOffset, startContainer, startOffset)
        else selection.setBaseAndExtent(startContainer, startOffset, endContainer, endOffset)
      }
    }
  }, [ref, enabled])
}
