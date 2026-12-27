import { noteFields } from './notePayload.ts'
import type { Note } from '../types/note'

export function replaceNote(notes: Note[], saved: Note): Note[] {
  const index = notes.findIndex(note => note.path === saved.path || note.id === saved.id)
  return index < 0 ? [saved, ...notes] : notes.with(index, saved)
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
    JSON.stringify(noteFields(a)) === JSON.stringify(noteFields(b))
}

export type NoteChange = Partial<Pick<Note, 'pinned' | 'archived' | 'trashed' | 'color' | 'labels'>>

export function undoChange(before: Note, saved: Note, current: Note): NoteChange | null {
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
  const sameLabels = (labels: string[]) => labels.length === saved.labels.length &&
    labels.every((label, i) => label === saved.labels[i])
  if (!sameLabels(before.labels) && sameLabels(current.labels)) patch.labels = before.labels
  return Object.keys(patch).length ? patch : null
}
