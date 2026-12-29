import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { MarkdownVault } from '../components/previewImageContext'
import { markdownBody } from '../lib/markdownIndex'
import type { ChangeTask } from '../lib/markdownTasks'
import type { Note, SaveNotePayload } from '../types/note'

export function searchPattern(needle: string) {
  const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(${escaped})`, 'gi')
}

type MarkdownSource = Pick<Note, 'content' | 'images'> & { path?: string }

// Project once per document loaded into Milkdown. Removing a broken legacy
// path can make the remaining gallery convertible, but those images are not
// part of the current document until it is reopened or externally reloaded.
export function useEditorMarkdown(draft: MarkdownSource, source = draft, version?: number) {
  const vault = useContext(MarkdownVault)
  const load = (value: MarkdownSource) => ({ version, ...markdownBody(value.content, value.images, vault, source.path) })
  const [loaded, setLoaded] = useState(() => load(draft))
  if (loaded.version !== version) setLoaded(load(source))
  return { content: loaded.content, images: loaded.images.length ? draft.images : loaded.images }
}

export function useMarkdownPreview(note: Note, expanded: boolean, searchQuery: string, covered = false) {
  const vault = useContext(MarkdownVault)
  const markdown = useMemo(() => markdownBody(note.content, note.images, vault, note.path), [note, vault])
  const [nearby, setNearby] = useState(false)
  const bodyRef = useRef<HTMLDivElement>(null)

  // Keep full editors off the scroll path for large vaults. Retain measured
  // heights when releasing a preview so the masonry rows stay in place.
  const hasBody = /\S/.test(markdown.content)
  useLayoutEffect(() => {
    const body = bodyRef.current
    // The keyboard can pan the inert feed behind a document. Resume with
    // a fresh intersection for every card, including a newly saved one.
    if (!body || covered) return
    const observer = new IntersectionObserver(entries => {
      const visible = entries.at(-1)?.isIntersecting ?? false
      if (!visible && body.firstElementChild) {
        if (body.matches(':focus-within') || window.getSelection()?.containsNode(body, true)) return
        body.style.setProperty('--cn-preview-height', `${body.getBoundingClientRect().height}px`)
      }
      setNearby(visible)
    }, { root: body.closest('.cn-main, .cn-ios-scroll'), rootMargin: '600px 0px' })
    observer.observe(body)
    return () => observer.disconnect()
  }, [hasBody, covered])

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

  return { bodyRef, hasBody, renderBody: expanded || nearby, markdown }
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
    body.querySelectorAll<HTMLElement>('a[inert], .cn-markdown-actions[inert], .cn-md-task > button[inert], .cn-md-image img[inert]')
      .forEach(el => { el.inert = false })
    return
  }
  const clip = body.closest('.cn-card[data-stable] .cn-card-inner')
  const bottom = Math.min(body.getBoundingClientRect().bottom, clip?.getBoundingClientRect().bottom ?? Infinity) + 1
  for (const el of body.querySelectorAll<HTMLElement>('a, .cn-markdown-actions, .cn-md-task > button, .cn-md-image img[tabindex]')) {
    const rect = el.getBoundingClientRect()
    el.inert = (el.matches('a, img') ? rect.top : rect.bottom) > bottom
  }
}
