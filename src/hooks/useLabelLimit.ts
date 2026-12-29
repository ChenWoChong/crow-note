import { useLayoutEffect, useRef, useState } from 'react'

// Count whole chips at their rendered width. Measuring all of them in the same
// row avoids a feedback loop between a changing +N, wrapping and available space.
export function useLabelLimit(labels: string[], rows: number, maxWidth = Infinity) {
  const ref = useRef<HTMLDivElement>(null)
  const [limit, setLimit] = useState(labels.length)
  const digits = String(Math.max(0, labels.length - limit)).length
  const overflow = limit < labels.length

  useLayoutEffect(() => {
    const list = ref.current
    if (!list || !rows || !labels.length) return
    let lastWidth = -1
    const measure = (width: number) => {
      if (!width || width === lastWidth) return
      lastWidth = width
      if (width > maxWidth) {
        setLimit(labels.length)
        return
      }

      list.setAttribute('data-measuring', '')
      const widths = Array.from(list.children, item => (item as HTMLElement).offsetWidth)
      const more = widths.pop()!
      const gap = parseFloat(getComputedStyle(list).columnGap) || 0
      list.removeAttribute('data-measuring')

      let line = 1
      let used = 0
      let fitting = 0
      for (const [index, size] of widths.entries()) {
        if (used && used + gap + size > width) {
          used = 0
          line++
        }
        if (line > rows || size > width) break
        used += (used ? gap : 0) + size
        if (line < rows || used + gap + more <= width || index === widths.length - 1) fitting = index + 1
      }
      setLimit(fitting)
    }
    // Two-row phone footers gain a separate expand button when tags spill.
    // Resolve both widths before paint. Desktop sheets can be transformed
    // during opening, so use unscaled observer sizes there.
    if (rows > 1) measure(list.clientWidth)
    const observer = new ResizeObserver(([entry]) => measure(entry.contentRect.width))
    observer.observe(list)
    return () => observer.disconnect()
  }, [labels, rows, maxWidth, digits, overflow])
  const visible = rows ? Math.min(limit, labels.length) : labels.length
  return { ref, visible, hidden: labels.length - visible }
}
