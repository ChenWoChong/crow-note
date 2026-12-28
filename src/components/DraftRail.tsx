import { stripMarkdownSyntax } from '../lib/notes'
import { isComposing } from '../lib/shortcuts'
import { useLayoutEffect, useRef, type KeyboardEvent, type WheelEvent } from 'react'
import type { SaveNotePayload } from '../types/note'

type Card = SaveNotePayload & { draftPosition?: number }

interface DraftRailProps {
  cards: Card[]
  onSwitch: (card: Card, keyboard: boolean) => void
}

export function DraftRail({ cards, onSwitch }: DraftRailProps) {
  const rail = useRef<HTMLElement>(null)
  const gesture = useRef({ last: 0, delta: 0, switched: false })
  const ordered = [...cards].sort((a, b) => (b.draftPosition ?? 0) - (a.draftPosition ?? 0))
  const active = ordered.indexOf(cards[0])

  useLayoutEffect(() => {
    const tick = rail.current?.querySelector('button[aria-current="true"]')
    tick?.scrollIntoView({ block: 'nearest' })
  }, [active])

  function select(index: number, keyboard = false) {
    if (!ordered[index] || index === active) return
    if (keyboard) rail.current?.querySelectorAll('button')[index]?.focus({ preventScroll: true })
    onSwitch(ordered[index], keyboard)
  }

  function handleWheel(event: WheelEvent) {
    if (event.ctrlKey || !event.deltaY) return
    event.stopPropagation()
    // A trackpad sends a tail of wheel events after the fingers lift.
    const motion = gesture.current
    if (event.timeStamp - motion.last > 150 || motion.delta * event.deltaY < 0) {
      motion.delta = 0
      motion.switched = false
    }
    motion.last = event.timeStamp
    motion.delta += event.deltaY * (event.deltaMode === 0 ? 1 : 24)
    if (!motion.switched && Math.abs(motion.delta) >= 16) {
      motion.switched = true
      select(active + Math.sign(motion.delta))
    }
  }

  function handleKey(event: KeyboardEvent) {
    const destination: Record<string, number> = {
      ArrowUp: active - 1, ArrowDown: active + 1, Home: 0, End: ordered.length - 1,
    }
    if (destination[event.key] == null || isComposing(event.nativeEvent)) return
    event.preventDefault()
    select(destination[event.key], true)
  }

  return (
    <nav className="cn-draft-rail cn-ticks" ref={rail} aria-label="切换草稿"
      onWheel={handleWheel} onKeyDown={handleKey}>
      {ordered.map((card, index) => {
        const summary = card.title.trim() || stripMarkdownSyntax(card.content) || (card.images.length || card.content.includes('![') ? '图片' : '空白笔记')
        const label = '草稿 ' + (index + 1) + ' · ' + summary.slice(0, 36)
        return (
          <button type="button" key={card.draftPosition} tabIndex={index === active ? 0 : -1}
            aria-label={label} title={label} aria-current={index === active}
            onClick={() => select(index)} />
        )
      })}
    </nav>
  )
}
