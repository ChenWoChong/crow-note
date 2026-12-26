import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { NoteEditorHandle } from '../components/NoteMilkdown'
import { useImageUpload } from '../hooks/useImageUpload'
import { hasCardContent } from '../lib/notes'
import type { Note, SaveNotePayload } from '../types/note'
import type { Vault } from './device'

export type Draft = Omit<SaveNotePayload, 'id' | 'path' | 'revision' | 'order' | 'createdAt'>
type SaveState = 'clean' | 'pending' | 'saving' | 'failed'

export function useDraft(vault: Vault, initial: Draft, note?: Note) {
  const [draft, setDraft] = useState(initial)
  const [status, setStatus] = useState<SaveState>('clean')
  const editor = useRef<NoteEditorHandle>(null)
  const latest = useRef(initial)
  const persisted = useRef({ value: initial, note })
  const timer = useRef<number | undefined>(undefined)
  const writing = useRef<Promise<boolean> | null>(null)
  const upsert = vault.upsertNote
  const readOnly = Boolean(note?.trashed)

  // NoteMilkdown publishes each document change synchronously, including quick exits.
  const read = () => latest.current

  const flush = useCallback(() => {
    window.clearTimeout(timer.current)
    if (readOnly) return Promise.resolve(true)
    const snapshot = latest.current
    const write = async () => {
      const { value, note: previous } = persisted.current
      if (value === snapshot) return true
      if (!previous && !hasCardContent(snapshot)) {
        setStatus('clean')
        return true
      }
      setStatus('saving')
      // Resolve identity inside the queue so two quick writes cannot create two files.
      const saved = await upsert({
        ...snapshot,
        id: previous?.id,
        revision: previous?.revision,
        path: previous?.path,
        order: previous ? previous.order ?? null : undefined,
        createdAt: previous?.createdAt,
      })
      if (!saved) {
        setStatus('failed')
        return false
      }
      persisted.current = { note: saved, value: snapshot }
      setStatus(latest.current === snapshot ? 'clean' : 'pending')
      return true
    }
    const task = writing.current ? writing.current.then(write) : write()
    writing.current = task
    void task.finally(() => { if (writing.current === task) writing.current = null })
    return task
  }, [readOnly, upsert])

  const change = useCallback((patch: Partial<Draft>) => {
    if (readOnly) return
    latest.current = { ...latest.current, ...patch }
    setDraft(latest.current)
    setStatus('pending')
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => void flush(), 450)
  }, [flush, readOnly])

  const images = useImageUpload(vault.attachImageFromFile, (paths) => {
    change({ images: [...latest.current.images, ...paths] })
    return flush()
  })

  useEffect(() => {
    const onVisibility = () => { if (document.hidden) void flush() }
    const onHide = () => void flush()
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pagehide', onHide)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pagehide', onHide)
    }
  }, [flush])

  useLayoutEffect(() => () => {
    if (timer.current !== undefined) window.clearTimeout(timer.current)
  }, [])

  return {
    draft, change, read, editor, status, images, readOnly,
    save: async () => await images.waitForImages() && await flush(),
    savedNote: () => persisted.current.note,
  }
}
