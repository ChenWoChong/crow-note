import type { CatalogNote, Note, NoteEntry } from '../types/note'
import { ByteCache } from './byteCache.ts'

export type NoteResult = { note: Note } | { error: string }
type Load = (notes: CatalogNote[]) => Promise<NoteResult[]>
interface Pending {
  entry: CatalogNote
  task: Promise<Note>
  resolve: (note: Note) => void
  reject: (error: Error) => void
  consumers: number
}

// The vault owns one reader per session. A catalog row is immutable and
// denotes exactly one revision. Scrolling away releases its subscription,
// while an explicit open promotes a queued request to the front.
export function createNoteReader(load: Load) {
  const cache = new ByteCache<CatalogNote, Note>(24 * 1024 * 1024)
  const requests = new Map<CatalogNote, Pending>()
  const queue = new Set<Pending>()
  const documents = new Set<{ id: string }>()
  let running = false

  // A visible document and a scrolling preview have different lifetimes.
  // Only an open document needs its replacement body before publication.
  function watch(id: string) {
    const document = { id }
    documents.add(document)
    return () => { documents.delete(document) }
  }

  function readOpen(entry: NoteEntry) {
    if ('content' in entry) return
    for (const doc of documents) {
      if (doc.id === entry.id) return read(entry, { urgent: true })
    }
  }

  function peek(entry?: NoteEntry) {
    if (!entry) return
    return 'content' in entry ? entry : cache.get(entry)
  }

  function remember(entry: CatalogNote, note: Note) {
    if (entry.path !== note.path || entry.id !== note.id || entry.revision !== note.revision) {
      throw new Error('笔记已变化，请刷新后核对原文')
    }
    cache.set(entry, note, 2 * note.content.length + 1024)
  }

  async function send(batch: Pending[]) {
    try {
      const results = await load(batch.map(job => job.entry))
      for (const [i, job] of batch.entries()) {
        const result = results[i]
        const { entry } = job
        if (!result || 'error' in result) {
          job.reject(new Error(result?.error || '未能读取笔记'))
          continue
        }
        const { note } = result
        try {
          if (job.consumers) remember(entry, note)
          job.resolve(note)
        } catch (error) {
          job.reject(error as Error)
        }
      }
    } catch (error) {
      for (const job of batch) job.reject(error instanceof Error ? error : new Error(String(error)))
    } finally {
      for (const job of batch) requests.delete(job.entry)
    }
  }

  async function drain() {
    while (queue.size) {
      const batch: Pending[] = []
      let length = 0
      for (const job of queue) {
        if (batch.length && length + job.entry.contentLength > 256 * 1024) break
        queue.delete(job)
        batch.push(job)
        length += job.entry.contentLength
        if (batch.length === 16 || length >= 256 * 1024) break
      }
      await send(batch)
    }
    running = false
  }

  function read(entry: NoteEntry, options?: { urgent?: boolean, signal?: AbortSignal }): Promise<Note> {
    const { signal, urgent } = options ?? {}
    if (signal?.aborted) return Promise.reject(signal.reason)
    if ('content' in entry) return Promise.resolve(entry)
    const cached = cache.get(entry)
    if (cached) return Promise.resolve(cached)
    let job = requests.get(entry)
    if (!job) {
      let resolve!: Pending['resolve']
      let reject!: Pending['reject']
      const task = new Promise<Note>((ok, fail) => { resolve = ok; reject = fail })
      job = { entry, task, resolve, reject, consumers: 0 }
      requests.set(entry, job)
      queue.add(job)
    }
    job.consumers++
    if (urgent && queue.delete(job)) void send([job])
    else if (!running) {
      running = true
      queueMicrotask(() => void drain())
    }
    if (!signal) return job.task
    // Cancelling one card must not abort an editor that shares this read.
    return new Promise<Note>((resolve, reject) => {
      const cancel = () => {
        reject(signal.reason)
        if (--job.consumers || !queue.delete(job)) return
        requests.delete(entry)
        job.reject(signal.reason)
      }
      signal.addEventListener('abort', cancel, { once: true })
      void job.task.then(resolve, reject).finally(() => signal.removeEventListener('abort', cancel))
    })
  }

  return { peek, read, remember, watch, readOpen }
}

export type NoteReader = ReturnType<typeof createNoteReader>
