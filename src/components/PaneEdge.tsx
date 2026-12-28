import { useEffect, useRef } from 'react'
import type { useSidebar } from '../hooks/useSidebar'

export function PaneEdge({ pane }: { pane: ReturnType<typeof useSidebar> }) {
  const { name, collapsed, preview, resizing } = pane
  const label = (collapsed ? (preview ? '固定' : '展开') : '收起') + (name === 'sidebar' ? '侧栏' : '笔记目录')
  const pending = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(pending.current), [])

  return (
    <button type="button" className="cn-sidebar-edge" data-resizing={resizing}
      aria-label={label} aria-expanded={!collapsed} aria-controls={name === 'sidebar' ? 'cn-navigation' : 'cn-index'}
      aria-keyshortcuts="Enter Space ArrowLeft ArrowRight"
      title={label + ' · 回车或空格切换，← → 或拖动调宽，双击分隔线重置'}
      {...pane.pointerHandlers}
      onPointerDown={event => {
        window.clearTimeout(pending.current)
        pane.pointerHandlers.onPointerDown(event)
      }}
      onClick={event => {
        if (event.detail && pane.didDrag.current) return
        const handle = event.currentTarget.firstElementChild!.getBoundingClientRect()
        if (!event.detail || (event.clientY >= handle.top && event.clientY <= handle.bottom)) pane.toggle()
        else if (event.detail === 2) pane.reset()
        else pending.current = window.setTimeout(pane.toggle, 240)
      }}
      onKeyDown={event => {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
        event.preventDefault()
        pane.adjust(event.key === 'ArrowLeft' ? -12 : 12)
      }}>
      <span aria-hidden="true" />
    </button>
  )
}
