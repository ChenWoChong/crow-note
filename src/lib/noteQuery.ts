import type { AppRoute, Note, SearchTypeFilter } from '../types/note'
import { noteContainsImages, noteContainsTasks } from './markdownIndex.ts'
import { getColorLabel, noteContainsUrl } from './notes.ts'

export type NoteSort = 'default' | 'updated' | 'created' | 'title'
export interface NoteQuery {
  text: string
  color: string | null
  label: string | null
  type: SearchTypeFilter | null
}

export const SEARCH_TYPES: Record<SearchTypeFilter, string> = {
  lists: '清单', images: '图片', urls: '网址',
}

export function filterNames(query: NoteQuery) {
  return [
    query.type && SEARCH_TYPES[query.type],
    query.label,
    query.color && getColorLabel(query.color),
  ].filter((name): name is string => Boolean(name))
}

export const EMPTY_QUERY: NoteQuery = { text: '', color: null, label: null, type: null }

function compare(a: Note, b: Note, sort: NoteSort) {
  if (a.pinned !== b.pinned) return a.pinned ? -1 : 1
  if (sort === 'created') return b.createdAt - a.createdAt
  if (sort === 'updated') return b.updatedAt - a.updatedAt
  if (sort === 'title') return (a.title || a.content).localeCompare(b.title || b.content, 'zh')
  return (a.order ?? -a.updatedAt) - (b.order ?? -b.updatedAt) || b.updatedAt - a.updatedAt
}

export function sortNotes(notes: Note[]) {
  return notes.toSorted((a, b) => compare(a, b, 'default'))
}

// The workspace is already in default order. Display sorts only touch the result sections.
export function queryNotes(notes: Note[], route: AppRoute, query: NoteQuery, sort: NoteSort = 'default') {
  const { text, color, label, type } = query
  const keyword = text.trim().toLowerCase()
  const hasSearchCriteria = Boolean(keyword || color || label || type)
  const home = route.kind === 'home' || route.kind === 'search'
  const searching = home && hasSearchCriteria
  const trash = route.kind === 'trash'
  const colors = new Set<string>()
  const pinnedNotes: Note[] = []
  const otherNotes: Note[] = []
  const archivedSearchNotes: Note[] = []

  for (const note of notes) {
    if (note.trashed !== trash) continue
    colors.add(note.color || 'default')
    if (home && !searching && note.archived) continue
    if (route.kind === 'archive' && !note.archived) continue
    if (route.kind === 'label' && !note.labels.includes(route.label)) continue
    if (color && color !== note.color) continue
    if (label && !note.labels.includes(label)) continue
    if (type === 'lists' && !noteContainsTasks(note)) continue
    if (type === 'images' && !noteContainsImages(note)) continue
    if (type === 'urls' && !noteContainsUrl(note)) continue
    if (keyword && !`${note.title}\n${note.content}\n${note.labels.join(' ')}`.toLowerCase().includes(keyword)) continue

    if (searching && note.archived) archivedSearchNotes.push(note)
    else if (!trash && !searching && note.pinned) pinnedNotes.push(note)
    else otherNotes.push(note)
  }
  if (sort !== 'default') {
    for (const section of [pinnedNotes, otherNotes, archivedSearchNotes]) {
      section.sort((a, b) => compare(a, b, sort))
    }
  }
  return {
    pinnedNotes, otherNotes, archivedSearchNotes, hasSearchCriteria, availableSearchColors: [...colors],
    visibleNotes: pinnedNotes.concat(otherNotes, archivedSearchNotes),
  }
}
