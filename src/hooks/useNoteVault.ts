import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { APP_SLUG } from '../lib/brand'
import {
  formatReminderDisplay,
  noteContainsUrl,
  parseHashRoute,
  parseReminderTimestamp,
  stripMarkdownSyntax,
  toHashRoute,
  toggleChecklistMarkdown,
} from '../lib/notes'
import {
  deleteNoteForever,
  deleteLabel as deleteLabelApi,
  emptyTrash as emptyTrashApi,
  getDefaultVault,
  getDefaultVaultPath,
  getPhoneVault,
  loadWorkspace as loadWorkspaceApi,
  pickVaultFolder,
  renameLabel as renameLabelApi,
  saveNote,
  saveLabels as saveLabelsApi,
  saveNoteImage,
} from '../lib/tauri'
import type {
  Note,
  AppRoute,
  AppToast,
  SaveNotePayload,
  SearchTypeFilter,
  ThemeMode,
  ViewMode,
} from '../types/note'

const LAST_VAULT_KEY = `${APP_SLUG}:last-vault`
const THEME_KEY = `${APP_SLUG}:theme`
const VIEW_KEY = `${APP_SLUG}:view`
const NOTIFIED_REMINDERS_KEY = `${APP_SLUG}:notified-reminders`

function readNotifiedReminders(): Set<string> {
  try {
    const raw = localStorage.getItem(NOTIFIED_REMINDERS_KEY)
    if (!raw) return new Set()
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? new Set(parsed.filter((v): v is string => typeof v === 'string')) : new Set()
  } catch {
    return new Set()
  }
}

function writeNotifiedReminders(keys: Set<string>) {
  try {
    localStorage.setItem(NOTIFIED_REMINDERS_KEY, JSON.stringify(Array.from(keys)))
  } catch {
    // Ignore storage quota errors
  }
}

function loadInitialTheme(): ThemeMode {
  const stored = localStorage.getItem(THEME_KEY)
  if (stored === 'light' || stored === 'dark') return stored
  return 'light'
}

function loadInitialView(): ViewMode {
  const stored = localStorage.getItem(VIEW_KEY)
  return stored === 'list' ? 'list' : 'grid'
}

function sortNotes(notes: Note[]): Note[] {
  return [...notes].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1
    const ordA = a.order ?? -a.updatedAt
    const ordB = b.order ?? -b.updatedAt
    if (ordA !== ordB) return ordA - ordB
    return b.updatedAt - a.updatedAt
  })
}

export function useNoteVault(phoneLibrary?: 'demo' | 'device') {
  const [vaultPath, setVaultPath] = useState<string | null>(null)
  const [defaultVaultPath, setDefaultVaultPath] = useState<string | null>(null)
  const [notes, setNotes] = useState<Note[]>([])
  const [labels, setLabels] = useState<string[]>([])
  const [route, setRouteState] = useState<AppRoute>(() => parseHashRoute(window.location.hash))
  const lastNonSearchRouteRef = useRef<AppRoute>(
    route.kind === 'search' ? { kind: 'home' } : route,
  )

  const [theme, setTheme] = useState<ThemeMode>(loadInitialTheme)
  const [viewMode, setViewMode] = useState<ViewMode>(loadInitialView)
  const [searchQuery, setSearchQuery] = useState('')
  const [colorFilter, setColorFilter] = useState<string | null>(null)
  const [labelFilter, setLabelFilter] = useState<string | null>(null)
  const [typeFilter, setTypeFilter] = useState<SearchTypeFilter | null>(null)
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [activeNoteId, setActiveNoteId] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [syncing, setSyncing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [toast, setToast] = useState<AppToast | null>(null)
  const [, setReminderTick] = useState(0)

  const toastTimerRef = useRef<number | null>(null)
  const notesRef = useRef<Note[]>(notes)
  const notifiedRemindersRef = useRef<Set<string>>(readNotifiedReminders())

  useEffect(() => {
    notesRef.current = notes
  }, [notes])

  const showToast = useCallback((message: string, undo?: () => void) => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current)
    }
    setToast({ id: Date.now(), message, undo })
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null)
    }, 5500)
  }, [])

  const dismissToast = useCallback(() => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current)
      toastTimerRef.current = null
    }
    setToast(null)
  }, [])

  const clearSearch = useCallback(() => {
    setSearchQuery('')
    setColorFilter(null)
    setLabelFilter(null)
    setTypeFilter(null)
  }, [])

  const applyRoute = useCallback((nextRoute: AppRoute) => {
    if (nextRoute.kind !== 'search') {
      lastNonSearchRouteRef.current = nextRoute
      clearSearch()
    }
    setRouteState(nextRoute)
    setSelectedIds([])
  }, [clearSearch])

  const setRoute = useCallback((nextRoute: AppRoute) => {
    applyRoute(nextRoute)
    const targetHash = toHashRoute(nextRoute)
    if (window.location.hash !== targetHash) window.location.hash = targetHash
  }, [applyRoute])

  const enterSearchMode = useCallback(() => {
    if (route.kind !== 'search') setRoute({ kind: 'search' })
    else if (selectedIds.length) setSelectedIds([])
  }, [route.kind, selectedIds.length, setRoute])

  const exitSearchMode = useCallback(() => {
    if (route.kind === 'search') setRoute(lastNonSearchRouteRef.current)
  }, [route.kind, setRoute])

  useEffect(() => {
    if (!window.location.hash) window.location.hash = toHashRoute(route)
    if (route.kind === 'home' && /^#\/?label\//.test(window.location.hash) &&
        parseHashRoute(window.location.hash).kind === 'home') {
      window.history.replaceState(window.history.state, '', '#home')
    }
    const onHashChange = () => applyRoute(parseHashRoute(window.location.hash))
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [applyRoute, route])

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    document.documentElement.style.colorScheme = theme
    localStorage.setItem(THEME_KEY, theme)
  }, [theme])

  useEffect(() => {
    localStorage.setItem(VIEW_KEY, viewMode)
  }, [viewMode])

  useEffect(() => {
    const activeReminders = notes.filter((n) => !n.trashed && Boolean(n.reminder))
    const activeKeys = new Set(activeReminders.map((n) => `${n.id}::${n.reminder}`))

    let pruned = false
    for (const existing of Array.from(notifiedRemindersRef.current)) {
      if (!activeKeys.has(existing)) {
        notifiedRemindersRef.current.delete(existing)
        pruned = true
      }
    }
    if (pruned) {
      writeNotifiedReminders(notifiedRemindersRef.current)
    }

    if (activeReminders.length === 0) return

    const checkDueReminders = () => {
      const now = Date.now()
      let firedAny = false
      for (const note of notesRef.current) {
        if (note.trashed || !note.reminder) continue
        const dueAt = parseReminderTimestamp(note.reminder, new Date(now))
        if (dueAt === null || dueAt > now) continue
        const key = `${note.id}::${note.reminder}`
        if (notifiedRemindersRef.current.has(key)) continue

        notifiedRemindersRef.current.add(key)
        firedAny = true
        const displayTime = formatReminderDisplay(note.reminder, new Date(now))
        const title = note.title.trim() || '无标题记事'
        showToast(`提醒到期：${title}（${displayTime}）`)
        if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
          try {
            new Notification(title, {
              body: stripMarkdownSyntax(note.content).slice(0, 120) || displayTime,
            })
          } catch {
            // Ignore Notification constructor errors in restricted WebViews
          }
        }
      }
      if (firedAny) {
        writeNotifiedReminders(notifiedRemindersRef.current)
        setReminderTick((tick) => tick + 1)
      }
    }

    checkDueReminders()
    const timer = window.setInterval(checkDueReminders, 15_000)
    return () => window.clearInterval(timer)
  }, [notes, showToast])

  const loadWorkspace = useCallback(async (targetVault: string) => {
    setSyncing(true)
    setError(null)
    try {
      const ws = await loadWorkspaceApi(targetVault)
      setVaultPath(ws.vaultPath)
      setNotes(sortNotes(ws.notes))
      setLabels(ws.labels)
      localStorage.setItem(LAST_VAULT_KEY, ws.vaultPath)
    } catch (err) {
      console.error(err)
      setError(err instanceof Error ? err.message : '加载本地笔记库失败')
    } finally {
      setLoading(false)
      setSyncing(false)
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    void getDefaultVaultPath()
      .then((path) => {
        if (!cancelled) setDefaultVaultPath(path)
      })
      .catch(() => {
        // A failed path lookup only affects the label. Keep showing the folder name.
      })

    async function bootstrap() {
      if (phoneLibrary) {
        try {
          const path = await getPhoneVault(phoneLibrary)
          if (!cancelled) await loadWorkspace(path)
        } catch {
          if (cancelled) return
          setError('无法打开本机笔记库')
          setLoading(false)
        }
        return
      }
      const remembered = localStorage.getItem(LAST_VAULT_KEY)
      if (remembered) {
        try {
          const ws = await loadWorkspaceApi(remembered)
          if (cancelled) return
          setVaultPath(ws.vaultPath)
          setNotes(sortNotes(ws.notes))
          setLabels(ws.labels)
          setLoading(false)
          return
        } catch {
          if (cancelled) return
          localStorage.removeItem(LAST_VAULT_KEY)
        }
      }

      try {
        const defaultVault = await getDefaultVault()
        if (!cancelled) {
          await loadWorkspace(defaultVault)
        }
      } catch (err) {
        if (!cancelled) {
          console.error(err)
          setError(err instanceof Error ? err.message : '初始化默认笔记库失败')
          setLoading(false)
        }
      }
    }
    void bootstrap()
    return () => {
      cancelled = true
    }
  }, [loadWorkspace, phoneLibrary])

  const refreshWorkspace = useCallback(async () => {
    if (!vaultPath) return
    await loadWorkspace(vaultPath)
  }, [loadWorkspace, vaultPath])

  const openVault = useCallback(async () => {
    const selected = await pickVaultFolder()
    if (selected) {
      setLoading(true)
      await loadWorkspace(selected)
    }
  }, [loadWorkspace])

  const upsertNote = useCallback(
    async (payload: SaveNotePayload): Promise<Note | null> => {
      if (!vaultPath) {
        setError('笔记库尚未就绪，请稍后重试')
        return null
      }
      setError(null)
      try {
        const normalizedPayload: SaveNotePayload = {
          ...payload,
          order: payload.order !== undefined ? payload.order : payload.path ? undefined : -Date.now(),
        }
        const saved = await saveNote(vaultPath, normalizedPayload)
        setNotes((prev) => {
          const exists = prev.some((n) => n.path === saved.path || n.id === saved.id)
          const next = exists
            ? prev.map((n) => (n.path === saved.path || n.id === saved.id ? saved : n))
            : [saved, ...prev]
          return sortNotes(next)
        })
        if (saved.labels.length > 0) {
          setLabels((prev) => {
            const set = new Set(prev)
            let changed = false
            for (const label of saved.labels) {
              if (!set.has(label)) {
                set.add(label)
                changed = true
              }
            }
            return changed ? Array.from(set) : prev
          })
        }
        return saved
      } catch (err) {
        console.error(err)
        setError(err instanceof Error ? err.message : '保存记事失败')
        return null
      }
    },
    [vaultPath],
  )

  const patchNote = useCallback(
    async (note: Note, patch: Partial<SaveNotePayload>) => {
      return upsertNote({
        id: note.id,
        path: note.path,
        title: patch.title ?? note.title,
        content: patch.content ?? note.content,
        color: patch.color ?? note.color,
        pinned: patch.pinned ?? note.pinned,
        archived: patch.archived ?? note.archived,
        trashed: patch.trashed ?? note.trashed,
        isChecklist: patch.isChecklist ?? note.isChecklist,
        labels: patch.labels ?? note.labels,
        reminder: patch.reminder !== undefined ? patch.reminder : note.reminder,
        images: patch.images ?? note.images,
        order: patch.order !== undefined ? patch.order : note.order ?? null,
        createdAt: note.createdAt,
      })
    },
    [upsertNote],
  )

  const moveNoteOrder = useCallback(
    async (noteId: string, direction: -1 | 1, sectionNotes: Note[]) => {
      if (sectionNotes.some((item) => item.trashed)) return
      const idx = sectionNotes.findIndex((n) => n.id === noteId)
      const targetIdx = idx + direction
      if (idx === -1 || targetIdx < 0 || targetIdx >= sectionNotes.length) return

      const reordered = [...sectionNotes]
      const [moved] = reordered.splice(idx, 1)
      reordered.splice(targetIdx, 0, moved)

      const updates: Array<{ note: Note; nextOrder: number }> = []
      reordered.forEach((item, pos) => {
        const nextOrder = (pos + 1) * 100
        if (item.order !== nextOrder) {
          updates.push({ note: item, nextOrder })
        }
      })

      await Promise.all(
        updates.map(({ note, nextOrder }) => patchNote(note, { order: nextOrder })),
      )
    },
    [patchNote],
  )

  const toggleArchive = useCallback(
    async (note: Note) => {
      const nextArchived = !note.archived
      const prevState = { archived: note.archived, pinned: note.pinned, trashed: note.trashed }
      const saved = await patchNote(note, {
        archived: nextArchived,
        pinned: nextArchived ? false : note.pinned,
        trashed: false,
      })
      if (!saved) return false
      showToast(nextArchived ? '记事已归档' : '已取消归档记事', () => {
        const latest = notesRef.current.find((item) => item.id === note.id) ?? note
        void patchNote(latest, prevState)
      })
      return true
    },
    [patchNote, showToast],
  )

  const moveToTrash = useCallback(
    async (note: Note) => {
      const prevPinned = note.pinned
      const saved = await patchNote(note, { trashed: true, pinned: false })
      if (!saved) return false
      if (activeNoteId === note.id) setActiveNoteId(null)
      showToast('记事已移至回收站', () => {
        const latest = notesRef.current.find((item) => item.id === note.id) ?? note
        void patchNote(latest, { trashed: false, pinned: prevPinned })
      })
      return true
    },
    [activeNoteId, patchNote, showToast],
  )

  const restoreFromTrash = useCallback(
    async (note: Note) => {
      const saved = await patchNote(note, { trashed: false })
      if (!saved) return false
      showToast('已还原记事')
      return true
    },
    [patchNote, showToast],
  )

  const deleteForever = useCallback(
    async (note: Note) => {
      if (!vaultPath) return
      try {
        await deleteNoteForever(vaultPath, note.path)
        setNotes((prev) => prev.filter((n) => n.id !== note.id))
        if (activeNoteId === note.id) setActiveNoteId(null)
        showToast('已永久删除记事')
      } catch (err) {
        console.error(err)
        setError(err instanceof Error ? err.message : '永久删除失败')
      }
    },
    [activeNoteId, showToast, vaultPath],
  )

  const emptyTrash = useCallback(async () => {
    if (!vaultPath) return
    try {
      await emptyTrashApi(vaultPath)
      setNotes((prev) => prev.filter((n) => !n.trashed))
      showToast('已清空回收站')
    } catch (err) {
      console.error(err)
      setError(err instanceof Error ? err.message : '清空回收站失败')
    }
  }, [showToast, vaultPath])

  const duplicateNote = useCallback(
    async (note: Note) => {
      const created = await upsertNote({
        title: note.title ? `${note.title}（副本）` : '',
        content: note.content,
        color: note.color,
        pinned: false,
        archived: false,
        trashed: false,
        isChecklist: note.isChecklist,
        labels: [...note.labels],
        reminder: note.reminder,
        images: [...note.images],
      })
      if (created) showToast('已创建记事副本')
    },
    [showToast, upsertNote],
  )

  const toggleNoteTask = useCallback(
    async (note: Note, index: number) => {
      const nextContent = toggleChecklistMarkdown(note.content, index)
      await patchNote(note, { content: nextContent })
    },
    [patchNote],
  )

  const addLabel = useCallback(
    async (name: string) => {
      if (!vaultPath) return
      const clean = name.trim()
      if (!clean || labels.includes(clean)) return
      const next = await saveLabelsApi(vaultPath, [...labels, clean])
      setLabels(next)
    },
    [labels, vaultPath],
  )

  const renameLabel = useCallback(
    async (oldName: string, newName: string) => {
      if (!vaultPath) return
      const clean = newName.trim()
      if (!clean || clean === oldName) return
      const ws = await renameLabelApi(vaultPath, oldName, clean)
      setNotes(sortNotes(ws.notes))
      setLabels(ws.labels)
      if (route.kind === 'label' && route.label === oldName) {
        setRoute({ kind: 'label', label: clean })
      }
      const previous = lastNonSearchRouteRef.current
      if (previous.kind === 'label' && previous.label === oldName) {
        lastNonSearchRouteRef.current = { kind: 'label', label: clean }
      }
      if (labelFilter === oldName) {
        setLabelFilter(clean)
      }
    },
    [labelFilter, route, setRoute, vaultPath],
  )

  const deleteLabel = useCallback(
    async (name: string) => {
      if (!vaultPath) return
      const ws = await deleteLabelApi(vaultPath, name)
      setNotes(sortNotes(ws.notes))
      setLabels(ws.labels)
      if (route.kind === 'label' && route.label === name) {
        setRoute({ kind: 'home' })
      }
      const previous = lastNonSearchRouteRef.current
      if (previous.kind === 'label' && previous.label === name) {
        lastNonSearchRouteRef.current = { kind: 'home' }
      }
      if (labelFilter === name) {
        setLabelFilter(null)
      }
    },
    [labelFilter, route, setRoute, vaultPath],
  )

  const attachImageFromFile = useCallback(
    async (file: File): Promise<string | null> => {
      if (!vaultPath) {
        setError('笔记库尚未就绪，请稍后重新添加图片')
        return null
      }
      try {
        const buffer = await file.arrayBuffer()
        return await saveNoteImage(vaultPath, file.name, new Uint8Array(buffer))
      } catch {
        setError('图片添加失败，请重新选择或粘贴图片')
        return null
      }
    },
    [vaultPath],
  )

  const toggleSelectNote = useCallback((id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    )
  }, [])

  const clearSelection = useCallback(() => setSelectedIds([]), [])

  const bulkUpdate = useCallback(
    async (updater: (note: Note) => Partial<SaveNotePayload>, message?: string, undoable = false) => {
      const targets = notes.filter((n) => selectedIds.includes(n.id) && !n.trashed)
      if (targets.length === 0) {
        setSelectedIds([])
        return
      }
      const snapshots = targets.map((n) => {
        const patch = updater(n)
        const revertPatch: Partial<SaveNotePayload> = {}
        if ('pinned' in patch) revertPatch.pinned = n.pinned
        if ('archived' in patch) revertPatch.archived = n.archived
        if ('trashed' in patch) revertPatch.trashed = n.trashed
        if ('color' in patch) revertPatch.color = n.color
        if ('labels' in patch) revertPatch.labels = [...n.labels]
        if ('reminder' in patch) revertPatch.reminder = n.reminder
        return { id: n.id, fallback: n, patch, revertPatch }
      })
      const results = await Promise.all(snapshots.map(({ fallback, patch }) => patchNote(fallback, patch)))
      const succeeded = snapshots.filter((_, i) => results[i])
      const failed = snapshots.filter((_, i) => !results[i]).map(({ id }) => id)
      setSelectedIds((ids) => ids.filter((id) => failed.includes(id)))
      if (message && succeeded.length) {
        showToast(
          failed.length ? `已更新 ${succeeded.length} 条记事，${failed.length} 条未保存` : message,
          undoable
            ? () => {
                void Promise.all(
                  succeeded.map(({ id, fallback, revertPatch }) => {
                    const latest = notesRef.current.find((item) => item.id === id) ?? fallback
                    return patchNote(latest, revertPatch)
                  }),
                )
              }
            : undefined,
        )
      }
    },
    [notes, patchNote, selectedIds, showToast],
  )

  const hasSearchCriteria = Boolean(
    searchQuery.trim() || colorFilter || labelFilter || typeFilter,
  )

  const visibleNotes = useMemo(() => {
    const keyword = searchQuery.trim().toLowerCase()

    return notes.filter((note) => {
      if (route.kind === 'search') {
        if (note.trashed) return false
        if (!hasSearchCriteria) return false
      } else if (route.kind === 'trash') {
        if (!note.trashed) return false
      } else if (route.kind === 'archive') {
        if (note.trashed || !note.archived) return false
      } else if (route.kind === 'reminders') {
        if (note.trashed || !note.reminder) return false
      } else if (route.kind === 'label') {
        if (note.trashed || !note.labels.includes(route.label)) return false
      } else {
        if (note.trashed || note.archived) return false
      }

      if (colorFilter && note.color !== colorFilter) return false
      if (labelFilter && !note.labels.includes(labelFilter)) return false
      if (typeFilter === 'reminders' && !note.reminder) return false
      if (typeFilter === 'lists' && !note.isChecklist) return false
      if (typeFilter === 'images' && note.images.length === 0) return false
      if (typeFilter === 'urls' && !noteContainsUrl(note)) return false

      if (keyword) {
        const hay = `${note.title}\n${note.content}\n${note.labels.join(' ')}`.toLowerCase()
        if (!hay.includes(keyword)) return false
      }
      return true
    })
  }, [colorFilter, hasSearchCriteria, labelFilter, notes, route, searchQuery, typeFilter])

  const activeNote = useMemo(
    () => notes.find((n) => n.id === activeNoteId) ?? null,
    [activeNoteId, notes],
  )

  const availableSearchColors = useMemo(() => {
    const set = new Set<string>()
    notes.forEach((n) => {
      if (!n.trashed) set.add(n.color || 'default')
    })
    return Array.from(set)
  }, [notes])

  return {
    vaultPath,
    isDefaultVault: vaultPath !== null && vaultPath.replace(/[\\/]+$/, '') === defaultVaultPath,
    notes,
    visibleNotes,
    labels,
    route,
    setRoute,
    enterSearchMode,
    exitSearchMode,
    clearSearch,
    theme,
    setTheme,
    viewMode,
    setViewMode,
    searchQuery,
    setSearchQuery,
    colorFilter,
    setColorFilter,
    labelFilter,
    setLabelFilter,
    typeFilter,
    setTypeFilter,
    hasSearchCriteria,
    availableSearchColors,
    selectedIds,
    toggleSelectNote,
    clearSelection,
    bulkUpdate,
    activeNote,
    setActiveNoteId,
    loading,
    syncing,
    error,
    clearError: () => setError(null),
    toast,
    showToast,
    dismissToast,
    refreshWorkspace,
    openVault,
    upsertNote,
    patchNote,
    moveNoteOrder,
    toggleArchive,
    moveToTrash,
    restoreFromTrash,
    deleteForever,
    emptyTrash,
    duplicateNote,
    toggleNoteTask,
    addLabel,
    renameLabel,
    deleteLabel,
    attachImageFromFile,
  }
}
