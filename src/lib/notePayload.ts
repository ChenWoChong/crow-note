import type { NoteFields, SaveNotePayload } from '../types/note'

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
