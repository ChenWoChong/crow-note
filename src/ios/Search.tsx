import { Bell, Check, ChevronLeft, Image, Link, ListChecks, Search, SlidersHorizontal, X, type LucideIcon } from 'lucide-react'
import { useRef, useState } from 'react'
import { getColorLabel, getNoteSurface } from '../lib/notes'
import type { SearchTypeFilter } from '../types/note'
import { IconButton, Sheet } from './Controls'
import type { Vault } from './device'

const kinds: [SearchTypeFilter, string, LucideIcon][] = [
  ['reminders', '提醒', Bell], ['lists', '清单', ListChecks],
  ['images', '图片', Image], ['urls', '网址', Link],
]

export function SearchHeader({ vault }: { vault: Vault }) {
  const ref = useRef<HTMLInputElement>(null)
  return (
    <header className="cn-ios-header">
      <IconButton label="返回" icon={ChevronLeft} onClick={vault.exitSearchMode} />
      <div className="cn-ios-query">
        <Search size={18} aria-hidden />
        <input ref={ref} aria-label="搜索记事" placeholder="搜索记事和标签" enterKeyHint="search"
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
    </header>
  )
}

function Filters({ vault }: { vault: Vault }) {
  return (
    <div className="cn-ios-filters">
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
          <div className="cn-ios-tags">
            {vault.labels.map((label) => (
              <button key={label} aria-pressed={vault.labelFilter === label}
                onClick={() => vault.setLabelFilter(vault.labelFilter === label ? null : label)}>
                <span>#{label}</span>
              </button>
            ))}
          </div>
        </>
      )}
      {vault.availableSearchColors.length > 0 && (
        <>
          <h2 className="cn-ios-section">按颜色</h2>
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

export function SearchTools({ vault }: { vault: Vault }) {
  const [editing, setEditing] = useState(false)
  const active = [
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
      {editing && (
        <Sheet title="筛选记事" close={() => setEditing(false)}>
          <Filters vault={vault} />
          <button className="cn-ios-primary" onClick={() => setEditing(false)}>
            {vault.hasSearchCriteria ? `查看 ${vault.visibleNotes.length} 条结果` : '完成'}
          </button>
        </Sheet>
      )}
    </>
  )
}
