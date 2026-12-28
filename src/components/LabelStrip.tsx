import { X } from 'lucide-react'
import { useState } from 'react'
import { useLabelLimit } from '../hooks/useLabelLimit'
import { Badge } from './ui/badge'
import { Button } from './ui/button'

interface LabelStripProps {
  labels: string[]
  document?: boolean
  onRemove?: (label: string) => void
  onPick?: (trigger: HTMLElement) => void
}

export function LabelStrip({ labels, document, onRemove, onPick }: LabelStripProps) {
  const [expanded, setExpanded] = useState(false)
  const { ref, visible, hidden } = useLabelLimit(labels, document && onRemove ? 0 : 1, document ? 480 : Infinity)
  const showAll = Boolean(hidden && expanded && !onPick)
  return (
    <div ref={ref} className={`cn-fit-labels ${document ? 'cn-chip-row' : 'cn-composer-chips'}`}>
      {labels.map((label, index) => (
        <Badge key={label} variant="secondary" className="cn-chip" title={label}
          hidden={!showAll && index >= visible}>
          <span>{label}</span>
          {onRemove && (
            <button type="button" className="cn-chip-remove" aria-label={`移除标签 ${label}`}
              onClick={() => onRemove(label)}>
              <X size={11} />
            </button>
          )}
        </Badge>
      ))}
      <Button variant="ghost" size="sm" className="cn-label-overflow" hidden={!hidden}
        aria-label={showAll ? '收起标签' : `另有 ${hidden} 个标签`}
        aria-expanded={onPick ? undefined : showAll} aria-haspopup={onPick ? 'dialog' : undefined}
        onClick={event => onPick ? onPick(event.currentTarget) : setExpanded(!expanded)}>
        {showAll ? '收起' : '+' + (hidden || labels.length)}
      </Button>
    </div>
  )
}
