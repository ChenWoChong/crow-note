import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react'
import { APP_SLUG } from '../lib/brand'

const key = APP_SLUG + ':sidebar'
const minimum = 180
const maximum = 360
const initial = { width: 196, collapsed: false }

function readSidebar() {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? 'null')
    if (Number.isInteger(saved?.width) && saved.width >= minimum && saved.width <= maximum) {
      return { width: saved.width as number, collapsed: saved.collapsed === true }
    }
  } catch {
    // The layout also works when browser storage is unavailable.
  }
  return initial
}

function widthLimit() {
  // Leave room for the document index and the editor at the minimum window size.
  return Math.max(minimum, Math.min(maximum, window.innerWidth - 588))
}

export function useSidebar() {
  const [preference, setPreference] = useState(readSidebar)
  const [preview, setPreview] = useState(false)
  const [limit, setLimit] = useState(widthLimit)
  const [dragWidth, setDragWidth] = useState<number | null>(null)
  const drag = useRef<{ id: number, offset: number, start: number } | null>(null)
  const didDrag = useRef(false)
  const resizing = dragWidth !== null
  const collapsed = preference.collapsed && !resizing
  const width = Math.min(dragWidth ?? preference.width, limit)

  useEffect(() => {
    const onResize = () => setLimit(widthLimit())
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  function commit(next: typeof initial) {
    setPreview(false)
    setPreference(next)
    try {
      localStorage.setItem(key, JSON.stringify(next))
    } catch {
      // Keep this session's layout.
    }
  }

  function bounded(value: number) {
    return Math.round(Math.max(minimum, Math.min(limit, value)))
  }

  const pointerHandlers = {
    onPointerDown(event: PointerEvent<HTMLButtonElement>) {
      if (event.button !== 0 || !event.isPrimary) return
      didDrag.current = false
      const edge = event.currentTarget.getBoundingClientRect()
      drag.current = { id: event.pointerId, start: event.clientX, offset: event.clientX - (edge.left + edge.width / 2) }
      event.currentTarget.setPointerCapture(event.pointerId)
      event.preventDefault()
    },
    onPointerMove(event: PointerEvent<HTMLButtonElement>) {
      const start = drag.current
      if (!start || start.id !== event.pointerId || (!didDrag.current && Math.abs(event.clientX - start.start) < 4)) return
      didDrag.current = true
      setDragWidth(bounded(event.clientX - start.offset))
    },
    onPointerUp(event: PointerEvent<HTMLButtonElement>) {
      const start = drag.current
      if (!start || start.id !== event.pointerId) return
      if (didDrag.current) commit({ width: bounded(event.clientX - start.offset), collapsed: false })
      drag.current = null
      setDragWidth(null)
    },
    onLostPointerCapture() {
      drag.current = null
      setDragWidth(null)
    },
  }

  return {
    collapsed, resizing, pointerHandlers,
    preview: collapsed && preview,
    showPreview: () => { if (collapsed) setPreview(true) },
    leavePreview(target: EventTarget | null) {
      // Keep the view buttons stationary when crossing from the rail to the header.
      if (!(target instanceof Element && target.closest('.cn-sidebar-panel, .cn-header'))) setPreview(false)
    },
    style: { '--cn-sidebar-open': width + 'px' } as CSSProperties,
    toggle: (keyboard: boolean) => {
      if (keyboard || !didDrag.current) commit({ ...preference, collapsed: !collapsed })
    },
    adjust: (step: number) => commit({ width: bounded(width + step), collapsed: false }),
  }
}
