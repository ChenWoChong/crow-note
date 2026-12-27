import type { KeyboardEvent } from 'react'
import { formatShortcut, isComposing } from '../lib/shortcuts'
import { PaneEdge } from './PaneEdge'
import {
  Archive,
  BookOpen,
  ChevronDown,
  FileText,
  NotebookPen,
  Pencil,
  Plus,
  Search,
  Settings,
  Trash2,
  X,
} from 'lucide-react'
import type { useSidebar } from '../hooks/useSidebar'
import type { WorkspaceView } from '../hooks/useNoteVault'
import { APP_NAME } from '../lib/brand'
import { routeTitle } from '../lib/notes'
import type { NoteQuery } from '../lib/noteQuery'
import { Button } from './ui/button'
import { Input } from './ui/input'
import { windowDragRegion } from './windowDragRegion'
import type { AppRoute } from '../types/note'
import { BrandMark } from './BrandMark'

interface AppSidebarProps {
  sidebar: ReturnType<typeof useSidebar>
  onToggleWindowFullscreen: () => void
  route: AppRoute
  viewMode: WorkspaceView
  query: NoteQuery
  labels: string[]
  cloudError: string
  onOpenSettings: () => void
  onNew: () => void
  onSearch: () => void
  onQueryChange: (patch: Partial<NoteQuery>) => void
  onExitSearch: () => void
  onNavigate: (route: AppRoute) => void
  onOpenView: (view: WorkspaceView) => void
  onOpenEditLabels: () => void
}

export function AppSidebar({
  sidebar,
  onToggleWindowFullscreen,
  route,
  viewMode,
  query,
  labels,
  cloudError,
  onOpenSettings,
  onNew,
  onSearch,
  onQueryChange,
  onExitSearch,
  onNavigate,
  onOpenView,
  onOpenEditLabels,
}: AppSidebarProps) {
  const { collapsed, preview } = sidebar

  const isExpanded = !collapsed || preview
  const filterCount = [query.type, query.color, query.label].filter(Boolean).length
  const searchLabel = route.kind === 'home' || route.kind === 'search' ? '搜索全部笔记' : '搜索' + routeTitle(route)

  const navItemProps = (target: AppRoute, divider = false) => {
    const active = route.kind === target.kind &&
      (route.kind !== 'label' || (target.kind === 'label' && route.label === target.label))
    return {
      className: `cn-nav-item${divider ? ' cn-nav-item--divider' : ''}${active ? ' is-active' : ''}`,
      'aria-current': active ? 'page' as const : undefined,
    }
  }

  const viewItemProps = (view: WorkspaceView) => {
    const active = route.kind === 'home' && viewMode === view
    return {
      className: `cn-nav-item${active ? ' is-active' : ''}`,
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
            <span className="cn-logo-mark" aria-hidden="true"><BrandMark /></span>
            {isExpanded && (
              <>
                <span className="cn-brand-title">{APP_NAME}</span>
                <ChevronDown className="cn-brand-chevron" aria-hidden="true" />
              </>
            )}
          </div>
          <div className="cn-sidebar-search-row">
            {isExpanded ? (
              <div className="cn-sidebar-search">
                <Search aria-hidden="true" />
                <Input
                  id="cn-global-search-input"
                  type="text"
                  className="cn-sidebar-search-input"
                  aria-label={searchLabel}
                  placeholder="搜索"
                  value={query.text}
                  onChange={event => onQueryChange({ text: event.target.value })}
                  onKeyDown={event => {
                    if (event.key === 'Escape' && !isComposing(event.nativeEvent)) {
                      event.stopPropagation()
                      onExitSearch()
                      event.currentTarget.blur()
                    }
                  }}
                />
                {query.text || filterCount > 0 ? (
                  <button
                    type="button"
                    className="cn-sidebar-search-clear"
                    aria-label="清除搜索"
                    title="清除搜索条件"
                    onClick={() => {
                      onExitSearch()
                      requestAnimationFrame(() => document.getElementById('cn-global-search-input')?.focus())
                    }}
                  >
                    <X aria-hidden="true" />
                  </button>
                ) : (
                  <kbd>{formatShortcut('⌘ K')}</kbd>
                )}
              </div>
            ) : (
              <button type="button" className="cn-sidebar-search" title={formatShortcut('搜索 (⌘K)')} onClick={() => {
                onSearch()
              }}>
                <Search aria-hidden="true" />
              </button>
            )}
            <Button className="cn-create" aria-label="新建笔记" title={formatShortcut('新建笔记 (⌘N)')} onClick={onNew}>
              <Plus />
            </Button>
          </div>
          <button
            type="button"
            {...viewItemProps('grid')}
            onClick={() => onOpenView('grid')}
            title="快捷记录"
          >
            <span className="cn-nav-icon">
              <NotebookPen />
            </span>
            <span className="cn-nav-label">快捷记录</span>
          </button>
          <button
            type="button"
            {...viewItemProps('split')}
            onClick={() => onOpenView('split')}
            title="文档"
          >
            <span className="cn-nav-icon">
              <FileText />
            </span>
            <span className="cn-nav-label">文档</span>
          </button>

          <span className="cn-label-heading">笔记库</span>
          {labels.map((label) => (
            <button
              key={label}
              type="button"
              {...navItemProps({ kind: 'label', label })}
              onClick={() => onNavigate({ kind: 'label', label })}
              title={label}
            >
              <span className="cn-nav-icon">
                <BookOpen className="cn-label-book" />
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

        <Button variant="ghost" className="cn-sidebar-footer" aria-label="设置" aria-haspopup="dialog"
          title={cloudError ? '云同步待处理 · ' + cloudError : formatShortcut('设置 (⌘,)')} onClick={onOpenSettings}>
          <Settings />{isExpanded && <span>设置</span>}
          {cloudError && <i className="cn-settings-alert" aria-label="云同步待处理" />}
        </Button>
      </aside>
      <PaneEdge pane={sidebar} />
    </div>
  )
}
