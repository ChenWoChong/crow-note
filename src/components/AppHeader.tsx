import {
  Archive,
  ArchiveRestore,
  ArrowDownWideNarrow,
  Check,
  Cloud,
  CloudAlert,
  Columns3,
  FolderOpen,
  Funnel,
  Keyboard,
  Layers,
  LayoutGrid,
  Moon,
  Palette,
  Pin,
  PinOff,
  RefreshCw,
  Search,
  Settings,
  Sun,
  Tag,
  Trash2,
  X,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { Draft } from '../hooks/useCardDrafts'
import type { WorkspaceView } from '../hooks/useNoteVault'
import { routeTitle } from '../lib/notes'
import type { AppRoute, SearchTypeFilter, ThemeMode } from '../types/note'
import { ColorPalettePopover, LabelPickerPopover } from './NotePopovers'
import { SearchExploreView } from './SearchExploreView'
import { Button } from './ui/button'
import { Input } from './ui/input'
import { windowDragRegion } from './windowDragRegion'

const views = [
  ['grid', LayoutGrid, '卡片视图'],
  ['split', Columns3, '列表视图'],
] as const

const sortOptions = [
  ['default', '默认排序'],
  ['updated', '最近修改'],
  ['created', '最近创建'],
  ['title', '标题升序'],
] as const

type SortMode = (typeof sortOptions)[number][0]
type HeaderMenu = 'drafts' | 'settings' | 'filters' | 'sort' | 'color' | 'label'

interface AppHeaderProps {
  drafts: Draft[]
  onOpenDraft: (card: Draft) => void
  onDiscardDraft: (card: Draft) => void
  sort: SortMode
  onSortChange: (sort: SortMode) => void
  availableSearchColors: string[]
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
  cloudError: string
  onOpenCloud: () => void
  onOpenVault: () => void
  onOpenShortcuts: () => void
  onLeaveHeader: (target: EventTarget | null) => void
  onToggleWindowFullscreen: () => void
  selectedCount: number
  allPinned: boolean
  allArchived: boolean
  commonLabels: string[]
  onClearSelection: () => void
  onBulkPin: () => void
  onBulkColor: (color: string) => void
  onBulkToggleLabel: (label: string) => void
  onBulkCreateLabel: (label: string) => Promise<void>
  onBulkArchive: () => void
  onBulkTrash: () => void
  allLabels: string[]
}

export function AppHeader({
  drafts,
  onOpenDraft,
  onDiscardDraft,
  sort,
  onSortChange,
  availableSearchColors,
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
  cloudError,
  onOpenCloud,
  onOpenVault,
  onOpenShortcuts,
  onLeaveHeader,
  onToggleWindowFullscreen,
  selectedCount,
  allPinned,
  allArchived,
  commonLabels,
  onClearSelection,
  onBulkPin,
  onBulkColor,
  onBulkToggleLabel,
  onBulkCreateLabel,
  onBulkArchive,
  onBulkTrash,
  allLabels,
}: AppHeaderProps) {
  const [menu, setMenu] = useState<HeaderMenu | null>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)
  const menuAnchor = useRef<HTMLDivElement>(null)
  const toggleMenu = (next: HeaderMenu) => setMenu((prev) => prev === next ? null : next)

  useEffect(() => {
    const closeOutside = (event: Event) => {
      if (menuAnchor.current && !menuAnchor.current.contains(event.target as Node)) setMenu(null)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing) return
      if (event.key === 'Escape' && menuAnchor.current) {
        event.preventDefault()
        event.stopPropagation()
        menuAnchor.current.querySelector('button')?.focus()
        setMenu(null)
      } else if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        if (document.querySelector('[aria-modal="true"]')) return
        event.preventDefault()
        setMenu(null)
        if (selectedCount) {
          onClearSelection()
          window.requestAnimationFrame(onEnterSearch)
        } else {
          onEnterSearch()
        }
      }
    }
    document.addEventListener('mousedown', closeOutside)
    document.addEventListener('focusin', closeOutside)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', closeOutside)
      document.removeEventListener('focusin', closeOutside)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [selectedCount, onClearSelection, onEnterSearch])

  const filterCount = [typeFilter, colorFilter, labelFilter].filter(Boolean).length
  const dragRegion = windowDragRegion(onToggleWindowFullscreen)
  const searchLabel = route.kind === 'home' || route.kind === 'search' ? '搜索全部笔记' : '搜索' + routeTitle(route)

  if (selectedCount > 0) {
    return (
      <header className="cn-header cn-header--selection" {...dragRegion} onMouseLeave={event => onLeaveHeader(event.relatedTarget)}>
        <div className="cn-header-left" {...dragRegion}>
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
            title={allPinned ? '取消置顶' : '置顶'}
          >
            {allPinned ? <PinOff size={19} /> : <Pin size={19} />}
          </Button>
          <div className="cn-popover-anchor" ref={menu === 'color' ? menuAnchor : null}>
            <Button
              variant="ghost"
              size="icon-lg"
              onClick={() => toggleMenu('color')}
              title="背景选项"
            >
              <Palette size={19} />
            </Button>
            {menu === 'color' ? (
              <ColorPalettePopover
                currentColor="default"
                onSelect={(color) => {
                  onBulkColor(color)
                  setMenu(null)
                }}
              />
            ) : null}
          </div>
          <div className="cn-popover-anchor" ref={menu === 'label' ? menuAnchor : null}>
            <Button
              variant="ghost"
              size="icon-lg"
              onClick={() => toggleMenu('label')}
              title="添加标签"
            >
              <Tag size={19} />
            </Button>
            {menu === 'label' ? (
              <LabelPickerPopover
                allLabels={allLabels}
                selectedLabels={commonLabels}
                onToggleLabel={(label) => {
                  onBulkToggleLabel(label)
                  setMenu(null)
                }}
                onCreateAndAddLabel={async label => {
                  await onBulkCreateLabel(label)
                  setMenu(null)
                }}
              />
            ) : null}
          </div>
          <Button
            variant="ghost"
            size="icon-lg"
            onClick={onBulkArchive}
            title={allArchived ? '取消归档' : '归档'}
          >
            {allArchived ? <ArchiveRestore size={19} /> : <Archive size={19} />}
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
    <header className="cn-header" {...dragRegion} onMouseLeave={event => onLeaveHeader(event.relatedTarget)}>
      <div className="cn-header-left" {...dragRegion} />
      <div className="cn-view-switch" role="group" aria-label="视图">
        {views.map(([value, Icon, label]) => (
          <Button key={value} variant="ghost" size="icon" title={label} aria-label={label}
            aria-pressed={viewMode === value} onClick={() => onViewChange(value)}>
            <Icon />
          </Button>
        ))}
      </div>
      <div className="cn-header-search">
        <div className="cn-search-box">
          <Button variant="ghost" size="icon-sm" aria-label="搜索" title="搜索 (⌘K)" onClick={onEnterSearch}>
            <Search />
          </Button>
          <Input
            ref={searchInputRef}
            id="cn-global-search-input"
            type="text"
            className="cn-search-input"
            aria-label={searchLabel}
            placeholder={searchLabel}
            value={searchQuery}
            onChange={(event) => onSearchChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
                event.stopPropagation()
                onExitSearch()
                searchInputRef.current?.blur()
              }
            }}
          />
          {(searchQuery || filterCount > 0) && (
            <Button variant="ghost" size="icon-sm" title="清除搜索条件" aria-label="清除搜索"
              onClick={() => {
                onExitSearch()
                searchInputRef.current?.focus()
              }}>
              <X />
            </Button>
          )}
        </div>
        <div className="cn-popover-anchor" ref={menu === 'filters' ? menuAnchor : null}>
          <Button variant="ghost" size="icon" title="筛选" aria-label="筛选" aria-expanded={menu === 'filters'}
            className={filterCount ? 'is-active' : ''} onClick={() => toggleMenu('filters')}>
            <Funnel />
            {filterCount > 0 && <span className="cn-filter-count">{filterCount}</span>}
          </Button>
          {menu === 'filters' && (
            <SearchExploreView
              labels={allLabels}
              availableColors={availableSearchColors}
              typeFilter={typeFilter}
              labelFilter={labelFilter}
              colorFilter={colorFilter}
              onSelectType={onTypeFilterChange}
              onSelectLabel={onLabelFilterChange}
              onSelectColor={onColorFilterChange}
            />
          )}
        </div>
        <div className="cn-popover-anchor" ref={menu === 'sort' ? menuAnchor : null}>
          <Button variant="ghost" size="icon" title="排序" aria-label="排序" aria-expanded={menu === 'sort'}
            className={sort === 'default' ? '' : 'is-active'} onClick={() => toggleMenu('sort')}>
            <ArrowDownWideNarrow />
          </Button>
          {menu === 'sort' && (
            <div className="cn-popover cn-sort-menu" role="group" aria-label="排序方式">
              {sortOptions.map(([value, label]) => (
                <button type="button" key={value} className="cn-menu-item" aria-pressed={sort === value}
                  onClick={() => {
                    onSortChange(value)
                    setMenu(null)
                  }}>
                  {label}
                  {sort === value && <Check size={15} />}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="cn-header-right">
        {drafts.length > 0 && (
          <div className="cn-popover-anchor" ref={menu === 'drafts' ? menuAnchor : null}>
            <Button variant="ghost" size="sm" className="cn-draft-trigger" title="管理草稿"
              aria-label={'管理草稿，' + drafts.length + ' 张'} aria-expanded={menu === 'drafts'}
              onClick={() => toggleMenu('drafts')}>
              <Layers />草稿 {drafts.length}
            </Button>
            {menu === 'drafts' && (
              <div className="cn-popover cn-draft-picker" role="group" aria-label="本机草稿">
                {drafts.map(card => {
                  const text = card.title.trim() || card.content.trim() || (card.images.length ? '图片' : '正文已清空')
                  return (
                    <div className="cn-draft-row" key={card.draftPosition}>
                      <button type="button" className="cn-menu-item"
                        onClick={() => { setMenu(null); onOpenDraft(card) }}>
                        <span>{card.path ? '修改' : '新建'}</span>
                        <span>{text.slice(0, 80)}</span>
                      </button>
                      <Button variant="ghost" size="icon-sm" title="放弃修改" aria-label={'放弃草稿 ' + text.slice(0, 32)}
                        onClick={() => { setMenu(null); onDiscardDraft(card) }}>
                        <X />
                      </Button>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        )}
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

        <div className="cn-popover-anchor" ref={menu === 'settings' ? menuAnchor : null}>
          <Button
            variant="ghost"
            size="icon-lg"
            onClick={() => toggleMenu('settings')}
            title={cloudError ? '云同步待处理 · ' + cloudError : '设置'}
            aria-label="设置"
            aria-expanded={menu === 'settings'}
          >
            {cloudError ? <CloudAlert size={19} className="cn-cloud-error" /> : <Settings size={19} />}
          </Button>
          {menu === 'settings' ? (
            <div className="cn-popover cn-settings-menu" role="menu">
              <button
                type="button"
                className="cn-menu-item"
                onClick={() => {
                  onToggleTheme()
                  setMenu(null)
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
                  setMenu(null)
                }}
              >
                <Keyboard size={15} />
                <span>键盘快捷键</span>
              </button>
              <button type="button" className="cn-menu-item" onClick={() => {
                onOpenCloud()
                setMenu(null)
              }}>
                <Cloud size={15} />
                <span>{cloudError ? '云同步 · 待处理' : '云同步…'}</span>
              </button>
              <button
                type="button"
                className="cn-menu-item"
                onClick={() => {
                  onOpenVault()
                  setMenu(null)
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
