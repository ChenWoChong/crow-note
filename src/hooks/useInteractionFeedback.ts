import { useEffect, useRef, type FormEvent, type PointerEvent, type UIEvent } from 'react'

export function useInteractionFeedback() {
  const timers = useRef(new Map<HTMLElement, number>())
  const edge = useRef<HTMLElement | null>(null)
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

  function highlightEdge(target: HTMLElement | null) {
    if (edge.current === target) return
    edge.current?.removeAttribute('data-scroll-edge')
    target?.setAttribute('data-scroll-edge', '')
    edge.current = target
  }

  return {
    onPointerMoveCapture(event: PointerEvent) {
      if (event.pointerType !== 'mouse' || event.buttons) return
      const pane = (event.target as Element).closest<HTMLElement>('[data-scrollbar]')
      highlightEdge(pane && pane.getBoundingClientRect().right - event.clientX <= 18 ? pane : null)
    },
    onPointerLeave() {
      highlightEdge(null)
    },
    onScrollCapture(event: UIEvent) {
      const el = event.target
      if (el instanceof HTMLElement && el.matches('.cn-modal-scroll, .cn-composer-body, .cn-main, .cn-index, .cn-sidebar')) {
        if (el.matches('.cn-modal-scroll, .cn-composer-body')) el.toggleAttribute('data-scrolled', el.scrollTop > 0)
        mark(el, 'data-scrolling', 800)
      }
    },
    onInputCapture(event: FormEvent) {
      if (!(event.target instanceof Element)) return
      const page = event.target.closest<HTMLElement>('.cn-page, .cn-composer-wrap.is-page')
      if (page && !event.target.closest('.cn-popover')) mark(page, 'data-typing', 1200)
    },
  }
}
