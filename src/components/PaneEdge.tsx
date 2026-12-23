import { useEffect, useRef } from 'react'
import type { useSidebar } from '../hooks/useSidebar'

export function PaneEdge({ pane }: { pane: ReturnType<typeof useSidebar> }) {
  const { name, collapsed, preview, resizing } = pane
  const title = { sidebar: '侧栏', index: '笔记目录', composer: '新建区' }[name]
  const label = (!pane.canCollapse ? '调整' : collapsed ? (preview ? '固定' : '展开') : '收起') + title
  const pending = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(pending.current), [])

  return (
    <button type="button" className="cn-sidebar-edge" data-resizing={resizing}
      aria-label={label} aria-expanded={pane.canCollapse ? !collapsed : undefined}
      aria-controls={name === 'sidebar' ? 'cn-navigation' : 'cn-' + name}
      title={label + ' · 拖动调宽，双击分隔线重置'}
      {...pane.pointerHandlers}
      onPointerDown={event => {
        window.clearTimeout(pending.current)
        pane.pointerHandlers.onPointerDown(event)
      }}
      onClick={event => {
        if (event.detail && pane.didDrag.current) return
        if (!pane.canCollapse) {
          if (event.detail === 2 || !event.detail) pane.reset()
          return
        }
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
      {pane.canCollapse && <span aria-hidden="true" />}
    </button>
  )
}
