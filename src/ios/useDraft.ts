import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { NoteEditorHandle } from '../components/NoteMilkdown'
import { useImageUpload } from '../hooks/useImageUpload'
import { hasCardContent } from '../lib/notes'
import type { Note, SaveNotePayload } from '../types/note'
import type { Vault } from './device'

export type Draft = Omit<SaveNotePayload, 'id' | 'path' | 'revision' | 'order' | 'createdAt'>
type SaveState = 'clean' | 'pending' | 'saving' | 'failed'

// Keep the original file identity separate. A recovery copy must never overwrite it.
function editable({ title, content, color, pinned, archived, isChecklist, labels, reminder, images }: Draft): Draft {
  return { title, content, color, pinned, archived, trashed: false, isChecklist, labels, reminder, images }
}

function localImages(draft: Draft, root: string, saving: boolean) {
  const folder = '.crow-note/assets/'
  return {
    ...draft,
    images: draft.images.map(src => {
      if (saving && src.startsWith(root + '/' + folder)) return src.slice(root.length + 1)
      if (!saving && src.startsWith(folder) && !src.slice(folder.length).includes('/')) return root + '/' + src
      return src
    }),
  }
}

export function useDraft(vault: Vault, initial: Draft, note?: Note) {
  const root = vault.vaultPath ?? ''
  const [draft, setDraft] = useState(() => localImages(editable(initial), root, false))
  const [status, setStatus] = useState<SaveState>('clean')
  const [attaching, setAttaching] = useState(false)
  const editor = useRef<NoteEditorHandle>(null)
  const latest = useRef(draft)
  const persisted = useRef({ value: draft, note })
  const backup = useRef<ReturnType<Vault['drafts']['recover']>>(null)
  const timer = useRef<number | undefined>(undefined)
  const writing = useRef<Promise<boolean> | null>(null)
  const { upsertNote: upsert, drafts } = vault
  const creating = !note
  const readOnly = Boolean(note?.trashed)

  // NoteMilkdown publishes each document change synchronously, including quick exits.
  const read = () => latest.current

  const flush = useCallback(() => {
    window.clearTimeout(timer.current)
    if (readOnly) return Promise.resolve(true)
    const snapshot = latest.current
    const write = async () => {
      const { value, note: previous } = persisted.current
      if (previous && value === snapshot) return true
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
        if (!creating) backup.current = drafts.recover(localImages(snapshot, root, true), backup.current)
        setStatus('failed')
        return false
      }
      if (backup.current) backup.current = drafts.recover(null, backup.current)
      if (creating) drafts.finish(0)
      persisted.current = { note: saved, value: snapshot }
      setStatus(latest.current === snapshot ? 'clean' : 'pending')
      return true
    }
    const task = writing.current ? writing.current.then(write) : write()
    writing.current = task
    void task.finally(() => { if (writing.current === task) writing.current = null })
    return task
  }, [creating, drafts, root, readOnly, upsert])

  const change = useCallback((patch: Partial<Draft>) => {
    if (readOnly) return
    latest.current = { ...latest.current, ...patch }
    setDraft(latest.current)
    if (creating) {
      drafts.patch(0, localImages(latest.current, root, true))
      setStatus('clean')
      return
    }
    setStatus('pending')
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => void flush(), 450)
  }, [creating, drafts, root, flush, readOnly])

  async function attach(file: File) {
    if (readOnly || attaching || !editor.current) return
    setAttaching(true)
    try {
      const href = await vault.attachFile(file, persisted.current.note?.path)
      if (href) editor.current?.insertLink(file.name.replace(/[\r\n]/g, ' '), href)
    } finally {
      setAttaching(false)
    }
  }

  const images = useImageUpload(vault.attachImageFromFile, (paths) => {
    change({ images: [...latest.current.images, ...paths] })
    return creating || flush()
  })

  useEffect(() => {
    if (creating || readOnly) return
    const onVisibility = () => { if (document.hidden) void flush() }
    const onHide = () => void flush()
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pagehide', onHide)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pagehide', onHide)
    }
  }, [creating, flush, readOnly])

  useLayoutEffect(() => () => {
    if (timer.current !== undefined) window.clearTimeout(timer.current)
  }, [])

  return {
    draft, change, read, editor, status, images, attach, attaching, readOnly, hasContent: hasCardContent(draft),
    save: async () => await images.waitForImages() && await flush(),
    savedNote: () => persisted.current.note,
  }
}
