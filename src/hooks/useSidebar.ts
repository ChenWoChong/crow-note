import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { APP_SLUG } from '../lib/brand'

const panes = {
  sidebar: { min: 180, max: 360, closed: 72, initial: 196 },
  composer: { min: 344, max: 760, closed: 44, initial: 0 },
  index: { min: 180, max: 420, closed: 26, initial: 0 },
}

function readPreference(key: string, pane: typeof panes[keyof typeof panes]) {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? 'null')
    if (Number.isInteger(saved?.width) && (saved.width === pane.initial ||
      (saved.width >= pane.min && saved.width <= pane.max))) {
      return { width: saved.width as number, collapsed: saved.collapsed === true }
    }
  } catch {
    // The layout also works when browser storage is unavailable.
  }
  return { width: pane.initial, collapsed: false }
}

export function useSidebar(name: keyof typeof panes, left = 0, canCollapse = true) {
  const pane = panes[name]
  const key = APP_SLUG + ':' + name
  const [preference, setPreference] = useState(() => readPreference(key, pane))
  const [preview, setPreview] = useState(false)
  const [viewport, setViewport] = useState(window.innerWidth)
  const [dragWidth, setDragWidth] = useState<number | null>(null)
  const drag = useRef<{ id: number, offset: number, start: number } | null>(null)
  const didDrag = useRef(false)
  const resizing = dragWidth !== null
  const room = viewport - left
  const reserve = { sidebar: 588, composer: 548, index: 378 }[name]
  const limit = Math.min(pane.max, room - reserve)
  const preferred = preference.width || (name === 'composer'
    ? room * .36 : viewport <= 960 ? 210 : Math.min(306, viewport * .23))
  const collapsed = canCollapse && (dragWidth === null ? preference.collapsed : dragWidth === pane.closed)
  const width = bounded(resizing && !collapsed ? dragWidth : preferred)

  useEffect(() => {
    const onResize = () => setViewport(window.innerWidth)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  function commit(next: typeof preference) {
    setPreview(false)
    setPreference(next)
    try {
      localStorage.setItem(key, JSON.stringify(next))
    } catch {
      // Keep this session's layout.
    }
  }

  function bounded(value: number) {
    return Math.round(Math.max(pane.min, Math.min(limit, value)))
  }

  function measure(x: number, offset: number) {
    const size = x - offset - left
    return canCollapse && size < pane.min - 72 ? pane.closed : bounded(size)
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
      setPreview(false)
      setDragWidth(measure(event.clientX, start.offset))
    },
    onPointerUp(event: PointerEvent<HTMLButtonElement>) {
      const start = drag.current
      if (!start || start.id !== event.pointerId) return
      if (didDrag.current) {
        const size = measure(event.clientX, start.offset)
        commit(size === pane.closed ? { ...preference, collapsed: true } : { width: size, collapsed: false })
      }
      drag.current = null
      setDragWidth(null)
    },
    onLostPointerCapture() {
      drag.current = null
      setDragWidth(null)
    },
  }

  return {
    name, width, collapsed, resizing, pointerHandlers, didDrag, canCollapse,
    fits: limit >= pane.min,
    occupied: collapsed ? pane.closed : width,
    preview: collapsed && preview,
    showPreview: () => { if (collapsed && !resizing) setPreview(true) },
    leavePreview(target: EventTarget | null) {
      // Keep the view buttons stationary when crossing from the rail to the header.
      if (name === 'sidebar' && target instanceof Element && target.closest('.cn-sidebar-panel, .cn-header')) return
      setPreview(false)
    },
    toggle: () => commit({ ...preference, collapsed: !collapsed }),
    reset: () => commit({ width: pane.initial, collapsed: false }),
    adjust: (step: number) => commit({ width: bounded(width + step), collapsed: false }),
  }
}
