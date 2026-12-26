import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  FolderOpen,
  Keyboard,
  LayoutGrid,
  Menu,
  Moon,
  Palette,
  Pin,
  PinOff,
  RefreshCw,
  Rows3,
  Search,
  Settings,
  Sun,
  Tag,
  Trash2,
  X,
} from 'lucide-react'
import { useEffect, useRef } from 'react'
import { usePopover } from '../hooks/usePopover'
import { isComposing } from '../lib/shortcuts'
import { getColorLabel, NOTE_COLORS, routeTitle } from '../lib/notes'
import type { AppRoute, SearchTypeFilter, ThemeMode, ViewMode } from '../types/note'
import { ColorPalettePopover, LabelPickerPopover } from './NotePopovers'

interface AppHeaderProps {
  route: AppRoute
  vaultPath: string | null
  isDefaultVault: boolean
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
  onClearSearch: () => void
  viewMode: ViewMode
  onToggleViewMode: () => void
  theme: ThemeMode
  onToggleTheme: () => void
  syncing: boolean
  onRefresh: () => void
  onOpenVault: () => void
  onOpenShortcuts: () => void
  sidebarCollapsed: boolean
  onToggleSidebar: () => void
  selectedCount: number
  allPinned: boolean
  allArchived: boolean
  selectedColor: string | null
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
  vaultPath,
  isDefaultVault,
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
  onClearSearch,
  viewMode,
  onToggleViewMode,
  theme,
  onToggleTheme,
  syncing,
  onRefresh,
  onOpenVault,
  onOpenShortcuts,
  sidebarCollapsed,
  onToggleSidebar,
  selectedCount,
  allPinned,
  allArchived,
  selectedColor,
  onClearSelection,
  onBulkPin,
  onBulkColor,
  onBulkToggleLabel,
  onBulkCreateLabel,
  onBulkArchive,
  onBulkTrash,
  allLabels,
}: AppHeaderProps) {
  const headerRef = useRef<HTMLElement>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)
  const [popover, setPopover] = usePopover<'settings' | 'color' | 'label'>(headerRef)

  const vaultName = isDefaultVault ? '默认库' : vaultPath?.split(/[\\/]/).filter(Boolean).at(-1) ?? '笔记库'
  const inSearch = route.kind === 'search'
  const hasAnyFilter = Boolean(searchQuery || colorFilter || labelFilter || typeFilter)

  useEffect(() => {
    if (!inSearch) searchInputRef.current?.blur()
  }, [inSearch])

  if (selectedCount > 0) {
    return (
      <header ref={headerRef} className="cn-header cn-header--selection" data-tauri-drag-region>
        <div className="cn-header-left">
          <button
            type="button"
            className="cn-icon-btn cn-icon-btn--lg"
            onClick={onClearSelection}
            title="取消选择"
          >
            <X size={20} />
          </button>
          <span className="cn-selection-count">已选择 {selectedCount} 项</span>
        </div>

        <div className="cn-header-right">
          <button
            type="button"
            className="cn-icon-btn cn-icon-btn--lg"
            onClick={onBulkPin}
            title={allPinned ? '取消置顶' : '置顶'}
          >
            {allPinned ? <PinOff size={19} /> : <Pin size={19} />}
          </button>
          <div className="cn-popover-anchor">
            <button
              type="button"
              className="cn-icon-btn cn-icon-btn--lg"
              onClick={() => setPopover((p) => (p === 'color' ? null : 'color'))}
              title="背景选项"
              aria-haspopup="dialog"
              aria-expanded={popover === 'color'}
            >
              <Palette size={19} />
            </button>
            {popover === 'color' ? (
              <ColorPalettePopover
                currentColor={selectedColor}
                theme={theme}
                onSelect={(color) => {
                  onBulkColor(color)
                  setPopover(null)
                }}
              />
            ) : null}
          </div>
          <div className="cn-popover-anchor">
            <button
              type="button"
              className="cn-icon-btn cn-icon-btn--lg"
              onClick={() => setPopover((p) => (p === 'label' ? null : 'label'))}
              title="添加标签"
              aria-haspopup="dialog"
              aria-expanded={popover === 'label'}
            >
              <Tag size={19} />
            </button>
            {popover === 'label' ? (
              <LabelPickerPopover
                allLabels={allLabels}
                selectedLabels={[]}
                onToggleLabel={(label) => {
                  onBulkToggleLabel(label)
                  setPopover(null)
                }}
                onCreateAndAddLabel={async (label) => {
                  await onBulkCreateLabel(label)
                  onBulkToggleLabel(label)
                  setPopover(null)
                }}
              />
            ) : null}
          </div>
          <button
            type="button"
            className="cn-icon-btn cn-icon-btn--lg"
            onClick={onBulkArchive}
            title={allArchived ? '取消归档' : '归档'}
          >
            {allArchived ? <ArchiveRestore size={19} /> : <Archive size={19} />}
          </button>
          <button
            type="button"
            className="cn-icon-btn cn-icon-btn--lg"
            onClick={onBulkTrash}
            title="删除"
          >
            <Trash2 size={19} />
          </button>
        </div>
      </header>
    )
  }

  return (
    <header ref={headerRef} className={`cn-header${inSearch ? ' cn-header--search' : ''}`} data-tauri-drag-region>
      <div className="cn-header-left">
        <button
          type="button"
          className="cn-icon-btn cn-icon-btn--lg"
          onClick={onToggleSidebar}
          title="主菜单"
          aria-label="主菜单"
          aria-controls="cn-sidebar"
          aria-expanded={!sidebarCollapsed}
        >
          <Menu size={20} />
        </button>

        {route.kind === 'home' ? (
          <div className="cn-brand" data-tauri-drag-region>
            <span className="cn-logo-mark" aria-hidden="true" />
            <span className="cn-brand-title">{routeTitle(route)}</span>
          </div>
        ) : (
          <span className="cn-route-title" title={routeTitle(route)} data-tauri-drag-region>
            {routeTitle(route)}
          </span>
        )}
      </div>

      <div className="cn-header-center">
        <div className={`cn-search-box ${inSearch ? 'is-focused' : ''}`}>
          {inSearch ? (
            <button
              type="button"
              className="cn-icon-btn"
              onClick={() => {
                onExitSearch()
                searchInputRef.current?.blur()
              }}
              title="退出搜索"
              aria-label="退出搜索"
            >
              <ArrowLeft size={18} />
            </button>
          ) : (
            <button
              type="button"
              className="cn-icon-btn"
              onClick={() => {
                onEnterSearch()
                searchInputRef.current?.focus()
              }}
              aria-label="搜索"
            >
              <Search size={18} />
            </button>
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
                style={{
                  backgroundColor:
                    NOTE_COLORS.find((c) => c.id === colorFilter)?.[
                      theme === 'dark' ? 'darkBg' : 'lightBg'
                    ] ?? '#fff',
                }}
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

          <input
            ref={searchInputRef}
            id="cn-global-search-input"
            type="text"
            className="cn-search-input"
            placeholder="搜索"
            aria-label="搜索记事"
            value={searchQuery}
            onFocus={onEnterSearch}
            onChange={(event) => {
              if (!inSearch) onEnterSearch()
              onSearchChange(event.target.value)
            }}
            onKeyDown={(event) => {
              if (!isComposing(event.nativeEvent) && event.key === 'Escape') {
                onExitSearch()
                searchInputRef.current?.blur()
              }
            }}
          />

          {hasAnyFilter ? (
            <button
              type="button"
              className="cn-icon-btn"
              onClick={() => {
                onClearSearch()
                searchInputRef.current?.focus()
              }}
              title="清除搜索条件"
              aria-label="清除搜索"
            >
              <X size={18} />
            </button>
          ) : null}
        </div>
      </div>

      <div className="cn-header-right">
        <button
          type="button"
          className={`cn-icon-btn cn-icon-btn--lg ${syncing ? 'is-spinning' : ''}`}
          onClick={onRefresh}
          title="刷新"
          aria-label="刷新"
        >
          <RefreshCw size={19} />
        </button>

        <button
          type="button"
          className="cn-icon-btn cn-icon-btn--lg"
          onClick={onToggleViewMode}
          title={viewMode === 'grid' ? '列表视图' : '网格视图'}
          aria-label={viewMode === 'grid' ? '列表视图' : '网格视图'}
        >
          {viewMode === 'grid' ? <Rows3 size={19} /> : <LayoutGrid size={19} />}
        </button>

        <div className="cn-popover-anchor">
          <button
            type="button"
            className="cn-icon-btn cn-icon-btn--lg"
            onClick={() => setPopover((p) => (p === 'settings' ? null : 'settings'))}
            aria-haspopup="menu"
            aria-expanded={popover === 'settings'}
            title="设置"
            aria-label="设置"
          >
            <Settings size={19} />
          </button>
          {popover === 'settings' ? (
            <div className="cn-popover cn-settings-menu" role="menu">
              <button
                type="button"
                className="cn-menu-item"
                role="menuitem"
                onClick={() => {
                  onToggleTheme()
                  setPopover(null)
                }}
              >
                {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
                <span>{theme === 'dark' ? '停用深色主题' : '启用深色主题'}</span>
              </button>
              <button
                type="button"
                className="cn-menu-item"
                role="menuitem"
                onClick={() => {
                  headerRef.current?.querySelector<HTMLButtonElement>('[aria-haspopup="menu"]')?.focus()
                  onOpenShortcuts()
                  setPopover(null)
                }}
              >
                <Keyboard size={15} />
                <span>键盘快捷键</span>
              </button>
              <button
                type="button"
                className="cn-menu-item"
                role="menuitem"
                onClick={() => {
                  onOpenVault()
                  setPopover(null)
                }}
              >
                <FolderOpen size={15} />
                <span>切换本地笔记库目录…</span>
              </button>
            </div>
          ) : null}
        </div>

        <button
          type="button"
          className="cn-vault-pill"
          onClick={onOpenVault}
          title={`当前本地笔记库：${vaultPath ?? ''}`}
        >
          {vaultName}
        </button>
      </div>
    </header>
  )
}
