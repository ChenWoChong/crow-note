import { useState } from 'react'
import { Input } from './ui/input'
import { CheckSquare, Image as ImageIcon, Link2, Tag } from 'lucide-react'
import { getNoteSurface, NOTE_COLORS } from '../lib/notes'
import { SEARCH_TYPES, type NoteQuery } from '../lib/noteQuery'
import type { SearchTypeFilter } from '../types/note'

interface SearchExploreViewProps {
  labels: string[]
  availableColors: string[]
  query: NoteQuery
  onQueryChange: (patch: Partial<NoteQuery>) => void
}

const TYPE_ITEMS: [SearchTypeFilter, typeof CheckSquare][] = [
  ['lists', CheckSquare], ['images', ImageIcon], ['urls', Link2],
]

export function SearchExploreView({
  labels,
  availableColors,
  query,
  onQueryChange,
}: SearchExploreViewProps) {
  const [filter, setFilter] = useState('')
  const manyLabels = labels.length > 8
  const matching = manyLabels
    ? labels.filter(name => name.toLowerCase().includes(filter.trim().toLowerCase()))
    : labels
  const choices = query.label && matching.includes(query.label)
    ? [query.label, ...matching.filter(name => name !== query.label)]
    : matching
  const swatches = NOTE_COLORS.filter(
    (swatch) => swatch.id === query.color || availableColors.includes(swatch.id),
  )

  return (
    <div className="cn-popover cn-search-explore" role="group" aria-label="筛选条件">
      <section className="cn-search-section">
        <div className="cn-search-section-header">类型</div>
        <div className="cn-search-tile-grid cn-search-types">
          {TYPE_ITEMS.map(([id, Icon]) => (
            <button
              key={id}
              type="button"
              className="cn-search-tile"
              aria-pressed={query.type === id}
              onClick={() => onQueryChange({ type: query.type === id ? null : id })}
            >
              <Icon size={15} />
              <span className="cn-search-tile-label">{SEARCH_TYPES[id]}</span>
            </button>
          ))}
        </div>
      </section>

      {labels.length > 0 ? (
        <section className="cn-search-section cn-search-labels">
          {manyLabels ? (
            <Input className="cn-filter-label-input" type="text" placeholder="搜索标签" aria-label="搜索标签"
              value={filter} onChange={event => setFilter(event.target.value)} />
          ) : <div className="cn-search-section-header">标签</div>}
          <div className="cn-search-tile-grid">
            {!choices.length && <span role="status">没有匹配的标签</span>}
            {choices.map((label) => (
              <button
                key={label}
                type="button"
                className="cn-search-tile"
                title={label}
                aria-pressed={query.label === label}
                onClick={() => onQueryChange({ label: query.label === label ? null : label })}
              >
                <Tag size={15} />
                <span className="cn-search-tile-label">{label}</span>
              </button>
            ))}
          </div>
        </section>
      ) : null}

      {swatches.length > 0 && (
        <section className="cn-search-section">
          <div className="cn-search-section-header">颜色</div>
          <div className="cn-search-colors-wrap">
            {swatches.map((swatch) => (
              <button
                key={swatch.id}
                type="button"
                className="cn-search-color-circle"
                style={{ backgroundColor: getNoteSurface(swatch.id) }}
                title={swatch.label}
                aria-label={swatch.label}
                aria-pressed={query.color === swatch.id}
                onClick={() => onQueryChange({ color: query.color === swatch.id ? null : swatch.id })}
              />
            ))}
          </div>
        </section>
      )}
    </div>
  )
}
