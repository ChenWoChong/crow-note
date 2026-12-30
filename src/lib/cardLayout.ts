import { intersects } from './cardMarquee.ts'

export interface CardLayout {
  width: number
  gap: number
  columns: number
  height: number
  top: Float64Array
  heights: Float64Array
  column: Uint8Array
  lanes: number[][]
}

// Use the same shortest available column and 4px rounding as the CSS grid.
// One set of coordinates drives painting, keyboard navigation and marquee hits.
export function layoutCards(heights: Float64Array, columns: number, width: number, gap: number): CardLayout {
  const bottoms = new Float64Array(columns)
  const top = new Float64Array(heights.length)
  const column = new Uint8Array(heights.length)
  const lanes = Array.from({ length: columns }, (): number[] => [])
  for (let index = 0; index < heights.length; index++) {
    let lane = 0
    for (let j = 1; j < columns; j++) if (bottoms[j] < bottoms[lane]) lane = j
    column[index] = lane
    top[index] = bottoms[lane]
    lanes[lane].push(index)
    bottoms[lane] += Math.ceil(heights[index] / 4) * 4 + 12
  }
  return { width, gap, columns, height: Math.max(...bottoms), top, column, heights, lanes }
}

export function cardsBetween(layout: CardLayout, start: number, end: number) {
  const { top, heights, lanes } = layout
  const result: number[] = []
  for (const lane of lanes) {
    let lo = 0
    let hi = lane.length
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      const i = lane[mid]
      if (top[i] + heights[i] > start) hi = mid
      else lo = mid + 1
    }
    for (let j = lo; j < lane.length && top[lane[j]] < end; j++) result.push(lane[j])
  }
  return result.sort((a, b) => a - b)
}

export function cardsInBox(layout: CardLayout, box: Parameters<typeof intersects>[0]) {
  const { width, gap, column, top, heights } = layout
  return cardsBetween(layout, box.top, box.bottom).filter(i => {
    const left = column[i] * (width + gap)
    return intersects(box, { left, right: left + width, top: top[i], bottom: top[i] + heights[i] })
  })
}

export type CardStage = 'excerpt' | 'prefetch' | 'preview'

interface CardWindow {
  start: number
  end: number
  top: number
  height: number
  direction: number
  moving: boolean
  jumping: boolean
  retained: Set<number>
}

interface CardSlot {
  index: number
  path: string
  key: number
  stage: CardStage
}

interface CardWindowState {
  layout: CardLayout
  range: CardWindow
  cards: CardSlot[]
  pending: number[]
  sequence: number
}

// New arrivals have two independent budgets. A nearby note can be read while
// scrolling without constructing its Markdown view, even on a cache hit.
export function windowCards(layout: CardLayout, range: CardWindow, notes: { path: string }[],
  previous?: CardWindowState): CardWindowState {
  const { top, height, direction, moving, jumping, retained } = range
  const ahead = height * (jumping ? .35 : 1.6)
  const behind = height * (jumping ? .25 : .65)
  const start = range.start - (direction < 0 ? ahead : behind)
  const end = range.end + (direction > 0 ? ahead : behind)
  const indices = new Set(cardsBetween(layout, start, end))
  for (const i of retained) indices.add(i)
  const old = new Map(previous?.cards.map(card => [card.path, card]))
  // Only recycle plain excerpts, never a note's menu, links, task queue or
  // selection. A re-sort or new search gets a fresh set of spare slots.
  const spare = previous?.layout === layout
    ? previous.cards.filter(card => card.stage !== 'preview' && !indices.has(card.index))
    : []
  let sequence = previous?.sequence ?? 0
  let reused = 0
  const visible: number[] = []
  const nearby: number[] = []
  // Keep document order even in motion. Reordering reused cells on focus
  // detaches the pressed card between pointerdown and click in WebKit.
  const cards = [...indices].sort((a, b) => a - b).map((index, position) => {
    const { path } = notes[index]
    const prior = old.get(path)
    const y = layout.top[index]
    const bottom = y + layout.heights[index]
    let stage: CardStage = 'excerpt'
    if (retained.has(index) || prior?.stage === 'preview') {
      stage = 'preview'
    } else if (!jumping && y < range.end && bottom > range.start) {
      stage = 'prefetch'
      if (!moving) (y < top + height && bottom > top ? visible : nearby).push(position)
    }
    const key = prior?.key ?? spare[reused++]?.key ?? sequence++
    return { index, path, key, stage }
  })
  return { layout, range, cards, pending: visible.concat(nearby), sequence }
}

export function promoteCards(current: CardWindowState) {
  const cards = current.cards.slice()
  for (const position of current.pending.slice(0, 3)) {
    cards[position] = { ...cards[position], stage: 'preview' }
  }
  return { ...current, cards, pending: current.pending.slice(3) }
}
