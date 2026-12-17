import { Archive, Bell, Pencil, StickyNote, Tag, Trash2 } from 'lucide-react'
import { useState } from 'react'
import type { AppRoute } from '../types/note'

interface AppSidebarProps {
  collapsed: boolean
  route: AppRoute
  labels: string[]
  vaultPath: string | null
  onNavigate: (route: AppRoute) => void
  onOpenEditLabels: () => void
}

export function AppSidebar({
  collapsed,
  route,
  labels,
  vaultPath,
  onNavigate,
  onOpenEditLabels,
}: AppSidebarProps) {
  const [hoverExpanded, setHoverExpanded] = useState(false)

  const isExpanded = !collapsed || hoverExpanded

  const isRouteActive = (target: AppRoute) => {
    if (target.kind !== route.kind) return false
    if (target.kind === 'label' && route.kind === 'label') {
      return target.label === route.label
    }
    return true
  }

  return (
    <div
      className="cn-sidebar-slot"
      onMouseEnter={() => {
        if (collapsed) setHoverExpanded(true)
      }}
      onMouseLeave={() => setHoverExpanded(false)}
    >
      <aside
        className={`cn-sidebar ${!isExpanded ? 'is-collapsed' : ''} ${collapsed && hoverExpanded ? 'is-hover-overlay' : ''}`}
        aria-label="主导航"
      >
        <nav className="cn-sidebar-nav">
          <button
            type="button"
            className={`cn-nav-item ${isRouteActive({ kind: 'home' }) ? 'is-active' : ''}`}
            onClick={() => onNavigate({ kind: 'home' })}
            title="记事"
          >
            <span className="cn-nav-icon">
              <StickyNote size={20} />
            </span>
            <span className="cn-nav-label">记事</span>
          </button>

          <button
            type="button"
            className={`cn-nav-item cn-nav-item--divider ${isRouteActive({ kind: 'reminders' }) ? 'is-active' : ''}`}
            onClick={() => onNavigate({ kind: 'reminders' })}
            title="提醒"
          >
            <span className="cn-nav-icon">
              <Bell size={20} />
            </span>
            <span className="cn-nav-label">提醒</span>
          </button>

          {labels.map((label) => (
            <button
              key={label}
              type="button"
              className={`cn-nav-item ${isRouteActive({ kind: 'label', label }) ? 'is-active' : ''}`}
              onClick={() => onNavigate({ kind: 'label', label })}
              title={label}
            >
              <span className="cn-nav-icon">
                <Tag size={20} />
              </span>
              <span className="cn-nav-label">{label}</span>
            </button>
          ))}

          <button
            type="button"
            className="cn-nav-item cn-nav-item--divider"
            onClick={onOpenEditLabels}
            title="修改标签"
          >
            <span className="cn-nav-icon">
              <Pencil size={20} />
            </span>
            <span className="cn-nav-label">修改标签</span>
          </button>

          <button
            type="button"
            className={`cn-nav-item ${isRouteActive({ kind: 'archive' }) ? 'is-active' : ''}`}
            onClick={() => onNavigate({ kind: 'archive' })}
            title="归档"
          >
            <span className="cn-nav-icon">
              <Archive size={20} />
            </span>
            <span className="cn-nav-label">归档</span>
          </button>

          <button
            type="button"
            className={`cn-nav-item ${isRouteActive({ kind: 'trash' }) ? 'is-active' : ''}`}
            onClick={() => onNavigate({ kind: 'trash' })}
            title="回收站"
          >
            <span className="cn-nav-icon">
              <Trash2 size={20} />
            </span>
            <span className="cn-nav-label">回收站</span>
          </button>
        </nav>

        {isExpanded ? (
          <div className="cn-sidebar-footer" title={vaultPath ?? ''}>
            <span>本地 Markdown 笔记库</span>
          </div>
        ) : null}
      </aside>
    </div>
  )
}
