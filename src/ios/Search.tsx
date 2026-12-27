import {
  ArrowDownAZ, CalendarPlus, Check, ChevronDown, ChevronLeft, CircleCheck, Clock, Image, LayoutGrid, Link, List,
  ListChecks, ListFilter, Menu, PanelsTopLeft, RefreshCw, Search, SlidersHorizontal, X, type LucideIcon,
} from 'lucide-react'
import { useRef, useState } from 'react'
import { datePresets, presetDates } from '../lib/noteDate'
import { getColorLabel, getNoteSurface, routeTitle } from '../lib/notes'
import type { SearchTypeFilter } from '../types/note'
import { IconButton, Row, Sheet } from './Controls'
import type { Vault } from './device'
import { PhoneTags } from './PhoneTags'

const kinds: [SearchTypeFilter, string, LucideIcon][] = [
  ['lists', '清单', ListChecks],
  ['images', '图片', Image], ['urls', '网址', Link],
]

const orders: [Vault['sort'], string, LucideIcon, boolean?][] = [
  ['default', '默认顺序', PanelsTopLeft],
  ['created', '最近创建', CalendarPlus], ['created', '最早创建', CalendarPlus, true],
  ['updated', '最近修改', Clock], ['updated', '最早修改', Clock, true],
  ['title', '按标题排序', ArrowDownAZ],
]

interface ViewProps {
  vault: Vault
  changeView: (value: Vault['viewMode']) => void
}

function ViewSwitch({ vault, changeView }: ViewProps) {
  return (
    <div className="cn-ios-views" role="group" aria-label="视图">
      <IconButton label="卡片视图" icon={LayoutGrid} aria-pressed={vault.viewMode === 'grid'} onClick={() => changeView('grid')} />
      <IconButton label="列表视图" icon={List} aria-pressed={vault.viewMode === 'split'} onClick={() => changeView('split')} />
    </div>
  )
}

export function FeedHeader({ vault, navigate, changeView }: ViewProps & { navigate: () => void }) {
  const [panel, setPanel] = useState<'sort' | 'filters' | null>(null)
  const home = vault.route.kind === 'home'
  const title = home ? '全部笔记' : routeTitle(vault.route)
  const close = () => setPanel(null)
  const search = () => {
    vault.setRoute({ kind: 'search' })
    // Keep facets when refining a filtered feed with a keyword.
    vault.setDateFilter(vault.dateFilter)
    vault.setTypeFilter(vault.typeFilter)
    vault.setLabelFilter(vault.labelFilter)
    vault.setColorFilter(vault.colorFilter)
  }
  return (
    <>
      <header className="cn-ios-header cn-ios-timeline">
        {home
          ? <IconButton label="打开导航" icon={Menu} onClick={navigate} />
          : <IconButton label="返回全部笔记" icon={ChevronLeft} onClick={() => vault.setRoute({ kind: 'home' })} />}
        <h1>
          <button aria-label={`${title}，排序与操作`} aria-expanded={panel === 'sort'}
            onClick={() => setPanel('sort')}>
            <span>{title}</span><ChevronDown size={17} />
          </button>
        </h1>
        <ViewSwitch vault={vault} changeView={changeView} />
        <div className="cn-ios-find">
          <button aria-label="搜索" onClick={search}><Search size={20} /><span>搜索</span></button>
          {vault.route.kind !== 'trash' && (
            <IconButton label="打开筛选" icon={ListFilter} data-active={vault.hasSearchCriteria}
              aria-expanded={panel === 'filters'} onClick={() => setPanel('filters')} />
          )}
        </div>
      </header>
      {panel === 'sort' && (
        <Sheet title={title} close={close}>
          {vault.route.kind !== 'trash' && vault.visibleNotes.length > 0 &&
            <Row icon={CircleCheck} onClick={() => { close(); vault.beginSelection() }}>多选笔记</Row>}
          <h3 className="cn-ios-section">排序方式</h3>
          {orders.map(([key, label, icon, oldest = false]) => {
            const selected = vault.sort === key && vault.oldestFirst === oldest
            return (
              <Row key={label} icon={icon} aria-pressed={selected}
                trailing={selected && <Check size={19} />}
                onClick={() => { vault.setSort(key); vault.setOldestFirst(oldest); close() }}>{label}</Row>
            )
          })}
          <Row icon={RefreshCw} disabled={vault.syncing}
            onClick={() => { close(); void vault.refreshWorkspace() }}>刷新</Row>
        </Sheet>
      )}
      {panel === 'filters' && <FilterSheet vault={vault} close={close} />}
    </>
  )
}

export function SearchHeader({ vault, changeView }: ViewProps) {
  const ref = useRef<HTMLInputElement>(null)
  return (
    <header className="cn-ios-header">
      <IconButton label="返回" icon={ChevronLeft} onClick={vault.exitSearchMode} />
      <div className="cn-ios-query">
        <Search size={18} aria-hidden />
        <input ref={ref} aria-label="搜索笔记" placeholder="搜索笔记和标签" enterKeyHint="search"
          autoFocus value={vault.searchQuery} onChange={(event) => vault.setSearchQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return
            if (event.key === 'Enter') event.currentTarget.blur()
            if (event.key === 'Escape') vault.exitSearchMode()
          }} />
        {vault.searchQuery && (
          <IconButton label="清除关键词" icon={X}
            onClick={() => { vault.setSearchQuery(''); ref.current?.focus() }} />
        )}
      </div>
      {vault.hasSearchCriteria && vault.visibleNotes.length > 0 && (
        <>
          <ViewSwitch vault={vault} changeView={changeView} />
          <IconButton icon={CircleCheck} label="多选笔记" onClick={() => vault.beginSelection()} />
        </>
      )}
    </header>
  )
}

function DateFilters({ vault }: { vault: Vault }) {
  const { dateFilter, setDateFilter } = vault
  const [custom, setCustom] = useState(Boolean(dateFilter && !dateFilter.preset))
  const { from = '', to = '' } = dateFilter?.preset === '那年今日' ? {} : dateFilter ?? {}
  const change = (start: string, end: string) => {
    if (end && start > end) [start, end] = [end, start]
    setDateFilter(start || end ? { from: start, to: end } : null)
  }
  return (
    <>
      <h2 className="cn-ios-section">创建时间</h2>
      <div className="cn-ios-dates">
        {datePresets.map(preset => (
          <button key={preset} aria-pressed={dateFilter?.preset === preset} onClick={() => {
            setCustom(false)
            setDateFilter(dateFilter?.preset === preset ? null : presetDates(preset))
          }}>{preset}</button>
        ))}
        <button aria-expanded={custom} aria-pressed={Boolean(dateFilter && !dateFilter.preset)}
          onClick={() => setCustom(!custom)}>自选日期</button>
      </div>
      {custom && (
        <div className="cn-ios-range">
          <label>开始日期<input type="date" value={from} onChange={e => change(e.target.value, to)} /></label>
          <label>结束日期<input type="date" value={to} onChange={e => change(from, e.target.value)} /></label>
        </div>
      )}
    </>
  )
}

function Filters({ vault }: { vault: Vault }) {
  return (
    <div className="cn-ios-filters">
      <DateFilters vault={vault} />
      <h2 className="cn-ios-section">按类型</h2>
      <div className="cn-ios-types">
        {kinds.map(([kind, title, Icon]) => (
          <button key={kind} aria-pressed={vault.typeFilter === kind}
            onClick={() => vault.setTypeFilter(vault.typeFilter === kind ? null : kind)}>
            <Icon size={19} />{title}
          </button>
        ))}
      </div>
      {vault.labels.length > 0 && (
        <>
          <h2 className="cn-ios-section">按标签</h2>
          <PhoneTags labels={vault.labels} selected={vault.labelFilter}
            choose={label => vault.setLabelFilter(vault.labelFilter === label ? null : label)} />
        </>
      )}
      {vault.availableSearchColors.length > 0 && (
        <>
          <h2 className="cn-ios-section">按背景色</h2>
          <div className="cn-ios-swatches">
            {vault.availableSearchColors.map((color) => (
              <button key={color} aria-label={getColorLabel(color)} aria-pressed={vault.colorFilter === color}
                onClick={() => vault.setColorFilter(vault.colorFilter === color ? null : color)}>
                <span style={{ backgroundColor: getNoteSurface(color) }}>
                  {vault.colorFilter === color && <Check size={18} />}
                </span>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

function FilterSheet({ vault, close }: { vault: Vault; close: () => void }) {
  const clear = () => {
    vault.setDateFilter(null)
    vault.setTypeFilter(null)
    vault.setLabelFilter(null)
    vault.setColorFilter(null)
  }
  return (
    <Sheet title="筛选笔记" close={close} action={
      <button onClick={clear} disabled={!vault.dateFilter && !vault.typeFilter && !vault.labelFilter && !vault.colorFilter}>重置</button>
    }>
      <Filters vault={vault} />
      <button className="cn-ios-primary cn-ios-view-results" onClick={close}>
        {vault.hasSearchCriteria ? `查看 ${vault.visibleNotes.length} 条结果` : '完成'}
      </button>
    </Sheet>
  )
}

export function SearchTools({ vault }: { vault: Vault }) {
  const [editing, setEditing] = useState(false)
  const range = vault.dateFilter
  const active = [
    { label: range && (range.preset ?? (range.from === range.to ? range.from : `${range.from || '不限'} 至 ${range.to || '不限'}`)),
      remove: () => vault.setDateFilter(null) },
    { label: kinds.find(([key]) => key === vault.typeFilter)?.[1], remove: () => vault.setTypeFilter(null) },
    { label: vault.labelFilter && `#${vault.labelFilter}`, remove: () => vault.setLabelFilter(null) },
    { label: vault.colorFilter && getColorLabel(vault.colorFilter), remove: () => vault.setColorFilter(null) },
  ]
  return (
    <>
      {!vault.hasSearchCriteria ? <Filters vault={vault} /> : (
        <div className="cn-ios-criteria">
          <button onClick={() => setEditing(true)}><SlidersHorizontal size={16} />筛选</button>
          {active.map(({ label, remove }, index) => label && (
            <button key={index} onClick={remove} aria-label={`移除筛选 ${label}`}>
              <span>{label}</span><X size={15} />
            </button>
          ))}
          <span>{vault.visibleNotes.length} 条</span>
        </div>
      )}
      {editing && <FilterSheet vault={vault} close={() => setEditing(false)} />}
    </>
  )
}
