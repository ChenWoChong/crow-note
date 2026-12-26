import { useRef, type TouchEvent } from 'react'

export async function slideOut(page: HTMLElement | null) {
  if (!page || document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const animation = page.animate(
    [{ transform: getComputedStyle(page).transform }, { transform: 'translateX(100%)' }],
    { duration: 175, easing: 'ease-out', fill: 'forwards' },
  )
  await animation.finished.catch(() => {})
}

export function useBackSwipe(back: () => Promise<void>) {
  const gesture = useRef<{ x: number; y: number; dx: number; time: number } | null>(null)
  const reset = (page: HTMLElement) => {
    page.style.removeProperty('transition')
    page.style.removeProperty('transform')
    gesture.current = null
  }
  return {
    onTouchStart(event: TouchEvent<HTMLElement>) {
      const point = event.touches[0]
      if (event.touches.length !== 1 || point.clientX > 32) return reset(event.currentTarget)
      gesture.current = { x: point.clientX, y: point.clientY, dx: 0, time: performance.now() }
    },
    onTouchMove(event: TouchEvent<HTMLElement>) {
      const current = gesture.current
      if (!current) return
      const point = event.touches[0]
      const dx = point.clientX - current.x
      if (dx < 0 || Math.abs(point.clientY - current.y) > Math.max(12, dx)) return reset(event.currentTarget)
      current.dx = dx
      event.currentTarget.style.transition = 'none'
      event.currentTarget.style.transform = `translateX(${dx}px)`
    },
    onTouchEnd(event: TouchEvent<HTMLElement>) {
      const current = gesture.current
      if (!current) return
      const speed = current.dx / Math.max(1, performance.now() - current.time)
      const complete = current.dx > event.currentTarget.clientWidth * 0.32 || (current.dx > 45 && speed > 0.45)
      const page = event.currentTarget
      gesture.current = null
      if (complete) void back().finally(() => reset(page))
      else reset(page)
    },
    onTouchCancel(event: TouchEvent<HTMLElement>) { reset(event.currentTarget) },
  }
}
