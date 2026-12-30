import { ByteCache } from './byteCache'
import type { MarkdownTree } from './markdownIndex'
import { markdownPreview, previewCharacters, updatedPreview, type MarkdownPreview } from './markdownPreview'
import type { PreviewRequest } from './preview.worker'
import type { Note } from '../types/note'

interface PreviewJob {
  note: Note
  content: string
  ready: (preview: MarkdownPreview) => void
}
interface OpenJob {
  type: 'open'
  content: string
  ready: (tree?: MarkdownTree) => void
}
interface ReadJob {
  type: 'read'
  content: string
  ready: (preview?: MarkdownPreview) => void
}

const cache = new ByteCache<Note, MarkdownPreview>(12 * 1024 * 1024)
const waiting = new Set<PreviewJob>()
const opening = new Set<OpenJob | ReadJob>()
let worker: Worker | null | undefined
let busy = false

function remember(note: Note, preview: MarkdownPreview) {
  cache.set(note, preview, 2 * (note.content.length + JSON.stringify(preview).length) + 1024)
  return preview
}

// Only transfer one document at a time. A scrollbar jump drops offscreen
// requests before their strings get copied. An open always goes first.
function processNext() {
  if (busy) return
  const job = opening.values().next().value ?? waiting.values().next().value
  if (!job) return
  busy = true
  const request: PreviewRequest = 'note' in job
    ? { type: 'preview', title: job.note.title, content: job.content }
    : { type: job.type, content: job.content }

  const finish = (result?: MarkdownPreview | MarkdownTree) => {
    busy = false
    if ('note' in job) {
      if (waiting.delete(job) && result && 'blocks' in result) job.ready(remember(job.note, result))
    } else if (opening.delete(job)) {
      if (job.type === 'read') job.ready(result && 'blocks' in result ? result : undefined)
      else job.ready(result && 'children' in result ? result : undefined)
    }
    processNext()
  }

  if (worker === undefined) {
    try {
      worker = new Worker(new URL('./preview.worker.ts', import.meta.url), { type: 'module' })
    } catch {
      worker = null
    }
  }
  if (worker) {
    worker.onmessage = event => finish(event.data)
    worker.onerror = event => {
      event.preventDefault()
      worker?.terminate()
      worker = null
      busy = false
      processNext()
    }
    worker.postMessage(request)
  } else if (request.type === 'preview' && 'note' in job) {
    // Webviews that disable workers still display an excerpt before parsing.
    window.setTimeout(() => finish(waiting.has(job) ? markdownPreview(request) : undefined))
  } else finish()
}

export interface LoadedPreview {
  note: Note
  content: string
  preview: MarkdownPreview
}

export function cachedPreview(note: Note, content: string, previous?: LoadedPreview) {
  const preview = cache.get(note)
  if (preview) return preview
  if (previous?.note.title === note.title && previous.note.path === note.path) {
    const updated = updatedPreview(previous.preview, previous.content, content)
    if (updated) return remember(note, updated)
  }
  if (content.length + note.title.length > 320) return
  return remember(note, markdownPreview({ title: note.title, content }))
}

export function requestPreview(note: Note, content: string, ready: PreviewJob['ready']) {
  const job = { note, content, ready }
  waiting.add(job)
  processNext()
  return () => { waiting.delete(job) }
}

// Only pointer gestures are speculative. Keep a single reading projection,
// keyed by the exact source including any projected legacy gallery.
let prepared: (ReadJob & { result: Promise<MarkdownPreview | undefined> }) | undefined
export function prepareReading(content: string) {
  if (prepared?.content === content) return prepared.result
  if (prepared && opening.delete(prepared)) prepared.ready()
  prepared = undefined
  if (content.length < previewCharacters || worker === null) return
  let ready!: ReadJob['ready']
  const result = new Promise<MarkdownPreview | undefined>(resolve => { ready = resolve })
  prepared = { type: 'read', content, result, ready }
  opening.add(prepared)
  processNext()
  return result
}

export function takeDocument(content: string) {
  if (content.length < previewCharacters || worker === null) return
  // Each editor owns its copy. Milkdown transforms the tree in place.
  return new Promise<MarkdownTree | undefined>(ready => {
    opening.add({ type: 'open', content, ready })
    processNext()
  })
}

// A cached worker result can resolve in the same task as the opening
// click. Paint the available text before mounting a large document. A
// background webview may suspend animation frames while saving.
export function afterOpeningPaint() {
  return new Promise<void>(resolve => {
    const frame = requestAnimationFrame(() => {
      window.clearTimeout(fallback)
      window.setTimeout(resolve)
    })
    const fallback = window.setTimeout(() => {
      cancelAnimationFrame(frame)
      resolve()
    }, 80)
  })
}
