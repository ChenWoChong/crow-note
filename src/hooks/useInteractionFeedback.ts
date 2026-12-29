import { useEffect, useRef, type FormEvent, type PointerEvent, type UIEvent } from 'react'

export function useInteractionFeedback() {
  const timers = useRef(new Map<HTMLElement, number>())
  const activePane = useRef<HTMLElement | null>(null)
  useEffect(() => {
    const pending = timers.current
    return () => {
      pending.forEach(timer => window.clearTimeout(timer))
      pending.clear()
    }
  }, [])

  function mark(target: HTMLElement, attribute: string, duration: number) {
    const pending = timers.current
    if (!pending.has(target)) target.setAttribute(attribute, '')
    else window.clearTimeout(pending.get(target))
    pending.set(target, window.setTimeout(() => {
      target.removeAttribute(attribute)
      pending.delete(target)
    }, duration))
  }

  function switchPane(next: HTMLElement | null) {
    const previous = activePane.current
    if (previous === next) return
    if (previous) {
      previous.removeAttribute('data-scroll-edge')
      previous.removeAttribute('data-scrolling')
      window.clearTimeout(timers.current.get(previous))
      timers.current.delete(previous)
    }
    activePane.current = next
  }

  return {
    onPointerMoveCapture(event: PointerEvent) {
      if (event.pointerType !== 'mouse' || event.buttons) return
      const pane = (event.target as Element).closest<HTMLElement>('[data-scrollbar]')
      switchPane(pane)
      if (!pane) return
      const distance = pane.getBoundingClientRect().right - event.clientX
      pane.toggleAttribute('data-scroll-edge', distance >= 0 && distance <= 18)
    },
    onPointerLeave() {
      switchPane(null)
    },
    onScrollCapture(event: UIEvent) {
      const el = event.target
      if (!(el instanceof HTMLElement) || !el.hasAttribute('data-scrollbar')) return
      switchPane(el)
      if (el.matches('.cn-modal-scroll, .cn-composer-body')) el.toggleAttribute('data-scrolled', el.scrollTop > 0)
      mark(el, 'data-scrolling', 800)
    },
    onInputCapture(event: FormEvent) {
      if (!(event.target instanceof Element)) return
      const page = event.target.closest<HTMLElement>('.cn-page, .cn-composer-wrap.is-page')
      if (page && !event.target.closest('.cn-popover')) mark(page, 'data-typing', 1200)
    },
  }
}
