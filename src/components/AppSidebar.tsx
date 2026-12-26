import { Archive, Bell, Pencil, StickyNote, Tag, Trash2 } from 'lucide-react'
import { useState, type KeyboardEvent } from 'react'
import { isComposing } from '../lib/shortcuts'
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

  const [keyboardExpanded, setKeyboardExpanded] = useState(false)
  const isExpanded = !collapsed || hoverExpanded || keyboardExpanded

  const isRouteActive = (target: AppRoute) => {
    if (target.kind !== route.kind) return false
    if (target.kind === 'label' && route.kind === 'label') {
      return target.label === route.label
    }
    return true
  }

  const navItemProps = (target: AppRoute) => {
    const active = isRouteActive(target)
    return {
      className: `cn-nav-item ${active ? 'is-active' : ''}`,
      'aria-current': active ? 'page' as const : undefined,
      onClick: () => onNavigate(target),
    }
  }

  const navigateByKey = (event: KeyboardEvent<HTMLElement>) => {
    if (isComposing(event.nativeEvent) || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    const items = Array.from(event.currentTarget.querySelectorAll('button'))
    const index = items.findIndex((item) => item === event.target)
    if (index < 0) return
    let next: number
    if (event.key === 'ArrowDown') next = (index + 1) % items.length
    else if (event.key === 'ArrowUp') next = (index + items.length - 1) % items.length
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = items.length - 1
    else return
    event.preventDefault()
    event.stopPropagation()
    items[next].focus()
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
        id="cn-sidebar"
        className={`cn-sidebar ${!isExpanded ? 'is-collapsed' : ''} ${collapsed && isExpanded ? 'is-hover-overlay' : ''}`}
        aria-label="主导航"
      >
        <nav
          className="cn-sidebar-nav"
          aria-label="记事导航"
          onKeyDown={navigateByKey}
          onFocus={(event) => setKeyboardExpanded(event.target.matches(':focus-visible'))}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) setKeyboardExpanded(false)
          }}
        >
          <button
            type="button"
            {...navItemProps({ kind: 'home' })}
            title="记事"
          >
            <span className="cn-nav-icon">
              <StickyNote size={20} />
            </span>
            <span className="cn-nav-label">记事</span>
          </button>

          <button
            type="button"
            {...navItemProps({ kind: 'reminders' })}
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
              {...navItemProps({ kind: 'label', label })}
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
            className="cn-nav-item"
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
            {...navItemProps({ kind: 'archive' })}
            title="归档"
          >
            <span className="cn-nav-icon">
              <Archive size={20} />
            </span>
            <span className="cn-nav-label">归档</span>
          </button>

          <button
            type="button"
            {...navItemProps({ kind: 'trash' })}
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
