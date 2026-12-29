import { sameMetadata } from './notePayload.ts'
import { APP_SLUG } from './brand.ts'
import type { SaveNotePayload } from '../types/note'

export type Backup = SaveNotePayload & { recoveryId?: string }
type Snapshot = Backup & { baseVersion?: string }
type Edit = [start: number, removed: string, added: string]
type Journal = { baseVersion: string, title: string, edits: Edit[] }

export function recoveryId() {
  return crypto.randomUUID?.() ?? 'recovery-' + crypto.getRandomValues(new Uint32Array(4)).join('-')
}

// UTF-16 offsets are intentional. JSON round-trips even a replaced half of
// a surrogate pair, and replay checks the exact text being replaced.
function difference(before: string, after: string): Edit {
  let start = 0
  let left = before.length
  let right = after.length
  while (start < left && start < right && before.charCodeAt(start) === after.charCodeAt(start)) start++
  while (left > start && right > start && before.charCodeAt(left - 1) === after.charCodeAt(right - 1)) {
    left--
    right--
  }
  return [start, before.slice(start, left), after.slice(start, right)]
}

function replay(base: Backup, journal: Journal) {
  if (typeof journal.title !== 'string' || !Array.isArray(journal.edits)) throw new Error('恢复记录无效')
  let content = base.content
  for (const edit of journal.edits) {
    if (!Array.isArray(edit) || edit.length !== 3) throw new Error('恢复操作无效')
    const [start, removed, added] = edit
    if (!Number.isSafeInteger(start) || start < 0 || start > content.length ||
      typeof removed !== 'string' || typeof added !== 'string' || !content.startsWith(removed, start)) {
      throw new Error('恢复操作与正文不符')
    }
    content = content.slice(0, start) + added + content.slice(start + removed.length)
  }
  return { ...base, title: journal.title, content }
}

// drafts-v1 remains a self-contained list of complete base copies. One key
// per long draft records subsequent confirmed changes, bounded in size. A
// fresh token makes a crash between committing and cleaning up harmless.
export function draftStorage(scope: string) {
  const key = APP_SLUG + ':drafts-v1:' + scope
  const editsKey = (id: string) => APP_SLUG + ':draft-edits-v1:' + scope + ':' + id
  let active = new Map<string, { latest: Backup, journal: Journal }>()

  function load(): Backup[] {
    const snapshots: Snapshot[] = JSON.parse(localStorage.getItem(key) ?? '[]')
    if (!Array.isArray(snapshots)) throw new Error('恢复记录无效')
    return snapshots.map(({ baseVersion, ...entry }) => {
      if (typeof entry.content !== 'string' || typeof entry.title !== 'string' ||
        !Array.isArray(entry.images) || !Array.isArray(entry.labels)) throw new Error('恢复正文无效')
      if (baseVersion === undefined) return entry
      if (!entry.recoveryId || typeof baseVersion !== 'string') throw new Error('恢复版本无效')
      const raw = localStorage.getItem(editsKey(entry.recoveryId))
      let journal: Journal = { baseVersion, title: entry.title, edits: [] }
      if (raw !== null) {
        const found: Journal = JSON.parse(raw)
        if (typeof found.baseVersion !== 'string') throw new Error('恢复版本无效')
        if (found.baseVersion === baseVersion) journal = found
      }
      const latest = replay(entry, journal)
      active.set(entry.recoveryId, { latest, journal })
      return latest
    })
  }

  function append(before: Backup, after: Backup) {
    const id = before.recoveryId
    if (!id || id !== after.recoveryId || !sameMetadata(before, after)) return false
    const base = active.get(id)
    if (base?.latest !== before) return false
    const edits = base.journal.edits
    if (edits.length >= 128) return false
    const journal = { ...base.journal, title: after.title,
      edits: before.content === after.content ? edits : [...edits, difference(before.content, after.content)] }
    const raw = JSON.stringify(journal)
    if (raw.length > Math.min(16_384, after.content.length / 2)) return false
    try {
      localStorage.setItem(editsKey(id), raw)
    } catch {
      // A complete replacement may still fit when another key would not.
      return false
    }
    active.set(id, { latest: after, journal })
    return true
  }

  function persist(entries: Backup[], before?: Backup | null, after?: Backup | null) {
    if (before && after && append(before, after)) return
    const next = new Map<string, { latest: Backup, journal: Journal }>()
    const snapshots = entries.map(entry => {
      if (!entry.recoveryId || entry.content.length < 4096) return entry
      const baseVersion = recoveryId()
      next.set(entry.recoveryId, { latest: entry, journal: { baseVersion, title: entry.title, edits: [] } })
      return { ...entry, baseVersion }
    })
    if (snapshots.length) localStorage.setItem(key, JSON.stringify(snapshots))
    else localStorage.removeItem(key)
    const old = active
    active = next
    for (const id of old.keys()) localStorage.removeItem(editsKey(id))
    if (!snapshots.length) localStorage.removeItem(APP_SLUG + ':draft-positions-v1:' + scope)
  }

  return { load, persist }
}
