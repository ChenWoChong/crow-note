import { sameMetadata, sameItems } from './notePayload.ts'
import type { Note, NoteEntry } from '../types/note'

// Inputs are full receipts or verified rows from the same vault. An external
// duplicate ID must not hide a different file that is still on disk.
export function replaceNotes<T extends NoteEntry>(notes: T[], changes: T[]): T[] {
  if (!changes.length) return notes
  const pending = new Map(changes.map(note => [note.path, note]))
  const next = notes.map(note => {
    const replacement = pending.get(note.path)
    if (!replacement) return note
    pending.delete(note.path)
    return replacement
  })
  return pending.size ? [...pending.values(), ...next] : next
}

export function includeLabels(labels: string[], added: string[]): string[] {
  return added.every(label => labels.includes(label)) ? labels : [...new Set([...labels, ...added])]
}

export function replaceLabel(labels: string[], old: string, replacement?: string): string[] {
  if (!labels.includes(old)) return labels
  if (replacement === undefined) return labels.filter(label => label !== old)
  return [...new Set(labels.map(label => label === old ? replacement : label))]
}

// A revision and timestamp can change independently of the persisted fields.
export function sameNoteData(a: Note, b: Note) {
  return a.id === b.id && a.path === b.path && a.createdAt === b.createdAt && a.order === b.order &&
    a.title === b.title && a.content === b.content && sameMetadata(a, b)
}

export type NoteChange = Partial<Pick<Note, 'pinned' | 'archived' | 'trashed' | 'color' | 'labels'>>

export type UndoReceipt = Pick<Note, keyof NoteChange | 'id' | 'path' | 'createdAt'>

export function undoChange(before: NoteEntry, saved: UndoReceipt, current: NoteEntry): NoteChange | null {
  if (current.id !== saved.id || current.path !== saved.path || current.createdAt !== saved.createdAt ||
    current.trashed !== saved.trashed) return null

  const patch: NoteChange = {}
  if (before.trashed !== saved.trashed) patch.trashed = before.trashed
  // Pin and archive are mutually exclusive. A later change to either takes precedence.
  if (current.pinned === saved.pinned && current.archived === saved.archived) {
    if (before.pinned !== saved.pinned) patch.pinned = before.pinned
    if (before.archived !== saved.archived) patch.archived = before.archived
  }
  if (before.color !== saved.color && current.color === saved.color) patch.color = before.color
  if (!sameItems(before.labels, saved.labels) && sameItems(current.labels, saved.labels)) patch.labels = before.labels
  return Object.keys(patch).length ? patch : null
}
