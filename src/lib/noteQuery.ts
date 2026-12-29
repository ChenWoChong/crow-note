import type { AppRoute, Note, NoteEntry, SearchTypeFilter } from '../types/note'
import { noteContainsImages, noteContainsTasks } from './markdownIndex.ts'
import { excerpt, getColorLabel, noteContainsUrl } from './notes.ts'

export type NoteSort = 'default' | 'updated' | 'created' | 'title'
export type CardSlot = { index: number, note?: NoteEntry, height?: number }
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

const byTitle = new Intl.Collator('zh')
export const titleSource = (note: NoteEntry) => note.title || excerpt(note)
export const compareTitles = (a: NoteEntry, b: NoteEntry) => byTitle.compare(titleSource(a), titleSource(b))
type TitleOrder = ReadonlyMap<NoteEntry, { group: number, rank: number }>
const rank = (note: NoteEntry) => note.order ?? -note.updatedAt

function compare(a: NoteEntry, b: NoteEntry, sort: NoteSort, order?: TitleOrder) {
  if (a.pinned !== b.pinned) return a.pinned ? -1 : 1
  if (sort === 'created') return b.createdAt - a.createdAt
  if (sort === 'updated') return b.updatedAt - a.updatedAt
  if (sort === 'title') {
    const first = order?.get(a)
    const second = order?.get(b)
    if (first && second && first.group === second.group) return first.rank - second.rank
    return compareTitles(a, b)
  }
  return rank(a) - rank(b) || b.updatedAt - a.updatedAt
}

export function sortNotes(notes: NoteEntry[]) {
  return notes.toSorted((a, b) => compare(a, b, 'default'))
}

// Exchange the two ranks, leaving other files (and their modified dates)
// alone. Tied imports or cards held in an edited slot can require more room.
export function moveOrders(section: NoteEntry[], from: number, direction: -1 | 1) {
  const changes = new Map<NoteEntry, number>()
  const to = from + direction
  if (!section[from] || !section[to] || section[from].pinned !== section[to].pinned) return changes
  const ordered = section.slice()
  ordered[from] = section[to]
  ordered[to] = section[from]
  let start = Math.min(from, to)
  let end = start + 2
  for (let i = 1; i < ordered.length; i++) {
    if (compare(ordered[i - 1], ordered[i], 'default') <= 0) continue
    start = Math.min(start, i - 1)
    end = Math.max(end, i + 1)
  }
  // Stay strictly inside the neighbouring ranks. Equal ranks depend on
  // updatedAt, which will change as soon as the write succeeds.
  while (start || end < ordered.length) {
    const lower = start ? rank(ordered[start - 1]) : Number.MIN_SAFE_INTEGER
    const upper = end < ordered.length ? rank(ordered[end]) : Number.MAX_SAFE_INTEGER
    const count = end - start
    if (upper - lower > count) {
      const step = Math.min(100, Math.floor((upper - lower) / (count + 1)))
      const base = Math.min(upper - step * count, Math.max(lower + step, rank(section[start])))
      for (let i = start; i < end; i++) {
        const order = base + (i - start) * step
        if (ordered[i].order !== order) changes.set(ordered[i], order)
      }
      return changes
    }
    if (start) start--
    if (end < ordered.length) end++
  }
  ordered.forEach((note, i) => {
    const order = (i + 1) * 100
    if (note.order !== order) changes.set(note, order)
  })
  return changes
}

// A batch import can give every card the same timestamp. Preserve the visible
// order for ties, but keep the old note and measured height only for edited cards.
export function rememberCardPosition(layout: Map<string, CardSlot>, visible: NoteEntry[], id: string, height: number) {
  if (layout.get(id)?.note) return layout
  const next = new Map<string, CardSlot>()
  visible.forEach((entry, index) => {
    const previous = layout.get(entry.id)
    // Use the original grid row, not the full text fetched for the editor.
    if (id === entry.id) next.set(id, { index, note: entry, height })
    else next.set(entry.id, previous?.index === index ? previous : { ...previous, index })
  })
  return next
}

export function matchesType(note: Note, type: SearchTypeFilter) {
  if (type === 'lists') return noteContainsTasks(note)
  if (type === 'images') return noteContainsImages(note)
  return noteContainsUrl(note)
}

export function matchesDocument(note: Note, keyword: string, type: NoteQuery['type']) {
  if (type && !matchesType(note, type)) return false
  return !keyword || [note.title, note.content, note.labels.join(' ')].join('\n').toLowerCase().includes(keyword)
}

// The workspace is already in default order. Display sorts only touch the result sections.
export function queryNotes(notes: NoteEntry[], route: AppRoute, query: NoteQuery, sort: NoteSort = 'default',
  layout?: ReadonlyMap<string, CardSlot>, matches?: ReadonlySet<string>, titles?: TitleOrder) {
  const { text, color, label, type } = query
  const keyword = text.trim().toLowerCase()
  const hasSearchCriteria = Boolean(keyword || color || label || type)
  const home = route.kind === 'home' || route.kind === 'search'
  const searching = home && hasSearchCriteria
  const trash = route.kind === 'trash'
  const colors = new Set<string>()
  const pinnedNotes: NoteEntry[] = []
  const otherNotes: NoteEntry[] = []
  const archivedSearchNotes: NoteEntry[] = []

  for (const note of notes) {
    if (note.trashed !== trash) continue
    colors.add(note.color || 'default')
    if (home && !searching && note.archived) continue
    if (route.kind === 'archive' && !note.archived) continue
    if (route.kind === 'label' && !note.labels.includes(route.label)) continue
    if (color && color !== note.color) continue
    if (label && !note.labels.includes(label)) continue
    if ('content' in note) {
      if (!matchesDocument(note, keyword, type)) continue
    } else if ((keyword || type) && !matches?.has(note.revision)) continue

    if (searching && note.archived) archivedSearchNotes.push(note)
    else if (!trash && !searching && note.pinned) pinnedNotes.push(note)
    else otherNotes.push(note)
  }
  // Keep the original sort keys for opened cards until navigation or a
  // deliberate reorder. Filtering and all mutations still use current notes.
  const key = (note: NoteEntry) => {
    const original = layout?.get(note.id)?.note
    return original && original.pinned === note.pinned && original.archived === note.archived ? original : note
  }
  if (sort !== 'default' || layout?.size) {
    const position = (note: NoteEntry) => layout?.get(note.id)?.index ?? -1
    for (const section of [pinnedNotes, otherNotes, archivedSearchNotes]) {
      section.sort((a, b) => compare(key(a), key(b), sort, titles) || position(a) - position(b))
    }
  }
  return {
    pinnedNotes, otherNotes, archivedSearchNotes, hasSearchCriteria, availableSearchColors: [...colors],
    visibleNotes: pinnedNotes.concat(otherNotes, archivedSearchNotes),
  }
}
