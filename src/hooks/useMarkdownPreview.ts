import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ChangeTask } from '../lib/markdownTasks'
import type { Note, SaveNotePayload } from '../types/note'

export function searchPattern(needle: string) {
  const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(${escaped})`, 'gi')
}

export function useMarkdownPreview(note: Note, expanded: boolean, searchQuery: string) {
  const [nearby, setNearby] = useState(false)
  const bodyRef = useRef<HTMLDivElement>(null)

  // Keep full editors off the scroll path for large vaults. Retain measured
  // heights when releasing a preview so the masonry rows stay in place.
  const hasBody = Boolean(note.content)
  useLayoutEffect(() => {
    const body = bodyRef.current
    if (!body) return
    const observer = new IntersectionObserver(entries => {
      // The keyboard can pan an inert feed to the top behind a full-screen
      // document. Preserve the actual reading viewport until it returns.
      if (body.closest('.cn-ios-stack[inert]')) return
      const visible = entries.at(-1)?.isIntersecting ?? false
      if (!visible && body.firstElementChild) {
        if (body.matches(':focus-within') || window.getSelection()?.containsNode(body, true)) return
        body.style.setProperty('--cn-preview-height', `${body.getBoundingClientRect().height}px`)
      }
      setNearby(visible)
    }, { root: body.closest('.cn-main, .cn-ios-scroll'), rootMargin: '600px 0px' })
    observer.observe(body)
    return () => observer.disconnect()
  }, [hasBody])

  // Highlight rendered text, including CodeMirror, without mutating either
  // editor's DOM or putting a mark in the Markdown.
  useEffect(() => {
    const body = bodyRef.current
    const needle = searchQuery.trim()
    if (!body || !needle || !CSS.highlights || !(expanded || nearby)) return
    const matches = CSS.highlights.get('cn-search') ?? new Highlight()
    CSS.highlights.set('cn-search', matches)
    const pattern = searchPattern(needle)
    const ranges: Range[] = []
    const clear = () => {
      for (const range of ranges) matches.delete(range)
      ranges.length = 0
    }
    const update = () => {
      clear()
      const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT)
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (node.parentElement?.closest('.tools, .cn-markdown-actions')) continue
        for (const hit of (node.nodeValue ?? '').matchAll(pattern)) {
          const range = new Range()
          range.setStart(node, hit.index)
          range.setEnd(node, hit.index + hit[0].length)
          matches.add(range)
          ranges.push(range)
        }
      }
    }
    const observer = new MutationObserver(update)
    observer.observe(body, { childList: true, characterData: true, subtree: true })
    update()
    return () => {
      observer.disconnect()
      clear()
    }
  }, [searchQuery, hasBody, expanded, nearby])

  return { bodyRef, hasBody, renderBody: expanded || nearby }
}

export function useCardTasks(note: Note, onPatch: (note: Note, patch: Partial<SaveNotePayload>) => Promise<Note | null>) {
  // Consecutive clicks can arrive before the vault returns a new revision.
  const pendingTask = useRef<Promise<Note | null> | null>(null)
  const toggleTask: ChangeTask = toggle => {
    const previous = pendingTask.current ?? Promise.resolve(note)
    const write = previous.then(current => {
      if (!current || current.trashed) return null
      const content = toggle(current.content)
      return content === current.content ? current : onPatch(current, { content })
    })
    pendingTask.current = write
    void write.finally(() => {
      if (pendingTask.current === write) pendingTask.current = null
    })
  }

  return toggleTask
}

// Exclude clipped controls from both touch and the accessibility tree. A
// partially visible checkbox must never change an item the reader cannot see.
export function clipPreviewControls(body: HTMLElement, clipped: boolean) {
  if (!clipped) {
    body.querySelectorAll<HTMLElement>('a[inert], .cn-markdown-actions[inert], .cn-md-task > button[inert]')
      .forEach(el => { el.inert = false })
    return
  }
  const bottom = body.getBoundingClientRect().bottom + 1
  for (const el of body.querySelectorAll<HTMLElement>('a, .cn-markdown-actions, .cn-md-task > button')) {
    const rect = el.getBoundingClientRect()
    el.inert = (el.matches('a') ? rect.top : rect.bottom) > bottom
  }
}
