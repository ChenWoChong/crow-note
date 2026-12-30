import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import { noteFields, sameNoteFields } from '../lib/notePayload'
import { hasCardContent } from '../lib/notes'
import type { Note, NoteFields, SaveNotePayload } from '../types/note'
import type { CloudSync, EditPhase } from './useCloudSync'
import type { RecoveryReceipt } from './useRecovery'

type Input = Pick<NoteFields, 'title' | 'content' | 'images'> &
  Partial<Pick<NoteFields, 'labels' | 'pinned' | 'archived' | 'color'>>
type SaveState = 'clean' | 'pending' | 'saving' | 'failed'

interface DocumentSave {
  initial: NoteFields
  note?: Note
  externalVersion?: number
  holdSync: CloudSync['hold']
  onSave: (note: SaveNotePayload, fields?: NoteFields) => Promise<Note | null>
  onRecover: (input: NoteFields | null, previous: SaveNotePayload | null) => RecoveryReceipt | null
  onCreated?: (saved: Note) => void
  onEmpty?: (saved: Note) => Promise<boolean>
}

function inputOf({ title, content, images }: NoteFields): Input {
  return { title, content, images }
}

export function useDocumentSave({ initial, note, externalVersion, holdSync, onSave, onRecover, onCreated, onEmpty }: DocumentSave) {
  const [draft, setDraft] = useState<Input>(() => inputOf(initial))
  const [status, setStatus] = useState<SaveState>('clean')
  const latest = useRef(draft)
  const persisted = useRef(draft)
  const source = useRef<Note | undefined>(note?.path ? note : undefined)
  const backup = useRef<RecoveryReceipt | null>(null)
  const timer = useRef<number | undefined>(undefined)
  const pending = useRef<{ input: Input, task: Promise<boolean> } | null>(null)
  const version = useRef(externalVersion)
  const pause = useRef<{ phase: EditPhase, done: () => void } | null>(null)
  // Keep the last committed input. A page can lose focus or hide before
  // compositionend, while the DOM still contains a provisional candidate.
  const composing = useRef<Input | null>(null)
  const auto = !note?.trashed
  const creating = useRef(!note?.path)
  const finished = useRef(false)
  const attached = useRef(true)

  function release() {
    const old = pause.current
    pause.current = null
    old?.done()
  }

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
    release()
  }, [note, initial, externalVersion])

  function hold(phase: EditPhase = 'editing') {
    const old = pause.current
    if (old?.phase === phase) return
    // Acquire first so a pending notification cannot run between phases.
    pause.current = { phase, done: holdSync(phase) }
    old?.done()
  }

  function fields(input: Input) {
    const base = source.current ?? initial
    return noteFields(base, { ...input, isChecklist: base.isChecklist && base.content === input.content })
  }

  function recover(input: NoteFields | null) {
    if (input || backup.current) backup.current = onRecover(input, backup.current?.entry ?? null)
  }

  function checkpoint() {
    const value = fields(latest.current)
    recover((!creating.current || hasCardContent(value)) ? value : null)
  }

  function unchanged(input: Input) {
    const saved = persisted.current
    return input === saved || sameNoteFields(fields(input), fields(saved))
  }

  async function write(input: Input) {
    if (finished.current) return true
    const previous = source.current
    const value = fields(input)
    // Keep the last nonempty version for undo if a new note is cleared.
    if (previous?.trashed || unchanged(input) || (creating.current && !hasCardContent(value))) {
      if (latest.current === input) {
        recover(null)
        setStatus('clean')
      }
      return true
    }
    setStatus('saving')
    const result = previous ? await onSave(previous, value) : await onSave({ ...value, id: note?.id })
    if (!result) {
      if (!composing.current) checkpoint()
      setStatus('failed')
      return false
    }
    source.current = result
    persisted.current = input
    if (latest.current === input) recover(null)
    if (!previous) onCreated?.(result)
    setStatus(latest.current === input ? 'clean' : 'pending')
    return true
  }

  function settle(input: Input, saved: boolean) {
    if (!attached.current) return release()
    if (latest.current !== input || composing.current) return
    if (saved) release()
    else if (backup.current?.persisted) hold('backedUp')
  }

  function enqueue(input: Input) {
    window.clearTimeout(timer.current)
    const queued = pending.current
    if (queued?.input === input) return queued.task
    // Pure reading, caret movement and an already acknowledged edit can
    // leave without projecting the document or creating a save operation.
    if (!queued && input === persisted.current && !backup.current && !pause.current) return Promise.resolve(true)
    if (pause.current) hold()
    // Resolve source inside write, after the previous path and revision are known.
    const task = queued ? queued.task.then(() => write(input)) : write(input)
    pending.current = { input, task }
    void task.then(saved => {
      if (pending.current?.task !== task) return
      pending.current = null
      settle(input, saved)
    })
    return task
  }

  function flush() {
    return composing.current ? Promise.resolve(false) : enqueue(latest.current)
  }

  // A revision conflict can make retries impossible. Let the user keep
  // working in an independent copy without ever writing the stale source.
  async function saveCopy(create: (input: NoteFields) => Promise<Note | null>) {
    if (pending.current || composing.current || !auto || status !== 'failed') return false
    const input = latest.current
    hold()
    setStatus('saving')
    const copy = await create(fields(input))
    if (!copy) {
      setStatus('failed')
      settle(input, false)
      return false
    }
    if (input !== latest.current) return false
    finished.current = true
    recover(null)
    release()
    setStatus('clean')
    return true
  }

  async function finish() {
    if (composing.current || finished.current) return false
    const input = latest.current
    if (!await flush() || input !== latest.current || composing.current) return false
    if (creating.current && source.current && !hasCardContent(fields(input)) && onEmpty) {
      finished.current = true
      if (!await onEmpty(source.current)) {
        finished.current = false
        setStatus('failed')
        return false
      }
    }
    return true
  }

  function change(patch: Partial<Input> | ((current: Input) => Partial<Input>)) {
    if (source.current?.trashed) return
    const current = latest.current
    const next = { ...current, ...(typeof patch === 'function' ? patch(current) : patch) }
    if (sameNoteFields(fields(current), fields(next))) return
    // An undo while a write is in flight must be compared again AFTER the
    // receipt. Otherwise the older write could become the final version.
    const clean = !pending.current && unchanged(next)
    latest.current = clean ? persisted.current : next
    setDraft(latest.current)
    window.clearTimeout(timer.current)
    if (clean && !composing.current) {
      recover(null)
      release()
      setStatus('clean')
      return
    }
    if (!composing.current) checkpoint()
    hold()
    setStatus('pending')
    if (!composing.current) timer.current = window.setTimeout(() => void flush(), 450)
  }

  const composition = {
    onCompositionStartCapture() {
      if (!auto) return
      composing.current ??= latest.current
      hold()
      window.clearTimeout(timer.current)
    },
    onCompositionEndCapture() {
      if (!composing.current) return
      composing.current = null
      if (latest.current === persisted.current && !pending.current) {
        recover(null)
        release()
        setStatus('clean')
      }
      else {
        checkpoint()
        timer.current = window.setTimeout(() => void flush(), 450)
      }
    },
  }

  const saveOnLeave = useEffectEvent((unmount = false) => {
    if (unmount && onEmpty && creating.current && !hasCardContent(fields(latest.current))) {
      void finish()
      return
    }
    void enqueue(composing.current ?? latest.current)
  })
  useEffect(() => {
    if (!auto) return
    attached.current = true
    const hide = () => { if (document.hidden) saveOnLeave() }
    document.addEventListener('visibilitychange', hide)
    const pagehide = () => saveOnLeave()
    window.addEventListener('pagehide', pagehide)
    return () => {
      attached.current = false
      document.removeEventListener('visibilitychange', hide)
      window.removeEventListener('pagehide', pagehide)
      if (composing.current) {
        latest.current = composing.current
        composing.current = null
      }
      saveOnLeave(true)
    }
  }, [auto])

  return { draft, change, status, flush, finish, saveCopy, composition, savedNote: () => source.current }
}
