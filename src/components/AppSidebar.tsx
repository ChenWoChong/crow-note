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
  const toggleLabel = collapsed ? (preview ? '固定侧栏' : '展开侧栏') : '收起侧栏'

  const isRouteActive = (target: AppRoute) => {
    if (target.kind !== route.kind) return false
    if (target.kind === 'label' && route.kind === 'label') {
      return target.label === route.label
    }
    return true
  }

  return (
    <div className={`cn-sidebar-panel${preview ? ' is-hover-overlay' : ''}`}
      onMouseLeave={event => sidebar.leavePreview(event.relatedTarget)}>
      <aside
        id="cn-navigation"
        className={`cn-sidebar${isExpanded ? '' : ' is-collapsed'}`}
        onMouseEnter={sidebar.showPreview}
        aria-label="主导航"
      >
        <nav className="cn-sidebar-nav">
          <div className="cn-brand" {...windowDragRegion(onToggleWindowFullscreen)}>
            <span className="cn-logo-mark" aria-hidden="true" />
            {isExpanded && <span className="cn-brand-title">{APP_NAME}</span>}
          </div>
          <Button className="cn-create" aria-label="新建笔记" title="新建笔记 (⌘N)" onClick={onNew}>
            <Plus />{isExpanded && <>新建笔记<kbd>⌘ N</kbd></>}
          </Button>
          <button type="button" className={`cn-nav-item ${route.kind === 'search' ? 'is-active' : ''}`}
            title="搜索" onClick={onSearch}>
            <span className="cn-nav-icon"><Search /></span>
            <span className="cn-nav-label">搜索</span>
            {isExpanded && <kbd>⌘ K</kbd>}
          </button>
          <button
            type="button"
            className={`cn-nav-item ${isRouteActive({ kind: 'home' }) ? 'is-active' : ''}`}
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
            className={`cn-nav-item cn-nav-item--divider ${isRouteActive({ kind: 'reminders' }) ? 'is-active' : ''}`}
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
              className={`cn-nav-item ${isRouteActive({ kind: 'label', label }) ? 'is-active' : ''}`}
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

        <Button variant="ghost" className="cn-sidebar-footer" title={vaultPath ?? '切换笔记库'} onClick={onOpenVault}>
          <FolderOpen />{isExpanded && <span>{vaultName}</span>}
        </Button>
      </aside>
      <button type="button" className="cn-sidebar-edge"
        aria-label={toggleLabel} aria-expanded={!collapsed} aria-controls="cn-navigation"
        title={toggleLabel + ' · 左右拖动调整宽度'}
        {...sidebar.pointerHandlers}
        onClick={event => sidebar.toggle(event.detail === 0)}
        onKeyDown={event => {
          if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
          event.preventDefault()
          sidebar.adjust(event.key === 'ArrowLeft' ? -12 : 12)
        }}>
        <span aria-hidden="true" />
      </button>
    </div>
  )
}
