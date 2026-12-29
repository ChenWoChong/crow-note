import { useEffect, useMemo, useSyncExternalStore } from 'react'
import { draftStorage, recoveryId, type Backup } from '../lib/draftStorage'
import { asRootDraft } from '../lib/markdownIndex'
import { noteFields } from '../lib/notePayload'
import { hasCardContent } from '../lib/notes'
import type { NoteReader } from '../lib/noteReader'
import type { AppRoute, Note, NoteCatalog, SaveNotePayload } from '../types/note'

export function blankCard(route: AppRoute): Note {
  const now = Date.now()
  return {
    id: crypto.randomUUID?.() ?? 'note-' + now, path: '', fileName: '', createdAt: now, updatedAt: now,
    title: '', content: '', color: 'default', pinned: false, archived: false,
    trashed: false, isChecklist: false, images: [],
    labels: route.kind === 'label' ? [route.label] : [], reminder: null,
  }
}

type Save = (input: SaveNotePayload) => Promise<Note | null>

// Only entries present at startup are eligible for import. Live editors own
// their own backup by object identity, including during an in-flight write.
export type RecoveryReceipt = { entry: Backup, persisted: boolean }

function recoveryStore(scope: string | null) {
  const storage = scope && draftStorage(scope)
  let entries: Backup[] = []
  let warning = ''
  let unreadable = false
  try {
    if (storage) entries = storage.load()
  } catch {
    unreadable = true
    warning = '无法读取本机恢复记录，原数据已保留。'
  }
  const startup = [...entries]
  const listeners = new Set<() => void>()
  let running = false
  function persist(before?: Backup | null, after?: Backup | null) {
    if (!storage || unreadable) return false
    try {
      storage.persist(entries, warning ? null : before, after)
      if (!warning) return true
      warning = ''
    } catch {
      warning = '本机恢复记录未写入，请在关闭前确认笔记已保存。'
    }
    listeners.forEach(notify => notify())
    return !warning
  }
  function recover(input: SaveNotePayload | null, previous: Backup | null): RecoveryReceipt | null {
    const backup = previous && entries.includes(previous) ? previous : null
    if (!input && !backup) return null
    entries = entries.filter(entry => entry !== backup)
    const next = input && { ...input, recoveryId: backup?.recoveryId ?? recoveryId() }
    if (next) entries.push(next)
    const persisted = persist(backup, next)
    return next && { entry: next, persisted }
  }

  async function restore(workspace: () => NoteCatalog | null, save: Save, notify: (message: string) => void, reader: NoteReader) {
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
          const entry = current.notes.find(note => note.id === item.recoveryId)
          const existing = entry && await reader.read(entry, { urgent: true })
          if (!workspace()) return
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
    } catch (error) {
      notify('恢复原件时读取失败，本机记录已保留。' + String(error))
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

export function useRecovery(scope: string | null, workspace: () => NoteCatalog | null,
  save: Save, notify: (message: string) => void, reader: NoteReader) {
  const store = useMemo(() => recoveryStore(scope), [scope])
  const warning = useSyncExternalStore(store.subscribe, store.snapshot)
  useEffect(() => { void store.restore(workspace, save, notify, reader) }, [store, workspace, save, notify, reader])
  return { recover: store.recover, warning }
}
