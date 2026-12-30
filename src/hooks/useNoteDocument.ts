import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useState } from 'react'
import type { NoteReader } from '../lib/noteReader'
import type { Note, NoteEntry } from '../types/note'

export function useNoteDocument(reader: NoteReader, entry?: NoteEntry, urgent = false, onError?: (message: string) => void) {
  const activeId = urgent && entry?.id
  useLayoutEffect(() => activeId ? reader.watch(activeId) : undefined, [reader, activeId])
  const [result, setResult] = useState<{ entry: NoteEntry, note?: Note, error?: string }>()
  const current = result?.entry === entry ? result : undefined
  // Retain a cache hit for the lifetime of the mounted revision, without a
  // second render or touching the eviction order on every parent update.
  const cached = useMemo(() => reader.peek(entry), [reader, entry])
  const note = current?.note ?? cached
  if (result && !current) setResult(undefined)
  const report = useEffectEvent((message: string) => onError?.(message))
  useEffect(() => {
    if (!entry || note || current) return
    const controller = new AbortController()
    const { signal } = controller
    void reader.read(entry, { signal, urgent }).then(
      note => { if (!signal.aborted) setResult({ entry, note }) },
      error => {
        if (signal.aborted) return
        const message = String(error.message || error)
        setResult({ entry, error: message })
        report(message)
      },
    )
    return () => controller.abort()
  }, [entry, note, current, reader, urgent])
  return { note, error: current?.error, retry: () => setResult(undefined) }
}
