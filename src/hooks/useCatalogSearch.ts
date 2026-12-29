import { useEffect, useState } from 'react'
import { matchesDocument, matchesType, type NoteQuery } from '../lib/noteQuery'
import type { NoteReader } from '../lib/noteReader'
import type { CatalogNote, Note, NoteCatalog, SearchTypeFilter } from '../types/note'

const classified = new WeakMap<CatalogNote, Partial<Record<SearchTypeFilter, boolean>>>()

// SQLite rules out unrelated files. Only ambiguous Markdown candidates need
// semantic verification. Bound the batches and abandon them on the next query.
async function filterCandidates(catalog: NoteCatalog, reader: NoteReader, type: SearchTypeFilter,
  hits: Set<string> | undefined, signal: AbortSignal) {
  const result = new Set<string>()
  const unknown: CatalogNote[] = []
  for (const entry of catalog.notes) {
    if ('content' in entry || (hits && !hits.has(entry.revision)) || !entry.candidates.includes(type)) continue
    const known = classified.get(entry)?.[type]
    if (known || (type === 'lists' && entry.isChecklist) || (type === 'images' && entry.images.length)) {
      result.add(entry.revision)
    } else if (known === undefined) unknown.push(entry)
  }
  if (!unknown.length) return result

  let worker: Worker | undefined
  function classify(notes: Note[]) {
    if (!worker) return notes.map(note => matchesType(note, type))
    const active = worker
    return new Promise<boolean[]>((resolve, reject) => {
      const stop = () => reject(signal.reason)
      signal.addEventListener('abort', stop, { once: true })
      active.onmessage = event => {
        signal.removeEventListener('abort', stop)
        resolve(event.data)
      }
      active.onerror = event => {
        event.preventDefault()
        signal.removeEventListener('abort', stop)
        active.terminate()
        worker = undefined
        resolve(notes.map(note => matchesType(note, type)))
      }
      active.postMessage({ notes, type })
    })
  }
  try {
    worker = new Worker(new URL('../lib/search.worker.ts', import.meta.url), { type: 'module' })
  } catch {
    // A restricted webview can still search by processing one batch at a time.
  }
  try {
    for (let i = 0; i < unknown.length; i += 16) {
      signal.throwIfAborted()
      const batch = unknown.slice(i, i + 16)
      const notes = await Promise.all(batch.map(entry => reader.read(entry, { signal })))
      signal.throwIfAborted()
      const matches = await classify(notes)
      batch.forEach((entry, j) => {
        classified.set(entry, { ...classified.get(entry), [type]: matches[j] })
        if (matches[j]) result.add(entry.revision)
      })
    }
  } finally {
    worker?.terminate()
  }
  return result
}

interface SearchResult {
  catalog: NoteCatalog
  keyword: string
  type: NoteQuery['type']
  matches?: Set<string>
  error?: string
}

// A local receipt already carries the complete input. Keep the current
// search visible when its catalog row replaces it. Unknown external rows
// require a fresh index lookup, never a guess using a truncated excerpt.
function updateMatches(result: SearchResult, catalog: NoteCatalog, reader: NoteReader) {
  if (!result.matches || result.catalog.vaultPath !== catalog.vaultPath) return
  const previous = new Set(result.catalog.notes)
  const matches = new Set<string>()
  for (const entry of catalog.notes) {
    if ('content' in entry) continue
    if (previous.has(entry)) {
      if (result.matches.has(entry.revision)) matches.add(entry.revision)
    } else {
      const note = reader.peek(entry)
      if (!note) return
      if (matchesDocument(note, result.keyword, result.type)) matches.add(entry.revision)
    }
  }
  return { ...result, catalog, matches }
}

export function useCatalogSearch(catalog: NoteCatalog | null, reader: NoteReader, query: NoteQuery,
  search: (path: string, keyword: string) => Promise<Set<string>>) {
  const keyword = query.text.trim().toLowerCase()
  const { type } = query
  const [result, setResult] = useState<SearchResult>()
  const needed = !!catalog && !!(keyword || type)
  const same = needed && result?.keyword === keyword && result.type === type
  const current = same && catalog === result.catalog
  if (same && !current) {
    const next = updateMatches(result, catalog, reader)
    if (next) setResult(next)
  } else if (!needed && result) setResult(undefined)
  useEffect(() => {
    if (!needed || current) return
    const controller = new AbortController()
    const { signal } = controller
    const timer = window.setTimeout(async () => {
      try {
        const hits = keyword ? await search(catalog.vaultPath, keyword) : undefined
        if (signal.aborted) return
        const matches = type ? await filterCandidates(catalog, reader, type, hits, signal) : hits
        if (!signal.aborted) setResult({ catalog, keyword, type, matches })
      } catch (error) {
        if (!signal.aborted) setResult({ catalog, keyword, type, error: String(error) })
      }
    }, keyword ? 60 : 0)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [catalog, reader, keyword, type, search, needed, current])
  return { pending: needed && !current, matches: current ? result.matches : undefined, error: current ? result.error : undefined }
}
