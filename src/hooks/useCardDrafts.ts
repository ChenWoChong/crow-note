import { useCallback, useMemo, useSyncExternalStore } from 'react'
import { APP_SLUG } from '../lib/brand'
import { hasCardContent } from '../lib/notes'
import { replaceLabel, sameNoteData } from '../lib/workspace'
import type { AppRoute, Note, SaveNotePayload } from '../types/note'

type Draft = SaveNotePayload & { updatedAt?: number, draftPosition?: number }

export interface DraftPlace {
  scroll: number
  selection?: { anchor: number, head: number }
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
    reminder: null,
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
  // Opening the editor reserves a position. The first patch replaces the
  // object, turning it into a real draft without persisting any UI flags.
  const reserved = new WeakSet<Draft>()
  function reserve(card: Draft) {
    const slot = { ...card, draftPosition: ++lastPosition }
    reserved.add(slot)
    return slot
  }
  const subscribers = new Set<() => void>()
  return {
    reserve,
    reserved,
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
      // A switch changes the restore stack, but leaves each tick in its original place.
      const cards = change(state.cards).map(card => card.draftPosition == null
        ? { ...card, draftPosition: ++lastPosition } : card)
      if (cards.length < state.cards.length) places.prune(cards)
      const saved = cards.filter(card => !card.path || !reserved.has(card))
      if (saved.length === 1 && reserved.has(saved[0])) saved.length = 0
      let error = ''
      try {
        if (state.unreadable) {
          error = state.error
        } else if (saved.length) {
          localStorage.setItem(key, JSON.stringify(saved))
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

// A blank active slot can sit above a non-empty stack after Cmd+N.
export function useCardDrafts(vaultPath: string | null, route: AppRoute) {
  const store = useMemo(() => cardStore(vaultPath), [vaultPath])
  const { cards, error, unreadable } = useSyncExternalStore(store.subscribe, store.snapshot)
  const { update, reserve, reserved } = store
  const current = cards[0] ?? blankCard(route)
  const isEditing = useCallback((path: string) => store.snapshot().cards.some(card => card.path === path), [store])

  // A save shortcut can run before React renders the last editor transaction.
  function read(index: number) {
    const draft = { ...(store.snapshot().cards[index] ?? blankCard(route)) }
    delete draft.draftPosition
    return draft
  }

  function patch(index: number, changes: Partial<Draft>) {
    update(stack => {
      const next = [...stack]
      next[index] = { ...(stack[index] ?? blankCard(route)), ...changes }
      return next
    })
  }

  const activate = useCallback((card: Draft) => {
    update(stack => [card, ...stack.filter(item => item !== card && hasCardContent(item) &&
      (!card.path || item.path !== card.path))])
  }, [update])

  // Keep the composer in slot zero, including its unsaved selection and undo
  // history. Reopening a note must never create a second copy of its draft.
  const editInline = useCallback((note: Note) => {
    if (note.trashed) return
    update(stack => {
      const existing = stack.find(card => card.path === note.path)
      const [top, ...rest] = stack.filter(card => card.path !== note.path && !(card.path && reserved.has(card)))
      return [top ?? reserve(blankCard(route)), existing ?? reserve(note), ...rest]
    })
  }, [route, reserve, reserved, update])

  // Track the exact backup object. Editing a card replaces it, so a late retry
  // cannot delete a backup the user has already started changing independently.
  function recover(input: SaveNotePayload | null, previous: Draft | null) {
    const backup = previous && store.snapshot().cards.includes(previous) ? previous : null
    if (!input && !backup) return null
    update(stack => {
      const rest = stack.filter(card => card !== backup)
      if (!input) return rest
      const id = backup?.id ?? crypto.randomUUID?.() ?? 'recovery-' + Date.now()
      return [{ ...input, id, draftPosition: backup?.draftPosition }, ...rest.filter(hasCardContent)]
    })
    return input ? store.snapshot().cards[0] : null
  }

  const finish = useCallback((index: number, nextBlank = false) => {
    update(stack => {
      const remaining = stack.filter((_, i) => i !== index)
      const [top] = remaining
      // A restart loses object identity. An untouched default slot may also
      // be removed then, but keep custom labels, paper and checklist choices.
      if (remaining.length === 1 && !top.path && (reserved.has(top) ||
        (!hasCardContent(top) && !top.isChecklist && !top.pinned && top.color === 'default' &&
          !top.labels.length))) return []
      if (!nextBlank) return remaining
      const pending = remaining.filter(hasCardContent)
      return pending.length ? [blankCard(route), ...pending] : []
    })
  }, [route, reserved, update])

  const closeInline = useCallback(() => {
    const draft = store.snapshot().cards[1]
    if (draft?.path && reserved.has(draft)) finish(1)
  }, [finish, reserved, store])

  function changeLabel(before: Note[], after: Note[], old: string, replacement?: string) {
    if (!store.snapshot().cards.length) return
    update(stack => stack.map(card => {
      const labels = replaceLabel(card.labels, old, replacement)
      const previous = card.path && before.find(n => n.path === card.path && n.id === card.id)
      let next = labels === card.labels ? card : { ...card, labels }
      // Never adopt an external edit that happened during the label operation.
      if (previous && previous.labels.includes(old) && previous.updatedAt === card.updatedAt &&
        previous.revision === card.revision) {
        const saved = after.find(n => n.path === card.path)
        const expected = { ...previous, labels: replaceLabel(previous.labels, old, replacement) }
        if (saved && sameNoteData(saved, expected)) {
          next = { ...next, revision: saved.revision, updatedAt: saved.updatedAt }
        }
      }
      if (reserved.has(card)) reserved.add(next)
      return next
    }))
  }

  const inlineChanged = Boolean(cards[1]?.path && !reserved.has(cards[1]))
  return { cards, current, inlineChanged, places: store.places, isEditing, read, patch, activate, editInline, closeInline, recover, finish, changeLabel, warning: error, unreadable }
}
