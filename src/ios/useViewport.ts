import { useLayoutEffect, useRef } from 'react'

// WKWebView can pan the visual viewport as well as shrink it when showing the keyboard.
export function useViewport() {
  const root = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const viewport = window.visualViewport
    const element = root.current
    if (!element || !viewport) return
    const update = () => {
      if (viewport.scale !== 1) return
      const keyboard = window.innerHeight - viewport.height > 90
      element.toggleAttribute('data-keyboard', keyboard)
      element.style.height = keyboard ? `${viewport.height}px` : ''
      element.style.top = keyboard ? `${viewport.offsetTop}px` : ''
    }
    update()
    viewport.addEventListener('resize', update)
    viewport.addEventListener('scroll', update)
    window.addEventListener('resize', update)
    return () => {
      viewport.removeEventListener('resize', update)
      viewport.removeEventListener('scroll', update)
      window.removeEventListener('resize', update)
    }
  }, [])
  return root
}

export function useCaretScroll() {
  const scroll = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const container = scroll.current
    if (!container) return
    let frame = 0
    const follow = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const active = document.activeElement
        if (!active || !container.contains(active)) return
        const group = active.closest('.cn-ios-task-group')
        // The keyboard can shrink a long title after WebKit has already revealed
        // its caret. Scroll the textarea itself, without moving a mid-title selection.
        if (active instanceof HTMLTextAreaElement && !group
          && active.selectionStart === active.value.length
          && active.scrollHeight > active.clientHeight) {
          active.scrollTop = active.scrollHeight - active.clientHeight
        }
        let cursor = active.getBoundingClientRect()
        if (group && active instanceof HTMLTextAreaElement) {
          const lines = active.value.slice(0, active.selectionEnd).split('\n')
          const row = group.querySelectorAll('.cn-ios-task-line > span')[lines.length - 1]
          const offset = lines.at(-1)?.length ?? 0
          if (row) {
            cursor = row.getBoundingClientRect()
            // IME composition can advance the caret before the mirror updates.
            if (row.firstChild instanceof Text && offset > 0 && offset <= row.firstChild.length) {
              const marker = document.createRange()
              marker.setStart(row.firstChild, offset - 1)
              marker.setEnd(row.firstChild, offset)
              const rect = marker.getBoundingClientRect()
              if (rect.height) cursor = rect
            }
          }
        } else if (active instanceof HTMLElement && active.isContentEditable) {
          const selection = window.getSelection()
          if (!selection?.rangeCount || !selection.isCollapsed || !active.contains(selection.focusNode)) return
          const range = selection.getRangeAt(0)
          const rect = range.getBoundingClientRect()
          const parent = range.endContainer.nodeType === Node.ELEMENT_NODE
            ? range.endContainer as HTMLElement : range.endContainer.parentElement
          cursor = rect.height ? rect : parent?.getBoundingClientRect() ?? cursor
        }
        const bounds = container.getBoundingClientRect()
        const top = cursor.top - bounds.top - 10
        const bottom = cursor.bottom - bounds.bottom + 18
        if (bottom > 0) container.scrollTop += bottom
        else if (top < 0) container.scrollTop += top
      })
    }
    const resize = new ResizeObserver(follow)
    resize.observe(container)
    document.addEventListener('selectionchange', follow)
    container.addEventListener('input', follow)
    container.addEventListener('focusin', follow)
    return () => {
      resize.disconnect()
      cancelAnimationFrame(frame)
      document.removeEventListener('selectionchange', follow)
      container.removeEventListener('input', follow)
      container.removeEventListener('focusin', follow)
    }
  }, [])
  return scroll
}
