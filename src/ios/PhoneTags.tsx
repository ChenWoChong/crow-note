import { highlight } from './highlight'

// Keep the generous touch target outside the small desktop chip.
export function PhoneTags({ labels, choose, query = '', selected }: {
  labels: string[]
  choose?: (label: string) => void
  query?: string
  selected?: string | null
}) {
  if (!labels.length) return null
  return (
    <div className="cn-ios-tags">
      {labels.map(label => (
        <button key={label} aria-label={'#' + label} title={label} disabled={!choose}
          aria-pressed={selected === undefined ? undefined : selected === label} onClick={() => choose?.(label)}>
          <span>{highlight(label, query)}</span>
        </button>
      ))}
    </div>
  )
}
