import assert from 'node:assert/strict'
import test from 'node:test'
import { edgeScroll, intersects, marqueeBounds } from '../src/lib/cardMarquee.ts'

const view = { left: 200, top: 400, right: 1200, bottom: 860 }

test('marquee works in either direction and only selects overlapping cards', () => {
  const area = marqueeBounds(view, 240, 430, 500, 510)
  assert.deepEqual(area, marqueeBounds(view, 500, 510, 240, 430))
  assert.equal(intersects(area, { left: 250, right: 490, top: 420, bottom: 620 }), true)
  assert.equal(intersects(area, { left: 499, right: 700, top: 480, bottom: 540 }), true)
  assert.equal(intersects(area, { left: 500, right: 700, top: 480, bottom: 540 }), false)
  assert.equal(intersects(area, { left: 250, right: 490, top: 520, bottom: 600 }), false)
})

test('scrolling clips the painted rectangle but keeps the original cards selected', () => {
  const down = marqueeBounds(view, 230, 100, 1400, 920)
  assert.equal(down.visibleTop, view.top)
  assert.equal(down.visibleBottom, view.bottom)
  assert.equal(down.right, view.right)
  assert.equal(intersects(down, { left: 240, right: 460, top: 130, bottom: 220 }), true)

  const up = marqueeBounds(view, 540, 1110, 80, 310)
  assert.equal(up.visibleTop, view.top)
  assert.equal(up.visibleBottom, view.bottom)
  assert.equal(up.left, view.left)
  assert.equal(intersects(up, { left: 240, right: 460, top: 950, bottom: 1120 }), true)
})

test('edge scrolling is gradual and independent of refresh rate', () => {
  assert.equal(edgeScroll(view, 630, 16), 0)
  assert.equal(edgeScroll(view, view.top + 18, 16), -8)
  assert.equal(edgeScroll(view, view.bottom - 9, 16), 12)
  assert.equal(edgeScroll(view, view.bottom, 16), 2 * edgeScroll(view, view.bottom, 8))
  assert.equal(edgeScroll(view, 980, 16), edgeScroll(view, view.bottom, 16))
  assert.equal(edgeScroll(view, 980, 2000), 32)
})
