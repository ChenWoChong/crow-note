import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useCloudSync } from './useCloudSync'
import { useCardDrafts } from './useCardDrafts'
import { APP_SLUG } from '../lib/brand'
import { includeLabels, replaceNote } from '../lib/workspace'
import { savePayload } from '../lib/notePayload'
import { noteContainsTasks } from '../lib/markdownIndex'
import { inDateRange, type DateFilter } from '../lib/noteDate'
import {
  noteContainsUrl,
  parseHashRoute,
  toHashRoute,
  toggleChecklistMarkdown,
} from '../lib/notes'
import {
  canPickVaultFolder,
  cloudApi,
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
  toggleFullscreen,
} from '../lib/tauri'
import type {
  Note,
  NoteWorkspace,
  AppRoute,
  AppToast,
  SaveNotePayload,
  SearchTypeFilter,
  ThemeMode,
} from '../types/note'

const EMPTY = { notes: [] as Note[], labels: [] as string[] }
const LAST_VAULT_KEY = `${APP_SLUG}:last-vault`
const THEME_KEY = `${APP_SLUG}:theme`
const VIEW_KEY = `${APP_SLUG}:view`
function loadInitialTheme(): ThemeMode {
  const stored = localStorage.getItem(THEME_KEY)
  if (stored === 'light' || stored === 'dark') return stored
  return 'light'
}

export type WorkspaceView = 'grid' | 'split'

function loadInitialView(): WorkspaceView {
  const stored = localStorage.getItem(VIEW_KEY)
  return stored === 'split' ? 'split' : 'grid'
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

async function readWorkspace(target?: string, phoneLibrary?: 'demo' | 'device'): Promise<NoteWorkspace> {
  if (target) return loadWorkspaceApi(target)
  if (phoneLibrary) return loadWorkspaceApi(await getPhoneVault(phoneLibrary))
  const remembered = localStorage.getItem(LAST_VAULT_KEY)
  if (remembered) {
    try {
      return await loadWorkspaceApi(remembered)
    } catch {
      if (localStorage.getItem(LAST_VAULT_KEY) === remembered) localStorage.removeItem(LAST_VAULT_KEY)
    }
  }
  return loadWorkspaceApi(await getDefaultVault())
}

export function useNoteVault(phoneLibrary?: 'demo' | 'device') {
  const [snapshot, setSnapshot] = useState({ data: null as NoteWorkspace | null, session: 0 })
  const latest = useRef(snapshot)
  const { data, session } = snapshot
  const vaultPath = data?.vaultPath ?? null
  const { notes, labels } = data ?? EMPTY
  const [defaultVaultPath, setDefaultVaultPath] = useState<string | null>(null)
  const [route, setRouteState] = useState<AppRoute>(() => parseHashRoute(window.location.hash))
  const lastNonSearchRouteRef = useRef<AppRoute>(
    route.kind === 'search' ? { kind: 'home' } : route,
  )

  // iOS may allocate a new absolute container path after an update.
  const drafts = useCardDrafts(phoneLibrary && vaultPath ? `ios-${phoneLibrary}` : vaultPath, route)
  const [sort, setSort] = useState<'default' | 'updated' | 'created' | 'title'>('default')
  const [oldestFirst, setOldestFirst] = useState(false)
  const [dateFilter, setDateFilter] = useState<DateFilter | null>(null)
  const [theme, setTheme] = useState<ThemeMode>(loadInitialTheme)
  const [viewMode, setViewMode] = useState<WorkspaceView>(loadInitialView)
  const [searchQuery, setSearchQuery] = useState('')
  const [colorFilter, setColorFilter] = useState<string | null>(null)
  const [labelFilter, setLabelFilter] = useState<string | null>(null)
  const [typeFilter, setTypeFilter] = useState<SearchTypeFilter | null>(null)
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [loading, setLoading] = useState<'open' | 'refresh' | null>('open')
  const [error, setError] = useState<string | null>(null)
  const [toast, setToast] = useState<AppToast | null>(null)

  const toastTimerRef = useRef<number | null>(null)
  const [externalEdits, setExternalEdits] = useState(new Map<string, number>())

  // Merge concurrent completions against the last published snapshot, even before React renders it.
  const currentWorkspace = useCallback(() => latest.current.session === session ? latest.current.data : null, [session])
  const publish = useCallback((next: NoteWorkspace) => {
    const previous = latest.current
    const switched = next.vaultPath !== previous.data?.vaultPath
    if (switched) {
      setExternalEdits(new Map())
      setSelectedIds([])
      setToast(null)
    }
    latest.current = {
      data: previous.data?.notes === next.notes ? next : { ...next, notes: sortNotes(next.notes) },
      session: switched ? previous.session + 1 : previous.session,
    }
    setSnapshot(latest.current)
  }, [])

  const [toastAction, setToastAction] = useState('撤销')
  const showToast = useCallback((message: string, undo?: () => void, action = '撤销') => {
    if (latest.current.session !== session) return
    setToastAction(action)
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current)
    }
    setToast({ id: Date.now(), message, undo })
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null)
    }, 5500)
  }, [session])

  const reloadNotes = useCallback(async (path: string) => {
    if (path !== currentWorkspace()?.vaultPath) return
    const workspace = await loadWorkspaceApi(path)
    const current = currentWorkspace()
    if (!current) return
    // Remount only editors whose source changed outside this window.
    const known = new Map(current.notes.map(n => [n.id, n.revision]))
    const changed = workspace.notes.filter(n => known.has(n.id) && n.revision !== known.get(n.id))
    if (changed.length) setExternalEdits(previous => {
      const next = new Map(previous)
      for (const note of changed) next.set(note.id, (next.get(note.id) ?? 0) + 1)
      return next
    })
    publish(workspace)
  }, [currentWorkspace, publish])
  const cloud = useCloudSync(cloudApi, phoneLibrary ? null : vaultPath, reloadNotes, showToast)

  const dismissToast = useCallback(() => {
    if (latest.current.session !== session) return
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current)
      toastTimerRef.current = null
    }
    setToast(null)
  }, [session])

  function toggleWindowFullscreen() {
    void toggleFullscreen().catch(() => showToast('无法切换窗口全屏'))
  }

  const clearSearch = useCallback(() => {
    setSearchQuery('')
    setDateFilter(null)
    setColorFilter(null)
    setLabelFilter(null)
    setTypeFilter(null)
  }, [])

  const applyRoute = useCallback((nextRoute: AppRoute) => {
    if (nextRoute.kind !== 'search') lastNonSearchRouteRef.current = nextRoute
    clearSearch()
    setRouteState(nextRoute)
    setSelectedIds([])
  }, [clearSearch])

  const setRoute = useCallback((nextRoute: AppRoute) => {
    applyRoute(nextRoute)
    const targetHash = toHashRoute(nextRoute)
    if (window.location.hash !== targetHash) {
      window.location.hash = targetHash
    }
  }, [applyRoute])

  const exitSearchMode = useCallback(() => {
    if (route.kind === 'search') setRoute(lastNonSearchRouteRef.current)
    else clearSearch()
  }, [clearSearch, route.kind, setRoute])

  useEffect(() => {
    if (!window.location.hash) {
      window.location.hash = toHashRoute(route)
    }
    const onHashChange = () => {
      const parsed = parseHashRoute(window.location.hash)
      if (toHashRoute(parsed) !== toHashRoute(route)) applyRoute(parsed)
    }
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

  const loadRequest = useRef<Promise<NoteWorkspace> | null>(null)
  const loadWorkspace = useCallback(async (target?: string) => {
    const request = readWorkspace(target, phoneLibrary)
    loadRequest.current = request
    try {
      const workspace = await request
      if (request !== loadRequest.current) return false
      publish(workspace)
      localStorage.setItem(LAST_VAULT_KEY, workspace.vaultPath)
      return true
    } catch (err) {
      if (request !== loadRequest.current) return false
      console.error(err)
      const fallback = phoneLibrary ? '无法打开本机笔记库' : '加载本地笔记库失败'
      setError(err instanceof Error ? err.message : fallback)
      return false
    } finally {
      if (request === loadRequest.current) {
        loadRequest.current = null
        setLoading(null)
      }
    }
  }, [phoneLibrary, publish])

  useEffect(() => {
    // Resolving the default name for Settings must never create a directory.
    void getDefaultVaultPath().then(setDefaultVaultPath).catch(() => {})
    void loadWorkspace()
    return () => { loadRequest.current = null }
  }, [loadWorkspace])

  const refreshWorkspace = useCallback(async () => {
    setLoading('refresh')
    setError(null)
    const refreshed = await loadWorkspace(vaultPath ?? undefined)
    if (refreshed && phoneLibrary) showToast('已刷新')
    return refreshed
  }, [loadWorkspace, phoneLibrary, showToast, vaultPath])

  const openVault = useCallback(async () => {
    if (!canPickVaultFolder) {
      showToast('浏览器预览仅保存在本机。请在桌面应用中切换笔记库目录。')
      return
    }
    try {
      const selected = await pickVaultFolder()
      if (selected) {
        setError(null)
        setLoading('open')
        await loadWorkspace(selected)
      }
    } catch {
      showToast('无法打开目录选择器，请重试')
    }
  }, [loadWorkspace, showToast])

  const upsertNote = useCallback(
    async (note: SaveNotePayload, patch?: Partial<SaveNotePayload>): Promise<Note | null> => {
      if (!vaultPath) return null
      try {
        const saved = await saveNote(vaultPath, savePayload(note, patch))
        const current = currentWorkspace()
        if (current) publish({
          ...current,
          notes: replaceNote(current.notes, saved),
          labels: includeLabels(current.labels, saved.labels),
        })
        return saved
      } catch (err) {
        if (!currentWorkspace()) return null
        console.error(err)
        setError(err instanceof DOMException && err.name === 'QuotaExceededError'
          ? '存储空间不足，请释放空间后重试' : String(err))
        return null
      }
    },
    [currentWorkspace, publish, vaultPath],
  )

  const moveNoteOrder = useCallback(
    async (noteId: string, direction: -1 | 1, sectionNotes: Note[]) => {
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
        updates.map(({ note, nextOrder }) => upsertNote(note, { order: nextOrder })),
      )
    },
    [upsertNote],
  )

  const toggleArchive = useCallback(
    async (note: Note) => {
      const nextArchived = !note.archived
      const prevState = { archived: note.archived, pinned: note.pinned, trashed: note.trashed }
      const saved = await upsertNote(note, {
        archived: nextArchived,
        pinned: nextArchived ? false : note.pinned,
        trashed: false,
      })
      if (!saved) return null
      showToast(nextArchived ? '已归档' : '已取消归档', () => {
        const current = currentWorkspace()?.notes.find(item => item.id === note.id)
        if (current) void upsertNote(current, prevState)
      })
      return saved
    },
    [currentWorkspace, upsertNote, showToast],
  )

  const moveToTrash = useCallback(
    async (note: Note) => {
      const prevPinned = note.pinned
      const saved = await upsertNote(note, { trashed: true, pinned: false })
      if (!saved) return null
      showToast('已移至回收站', () => {
        const current = currentWorkspace()?.notes.find(item => item.id === note.id)
        if (current) void upsertNote(current, { trashed: false, pinned: prevPinned })
      })
      return saved
    },
    [currentWorkspace, upsertNote, showToast],
  )

  const restoreFromTrash = useCallback(
    async (note: Note) => {
      const saved = await upsertNote(note, { trashed: false })
      if (saved) showToast('已还原')
    },
    [upsertNote, showToast],
  )

  const deleteForever = useCallback(
    async (note: Note) => {
      if (!vaultPath) return
      try {
        await deleteNoteForever(vaultPath, note)
        const current = currentWorkspace()
        if (!current) return
        publish({ ...current, notes: current.notes.filter(n => n.path !== note.path) })
        showToast('已永久删除')
      } catch (err) {
        if (!currentWorkspace()) return
        console.error(err)
        setError(String(err))
      }
    },
    [currentWorkspace, publish, showToast, vaultPath],
  )

  const emptyTrash = useCallback(async (targets: Note[]) => {
    if (!vaultPath) return
    try {
      await emptyTrashApi(vaultPath, targets)
      await reloadNotes(vaultPath)
      showToast('已清空回收站')
    } catch (err) {
      if (!currentWorkspace()) return
      console.error(err)
      setError(String(err))
      await reloadNotes(vaultPath).catch(() => {})
    }
  }, [currentWorkspace, reloadNotes, showToast, vaultPath])

  const toggleNoteTask = useCallback(
    async (note: Note, index: number) => {
      const nextContent = toggleChecklistMarkdown(note.content, index)
      await upsertNote(note, { content: nextContent })
    },
    [upsertNote],
  )

  const addLabel = useCallback(
    async (name: string) => {
      if (!vaultPath) return
      const clean = name.trim()
      if (!clean || labels.includes(clean)) return
      const next = await saveLabelsApi(vaultPath, [...labels, clean])
      const current = currentWorkspace()
      if (current) publish({ ...current, labels: next })
    },
    [currentWorkspace, labels, publish, vaultPath],
  )

  const renameLabel = useCallback(
    async (oldName: string, newName: string) => {
      if (!vaultPath) return
      const clean = newName.trim()
      if (!clean || clean === oldName) return
      const ws = await renameLabelApi(vaultPath, oldName, clean)
      if (!currentWorkspace()) return
      drafts.changeLabel(notes, ws.notes, oldName, clean)
      publish(ws)
      if (route.kind === 'label' && route.label === oldName) {
        setRoute({ kind: 'label', label: clean })
      }
      if (labelFilter === oldName) {
        setLabelFilter(clean)
      }
    },
    [currentWorkspace, drafts, labelFilter, notes, publish, route, setRoute, vaultPath],
  )

  const deleteLabel = useCallback(
    async (name: string) => {
      if (!vaultPath) return
      const ws = await deleteLabelApi(vaultPath, name)
      if (!currentWorkspace()) return
      drafts.changeLabel(notes, ws.notes, name)
      publish(ws)
      if (route.kind === 'label' && route.label === name) {
        setRoute({ kind: 'home' })
      }
      if (labelFilter === name) {
        setLabelFilter(null)
      }
    },
    [currentWorkspace, drafts, labelFilter, notes, publish, route, setRoute, vaultPath],
  )

  const attachImageFromFile = useCallback(
    async (file: File): Promise<string | null> => {
      if (!vaultPath) return null
      try {
        const buffer = await file.arrayBuffer()
        return await saveNoteImage(vaultPath, file.name, new Uint8Array(buffer))
      } catch {
        if (currentWorkspace()) setError('添加附件失败，请检查笔记库和可用空间')
        return null
      }
    },
    [currentWorkspace, vaultPath],
  )

  const attachFile = async (file: File, path?: string) => {
    const saved = await attachImageFromFile(file)
    if (!saved || saved.startsWith('data:') || !vaultPath) return saved
    const depth = path ? path.slice(vaultPath.length + 1).split('/').length - 1 : 0
    return '../'.repeat(depth) + saved.slice(vaultPath.length + 1).split('/').map(encodeURIComponent).join('/')
  }

  const toggleSelectNote = useCallback((id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    )
  }, [])

  const clearSelection = useCallback(() => setSelectedIds([]), [])

  const bulkUpdate = useCallback(
    async (updater: (note: Note) => Partial<SaveNotePayload>, message?: string, undoable = false) => {
      const targets = notes.filter((n) => selectedIds.includes(n.id) && !n.trashed)
      if (targets.some(note => drafts.editing.has(note.path))) {
        showToast('请先保存或放弃正在编辑的草稿')
        return
      }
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
        return { id: n.id, fallback: n, patch, revertPatch }
      })
      const results = await Promise.all(snapshots.map(({ fallback, patch }) => upsertNote(fallback, patch)))
      if (!currentWorkspace()) return
      const applied = snapshots.filter((_, index) => results[index])
      const failed = snapshots.length - applied.length
      const completed = new Set(applied.map(({ id }) => id))
      setSelectedIds(previous => previous.filter(id => !completed.has(id)))
      const feedback = failed
        ? `已更新 ${applied.length} 条，${failed} 条失败并保留选中`
        : message
      if (feedback) {
        const undo = () => {
          const byId = new Map(currentWorkspace()?.notes.map(note => [note.id, note]))
          void Promise.all(applied.map(({ id, revertPatch }) => {
            const current = byId.get(id)
            return current && upsertNote(current, revertPatch)
          }))
        }
        showToast(feedback, undoable && applied.length ? undo : undefined)
      }
    },
    [currentWorkspace, drafts.editing, notes, upsertNote, selectedIds, showToast],
  )

  const hasSearchCriteria = Boolean(
    searchQuery.trim() || dateFilter || colorFilter || labelFilter || typeFilter,
  )

  const visibleNotes = useMemo(() => {
    const keyword = searchQuery.trim().toLowerCase()

    const filtered = notes.filter((note) => {
      if (route.kind === 'search') {
        if (note.trashed) return false
        if (!hasSearchCriteria && note.archived) return false
      } else if (route.kind === 'trash') {
        if (!note.trashed) return false
      } else if (route.kind === 'archive') {
        if (note.trashed || !note.archived) return false
      } else if (route.kind === 'label') {
        if (note.trashed || !note.labels.includes(route.label)) return false
      } else {
        if (note.trashed || (note.archived && !hasSearchCriteria)) return false
      }

      if (dateFilter && !inDateRange(note.createdAt, dateFilter)) return false
      if (colorFilter && note.color !== colorFilter) return false
      if (labelFilter && !note.labels.includes(labelFilter)) return false
      if (typeFilter === 'lists' && !noteContainsTasks(note)) return false
      if (typeFilter === 'images' && note.images.length === 0) return false
      if (typeFilter === 'urls' && !noteContainsUrl(note)) return false

      if (keyword) {
        const hay = `${note.title}\n${note.content}\n${note.labels.join(' ')}`.toLowerCase()
        if (!hay.includes(keyword)) return false
      }
      return true
    })
    if (sort !== 'default') {
      filtered.sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1
        if (sort === 'created') return (b.createdAt - a.createdAt) * (oldestFirst ? -1 : 1)
        if (sort === 'updated') return (b.updatedAt - a.updatedAt) * (oldestFirst ? -1 : 1)
        return (a.title || a.content).localeCompare(b.title || b.content, 'zh')
      })
    }
    return filtered
  }, [sort, oldestFirst, dateFilter, colorFilter, hasSearchCriteria, labelFilter, notes, route, searchQuery, typeFilter])

  const selectVisibleNotes = useCallback(() => {
    setSelectedIds(visibleNotes.filter(note => !note.trashed).map(note => note.id))
  }, [visibleNotes])

  function selectCards(ids: ReadonlySet<string>) {
    setSelectedIds(visibleNotes
      .filter(note => ids.has(note.id) && !note.trashed && !drafts.editing.has(note.path))
      .map(note => note.id))
  }

  const availableSearchColors = useMemo(() => {
    const set = new Set<string>()
    notes.forEach((n) => {
      if (n.trashed === (route.kind === 'trash')) set.add(n.color || 'default')
    })
    return Array.from(set)
  }, [notes, route.kind])

  return {
    toggleWindowFullscreen,
    cloud, externalEdits, drafts, sort, setSort, toastAction, attachFile,
    oldestFirst, setOldestFirst, dateFilter, setDateFilter,
    vaultPath,
    canPickVaultFolder,
    isDefaultVault: vaultPath !== null && vaultPath.replace(/[\\/]+$/, '') === defaultVaultPath,
    notes,
    visibleNotes,
    labels,
    route,
    setRoute,
    exitSearchMode,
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
    selectCards,
    selectVisibleNotes,
    toggleSelectNote,
    clearSelection,
    bulkUpdate,
    loading: loading === 'open',
    syncing: loading !== null,
    error,
    clearError: () => { if (latest.current.session === session) setError(null) },
    toast,
    showToast,
    dismissToast,
    refreshWorkspace,
    openVault,
    upsertNote,
    moveNoteOrder,
    toggleArchive,
    moveToTrash,
    restoreFromTrash,
    deleteForever,
    emptyTrash,
    toggleNoteTask,
    addLabel,
    renameLabel,
    deleteLabel,
    attachImageFromFile,
  }
}
