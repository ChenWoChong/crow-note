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
