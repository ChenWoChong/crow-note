import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useCloudSync } from './useCloudSync'
import { useRecovery } from './useRecovery'
import { APP_SLUG } from '../lib/brand'
import { includeLabels, replaceNote, undoChange, type NoteChange } from '../lib/workspace'
import { savePayload } from '../lib/notePayload'
import { EMPTY_QUERY, queryNotes, sortNotes, type CardSlot, type NoteQuery, type NoteSort } from '../lib/noteQuery'
import { parseHashRoute, toHashRoute } from '../lib/notes'
import { managedLink } from '../lib/markdownIndex'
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
  ThemeMode,
} from '../types/note'

export interface NoteSelection {
  notes: Note[]
  pinned: boolean
  archived: boolean
  color: string | null
  labelCounts: ReadonlyMap<string, number>
}

type Target = Note | NoteSelection
const EMPTY_SELECTION: ReadonlySet<string> = new Set()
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

  const [sort, setSort] = useState<NoteSort>('default')
  const [query, setQuery] = useState(EMPTY_QUERY)
  const [captureId, setCaptureId] = useState<string>()
  const [layout, setLayout] = useState(new Map<string, CardSlot>())
  const [viewMode, setViewMode] = useState<WorkspaceView>(loadInitialView)
  const [layoutScope, setLayoutScope] = useState({ session, viewMode, route, query, sort })
  if (layoutScope.session !== session || layoutScope.viewMode !== viewMode ||
      layoutScope.route !== route || layoutScope.query !== query || layoutScope.sort !== sort) {
    setLayoutScope({ session, viewMode, route, query, sort })
    setLayout(new Map())
  }
  const results = useMemo(() => {
    const grid = !phoneLibrary && viewMode === 'grid'
    const listed = grid && captureId ? notes.filter(note => note.id !== captureId) : notes
    return queryNotes(listed, route, query, sort, grid ? layout : undefined)
  }, [notes, route, query, sort, phoneLibrary, viewMode, captureId, layout])
  const { visibleNotes } = results
  const [theme, setTheme] = useState<ThemeMode>(loadInitialTheme)
  const [selectedIds, setSelectedIds] = useState(EMPTY_SELECTION)
  const [loading, setLoading] = useState<'open' | 'refresh' | null>('open')
  const [failure, setFailure] = useState<{ message: string, refresh?: boolean } | null>(null)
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
      setSelectedIds(EMPTY_SELECTION)
      setToast(null)
    }
    latest.current = {
      data: previous.data?.notes === next.notes ? next : { ...next, notes: sortNotes(next.notes) },
      session: switched ? previous.session + 1 : previous.session,
    }
    setSnapshot(latest.current)
  }, [])

  const showToast = useCallback((message: string, undo?: () => void, action = '撤销') => {
    if (latest.current.session !== session) return
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current)
    }
    setToast({ id: Date.now(), message, undo, action })
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null)
    }, 5500)
  }, [session])

  const reloadNotes = useCallback(async (path: string, canPublish: () => boolean = () => true) => {
    let current = currentWorkspace()
    let workspace: NoteWorkspace
    // A save can finish between requesting the snapshot and receiving it.
    // Never publish the older copy over its receipt or over a new input.
    for (;;) {
      if (path !== current?.vaultPath) return
      workspace = await loadWorkspaceApi(path)
      if (!canPublish()) return
      if (current === currentWorkspace()) break
      current = currentWorkspace()
    }
    // Only editors whose source changed outside this window need new content.
    const known = new Map(current.notes.map(n => [n.id, n.revision]))
    const changed = workspace.notes.filter(n => known.has(n.id) && n.revision !== known.get(n.id))
    if (changed.length) setExternalEdits(previous => {
      const next = new Map(previous)
      for (const note of changed) next.set(note.id, (next.get(note.id) ?? 0) + 1)
      return next
    })
    publish(workspace)
  }, [currentWorkspace, publish])
  const cloud = useCloudSync(phoneLibrary === 'demo' ? null : cloudApi, vaultPath, reloadNotes, showToast, !!phoneLibrary)
  const { localChange } = cloud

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

  function updateQuery(patch: Partial<NoteQuery>) {
    setQuery(current => {
      const next = { ...current, ...patch }
      return next.text || next.color || next.label || next.type ? next : EMPTY_QUERY
    })
  }

  const applyRoute = useCallback((nextRoute: AppRoute) => {
    if (nextRoute.kind !== 'search') lastNonSearchRouteRef.current = nextRoute
    setQuery(EMPTY_QUERY)
    setRouteState(nextRoute)
    setSelectedIds(EMPTY_SELECTION)
  }, [])

  const setRoute = useCallback((nextRoute: AppRoute) => {
    applyRoute(nextRoute)
    const targetHash = toHashRoute(nextRoute)
    if (window.location.hash !== targetHash) {
      window.location.hash = targetHash
    }
  }, [applyRoute])

  const exitSearchMode = useCallback(() => {
    if (route.kind === 'search') setRoute(lastNonSearchRouteRef.current)
    else setQuery(EMPTY_QUERY)
  }, [route.kind, setRoute])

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
  const loadWorkspace = useCallback(async (target?: string, refresh = false) => {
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
      const message = err instanceof Error ? err.message : typeof err === 'string' ? err : ''
      setFailure({ message: message || fallback, refresh })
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
    setLayout(new Map())
    setLoading('refresh')
    setFailure(null)
    const refreshed = await loadWorkspace(vaultPath ?? undefined, true)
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
        setFailure(null)
        setLoading('open')
        await loadWorkspace(selected)
      }
    } catch {
      showToast('无法打开目录选择器，请重试')
    }
  }, [loadWorkspace, showToast])

  const upsertNote = useCallback(
    async (note: SaveNotePayload, patch?: Partial<SaveNotePayload>,
      onFailure?: (message: string) => void): Promise<Note | null> => {
      if (!vaultPath) return null
      try {
        const saved = await saveNote(vaultPath, savePayload(note, patch))
        localChange()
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
        const message = err instanceof DOMException && err.name === 'QuotaExceededError'
          ? '存储空间不足，请释放空间后重试' : String(err)
        if (onFailure) onFailure(message)
        else setFailure({ message })
        return null
      }
    },
    [currentWorkspace, localChange, publish, vaultPath],
  )

  const recovery = useRecovery(phoneLibrary && vaultPath ? `ios-${phoneLibrary}` : vaultPath,
    currentWorkspace, upsertNote, showToast)

  async function moveNoteOrder(id: string, direction: -1 | 1) {
    if (route.kind === 'trash' || sort !== 'default') return
    const section = [results.pinnedNotes, results.otherNotes, results.archivedSearchNotes]
      .find(group => group.some(note => note.id === id))
    if (!section) return
    const from = section.findIndex(note => note.id === id)
    const to = from + direction
    if (!section[to]) return
    setLayout(new Map())
    const ordered = [...section]
    ordered[from] = section[to]
    ordered[to] = section[from]
    await Promise.all(ordered.map((note, index) => {
      const order = (index + 1) * 100
      return note.order === order ? null : upsertNote(note, { order })
    }))
  }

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
        localChange()
        const current = currentWorkspace()
        if (!current) return
        publish({ ...current, notes: current.notes.filter(n => n.path !== note.path) })
        showToast('已永久删除')
      } catch (err) {
        if (!currentWorkspace()) return
        console.error(err)
        setFailure({ message: String(err) })
      }
    },
    [currentWorkspace, localChange, publish, showToast, vaultPath],
  )

  const emptyTrash = useCallback(async (targets: Note[]) => {
    if (!vaultPath) return
    try {
      await emptyTrashApi(vaultPath, targets)
      localChange()
      await reloadNotes(vaultPath)
      showToast('已清空回收站')
    } catch (err) {
      if (!currentWorkspace()) return
      console.error(err)
      setFailure({ message: String(err) })
      await reloadNotes(vaultPath).catch(() => {})
    }
  }, [currentWorkspace, localChange, reloadNotes, showToast, vaultPath])

  const addLabel = useCallback(
    async (name: string) => {
      if (!vaultPath) return
      const clean = name.trim()
      if (!clean || labels.includes(clean)) return
      const next = await saveLabelsApi(vaultPath, [...labels, clean])
      localChange()
      const current = currentWorkspace()
      if (current) publish({ ...current, labels: next })
    },
    [currentWorkspace, labels, localChange, publish, vaultPath],
  )

  async function changeLabel(name: string, replacement: string | null) {
    const before = currentWorkspace()
    const clean = replacement?.trim()
    if (!before || clean === '' || clean === name) return
    const workspace = clean
      ? await renameLabelApi(before.vaultPath, name, clean)
      : await deleteLabelApi(before.vaultPath, name)
    localChange()
    if (!currentWorkspace()) return
    publish(workspace)
    if (route.kind === 'label' && route.label === name) {
      setRoute(clean ? { kind: 'label', label: clean } : { kind: 'home' })
    }
    if (query.label === name) updateQuery({ label: clean ?? null })
  }

  const attachFile = async (file: File, path?: string) => {
    if (!vaultPath || !currentWorkspace()) return null
    try {
      const buffer = await file.arrayBuffer()
      const saved = await saveNoteImage(vaultPath, file.name, new Uint8Array(buffer), file.type)
      if (!currentWorkspace()) return null
      const href = managedLink(saved, vaultPath, path)
      if (!href) throw new Error('无法定位库内附件')
      return href
    } catch {
      if (currentWorkspace()) setFailure({ message: '添加附件失败，请检查笔记库和可用空间' })
      return null
    }
  }

  const selectable = useCallback((note: Note) => !note.trashed, [])
  const selected = selectedIds.size ? visibleNotes.filter(note => selectedIds.has(note.id) && selectable(note)) : []
  if (selected.length < selectedIds.size) setSelectedIds(new Set(selected.map(note => note.id)))
  const labelCounts = new Map<string, number>()
  for (const note of selected) {
    for (const name of new Set(note.labels)) labelCounts.set(name, (labelCounts.get(name) ?? 0) + 1)
  }
  const selection: NoteSelection = {
    notes: selected,
    pinned: selected.every(note => note.pinned),
    archived: selected.every(note => note.archived),
    color: selected.length && selected.every(note => note.color === selected[0].color) ? selected[0].color : null,
    labelCounts,
  }

  const clearSelection = useCallback(() => setSelectedIds(EMPTY_SELECTION), [])
  const selectOnly = useCallback((note: Note) => {
    if (selectable(note)) setSelectedIds(new Set([note.id]))
  }, [selectable])
  const toggleSelectNote = useCallback((note: Note) => {
    if (!selectable(note)) return
    setSelectedIds(previous => {
      const next = new Set(previous)
      if (!next.delete(note.id)) next.add(note.id)
      return next
    })
  }, [selectable])

  function selectCards(ids: ReadonlySet<string>) {
    setSelectedIds(new Set(visibleNotes.filter(note => ids.has(note.id) && selectable(note)).map(note => note.id)))
  }

  function toggleSelectAll() {
    const all = visibleNotes.filter(selectable)
    if (all.every(note => selectedIds.has(note.id))) clearSelection()
    else setSelectedIds(new Set(all.map(note => note.id)))
  }

  const changeNotes = useCallback(async (
    target: Target, patch: NoteChange | ((note: Note) => NoteChange | null), message?: string,
    keepSelection = false,
  ) => {
    const batch = 'notes' in target
    const targets = batch ? target.notes : [target]
    if (!targets.length || targets.some(note => note.trashed)) return
    const results = await Promise.all(targets.map(async before => {
      const change = typeof patch === 'function' ? patch(before) : patch
      if (!change) return undefined // Already labeled. Skip both writing and undo.
      const saved = await upsertNote(before, change)
      return saved && { before, saved }
    }))
    if (!currentWorkspace()) return
    const applied = results.filter(result => result != null)
    const failed = results.filter(result => result === null).length
    if (batch && (!keepSelection || failed)) {
      setSelectedIds(previous => {
        const remaining = new Set(previous)
        targets.forEach((note, index) => {
          if (results[index] !== null) remaining.delete(note.id)
        })
        return remaining
      })
    }
    if (!message || (!batch && !applied.length)) return
    const undo = () => {
      const byPath = new Map(currentWorkspace()?.notes.map(note => [note.path, note]))
      for (const { before, saved } of applied) {
        const current = byPath.get(saved.path)
        if (!current) continue
        const patch = undoChange(before, saved, current)
        if (patch) void upsertNote(current, patch)
      }
    }
    showToast(failed ? `已更新 ${applied.length} 条，${failed} 条失败并保留选中` : message,
      applied.length ? undo : undefined)
  }, [currentWorkspace, showToast, upsertNote])

  const togglePin = useCallback((target: Target) => {
    const message = target.pinned ? '已取消置顶' : '已置顶'
    return changeNotes(target, { pinned: !target.pinned, archived: false }, 'notes' in target ? message : undefined)
  }, [changeNotes])

  const toggleArchive = useCallback((target: Target) => {
    const archived = !target.archived
    const pinned = !('notes' in target) && !archived && target.pinned
    return changeNotes(target, { archived, pinned }, archived ? '已归档' : '已取消归档')
  }, [changeNotes])

  const moveToTrash = useCallback((target: Target) =>
    changeNotes(target, { trashed: true, pinned: false }, '已移至回收站'), [changeNotes])

  const discardEmpty = async (note: Note) => {
    await moveToTrash(note)
    return Boolean(currentWorkspace()?.notes.some(n => n.id === note.id && n.trashed))
  }

  const bulkColor = (color: string) => changeNotes(selection, { color }, '已更新背景颜色')
  const bulkLabel = (label: string) => {
    const remove = selection.labelCounts.get(label) === selected.length
    return changeNotes(selection, note => {
      if (remove) return { labels: note.labels.filter(value => value !== label) }
      return note.labels.includes(label) ? null : { labels: [...note.labels, label] }
    }, remove ? '已移除标签' : '已添加标签', true)
  }

  return {
    toggleWindowFullscreen,
    cloud, externalEdits, recovery, sort, setSort, attachFile,
    query, updateQuery, ...results, layout, setLayout, setCaptureId,
    vaultPath,
    canPickVaultFolder,
    isDefaultVault: vaultPath !== null && vaultPath.replace(/[\\/]+$/, '') === defaultVaultPath,
    notes,
    labels,
    route,
    setRoute,
    exitSearchMode,
    theme,
    setTheme,
    viewMode,
    setViewMode,
    selectedIds, selection,
    selectCards,
    toggleSelectAll,
    toggleSelectNote, selectOnly,
    clearSelection,
    bulkColor, bulkLabel,
    loading: loading === 'open',
    syncing: loading !== null,
    error: failure?.message ?? null,
    refreshFailed: failure?.refresh ?? false,
    clearError: () => { if (latest.current.session === session) setFailure(null) },
    toast,
    showToast,
    dismissToast,
    refreshWorkspace,
    openVault,
    upsertNote,
    moveNoteOrder,
    togglePin,
    toggleArchive,
    moveToTrash, discardEmpty,
    restoreFromTrash,
    deleteForever,
    emptyTrash,
    addLabel,
    changeLabel,
  }
}
