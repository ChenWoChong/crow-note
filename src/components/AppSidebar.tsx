import type { KeyboardEvent } from 'react'
import { formatShortcut, isComposing } from '../lib/shortcuts'
import { PaneEdge } from './PaneEdge'
import { Archive, Bell, Pencil, FileText, Plus, Search, FolderOpen, Trash2 } from 'lucide-react'
import type { useSidebar } from '../hooks/useSidebar'
import { APP_NAME } from '../lib/brand'
import { Button } from './ui/button'
import { windowDragRegion } from './windowDragRegion'
import type { AppRoute } from '../types/note'

interface AppSidebarProps {
  sidebar: ReturnType<typeof useSidebar>
  onToggleWindowFullscreen: () => void
  route: AppRoute
  labels: string[]
  vaultPath: string | null
  isDefaultVault: boolean
  onOpenVault: () => void
  onNew: () => void
  onSearch: () => void
  onNavigate: (route: AppRoute) => void
  onOpenEditLabels: () => void
}

export function AppSidebar({
  sidebar,
  onToggleWindowFullscreen,
  route,
  labels,
  vaultPath,
  isDefaultVault,
  onOpenVault,
  onNew,
  onSearch,
  onNavigate,
  onOpenEditLabels,
}: AppSidebarProps) {
  const { collapsed, preview } = sidebar

  const vaultName = isDefaultVault ? '默认库' : vaultPath?.split(/[\\/]/).filter(Boolean).at(-1) ?? '笔记库'
  const isExpanded = !collapsed || preview

  const navItemProps = (target: AppRoute, divider = false) => {
    const active = route.kind === target.kind &&
      (route.kind !== 'label' || (target.kind === 'label' && route.label === target.label))
    return {
      className: `cn-nav-item${divider ? ' cn-nav-item--divider' : ''}${active ? ' is-active' : ''}`,
      'aria-current': active ? 'page' as const : undefined,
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
    <div className={`cn-sidebar-panel${preview ? ' is-hover-overlay' : ''}`}
      onMouseLeave={event => {
        if (!event.currentTarget.querySelector('.cn-sidebar :focus-visible')) sidebar.leavePreview(event.relatedTarget)
      }}>
      <aside
        id="cn-navigation"
        className={`cn-sidebar${isExpanded ? '' : ' is-collapsed'}`}
        onMouseEnter={sidebar.showPreview}
        onFocus={sidebar.showPreview}
        onBlur={event => {
          if (!event.currentTarget.contains(event.relatedTarget) && !event.currentTarget.matches(':hover')) {
            sidebar.leavePreview(null)
          }
        }}
        aria-label="主导航"
      >
        <nav className="cn-sidebar-nav" onKeyDown={navigateByKey}>
          <div className="cn-brand" {...windowDragRegion(onToggleWindowFullscreen)}>
            <span className="cn-logo-mark" aria-hidden="true" />
            {isExpanded && <span className="cn-brand-title">{APP_NAME}</span>}
          </div>
          <Button className="cn-create" aria-label="新建笔记" title={formatShortcut('新建笔记 (⌘N)')} onClick={onNew}>
            <Plus />{isExpanded && <>新建笔记<kbd>{formatShortcut('⌘ N')}</kbd></>}
          </Button>
          <button type="button" {...navItemProps({ kind: 'search' })}
            title="搜索" onClick={onSearch}>
            <span className="cn-nav-icon"><Search /></span>
            <span className="cn-nav-label">搜索</span>
            {isExpanded && <kbd>{formatShortcut('⌘ K')}</kbd>}
          </button>
          <button
            type="button"
            {...navItemProps({ kind: 'home' })}
            onClick={() => onNavigate({ kind: 'home' })}
            title="全部笔记"
          >
            <span className="cn-nav-icon">
              <FileText size={20} />
            </span>
            <span className="cn-nav-label">全部笔记</span>
          </button>

          <button
            type="button"
            {...navItemProps({ kind: 'reminders' }, true)}
            onClick={() => onNavigate({ kind: 'reminders' })}
            title="提醒"
          >
            <span className="cn-nav-icon">
              <Bell size={20} />
            </span>
            <span className="cn-nav-label">提醒</span>
          </button>

          <span className="cn-label-heading">标签</span>
          {labels.map((label, index) => (
            <button
              key={label}
              type="button"
              {...navItemProps({ kind: 'label', label })}
              onClick={() => onNavigate({ kind: 'label', label })}
              title={label}
            >
              <span className="cn-nav-icon">
                <i className="cn-label-dot" data-tone={index % 5} />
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
            {...navItemProps({ kind: 'archive' })}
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
            {...navItemProps({ kind: 'trash' })}
            onClick={() => onNavigate({ kind: 'trash' })}
            title="回收站"
          >
            <span className="cn-nav-icon">
              <Trash2 size={20} />
            </span>
            <span className="cn-nav-label">回收站</span>
          </button>
        </nav>

        <Button variant="ghost" className="cn-sidebar-footer" title={vaultPath ?? '切换笔记库'} onClick={onOpenVault}>
          <FolderOpen />{isExpanded && <span>{vaultName}</span>}
        </Button>
      </aside>
      <PaneEdge pane={sidebar} />
    </div>
  )
}
