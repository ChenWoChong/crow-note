import { useCallback, useMemo, useSyncExternalStore } from 'react'
import { APP_SLUG } from '../lib/brand'
import { getReminderPresets, hasCardContent } from '../lib/notes'
import type { AppRoute, Note, SaveNotePayload } from '../types/note'

type Draft = SaveNotePayload & { updatedAt?: number, draftPosition?: number }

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
function cardStore(key: string | null) {
  let state = readCards(key)
  let lastPosition = Math.max(0, ...state.cards.map(card => card.draftPosition ?? 0))
  const subscribers = new Set<() => void>()
  return {
    snapshot: () => state,
    subscribe(listener: () => void) {
      subscribers.add(listener)
      return () => subscribers.delete(listener)
    },
    update(change: (cards: Draft[]) => Draft[]) {
      if (!key) return
      // A switch changes the restore stack, but leaves each dot in its original place.
      const cards = change(state.cards).map(card => card.draftPosition == null
        ? { ...card, draftPosition: ++lastPosition } : card)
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

// A blank active slot can sit above a non-empty stack after Cmd+N.
export function useCardDrafts(vaultPath: string | null, route: AppRoute) {
  const key = vaultPath && `${APP_SLUG}:drafts-v1:${vaultPath}`
  const store = useMemo(() => cardStore(key), [key])
  const { cards, error } = useSyncExternalStore(store.subscribe, store.snapshot)
  const { update } = store
  const current = cards[0] ?? blankCard(route)
  const editing = new Set(cards.flatMap(card => card.path ? [card.path] : []))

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

  const edit = useCallback((note: Note) => {
    activate(store.snapshot().cards.find(card => card.path === note.path) ?? note)
  }, [activate, store])

  function finish(index: number, nextBlank = false) {
    update(stack => {
      const remaining = stack.filter((_, i) => i !== index)
      return nextBlank && remaining.length ? [blankCard(route), ...remaining] : remaining
    })
  }

  function changeLabel(notes: Note[], old: string, replacement?: string) {
    update(stack => stack.map(card => ({
      ...card,
      updatedAt: notes.find(n => n.path === card.path)?.updatedAt,
      labels: [...new Set(card.labels.flatMap(label =>
        label === old ? (replacement ? [replacement] : []) : [label]))],
    })))
  }

  return { cards, current, editing, patch, activate, edit, finish, changeLabel, warning: error }
}
