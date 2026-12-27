import { isComposing } from '../lib/shortcuts'
import {
  Archive,
  ArchiveRestore,
  ArrowDownWideNarrow,
  BookOpen,
  Check,
  ChevronLeft,
  Columns3,
  Funnel,
  LayoutGrid,
  Palette,
  Pin,
  Plus,
  Tag,
  Trash2,
  X,
} from 'lucide-react'
import { useEffect, useRef } from 'react'
import { usePopover } from '../hooks/usePopover'
import type { NoteSelection, WorkspaceView } from '../hooks/useNoteVault'
import { routeTitle } from '../lib/notes'
import type { NoteQuery, NoteSort } from '../lib/noteQuery'
import type { AppRoute } from '../types/note'
import { ColorPalettePopover, LabelPickerPopover } from './NotePopovers'
import { SearchExploreView } from './SearchExploreView'
import { Button } from './ui/button'
import { windowDragRegion } from './windowDragRegion'

const views = [
  ['grid', LayoutGrid, '卡片视图'],
  ['split', Columns3, '列表视图'],
] as const

const sortOptions: [NoteSort, string][] = [
  ['default', '默认排序'],
  ['updated', '最近修改'],
  ['created', '最近创建'],
  ['title', '标题升序'],
]

type HeaderMenu = 'filters' | 'sort' | 'color' | 'label'

interface AppHeaderProps {
  sort: NoteSort
  onSortChange: (sort: NoteSort) => void
  availableSearchColors: string[]
  route: AppRoute
  query: NoteQuery
  onQueryChange: (patch: Partial<NoteQuery>) => void
  onEnterSearch: () => void
  viewMode: WorkspaceView
  onViewChange: (view: WorkspaceView) => void
  split: boolean
  onToggleIndex: () => void
  onNew: () => void
  onLeaveHeader: (target: EventTarget | null) => void
  onToggleWindowFullscreen: () => void
  selection: NoteSelection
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
  query,
  onQueryChange,
  onEnterSearch,
  viewMode,
  onViewChange,
  split,
  onToggleIndex,
  onNew,
  onLeaveHeader,
  onToggleWindowFullscreen,
  selection,
  onClearSelection,
  onBulkPin,
  onBulkColor,
  onBulkToggleLabel,
  onBulkCreateLabel,
  onBulkArchive,
  onBulkTrash,
  allLabels,
}: AppHeaderProps) {
  const selectedCount = selection.notes.length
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

  const filterCount = [query.type, query.color, query.label].filter(Boolean).length
  const dragRegion = windowDragRegion(onToggleWindowFullscreen)
  const headerTitle = route.kind === 'home'
    ? (viewMode === 'grid' ? '快捷记录' : '全部笔记')
    : routeTitle(route)

  if (selectedCount > 0) {
    return (
      <header className={`cn-header cn-header--selection${split ? ' cn-header--split-selection' : ''}`}
        {...dragRegion} onMouseLeave={event => onLeaveHeader(event.relatedTarget)}>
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
            className={selection.pinned ? 'is-pinned' : ''}
            aria-pressed={selection.pinned}
            title={selection.pinned ? '取消置顶' : '置顶'}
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
                currentColor={selection.color}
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
                selectedLabels={selection.labels}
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
            title={selection.archived ? '取消归档' : '归档'}
          >
            {selection.archived ? <ArchiveRestore size={19} /> : <Archive size={19} />}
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

  const filterButton = (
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
          query={query}
          onQueryChange={onQueryChange}
        />
      )}
    </div>
  )
  const sortButton = (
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
  )

  if (split) {
    return (
      <header className="cn-header cn-header--index" {...dragRegion} onMouseLeave={event => onLeaveHeader(event.relatedTarget)}>
        <div className="cn-index-titlebar" {...dragRegion}>
          <Button variant="ghost" size="icon-sm" className="cn-index-back" title="收起笔记目录"
            aria-label="收起笔记目录" aria-expanded="true" onClick={onToggleIndex}>
            <ChevronLeft />
          </Button>
          <span className="cn-index-book" aria-hidden="true"><BookOpen /></span>
          <span className="cn-index-title" title={headerTitle}>{headerTitle}</span>
        </div>
        <div className="cn-header-tools">
          {filterButton}
          {sortButton}
          <Button className="cn-index-create" size="icon" title="新建笔记" aria-label="新建笔记" onClick={onNew}>
            <Plus />
          </Button>
        </div>
      </header>
    )
  }

  return (
    <header className="cn-header cn-header--workspace" {...dragRegion} onMouseLeave={event => onLeaveHeader(event.relatedTarget)}>
      <div className="cn-header-leading" {...dragRegion}>
        <div className="cn-view-switch" role="group" aria-label="视图">
          {views.map(([value, Icon, label]) => (
            <Button key={value} variant="ghost" size="icon" title={label} aria-label={label}
              aria-pressed={viewMode === value} onClick={() => onViewChange(value)}>
              <Icon />
            </Button>
          ))}
        </div>
        <span className="cn-header-title" title={headerTitle}>{headerTitle}</span>
      </div>
      <div className="cn-header-tools">
        {filterButton}
        {sortButton}
      </div>
    </header>
  )
}
