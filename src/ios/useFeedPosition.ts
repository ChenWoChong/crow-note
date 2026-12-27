import { useCallback, useLayoutEffect, useRef } from 'react'
import type { WorkspaceView } from '../hooks/useNoteVault'

interface Bookmark {
  item?: HTMLElement
  offset: number
  top: number
  count: number
  switching: boolean
}

// A pixel offset alone cannot survive switching from full cards to 54pt rows,
// deferred Markdown layout or WebKit's final keyboard scroll correction.
export function useFeedPosition(covered: boolean, view: WorkspaceView, selecting: boolean) {
  const list = useRef<HTMLElement>(null)
  const bookmark = useRef<Bookmark | null>(null)
  const remember = useCallback((switching = false) => {
    const feed = list.current
    if (!feed) return
    const items = feed.querySelectorAll('article')
    const top = feed.getBoundingClientRect().top
    const item = feed.scrollTop > 0
      ? Array.from(items).find(row => row.getBoundingClientRect().bottom > top + 1) : undefined
    const offset = item ? item.getBoundingClientRect().top - top : 0
    bookmark.current = { item, offset: switching ? Math.max(0, offset) : offset,
      top: feed.scrollTop, count: items.length, switching }
  }, [])

  useLayoutEffect(() => {
    if (covered) return remember()
    const feed = list.current
    const saved = bookmark.current
    bookmark.current = null
    // A newly saved note has its own scrollIntoView destination.
    if (!feed || !saved || saved.count !== feed.querySelectorAll('article').length) return
    const item = saved.item
    if (!item?.isConnected) {
      feed.scrollTop = saved.top
      return
    }
    const restore = () => {
      feed.scrollTop += item.getBoundingClientRect().top - feed.getBoundingClientRect().top - saved.offset
    }
    restore()
    const frame = requestAnimationFrame(restore)

    // The first few cards regain their measured heights as the rich text mounts.
    // Give control back immediately on the reader's next gesture.
    const resize = new ResizeObserver(restore)
    if (saved.switching && view === 'grid') {
      for (const group of feed.querySelectorAll('.cn-ios-feed')) resize.observe(group)
    }
    const stop = () => {
      cancelAnimationFrame(frame)
      resize.disconnect()
      window.clearTimeout(timeout)
      feed.removeEventListener('pointerdown', stop)
      feed.removeEventListener('wheel', stop)
      feed.removeEventListener('keydown', stop)
    }
    const timeout = window.setTimeout(stop, 600)
    feed.addEventListener('pointerdown', stop)
    feed.addEventListener('wheel', stop)
    feed.addEventListener('keydown', stop)
    return stop
  }, [covered, view, selecting, remember])
  return { list, remember }
}
