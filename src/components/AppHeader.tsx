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
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { usePopover } from '../hooks/usePopover'
import type { NoteSelection, WorkspaceView } from '../hooks/useNoteVault'
import { routeTitle } from '../lib/notes'
import { filterNames, type NoteQuery, type NoteSort } from '../lib/noteQuery'
import type { AppRoute } from '../types/note'
import { ColorPalettePopover, LabelPickerPopover } from './NotePopovers'
import { SearchExploreView } from './SearchExploreView'
import { Button } from './ui/button'
import { Input } from './ui/input'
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
  onExitSearch: () => void
  onFocusResult?: (edge: 'first' | 'last') => void
  viewMode: WorkspaceView
  onViewChange: (view: WorkspaceView) => void
  onLeaveHeader: (target: EventTarget | null) => void
  onToggleWindowFullscreen: () => void
  selection: NoteSelection
  onClearSelection: () => void
  onBulkPin: () => void
  onBulkColor: (color: string) => void
  onBulkToggleLabel: (label: string) => Promise<void>
  onBulkCreateLabel: (label: string) => Promise<void>
  onBulkArchive: () => void
  onBulkTrash: () => void
  allLabels: string[]
}

function FilterSummary({ names }: { names: string[] }) {
  const line = useRef<HTMLSpanElement>(null)
  const [short, setShort] = useState(false)
  const full = names.join(' · ')
  useLayoutEffect(() => {
    const field = line.current!
    const measure = () => setShort(field.scrollWidth > field.clientWidth)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(field)
    return () => observer.disconnect()
  }, [full])

  return (
    <span className="cn-filter-summary" aria-hidden="true">
      <span ref={line} className={short ? 'is-measuring' : ''}>{full}</span>
      {short && <>
        <span>{names[0]}</span>
        {names.length > 1 && <small>+{names.length - 1}</small>}
        <span className="cn-filter-details">{full}</span>
      </>}
    </span>
  )
}

export function AppHeader({
  sort,
  onSortChange,
  availableSearchColors,
  route,
  query,
  onQueryChange,
  onEnterSearch,
  onExitSearch,
  onFocusResult,
  viewMode,
  onViewChange,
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
  const searchInputRef = useRef<HTMLInputElement>(null)
  const menuAnchor = useRef<HTMLDivElement>(null)
  const [menu, setMenu] = usePopover<HeaderMenu>(menuAnchor)
  const toggleMenu = (next: HeaderMenu) => setMenu((prev) => prev === next ? null : next)

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (isComposing(event) || event.defaultPrevented) return
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        if (document.querySelector('[aria-modal="true"]')) return
        event.preventDefault()
        // Slash suggestions keep focus in the editor, where search is still available.
        if (document.querySelector('.cn-popover:not(.cn-caret-menu), .cn-markdown-positioner')) return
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

  const filters = filterNames(query)
  const filterCount = filters.length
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
                selection={selection}
                onToggleLabel={onBulkToggleLabel}
                onCreateAndAddLabel={onBulkCreateLabel}
                onDone={() => setMenu(null)}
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
            title={`将 ${selectedCount} 篇笔记移至回收站`}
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
          <div className="cn-search-field">
            {!query.text && filterCount > 0 && <FilterSummary names={filters} />}
            <Input
              ref={searchInputRef}
              id="cn-global-search-input"
              type="text"
              className="cn-search-input"
              aria-label={searchLabel}
              aria-description={filters.join(' · ') || undefined}
              title={filters.join(' · ') || undefined}
              placeholder={filterCount ? '' : searchLabel}
              value={query.text}
              onChange={(event) => onQueryChange({ text: event.target.value })}
              onKeyDown={(event) => {
                if (isComposing(event.nativeEvent)) return
                if (event.key === 'Escape') {
                  event.stopPropagation()
                  onExitSearch()
                  searchInputRef.current?.blur()
                } else if (onFocusResult && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey &&
                  (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
                  event.preventDefault()
                  onFocusResult(event.key === 'ArrowDown' ? 'first' : 'last')
                }
              }}
            />
          </div>
          {!query.text && !filterCount && <kbd>{formatShortcut('⌘K')}</kbd>}
          {(query.text || filterCount > 0) && (
            <Button variant="ghost" size="icon-sm" title="清除全部条件" aria-label="清除全部条件"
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
            {query.text && filterCount > 0 && <span className="cn-filter-count">{filterCount}</span>}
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
