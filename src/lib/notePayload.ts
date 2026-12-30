import type { NoteFields, SaveNotePayload } from '../types/note'

export function sameItems(a: string[], b: string[]) {
  return a === b || (a.length === b.length && a.every((item, i) => item === b[i]))
}

export function sameMetadata(a: NoteFields, b: NoteFields) {
  return a.color === b.color && a.pinned === b.pinned && a.archived === b.archived &&
    a.trashed === b.trashed && a.reminder === b.reminder && a.isChecklist === b.isChecklist &&
    sameItems(a.labels, b.labels) && sameItems(a.images, b.images)
}

export function sameNoteFields(a: NoteFields, b: NoteFields) {
  return a === b || (a.title === b.title && a.content === b.content && sameMetadata(a, b))
}

// Project explicitly: a full note or a persisted draft carries extra runtime fields.
export function noteFields(note: NoteFields, patch: Partial<NoteFields> = {}): NoteFields {
  return {
    title: patch.title ?? note.title,
    content: patch.content ?? note.content,
    color: patch.color ?? note.color,
    pinned: patch.pinned ?? note.pinned,
    archived: patch.archived ?? note.archived,
    trashed: patch.trashed ?? note.trashed,
    isChecklist: patch.isChecklist ?? note.isChecklist,
    labels: patch.labels ?? note.labels,
    reminder: note.reminder,
    images: patch.images ?? note.images,
  }
}

export function savePayload(note: SaveNotePayload, patch: Partial<SaveNotePayload> = {}): SaveNotePayload {
  const { id, path, revision, createdAt } = note
  let order = patch.order === undefined ? note.order : patch.order
  if (order === undefined) order = path ? null : -Date.now()
  return { ...noteFields(note, patch), id, path, revision, createdAt, order }
}
