import test from 'node:test'
import assert from 'node:assert/strict'
import { cardsBetween, cardsInBox, layoutCards, promoteCards, windowCards } from '../src/lib/cardLayout.ts'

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

const notes = Array.from({ length: 10000 }, (_, i) => ({ path: i + '.md' }))
const layout = layoutCards(new Float64Array(notes.length).fill(188), 4, 220, 20)
function range(top, settings) {
  return { top, height: 600, start: top - 400, end: top + 1000, direction: 1, retained: new Set(),
    moving: false, jumping: false, ...settings }
}

test('a distant section mounts only its retained interaction, on either side of the viewport', () => {
  for (const top of [-100000, layout.height + 100000]) {
    const empty = windowCards(layout, range(top), notes)
    assert.deepEqual(empty.cards, [])
    assert.deepEqual(empty.pending, [])
    const active = windowCards(layout, range(top, { retained: new Set([123]) }), notes, empty)
    assert.deepEqual(active.cards.map(({ index, stage }) => [index, stage]), [[123, 'preview']])
    assert.deepEqual(active.pending, [])
    assert.deepEqual(windowCards(layout, range(top), notes, active).cards, [])
  }
})

test('visible cards are promoted in small batches ahead of the buffer, never during motion', () => {
  const scroll = windowCards(layout, range(4000, { moving: true }), notes)
  assert.deepEqual(scroll.pending, [])
  assert.equal(scroll.cards.filter(c => c.stage === 'prefetch').length, 28)
  assert.equal(scroll.cards.filter(c => c.stage === 'preview').length, 0)
  const above = scroll.cards.filter(c => layout.top[c.index] < scroll.range.start).length
  const below = scroll.cards.filter(c => layout.top[c.index] >= scroll.range.end).length
  assert.ok(below > above)
  let idle = windowCards(layout, range(4000), notes, scroll)
  const keys = idle.cards.map(c => c.key)
  for (let batch = 1; batch <= 4; batch++) {
    idle = promoteCards(idle)
    const ready = idle.cards.filter(c => c.stage === 'preview')
    assert.deepEqual(ready.map(c => c.index), Array.from({ length: batch * 3 }, (_, i) => 80 + i))
    assert.deepEqual(idle.cards.map(c => c.key), keys)
  }
  const reverse = windowCards(layout, range(3800, { direction: -1, moving: true }), notes, idle)
  assert.equal(reverse.cards.filter(c => c.stage === 'preview').length, 12)
  assert.ok(reverse.cards.some(c => c.index < 52))
  assert.deepEqual(reverse.pending, [])
  const focused = windowCards(layout, { ...reverse.range, retained: new Set([80]) }, notes, reverse)
  assert.deepEqual(focused.cards.map(c => c.key), reverse.cards.map(c => c.key))
  assert.deepEqual(reverse.cards.map(c => c.index), reverse.cards.map(c => c.index).sort((a, b) => a - b))
})

test('jumping recycles excerpts, preserves the active note, and never recycles rich controls', () => {
  const jump = { moving: true, jumping: true, retained: new Set([2]) }
  const before = promoteCards(windowCards(layout, range(200), notes))
  const far = windowCards(layout, range(200000, jump), notes, before)
  assert.deepEqual(far.cards.filter(c => c.stage !== 'excerpt').map(c => c.index), [2])
  const ids = new Set(far.cards.map(c => c.key))
  assert.equal(ids.size, far.cards.length)
  assert.equal(far.cards[0].key, before.cards.find(c => c.index === 2).key)
  for (const c of before.cards.filter(c => c.stage === 'preview')) assert.equal(ids.has(c.key), false)
  const again = windowCards(layout, range(400000, jump), notes, far)
  assert.deepEqual(new Set(again.cards.map(c => c.key)), ids)
  assert.equal(again.sequence, far.sequence)
  for (const c of again.cards) assert.equal(c.path, notes[c.index].path)
  const reordered = [...notes].reverse()
  const next = windowCards({ ...layout }, range(400000, jump), reordered, again)
  assert.ok(next.cards.every(c => !ids.has(c.key)))
  const stopped = windowCards(layout, range(400000), notes, again)
  assert.deepEqual(stopped.cards.map(c => c.index), stopped.cards.map(c => c.index).sort((a, b) => a - b))
  assert.ok(!stopped.cards.some(c => c.index === 2))
})
