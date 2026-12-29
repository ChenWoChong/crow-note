import { useEffect, useMemo, useSyncExternalStore } from 'react'
import { APP_SLUG } from '../lib/brand'
import { asRootDraft } from '../lib/markdownIndex'
import { noteFields } from '../lib/notePayload'
import { hasCardContent } from '../lib/notes'
import type { AppRoute, Note, NoteWorkspace, SaveNotePayload } from '../types/note'

export function blankCard(route: AppRoute): Note {
  const now = Date.now()
  return {
    id: crypto.randomUUID?.() ?? 'note-' + now, path: '', fileName: '', createdAt: now, updatedAt: now,
    title: '', content: '', color: 'default', pinned: false, archived: false,
    trashed: false, isChecklist: false, images: [],
    labels: route.kind === 'label' ? [route.label] : [], reminder: null,
  }
}

function recoveryId() {
  return crypto.randomUUID?.() ?? 'recovery-' + crypto.getRandomValues(new Uint32Array(4)).join('-')
}

type Backup = SaveNotePayload & { recoveryId?: string }
type Save = (input: SaveNotePayload) => Promise<Note | null>

// Only entries present at startup are eligible for import. Live editors own
// their own backup by object identity, including during an in-flight write.
function recoveryStore(scope: string | null) {
  const key = APP_SLUG + ':drafts-v1:' + scope
  let entries: Backup[] = []
  let warning = ''
  let unreadable = false
  try {
    const raw = scope && localStorage.getItem(key)
    const parsed: Backup[] = raw ? JSON.parse(raw) : []
    if (!Array.isArray(parsed) || parsed.some(card => !card || typeof card.content !== 'string' ||
      typeof card.title !== 'string' || !Array.isArray(card.images) || !Array.isArray(card.labels))) throw new Error()
    entries = parsed
  } catch {
    unreadable = true
    warning = '无法读取本机恢复记录，原数据已保留。'
  }
  const startup = [...entries]
  const listeners = new Set<() => void>()
  let running = false
  function persist() {
    if (!scope || unreadable) return false
    try {
      if (entries.length) localStorage.setItem(key, JSON.stringify(entries))
      else {
        localStorage.removeItem(key)
        localStorage.removeItem(APP_SLUG + ':draft-positions-v1:' + scope)
      }
      if (!warning) return true
      warning = ''
    } catch {
      warning = '本机恢复记录未写入，请在关闭前确认笔记已保存。'
    }
    listeners.forEach(notify => notify())
    return !warning
  }
  function recover(input: SaveNotePayload | null, previous: Backup | null) {
    const backup = previous && entries.includes(previous) ? previous : null
    if (!input && !backup) return null
    entries = entries.filter(entry => entry !== backup)
    const next = input && { ...input, recoveryId: backup?.recoveryId ?? recoveryId() }
    if (next) entries.push(next)
    persist()
    return next
  }

  async function restore(workspace: () => NoteWorkspace | null, save: Save, notify: (message: string) => void) {
    if (running || !startup.length || !workspace()) return
    running = true
    let count = 0
    try {
      while (startup.length) {
        const current = workspace()
        if (!current) return
        const item = startup[0]
        if (hasCardContent(item)) {
          // Persist the new identity before creating a copy. A restart between
          // the file write and cleanup must not duplicate or replace a note.
          item.recoveryId ??= recoveryId()
          if (!persist()) return
          const value = asRootDraft(noteFields(item, { trashed: false }), current.vaultPath, item.path)
          const existing = current.notes.find(note => note.id === item.recoveryId)
          if (existing && JSON.stringify(noteFields(existing)) !== JSON.stringify(value)) {
            // The interrupted import's copy has since been independently edited.
            item.recoveryId = recoveryId()
            if (!persist()) return
          }
          if (!existing || existing.id !== item.recoveryId) {
            const saved = await save({ ...value, id: item.recoveryId })
            if (!saved || saved.id !== item.recoveryId || !saved.path ||
              saved.content !== value.content || saved.title !== value.title) {
              notify('部分笔记尚未恢复，本机记录已保留。重新打开笔记库后重试。')
              return
            }
            count++
          }
        }
        entries = entries.filter(entry => entry !== item)
        startup.shift()
        if (!persist()) return
      }
      if (count) notify('已恢复 ' + count + ' 篇笔记，原件未改动')
    } finally {
      running = false
    }
  }
  return {
    recover, restore, snapshot: () => warning,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}

export function useRecovery(scope: string | null, workspace: () => NoteWorkspace | null,
  save: Save, notify: (message: string) => void) {
  const store = useMemo(() => recoveryStore(scope), [scope])
  const warning = useSyncExternalStore(store.subscribe, store.snapshot)
  useEffect(() => { void store.restore(workspace, save, notify) }, [store, workspace, save, notify])
  return { recover: store.recover, warning }
}
