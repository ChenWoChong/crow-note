import {
  Archive,
  ArrowLeft,
  FolderOpen,
  Keyboard,
  LayoutGrid,
  PanelLeft,
  Columns3,
  Moon,
  Palette,
  Pin,
  RefreshCw,
  Rows3,
  Search,
  Settings,
  Sun,
  Tag,
  Trash2,
  X,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { WorkspaceView } from '../hooks/useNoteVault'
import { getColorLabel, getNoteSurface, routeTitle } from '../lib/notes'
import type { AppRoute, SearchTypeFilter, ThemeMode } from '../types/note'
import { ColorPalettePopover, LabelPickerPopover } from './NotePopovers'
import { Button } from './ui/button'
import { Input } from './ui/input'

const views = [
  ['grid', LayoutGrid, '网格视图'],
  ['list', Rows3, '列表视图'],
  ['split', Columns3, '三栏视图'],
] as const

interface AppHeaderProps {
  route: AppRoute
  searchQuery: string
  onSearchChange: (q: string) => void
  colorFilter: string | null
  onColorFilterChange: (color: string | null) => void
  labelFilter: string | null
  onLabelFilterChange: (label: string | null) => void
  typeFilter: SearchTypeFilter | null
  onTypeFilterChange: (type: SearchTypeFilter | null) => void
  onEnterSearch: () => void
  onExitSearch: () => void
  viewMode: WorkspaceView
  onViewChange: (view: WorkspaceView) => void
  theme: ThemeMode
  onToggleTheme: () => void
  syncing: boolean
  onRefresh: () => void
  onOpenVault: () => void
  onOpenShortcuts: () => void
  onToggleSidebar: () => void
  selectedCount: number
  onClearSelection: () => void
  onBulkPin: () => void
  onBulkColor: (color: string) => void
  onBulkToggleLabel: (label: string) => void
  onBulkCreateLabel: (label: string) => Promise<void>
  onBulkArchive: () => void
  onBulkTrash: () => void
  allLabels: string[]
}

const TYPE_LABEL: Record<SearchTypeFilter, string> = {
  reminders: '提醒',
  lists: '列表',
  images: '图片',
  urls: '网址',
}

export function AppHeader({
  route,
  searchQuery,
  onSearchChange,
  colorFilter,
  onColorFilterChange,
  labelFilter,
  onLabelFilterChange,
  typeFilter,
  onTypeFilterChange,
  onEnterSearch,
  onExitSearch,
  viewMode,
  onViewChange,
  theme,
  onToggleTheme,
  syncing,
  onRefresh,
  onOpenVault,
  onOpenShortcuts,
  onToggleSidebar,
  selectedCount,
  onClearSelection,
  onBulkPin,
  onBulkColor,
  onBulkToggleLabel,
  onBulkCreateLabel,
  onBulkArchive,
  onBulkTrash,
  allLabels,
}: AppHeaderProps) {
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [bulkPopover, setBulkPopover] = useState<'color' | 'label' | null>(null)

  const settingsRef = useRef<HTMLDivElement>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const onDocClick = (event: MouseEvent) => {
      if (settingsRef.current && !settingsRef.current.contains(event.target as Node)) {
        setSettingsOpen(false)
      }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        onEnterSearch()
        window.requestAnimationFrame(() => searchInputRef.current?.focus())
      }
    }
    document.addEventListener('mousedown', onDocClick)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onDocClick)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [onEnterSearch])

  const inSearch = route.kind === 'search'
  useEffect(() => {
    if (inSearch) searchInputRef.current?.focus()
  }, [inSearch])

  const hasAnyFilter = Boolean(searchQuery || colorFilter || labelFilter || typeFilter)

  if (selectedCount > 0) {
    return (
      <header className="cn-header cn-header--selection" data-tauri-drag-region>
        <div className="cn-header-left">
          <Button
            variant="ghost"
            size="icon-lg"
            onClick={onClearSelection}
            title="取消选择"
          >
            <X size={20} />
          </Button>
          <span className="cn-selection-count">已选择 {selectedCount} 项</span>
        </div>

        <div className="cn-header-right">
          <Button
            variant="ghost"
            size="icon-lg"
            onClick={onBulkPin}
            title="置顶"
          >
            <Pin size={19} />
          </Button>
          <div className="cn-popover-anchor">
            <Button
              variant="ghost"
              size="icon-lg"
              onClick={() => setBulkPopover((p) => (p === 'color' ? null : 'color'))}
              title="背景选项"
            >
              <Palette size={19} />
            </Button>
            {bulkPopover === 'color' ? (
              <ColorPalettePopover
                currentColor="default"
                onSelect={(color) => {
                  onBulkColor(color)
                  setBulkPopover(null)
                }}
              />
            ) : null}
          </div>
          <div className="cn-popover-anchor">
            <Button
              variant="ghost"
              size="icon-lg"
              onClick={() => setBulkPopover((p) => (p === 'label' ? null : 'label'))}
              title="添加标签"
            >
              <Tag size={19} />
            </Button>
            {bulkPopover === 'label' ? (
              <LabelPickerPopover
                allLabels={allLabels}
                selectedLabels={[]}
                onToggleLabel={(label) => {
                  onBulkToggleLabel(label)
                  setBulkPopover(null)
                }}
                onCreateAndAddLabel={onBulkCreateLabel}
              />
            ) : null}
          </div>
          <Button
            variant="ghost"
            size="icon-lg"
            onClick={onBulkArchive}
            title="归档"
          >
            <Archive size={19} />
          </Button>
          <Button
            variant="ghost"
            size="icon-lg"
            onClick={onBulkTrash}
            title="删除"
          >
            <Trash2 size={19} />
          </Button>
        </div>
      </header>
    )
  }

  return (
    <header className={`cn-header${inSearch ? ' cn-header--search' : ''}`} data-tauri-drag-region>
      <div className="cn-header-left">
        <Button
          variant="ghost"
          size="icon-lg"
          onClick={onToggleSidebar}
          title="主菜单"
          aria-label="主菜单"
        >
          <PanelLeft size={18} />
        </Button>
      </div>
      <span className="cn-route-title" title={routeTitle(route)} data-tauri-drag-region>
        {route.kind === 'home' ? '全部笔记' : routeTitle(route)}
      </span>
      <div className="cn-view-switch" role="group" aria-label="视图">
        {views.map(([value, Icon, label]) => (
          <Button key={value} variant="ghost" size="icon" title={label} aria-label={label}
            aria-pressed={viewMode === value} onClick={() => onViewChange(value)}>
            <Icon />
          </Button>
        ))}
      </div>
      <div className="cn-header-center">
        <div className="cn-search-box">
          {inSearch ? (
            <Button
              variant="ghost"
              size="icon"
              onClick={() => {
                onExitSearch()
                searchInputRef.current?.blur()
              }}
              title="退出搜索"
              aria-label="退出搜索"
            >
              <ArrowLeft size={18} />
            </Button>
          ) : (
            <Button
              variant="ghost"
              size="icon"
              onClick={() => {
                onEnterSearch()
                searchInputRef.current?.focus()
              }}
              aria-label="搜索"
            >
              <Search size={18} />
            </Button>
          )}

          {typeFilter ? (
            <span className="cn-search-chip">
              <span>{TYPE_LABEL[typeFilter]}</span>
              <button
                type="button"
                className="cn-search-chip-x"
                onClick={() => onTypeFilterChange(null)}
                aria-label="移除类型筛选"
              >
                <X size={12} />
              </button>
            </span>
          ) : null}

          {labelFilter ? (
            <span className="cn-search-chip">
              <span>{labelFilter}</span>
              <button
                type="button"
                className="cn-search-chip-x"
                onClick={() => onLabelFilterChange(null)}
                aria-label="移除标签筛选"
              >
                <X size={12} />
              </button>
            </span>
          ) : null}

          {colorFilter ? (
            <span className="cn-search-chip">
              <span
                className="cn-search-color-dot"
                style={{ backgroundColor: getNoteSurface(colorFilter) }}
              />
              <span>{getColorLabel(colorFilter)}</span>
              <button
                type="button"
                className="cn-search-chip-x"
                onClick={() => onColorFilterChange(null)}
                aria-label="移除颜色筛选"
              >
                <X size={12} />
              </button>
            </span>
          ) : null}

          <Input
            ref={searchInputRef}
            id="cn-global-search-input"
            type="text"
            className="cn-search-input"
            placeholder="搜索"
            value={searchQuery}
            onFocus={onEnterSearch}
            onChange={(event) => {
              if (!inSearch) onEnterSearch()
              onSearchChange(event.target.value)
            }}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                onExitSearch()
                searchInputRef.current?.blur()
              }
            }}
          />

          {hasAnyFilter ? (
            <Button
              variant="ghost"
              size="icon"
              onClick={() => {
                onSearchChange('')
                onColorFilterChange(null)
                onLabelFilterChange(null)
                onTypeFilterChange(null)
                searchInputRef.current?.focus()
              }}
              title="清除搜索条件"
              aria-label="清除搜索"
            >
              <X size={18} />
            </Button>
          ) : null}
        </div>
      </div>

      <div className="cn-header-right">
        <Button
          variant="ghost"
          size="icon-lg"
          className={syncing ? 'is-spinning' : ''}
          onClick={onRefresh}
          title="刷新"
          aria-label="刷新"
        >
          <RefreshCw size={19} />
        </Button>

        <div className="cn-popover-anchor" ref={settingsRef}>
          <Button
            variant="ghost"
            size="icon-lg"
            onClick={() => setSettingsOpen((prev) => !prev)}
            title="设置"
            aria-label="设置"
          >
            <Settings size={19} />
          </Button>
          {settingsOpen ? (
            <div className="cn-popover cn-settings-menu" role="menu">
              <button
                type="button"
                className="cn-menu-item"
                onClick={() => {
                  onToggleTheme()
                  setSettingsOpen(false)
                }}
              >
                {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
                <span>{theme === 'dark' ? '停用深色主题' : '启用深色主题'}</span>
              </button>
              <button
                type="button"
                className="cn-menu-item"
                onClick={() => {
                  onOpenShortcuts()
                  setSettingsOpen(false)
                }}
              >
                <Keyboard size={15} />
                <span>键盘快捷键</span>
              </button>
              <button
                type="button"
                className="cn-menu-item"
                onClick={() => {
                  onOpenVault()
                  setSettingsOpen(false)
                }}
              >
                <FolderOpen size={15} />
                <span>切换本地笔记库目录…</span>
              </button>
            </div>
          ) : null}
        </div>
      </div>
    </header>
  )
}
