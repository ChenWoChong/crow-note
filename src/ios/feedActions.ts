import { isComposing } from '../lib/shortcuts'
import type { Note } from '../types/note'
import type { Vault } from './device'

export function allowEditorShortcut(event: KeyboardEvent) {
  return !event.defaultPrevented && !event.altKey && !event.shiftKey && !isComposing(event)
    && !(event.target instanceof Element && event.target.closest('.cm-editor'))
    && !document.querySelector('.cn-markdown-positioner')
}

export function searchFeed(vault: Vault) {
  vault.setRoute({ kind: 'search' })
  // Keep facets when refining a filtered feed with a keyword.
  vault.setDateFilter(vault.dateFilter)
  vault.setTypeFilter(vault.typeFilter)
  vault.setLabelFilter(vault.labelFilter)
  vault.setColorFilter(vault.colorFilter)
}

// Only a complete group has enough context to renumber its entries.
export function groupMove(vault: Vault, note: Note) {
  if (note.trashed || vault.sort !== 'default' || vault.hasSearchCriteria ||
    vault.route.kind === 'search' || vault.selecting) return
  const group = vault.visibleNotes.filter(item => item.pinned === note.pinned)
  const index = group.findIndex(item => item.id === note.id)
  if (index < 0 || group.length < 2) return
  return {
    up: index > 0,
    down: index < group.length - 1,
    async move(direction: -1 | 1) {
      if (group.some(item => vault.drafts.editing.has(item.path))) {
        vault.showToast('请先保存或放弃该分区正在编辑的笔记')
        return
      }
      await vault.moveNoteOrder(note.id, direction, group)
    },
  }
}
