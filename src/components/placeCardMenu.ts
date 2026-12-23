export function placeCardMenu(menu: HTMLElement, region: Element, trigger: HTMLElement, close: () => void) {
  // The history pane may be shorter than the menu. Keep every action reachable
  // without extending the scroll area or covering the active draft.
  const place = () => {
    const bounds = region.getBoundingClientRect()
    const anchor = trigger.getBoundingClientRect()
    if (!menu.offsetParent || anchor.bottom < bounds.top || anchor.top > bounds.bottom) {
      close()
      return
    }
    const top = bounds.top + 10
    const bottom = bounds.bottom - 10
    menu.style.bottom = 'auto'
    menu.style.right = 'auto'
    menu.style.maxHeight = `${Math.max(0, bottom - top)}px`
    const height = menu.offsetHeight
    const width = menu.offsetWidth
    const below = anchor.bottom + 4
    const above = anchor.top - 4 - height
    const y = below + height <= bottom ? below : Math.max(top, above)
    let x = anchor.right - width
    if (y < anchor.bottom && y + height > anchor.top) {
      x = anchor.left - width - 6 >= bounds.left ? anchor.left - width - 6 : anchor.right + 6
    }
    const origin = menu.offsetParent.getBoundingClientRect()
    menu.style.left = `${Math.max(bounds.left + 8, Math.min(bounds.right - width - 8, x)) - origin.left}px`
    menu.style.top = `${y - origin.top}px`
  }
  place()
  const observer = new ResizeObserver(place)
  observer.observe(menu)
  observer.observe(region)
  region.addEventListener('scroll', place)
  return () => {
    observer.disconnect()
    region.removeEventListener('scroll', place)
  }
}
