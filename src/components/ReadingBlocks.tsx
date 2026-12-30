import { memo, useEffectEvent, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { estimatedLines, rowsPerPage, tableRowHeight, type PreviewNode } from '../lib/markdownPreview'
import { textSelectionIn } from '../lib/shortcuts'

type UpdatePage = (visible: boolean, above: boolean) => void
const windows = new WeakMap<HTMLElement, ReturnType<typeof observePages>>()

// Share one observer between chapters and code rows. A scrollbar jump can
// cross the entire buffer before an intersection notification is delivered.
function observePages(pane: HTMLElement) {
  const pages = new Map<Element, UpdatePage>()
  const buffer = 1200
  let previous = pane.scrollTop
  const observer = new IntersectionObserver(entries => {
    const top = pane.getBoundingClientRect().top
    for (const entry of entries) {
      pages.get(entry.target)?.(entry.isIntersecting, entry.boundingClientRect.bottom < top)
    }
  }, { root: pane, rootMargin: buffer + 'px 0px' })
  function scroll() {
    const distance = Math.abs(previous - pane.scrollTop)
    previous = pane.scrollTop
    if (distance < buffer) return
    const frame = pane.getBoundingClientRect()
    flushSync(() => {
      for (const [page, update] of pages) {
        if (!page.hasAttribute('aria-hidden')) continue
        const rect = page.getBoundingClientRect()
        if (rect.bottom >= frame.top && rect.top <= frame.bottom) update(true, false)
      }
    })
  }
  pane.addEventListener('scroll', scroll, { passive: true })
  return (page: HTMLElement, update: UpdatePage) => {
    pages.set(page, update)
    observer.observe(page)
    return () => {
      observer.unobserve(page)
      pages.delete(page)
      if (pages.size) return
      observer.disconnect()
      pane.removeEventListener('scroll', scroll)
      windows.delete(pane)
    }
  }
}

function scrollPane(page: HTMLElement) {
  return page.closest<HTMLElement>('[data-scrollbar], .cn-composer-body')
}

// Reserve space for distant content. Keep exact heights on the way back,
// and never remove a live selection, focused control or open menu.
export const ReadingPage = memo(function ReadingPage({ estimate, initial, table, children }: {
  estimate: number, initial: boolean, table?: boolean, children: () => ReactNode
}) {
  const element = useRef<HTMLElement>(null)
  const [space, setSpace] = useState(initial ? 0 : estimate)
  const anchor = useRef<'bottom' | number>(0)
  const update = useEffectEvent((visible: boolean, above: boolean) => {
    const page = element.current
    if (!page) return
    if (visible) {
      if (!space) return
      const pane = scrollPane(page)
      if (pane && pane.scrollTop && pane.scrollHeight - pane.clientHeight - pane.scrollTop <= 2) anchor.current = 'bottom'
      else if (above) anchor.current = space
      setSpace(0)
    } else if (!space && !page.matches(':focus-within') && !textSelectionIn(page)) {
      setSpace(page.offsetHeight)
    }
  })
  useLayoutEffect(() => {
    const page = element.current
    if (!page) return
    const pane = scrollPane(page)
    if (!pane) {
      setSpace(current => current ? 0 : current)
      return
    }
    const observe = windows.get(pane) ?? observePages(pane)
    windows.set(pane, observe)
    return observe(page, (visible, above) => update(visible, above))
  }, [])
  useLayoutEffect(() => {
    if (!anchor.current) return
    const page = element.current
    if (!page) {
      anchor.current = 0
      return
    }
    const pane = scrollPane(page)
    if (pane) {
      if (anchor.current === 'bottom') pane.scrollTop = pane.scrollHeight
      else pane.scrollTop += page.offsetHeight - anchor.current
    }
    anchor.current = 0
  }, [space])

  // Keep all table rows in one native table, including during a jump.
  const style = space ? { height: space } : undefined
  const Tag = table ? 'tbody' : 'div'
  return <Tag ref={page => { element.current = page }} className="cn-reading-page" aria-hidden={!!space || undefined} style={style}>
    {space ? table && <tr style={style} /> : children()}
  </Tag>
})

// A single list or table can be taller than an entire chapter. Slice only
// the rendered rows. Their document positions and task numbers stay intact.
export function ReadingRows({ rows, table, children }: {
  rows: PreviewNode[], table?: boolean, children: (group: PreviewNode[], start: number) => ReactNode
}) {
  const groups = []
  for (let i = 0; i < rows.length; i += rowsPerPage) {
    const start = i
    const group = rows.slice(i, i + rowsPerPage)
    const height = table ? group.length * tableRowHeight : Math.round(group.reduce((sum, row) => sum + Math.max(1, lines(row)), 0) * 26)
    groups.push(<ReadingPage key={i} table={table} estimate={height} initial={i < rowsPerPage * 2}>
      {() => children(group, start)}
    </ReadingPage>)
  }
  return groups
}

function lines(node: PreviewNode): number {
  if (node.type === 'code') return 2 + (node.value?.split('\n').length ?? 0)
  if (node.type === 'image') return 8
  if (node.type === 'table') return (node.children?.length ?? 0) * 2
  if (node.value) return estimatedLines(node.value)
  const text = node.children?.reduce((n, child) => n + lines(child), 0) ?? 0
  return node.type === 'paragraph' ? Math.max(1, Math.ceil(text)) + .25 : text
}

export function ReadingBlocks({ blocks, render }: {
  blocks: PreviewNode[], render: (node: PreviewNode, index: number) => ReactNode
}) {
  const pages: ReactNode[] = []
  let top = 0
  let start = 0
  let height = 0
  function flush(end: number) {
    if (end <= start) return
    const group = blocks.slice(start, end)
    pages.push(<ReadingPage key={'page-' + start} initial={top < 1000} estimate={height}>
      {() => group.map(render)}
    </ReadingPage>)
    top += height
    height = 0
    start = end
  }
  blocks.forEach((node, i) => {
    // Keep navigation targets mounted even when the chapter is far away.
    if (node.type === 'heading' || i === blocks.length - 1) {
      flush(i)
      pages.push(render(node, i))
      top += 48
      start = i + 1
    } else {
      height += Math.max(24, Math.round(lines(node) * 26))
      if (height >= 720 && i + 1 < blocks.length) flush(i + 1)
    }
  })
  flush(blocks.length)
  return pages
}
