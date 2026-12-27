import type { Note } from '../types/note'

export function replaceNote(notes: Note[], saved: Note): Note[] {
  const index = notes.findIndex(note => note.path === saved.path || note.id === saved.id)
  return index < 0 ? [saved, ...notes] : notes.with(index, saved)
}

export function includeLabels(labels: string[], added: string[]): string[] {
  return added.every(label => labels.includes(label)) ? labels : [...new Set([...labels, ...added])]
}
