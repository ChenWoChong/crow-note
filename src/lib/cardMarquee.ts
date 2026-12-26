type Bounds = Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

// Only the painted box is clipped. Cards scrolled past the edge stay selected.
export function marqueeBounds(view: Bounds, startX: number, startY: number, x: number, y: number) {
  const endX = clamp(x, view.left, view.right)
  const endY = clamp(y, view.top, view.bottom)
  const left = Math.min(startX, endX)
  const right = Math.max(startX, endX)
  const top = Math.min(startY, endY)
  const bottom = Math.max(startY, endY)
  return {
    left, right, top, bottom,
    visibleTop: Math.max(top, view.top),
    visibleBottom: Math.min(bottom, view.bottom),
  }
}

export function intersects(box: Bounds, card: Bounds) {
  return card.left < box.right && card.right > box.left && card.top < box.bottom && card.bottom > box.top
}

export function edgeScroll(view: Bounds, y: number, elapsedMs: number) {
  const edge = Math.min(36, (view.bottom - view.top) / 4)
  if (edge <= 0 || elapsedMs <= 0) return 0
  const distance = y - clamp(y, view.top + edge, view.bottom - edge)
  // Approach 1,000 px/s at the edge, independent of the display refresh rate.
  return clamp(distance / edge, -1, 1) * Math.min(elapsedMs, 32)
}
