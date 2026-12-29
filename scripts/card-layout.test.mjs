import test from 'node:test'
import assert from 'node:assert/strict'
import { cardsBetween, cardsInBox, layoutCards } from '../src/lib/cardLayout.ts'

test('masonry keeps the leftmost tie, natural box height and 12px minimum gutter', () => {
  const grid = layoutCards(Float64Array.of(141.5, 120, 190, 205, 134), 3, 220, 20)
  assert.deepEqual(Array.from(grid.column), [0, 1, 2, 1, 0])
  assert.deepEqual(Array.from(grid.top), [0, 0, 0, 132, 156])
  assert.equal(grid.height, 352)
  assert.deepEqual(cardsInBox(grid, { left: 220, right: 240, top: 0, bottom: 300 }), [])
  assert.deepEqual(cardsInBox(grid, { left: 50, right: 420, top: 141.5, bottom: 190 }), [3, 4])
  assert.deepEqual(cardsBetween(grid, 120, 132), [0, 2])
})

test('random jumps and offscreen marquee in a 10,000-card layout match a full geometric scan', () => {
  const grid = layoutCards(Float64Array.from({ length: 10000 }, (_, i) => 120 + (i * 13) % 408), 5, 249.5, 20)
  for (const top of [-1500, 0, 1200, 413721, grid.height - 900, grid.height]) {
    const expected = []
    for (let i = 0; i < grid.top.length; i++) {
      if (grid.top[i] + grid.heights[i] > top && grid.top[i] < top + 900) expected.push(i)
    }
    assert.deepEqual(cardsBetween(grid, top, top + 900), expected)
    assert.ok(expected.length <= 45)
  }
  assert.equal(cardsInBox(grid, { left: 0, right: 1400, top: -50, bottom: grid.height }).length, 10000)
})
