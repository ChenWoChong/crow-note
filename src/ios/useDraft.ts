import { useMemo, useRef } from 'react'
import type { NoteEditorHandle } from '../components/NoteMilkdown'
import { useDocumentSave } from '../hooks/useDocumentSave'
import { asRootDraft } from '../lib/markdownIndex'
import { hasCardContent } from '../lib/notes'
import { noteFields } from '../lib/notePayload'
import type { Note, NoteFields } from '../types/note'
import type { Vault } from './device'

function localImages(draft: NoteFields, root: string, saving: boolean) {
  const folder = '.crow-note/assets/'
  return {
    ...draft,
    images: draft.images.map(src => {
      if (saving && src.startsWith(root + '/' + folder)) return src.slice(root.length + 1)
      if (!saving && src.startsWith(folder) && !src.slice(folder.length).includes('/')) return root + '/' + src
      return src
    }),
  }
}

export function useDraft(vault: Vault, initial: NoteFields, note?: Note) {
  const root = vault.vaultPath ?? ''
  const start = useMemo(() => localImages(noteFields(initial, { trashed: false }), root, false), [initial, root])
  const externalVersion = note && vault.externalEdits.get(note.id)
  const editor = useRef<NoteEditorHandle>(null)
  const { drafts, upsertNote, clearError } = vault
  const { draft, change, status, flush, savedNote, composition } = useDocumentSave({
    note, initial: start, externalVersion, holdSync: vault.cloud.hold,
    onDraft: note ? undefined : input => drafts.patch(0, localImages(input, root, true)),
    onSave: upsertNote,
    onRecover(input, previous) {
      if (!input) clearError()
      return drafts.recover(input && localImages(asRootDraft(input, root, note?.path), root, true), previous)
    },
    onCreated() {
      clearError()
      drafts.finish(0)
    },
  })

  return { draft, change, editor, status, composition, externalVersion,
    hasContent: hasCardContent({ ...start, ...draft }), save: flush, savedNote }
}
