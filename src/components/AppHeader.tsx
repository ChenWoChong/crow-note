import { formatShortcut, isComposing } from '../lib/shortcuts'
import {
  Archive,
  ArchiveRestore,
  ArrowDownWideNarrow,
  Check,
  Columns3,
  Funnel,
  LayoutGrid,
  Palette,
  Pin,
  Search,
  Tag,
  Trash2,
  X,
} from 'lucide-react'
import { useEffect, useRef } from 'react'
import { usePopover } from '../hooks/usePopover'
import type { WorkspaceView } from '../hooks/useNoteVault'
import { routeTitle } from '../lib/notes'
import type { AppRoute, SearchTypeFilter } from '../types/note'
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
type HeaderMenu = 'filters' | 'sort' | 'color' | 'label'

interface AppHeaderProps {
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
  onLeaveHeader: (target: EventTarget | null) => void
  onToggleWindowFullscreen: () => void
  selectedCount: number
  allPinned: boolean
  allArchived: boolean
  commonLabels: string[]
  commonColor: string | null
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
  onLeaveHeader,
  onToggleWindowFullscreen,
  selectedCount,
  allPinned,
  allArchived,
  commonLabels,
  commonColor,
  onClearSelection,
  onBulkPin,
  onBulkColor,
  onBulkToggleLabel,
  onBulkCreateLabel,
  onBulkArchive,
  onBulkTrash,
  allLabels,
}: AppHeaderProps) {
  const searchInputRef = useRef<HTMLInputElement>(null)
  const menuAnchor = useRef<HTMLDivElement>(null)
  const [menu, setMenu] = usePopover<HeaderMenu>(menuAnchor)
  const toggleMenu = (next: HeaderMenu) => setMenu((prev) => prev === next ? null : next)

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (isComposing(event)) return
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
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
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [selectedCount, onClearSelection, onEnterSearch, setMenu])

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
            className={allPinned ? 'is-pinned' : ''}
            aria-pressed={allPinned}
            title={allPinned ? '取消置顶' : '置顶'}
          >
            <Pin size={19} />
          </Button>
          <div className="cn-popover-anchor" ref={menu === 'color' ? menuAnchor : null}>
            <Button
              variant="ghost"
              size="icon-lg"
              onClick={() => toggleMenu('color')}
              title="背景色"
              aria-expanded={menu === 'color'}
            >
              <Palette size={19} />
            </Button>
            {menu === 'color' ? (
              <ColorPalettePopover
                currentColor={commonColor}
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
              title="标签"
              aria-expanded={menu === 'label'}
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
          <Button variant="ghost" size="icon-sm" aria-label="搜索" title={formatShortcut('搜索 (⌘K)')} onClick={onEnterSearch}>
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
              if (event.key === 'Escape' && !isComposing(event.nativeEvent)) {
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
    </header>
  )
}
