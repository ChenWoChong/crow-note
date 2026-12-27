import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import { noteFields } from '../lib/notePayload'
import { hasCardContent } from '../lib/notes'
import type { Note, NoteFields, SaveNotePayload } from '../types/note'

type Input = Pick<NoteFields, 'title' | 'content' | 'images'>
type SaveState = 'clean' | 'pending' | 'saving' | 'failed'

interface DocumentSave {
  initial: NoteFields
  note?: Note
  externalVersion?: number
  holdSync: () => () => void
  onSave: (note: SaveNotePayload, fields?: NoteFields) => Promise<Note | null>
  onRecover: (input: NoteFields | null, previous: SaveNotePayload | null) => SaveNotePayload | null
  onCreated?: (saved: Note) => void
  onDraft?: (input: NoteFields) => void
}

function inputOf({ title, content, images }: NoteFields): Input {
  return { title, content, images }
}

export function useDocumentSave({ initial, note, externalVersion, holdSync, onSave, onRecover, onCreated, onDraft }: DocumentSave) {
  const [draft, setDraft] = useState<Input>(() => inputOf(initial))
  const [status, setStatus] = useState<SaveState>('clean')
  const latest = useRef(draft)
  const persisted = useRef(draft)
  const source = useRef<Note | undefined>(note?.path ? note : undefined)
  const backup = useRef<SaveNotePayload | null>(null)
  const timer = useRef<number | undefined>(undefined)
  const pending = useRef<{ input: Input, task: Promise<boolean> } | null>(null)
  const version = useRef(externalVersion)
  const resume = useRef<(() => void) | null>(null)
  // Keep the last committed input. A page can lose focus or hide before
  // compositionend, while the DOM still contains a provisional candidate.
  const composing = useRef<Input | null>(null)
  const auto = !onDraft && !note?.trashed

  // A pin or label edit can advance the revision without replacing the open editor.
  useLayoutEffect(() => {
    if (note?.path) source.current = note
    if (version.current === externalVersion) return
    version.current = externalVersion
    // The old revision may have a recovery card. A later successful edit of
    // the new revision must not remove that independent draft.
    backup.current = null
    latest.current = persisted.current = inputOf(initial)
    setDraft(latest.current)
    setStatus('clean')
  }, [note, initial, externalVersion])

  function release() {
    const done = resume.current
    resume.current = null
    done?.()
  }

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

  function enqueue(input: Input) {
    window.clearTimeout(timer.current)
    const queued = pending.current
    if (queued?.input === input) return queued.task
    // Resolve source inside write, after the previous path and revision are known.
    const task = queued ? queued.task.then(() => write(input)) : write(input)
    pending.current = { input, task }
    void task.finally(() => {
      if (pending.current?.task !== task) return
      pending.current = null
      if (latest.current === input && !composing.current) release()
    })
    return task
  }

  function flush() {
    return composing.current ? Promise.resolve(false) : enqueue(latest.current)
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
    resume.current ??= holdSync()
    setStatus('pending')
    window.clearTimeout(timer.current)
    if (!composing.current) timer.current = window.setTimeout(() => void flush(), 450)
  }

  const composition = {
    onCompositionStartCapture() {
      if (!auto) return
      composing.current ??= latest.current
      resume.current ??= holdSync()
      window.clearTimeout(timer.current)
    },
    onCompositionEndCapture() {
      if (!composing.current) return
      composing.current = null
      if (latest.current === persisted.current && !pending.current) release()
      else timer.current = window.setTimeout(() => void flush(), 450)
    },
  }

  const saveOnLeave = useEffectEvent(() => {
    void enqueue(composing.current ?? latest.current)
  })
  useEffect(() => {
    if (!auto) return
    const hide = () => { if (document.hidden) saveOnLeave() }
    document.addEventListener('visibilitychange', hide)
    window.addEventListener('pagehide', saveOnLeave)
    return () => {
      document.removeEventListener('visibilitychange', hide)
      window.removeEventListener('pagehide', saveOnLeave)
      if (composing.current) {
        latest.current = composing.current
        composing.current = null
      }
      saveOnLeave()
    }
  }, [auto])

  return { draft, change, status, flush, composition, savedNote: () => source.current }
}
