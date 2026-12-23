import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react'
import { APP_SLUG } from '../lib/brand'
import { getReminderPresets, hasCardContent } from '../lib/notes'
import type { AppRoute, Note, SaveNotePayload } from '../types/note'

export type Draft = SaveNotePayload & { updatedAt?: number, draftPosition?: number }

export interface DraftPlace {
  scroll: number
  selection?: { anchor: number, head: number }
  row?: number
  completedOpen?: boolean
}

function draftPlaces(vaultPath: string | null) {
  const storage = APP_SLUG + ':draft-positions-v1:' + vaultPath
  const places = new Map<number, DraftPlace>()
  try {
    for (const [id, place] of Object.entries<DraftPlace>(JSON.parse(localStorage.getItem(storage) ?? '{}'))) {
      if (Number.isFinite(place?.scroll)) places.set(Number(id), place)
    }
  } catch {
    // Invalid position metadata must never prevent loading note content.
  }
  function persist() {
    if (!vaultPath) return
    try {
      if (places.size) localStorage.setItem(storage, JSON.stringify(Object.fromEntries(places)))
      else localStorage.removeItem(storage)
    } catch {
      // Keep positions in memory if local storage is full.
    }
  }
  return {
    read: (id: number) => places.get(id),
    save(id: number, place: DraftPlace) {
      places.set(id, place)
      persist()
    },
    prune(cards: Draft[]) {
      const live = new Set(cards.map(card => card.draftPosition))
      const size = places.size
      for (const id of places.keys()) if (!live.has(id)) places.delete(id)
      if (places.size !== size) persist()
    },
  }
}

export function blankCard(route: AppRoute): Draft {
  return {
    title: '', content: '', color: 'default', pinned: false, archived: false,
    trashed: false, isChecklist: false, images: [],
    labels: route.kind === 'label' ? [route.label] : [],
    reminder: route.kind === 'reminders' ? getReminderPresets()[0].value : null,
  }
}

function readCards(key: string | null) {
  try {
    const raw = key && localStorage.getItem(key)
    const cards: Draft[] = raw ? JSON.parse(raw) : []
    if (!Array.isArray(cards) || cards.some(card =>
      !card || typeof card.content !== 'string' || typeof card.title !== 'string' ||
      !Array.isArray(card.images) || !Array.isArray(card.labels))) throw new Error()
    cards.forEach((card, index) => { card.draftPosition ??= cards.length - index })
    return { cards, unreadable: false, error: '' }
  } catch {
    return { unreadable: true, cards: [] as Draft[], error: '草稿无法读取，已保留原数据。请先备份输入内容。' }
  }
}

// Keep consecutive editor events and storage in sync, even before React renders.
function cardStore(vaultPath: string | null) {
  const key = vaultPath && `${APP_SLUG}:drafts-v1:${vaultPath}`
  let state = readCards(key)
  const places = draftPlaces(vaultPath)
  let lastPosition = Math.max(0, ...state.cards.map(card => card.draftPosition ?? 0))
  const subscribers = new Set<() => void>()
  return {
    snapshot: () => state,
    places: {
      read: places.read,
      save(id: number, place: DraftPlace) {
        if (state.cards.some(card => card.draftPosition === id)) places.save(id, place)
      },
    },
    subscribe(listener: () => void) {
      subscribers.add(listener)
      return () => subscribers.delete(listener)
    },
    update(change: (cards: Draft[]) => Draft[]) {
      if (!key) return
      // Positions identify drafts even when the active new card changes.
      const cards = change(state.cards).map(card => card.draftPosition == null
        ? { ...card, draftPosition: ++lastPosition } : card)
      if (cards.length < state.cards.length) places.prune(cards)
      let error = ''
      try {
        if (state.unreadable) {
          error = state.error
        } else if (cards.length) {
          localStorage.setItem(key, JSON.stringify(cards))
        } else {
          localStorage.removeItem(key)
        }
      } catch {
        error = '草稿暂存失败，请保存后再关闭窗口或切换笔记库。'
      }
      state = { ...state, cards, error }
      subscribers.forEach(notify => notify())
    },
  }
}

export function sameCard(a: Draft, b: Note) {
  // Milkdown adds a final newline when serializing an edit (including undo).
  return a.id === b.id && a.title.trim() === b.title.trim() &&
    a.content.replace(/\n$/, '') === b.content.replace(/\n$/, '') &&
    a.color === b.color && a.pinned === b.pinned && a.archived === b.archived &&
    a.reminder === b.reminder && a.isChecklist === b.isChecklist &&
    a.labels.length === b.labels.length && a.labels.every((label, i) => label === b.labels[i]) &&
    a.images.length === b.images.length && a.images.every((image, i) => image === b.images[i])
}

export function useCardDrafts(vaultPath: string | null, route: AppRoute, notes: Note[]) {
  const store = useMemo(() => cardStore(vaultPath), [vaultPath])
  const { cards, error } = useSyncExternalStore(store.subscribe, store.snapshot)
  const { update } = store
  const originals = useMemo(() => new Map(notes.map(note => [note.path, note])), [notes])
  const newCards = cards.filter(card => !card.path)
  const current = newCards[0] ?? blankCard(route)
  const edits = new Map<string, Draft>()
  for (const card of cards) {
    if (!card.path) continue
    const note = originals.get(card.path)
    // Earlier releases created a draft merely by opening an editor.
    if (!note || !sameCard(card, note)) edits.set(card.path, card)
  }
  // Discard legacy snapshots only when their contents match the saved note.
  // Otherwise the next edit in list view could revive one as a stale draft.
  useEffect(() => {
    const redundant = cards.filter(card => {
      const note = card.path && originals.get(card.path)
      return note && sameCard(card, note)
    })
    if (redundant.length) update(stack => stack.filter(card => !redundant.includes(card)))
  }, [cards, originals, update])

  const editing = new Set(edits.keys())
  const pending = [...newCards.filter(hasCardContent), ...edits.values()]

  // Merge synchronous editor events against the latest snapshot, never an array
  // index captured before another card was opened or saved.
  function patch(original: Note | undefined, changes: Partial<SaveNotePayload>) {
    update(stack => {
      const index = stack.findIndex(card => original ? card.path === original.path : !card.path)
      const previous = stack[index]
      const base = original && (!previous || sameCard(previous, original)) ? original : previous ?? blankCard(route)
      const next = { ...base, ...changes }
      if (original && sameCard(next, original)) return stack.filter((_, i) => i !== index)
      if (index < 0) return [next, ...stack]
      return stack.map((card, i) => i === index ? next : card)
    })
  }

  const activate = useCallback((card: Draft) => {
    update(stack => {
      const others = stack.filter(item => item.path ||
        (hasCardContent(item) && item.draftPosition !== card.draftPosition))
      if (!hasCardContent(card) && !card.isChecklist && !others.some(item => !item.path)) return others
      return [card, ...others]
    })
  }, [update])

  function finish(card: Draft) {
    update(stack => {
      const remaining = stack.filter(item => item.draftPosition !== card.draftPosition)
      const active = stack.find(item => !item.path)
      if (!card.path && active?.draftPosition === card.draftPosition && remaining.some(item => !item.path)) {
        remaining.unshift(blankCard(route))
      }
      return remaining
    })
  }

  function changeLabel(before: Note[], after: Note[], old: string, replacement?: string) {
    update(stack => stack.map(card => {
      // A label edit must not make a draft based on an older cloud version current.
      const previous = before.find(n => n.path === card.path)
      const saved = after.find(n => n.path === card.path)
      const current = previous && previous.updatedAt === card.updatedAt && previous.revision === card.revision
      return {
        ...card,
        ...(current && saved && { revision: saved.revision, updatedAt: saved.updatedAt }),
        labels: [...new Set(card.labels.flatMap(label =>
          label === old ? (replacement ? [replacement] : []) : [label]))],
      }
    }))
  }

  return { newCards, current, places: store.places, edits, editing, pending, patch, activate, finish, changeLabel, warning: error }
}
