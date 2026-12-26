import { useLayoutEffect, useRef, type MouseEvent, type PointerEvent as ReactPointerEvent } from 'react'
import type { Note } from '../types/note'
import { edgeScroll, intersects, marqueeBounds } from '../lib/cardMarquee'
import { isComposing } from '../lib/shortcuts'

const controls = [
  'button', 'a', 'input', 'textarea', 'select', 'img', '[role="checkbox"]', '[contenteditable="true"]',
  '.cn-chip', '.cn-popover', '.cn-composer-wrap', '.cn-card-action-rail', '.cn-card-links',
].join(',')
const readableText = '.cn-card-title, .cn-card-body, .cn-card-check-text, .cn-milkdown-host'
const dragThreshold = 4
const textHoldMs = 250

export function useCardMarquee(
  notes: readonly Note[] | null,
  selected: ReadonlySet<string>,
  select: (ids: ReadonlySet<string>) => void,
) {
  const boxRef = useRef<HTMLDivElement>(null)
  const stop = useRef<() => void>(undefined)
  const suppressClick = useRef(false)

  useLayoutEffect(() => () => stop.current?.(), [notes])

  function onPointerDown(event: ReactPointerEvent<HTMLElement>) {
    if (!event.isPrimary || event.button !== 0) return
    stop.current?.()
    suppressClick.current = false
    const box = boxRef.current
    const pane = box?.closest<HTMLElement>('.cn-main')
    const target = event.target as Element
    if (!notes?.length || !box || !pane || event.pointerType !== 'mouse' || event.defaultPrevented ||
      (!pane.contains(target) && !target.matches('.cn-composer-frame')) ||
      target.closest(controls) || document.querySelector('.cn-popover, dialog[open], [aria-modal="true"]')) return
    const card = target.closest('.cn-card')
    if (card && !card.hasAttribute('data-selectable')) return
    const bounds = pane.getBoundingClientRect()
    if (event.clientX >= bounds.left + pane.clientWidth) return

    const { pointerId, clientX: startX, clientY, timeStamp } = event
    // The blank margin beneath the composer looks like part of the grid.
    const startY = Math.max(clientY, bounds.top)
    const startScroll = pane.scrollTop
    const additive = event.shiftKey || event.metaKey || event.ctrlKey
    const overText = target.closest(readableText)
    const controller = new AbortController()
    const options = { signal: controller.signal, capture: true }
    let x = startX
    let y = clientY
    let frame = 0
    let lastFrame = 0
    let cards: HTMLElement[] | undefined
    let previous: ReadonlySet<string> | undefined

    const finish = () => {
      controller.abort()
      cancelAnimationFrame(frame)
      cards = undefined
      pane.removeAttribute('data-selecting')
      if (pane.hasPointerCapture(pointerId)) pane.releasePointerCapture(pointerId)
      stop.current = undefined
    }

    function cancel(event: Event) {
      if (event instanceof PointerEvent && event.pointerId !== pointerId) return
      if (cards) select(selected)
      finish()
    }

    const draw = () => {
      if (!cards) return
      const { left, top, bottom } = pane.getBoundingClientRect()
      const view = { left, top, bottom, right: left + pane.clientWidth }
      const originY = startY + startScroll - pane.scrollTop
      const area = marqueeBounds(view, startX, originY, x, y)
      const next = new Set(additive ? selected : undefined)
      for (const el of cards) {
        const id = el.dataset.noteId
        if (id && intersects(area, el.getBoundingClientRect())) next.add(id)
      }
      box.style.transform = `translate(${area.left}px, ${area.visibleTop}px)`
      box.style.width = `${area.right - area.left}px`
      box.style.height = `${area.visibleBottom - area.visibleTop}px`
      const prev = previous
      if (prev && prev.size === next.size && [...next].every(id => prev.has(id))) return
      previous = next
      select(next)
    }

    const update = (time: number) => {
      frame = 0
      const delta = edgeScroll(pane.getBoundingClientRect(), y, time - lastFrame)
      lastFrame = time
      const before = pane.scrollTop
      if (delta) pane.scrollTop += delta
      draw()
      if (before !== pane.scrollTop) schedule()
    }

    function schedule() {
      if (cards && !frame) frame = requestAnimationFrame(update)
    }

    const move = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return
      if (!(e.buttons & 1)) return cancel(e)
      x = e.clientX
      y = e.clientY
      if (!cards) {
        if (clientY < bounds.top && y < bounds.top) return
        if (Math.hypot(x - startX, y - clientY) < dragThreshold) return
        // A quick drag on words still selects native text for copying.
        if (overText && !additive && e.timeStamp - timeStamp < textHoldMs) return finish()
        cards = Array.from(pane.querySelectorAll<HTMLElement>('.cn-card[data-selectable]'))
        lastFrame = e.timeStamp
        suppressClick.current = true
        pane.setPointerCapture(pointerId)
        pane.setAttribute('data-selecting', '')
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
        window.getSelection()?.removeAllRanges()
      }
      e.preventDefault()
      schedule()
    }

    stop.current = finish
    window.addEventListener('pointermove', move, options)
    window.addEventListener('pointerup', e => {
      if (e.pointerId !== pointerId) return
      if (cards) {
        x = e.clientX
        y = e.clientY
        draw()
      } else if (!card && !additive && selected.size) select(new Set())
      finish()
    }, options)
    window.addEventListener('keydown', e => {
      if (isComposing(e)) return
      if (cards) e.stopPropagation()
      if (e.key !== 'Escape') return
      if (cards) {
        e.preventDefault()
        select(new Set())
      }
      suppressClick.current = true
      finish()
    }, options)
    pane.addEventListener('scroll', schedule, options)
    pane.addEventListener('lostpointercapture', cancel, options)
    window.addEventListener('pointercancel', cancel, options)
    window.addEventListener('blur', cancel, { signal: controller.signal })
    window.addEventListener('resize', cancel, options)
  }

  function onClickCapture(event: MouseEvent) {
    if (!suppressClick.current || !event.detail) return
    suppressClick.current = false
    event.preventDefault()
    event.stopPropagation()
  }

  return { boxRef, onPointerDown, onClickCapture }
}
