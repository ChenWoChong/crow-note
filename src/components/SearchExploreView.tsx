import { Bell, CheckSquare, Image as ImageIcon, Link2, Tag } from 'lucide-react'
import { getNoteSurface, NOTE_COLORS } from '../lib/notes'
import type { SearchTypeFilter } from '../types/note'

interface SearchExploreViewProps {
  labels: string[]
  availableColors: string[]
  typeFilter: SearchTypeFilter | null
  labelFilter: string | null
  colorFilter: string | null
  onSelectType: (type: SearchTypeFilter | null) => void
  onSelectLabel: (label: string | null) => void
  onSelectColor: (colorId: string | null) => void
}

const TYPE_ITEMS: { id: SearchTypeFilter; label: string; icon: typeof Bell }[] = [
  { id: 'reminders', label: '提醒', icon: Bell },
  { id: 'lists', label: '列表', icon: CheckSquare },
  { id: 'images', label: '图片', icon: ImageIcon },
  { id: 'urls', label: '网址', icon: Link2 },
]

export function SearchExploreView({
  labels,
  availableColors,
  typeFilter,
  labelFilter,
  colorFilter,
  onSelectType,
  onSelectLabel,
  onSelectColor,
}: SearchExploreViewProps) {
  const swatches = NOTE_COLORS.filter(
    (swatch) => swatch.id === colorFilter || availableColors.includes(swatch.id),
  )

  return (
    <div className="cn-popover cn-search-explore" role="group" aria-label="筛选条件">
      <section className="cn-search-section">
        <div className="cn-search-section-header">类型</div>
        <div className="cn-search-tile-grid">
          {TYPE_ITEMS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              className="cn-search-tile"
              aria-pressed={typeFilter === id}
              onClick={() => onSelectType(typeFilter === id ? null : id)}
            >
              <Icon size={15} />
              <span className="cn-search-tile-label">{label}</span>
            </button>
          ))}
        </div>
      </section>

      {labels.length > 0 ? (
        <section className="cn-search-section">
          <div className="cn-search-section-header">标签</div>
          <div className="cn-search-tile-grid">
            {labels.map((label) => (
              <button
                key={label}
                type="button"
                className="cn-search-tile"
                title={label}
                aria-pressed={labelFilter === label}
                onClick={() => onSelectLabel(labelFilter === label ? null : label)}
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
                aria-pressed={colorFilter === swatch.id}
                onClick={() => onSelectColor(colorFilter === swatch.id ? null : swatch.id)}
              />
            ))}
          </div>
        </section>
      )}
    </div>
  )
}
