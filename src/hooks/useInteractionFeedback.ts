import { useEffect, useRef, type FormEvent, type UIEvent } from 'react'

export function useInteractionFeedback() {
  const timers = useRef(new Map<HTMLElement, number>())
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

  return {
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
