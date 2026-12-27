import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import { noteFields } from '../lib/notePayload'
import { hasCardContent } from '../lib/notes'
import type { Note, NoteFields, SaveNotePayload } from '../types/note'

type Input = Pick<NoteFields, 'title' | 'content' | 'images'>
type SaveState = 'clean' | 'pending' | 'saving' | 'failed'

interface DocumentSave {
  initial: NoteFields
  note?: Note
  onSave: (note: SaveNotePayload, fields?: NoteFields) => Promise<Note | null>
  onRecover: (input: NoteFields | null, previous: SaveNotePayload | null) => SaveNotePayload | null
  onCreated?: (saved: Note) => void
  onDraft?: (input: NoteFields) => void
}

export function useDocumentSave({ initial, note, onSave, onRecover, onCreated, onDraft }: DocumentSave) {
  const [draft, setDraft] = useState<Input>(() => ({
    title: initial.title, content: initial.content, images: initial.images,
  }))
  const [status, setStatus] = useState<SaveState>('clean')
  const latest = useRef(draft)
  const persisted = useRef(draft)
  const source = useRef<Note | undefined>(note?.path ? note : undefined)
  const backup = useRef<SaveNotePayload | null>(null)
  const timer = useRef<number | undefined>(undefined)
  const pending = useRef<{ input: Input, task: Promise<boolean> } | null>(null)

  // A pin or label edit can advance the revision without replacing the open editor.
  useLayoutEffect(() => {
    if (note?.path) source.current = note
  }, [note])

  function fields(input: Input) {
    const base = source.current ?? initial
    return noteFields(base, { ...input, isChecklist: base.isChecklist && base.content === input.content })
  }

  function recover(input: NoteFields | null) {
    if (!onDraft && (input || backup.current)) backup.current = onRecover(input, backup.current)
  }

  async function write(input: Input) {
    const previous = source.current
    const saved = persisted.current
    const unchanged = input.title === saved.title && input.content === saved.content && input.images === saved.images
    const value = fields(input)
    if (previous?.trashed || (previous ? unchanged : !hasCardContent(value))) {
      recover(null)
      setStatus('clean')
      return true
    }
    setStatus('saving')
    const result = previous ? await onSave(previous, value) : await onSave({ ...value, id: note?.id })
    if (!result) {
      const current = fields(latest.current)
      recover(previous || hasCardContent(current) ? current : null)
      setStatus('failed')
      return false
    }
    source.current = result
    persisted.current = input
    recover(null)
    if (!previous) onCreated?.(result)
    setStatus(latest.current === input ? 'clean' : 'pending')
    return true
  }

  function flush() {
    window.clearTimeout(timer.current)
    const input = latest.current
    const queued = pending.current
    if (queued?.input === input) return queued.task
    // Resolve source inside write, after the previous path and revision are known.
    const task = queued ? queued.task.then(() => write(input)) : write(input)
    pending.current = { input, task }
    void task.finally(() => { if (pending.current?.task === task) pending.current = null })
    return task
  }

  function change(patch: Partial<Input> | ((current: Input) => Partial<Input>)) {
    if (source.current?.trashed) return
    const current = latest.current
    latest.current = { ...current, ...(typeof patch === 'function' ? patch(current) : patch) }
    setDraft(latest.current)
    if (onDraft) {
      onDraft(fields(latest.current))
      setStatus('clean')
      return
    }
    setStatus('pending')
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => void flush(), 450)
  }

  const auto = !onDraft && !note?.trashed
  const saveOnLeave = useEffectEvent(() => void flush())
  useEffect(() => {
    if (!auto) return
    const hide = () => { if (document.hidden) saveOnLeave() }
    document.addEventListener('visibilitychange', hide)
    window.addEventListener('pagehide', saveOnLeave)
    return () => {
      document.removeEventListener('visibilitychange', hide)
      window.removeEventListener('pagehide', saveOnLeave)
      saveOnLeave()
    }
  }, [auto])

  return { draft, change, status, flush, savedNote: () => source.current }
}
