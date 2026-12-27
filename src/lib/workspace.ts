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
