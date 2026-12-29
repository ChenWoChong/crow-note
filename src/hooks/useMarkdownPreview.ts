import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { MarkdownVault } from '../components/previewImageContext'
import { markdownBody } from '../lib/markdownIndex'
import { toggleMarker } from '../lib/markdownPreview'
import { cachedPreview, requestPreview, type LoadedPreview } from '../lib/previewQueue'
import type { Note, NoteEntry, SaveNotePayload } from '../types/note'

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

export function useMarkdownPreview(note: NoteEntry, expanded: boolean, searchQuery: string, covered?: boolean) {
  const vault = useContext(MarkdownVault)
  const markdown = useMemo(() => 'content' in note
    ? markdownBody(note.content, note.images, vault, note.path)
    : { content: note.excerpt, images: note.images }, [note, vault])
  const mobile = covered !== undefined
  const [nearby, setNearby] = useState(!mobile)
  const bodyRef = useRef<HTMLDivElement>(null)

  // The desktop grid already removes offscreen cards. Only the phone feed
  // needs a separate intersection check for its collapsible rows.
  const hasBody = 'content' in note ? /\S/.test(markdown.content) : note.contentLength > 0
  useLayoutEffect(() => {
    const body = bodyRef.current
    // The keyboard can pan the inert feed behind a document. Resume with
    // a fresh intersection for every card, including a newly saved one.
    if (!mobile || !body || covered) return
    const observer = new IntersectionObserver(entries => {
      const visible = entries.at(-1)?.isIntersecting ?? false
      if (!visible && body.firstElementChild) {
        if (body.matches(':focus-within') || window.getSelection()?.containsNode(body, true)) return
        body.style.setProperty('--cn-preview-height', `${body.getBoundingClientRect().height}px`)
      }
      setNearby(visible)
    }, { root: body.closest('.cn-ios-scroll'), rootMargin: '600px 0px' })
    observer.observe(body)
    return () => observer.disconnect()
  }, [hasBody, covered, mobile])

  const [loaded, setLoaded] = useState<LoadedPreview>()
  const preview = useMemo(() => {
    if (!nearby || expanded || !('content' in note)) return
    return loaded?.note === note ? loaded.preview : cachedPreview(note, markdown.content, loaded)
  }, [expanded, nearby, loaded, note, markdown])
  if (preview && loaded?.note !== note && 'content' in note) setLoaded({ note, content: markdown.content, preview })
  useEffect(() => {
    if (preview || !nearby || expanded || !('content' in note)) return
    return requestPreview(note, markdown.content, preview => setLoaded({ note, content: markdown.content, preview }))
  }, [expanded, nearby, preview, note, markdown])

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

  return { bodyRef, hasBody, preview, markdown }
}

export function useCardTasks(note: Note | undefined, onPatch: (note: Note, patch: Partial<SaveNotePayload>) => Promise<Note | null>) {
  // Consecutive clicks can arrive before the vault returns a new revision.
  const pendingTask = useRef<Promise<Note | null> | null>(null)
  const toggleTask = (offset: number) => {
    if (!note) return
    const previous = pendingTask.current ?? Promise.resolve(note)
    const write = previous.then(current => {
      if (!current || current.trashed) return null
      const content = toggleMarker(current.content, offset)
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
  const controls = body.querySelectorAll<HTMLElement>('a, .cn-markdown-actions, .cn-md-task > button, .cn-md-image img[tabindex]')
  if (!controls.length) return
  const clip = body.closest('.cn-card[data-stable] .cn-card-inner')
  const bottom = Math.min(body.getBoundingClientRect().bottom, clip?.getBoundingClientRect().bottom ?? Infinity) + 1
  for (const el of controls) {
    const rect = el.getBoundingClientRect()
    el.inert = (el.matches('a, img') ? rect.top : rect.bottom) > bottom
  }
}
