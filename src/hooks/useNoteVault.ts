import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createNoteReader } from '../lib/noteReader'
import { useDirectory } from './useDirectory'
import { useCatalogSearch } from './useCatalogSearch'
import { useCloudSync } from './useCloudSync'
import { useRecovery } from './useRecovery'
import { APP_SLUG } from '../lib/brand'
import { includeLabels, replaceNotes, undoChange, type NoteChange, type UndoReceipt } from '../lib/workspace'
import { sameItems, savePayload } from '../lib/notePayload'
import { EMPTY_QUERY, moveOrders, queryNotes, sortNotes, type CardSlot, type NoteQuery, type NoteSort } from '../lib/noteQuery'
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
  loadCatalog,
  refreshCatalog,
  readNotes,
  searchCatalog,
  pickVaultFolder,
  renameLabel as renameLabelApi,
  saveNote,
  saveLabels as saveLabelsApi,
  saveNoteImage,
  toggleFullscreen,
} from '../lib/tauri'
import type {
  Note,
  NoteCatalog,
  NoteEntry,
  CatalogNote,
  AppRoute,
  AppToast,
  SaveNotePayload,
  ThemeMode,
} from '../types/note'

export interface NoteSelection {
  notes: NoteEntry[]
  pinned: boolean
  archived: boolean
  color: string | null
  labelCounts: ReadonlyMap<string, number>
}

type Target = NoteEntry | NoteSelection
const EMPTY_SELECTION: ReadonlySet<string> = new Set()
const EMPTY = { notes: [] as NoteEntry[], labels: [] as string[] }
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

async function readWorkspace(target?: string, phoneLibrary?: 'demo' | 'device', check = false): Promise<NoteCatalog> {
  if (phoneLibrary) return loadWorkspaceApi(target ?? await getPhoneVault(phoneLibrary))
  if (target) return loadCatalog(target, check)
  const remembered = localStorage.getItem(LAST_VAULT_KEY)
  if (remembered) {
    try {
      return await loadCatalog(remembered, check)
    } catch {
      if (localStorage.getItem(LAST_VAULT_KEY) === remembered) localStorage.removeItem(LAST_VAULT_KEY)
    }
  }
  return loadCatalog(await getDefaultVault(), check)
}

export function useNoteVault(phoneLibrary?: 'demo' | 'device') {
  const [snapshot, setSnapshot] = useState({ data: null as NoteCatalog | null, catalog: null as NoteCatalog | null, session: 0 })
  const latest = useRef(snapshot)
  const { data, session } = snapshot
  const vaultPath = data?.vaultPath ?? null
  const { notes, labels } = data ?? EMPTY
  const reader = useMemo(() => createNoteReader(entries => readNotes(vaultPath!, entries)), [vaultPath])
  const [defaultVaultPath, setDefaultVaultPath] = useState<string | null>(null)
  const [route, setRouteState] = useState<AppRoute>(() => parseHashRoute(window.location.hash))
  const lastNonSearchRouteRef = useRef<AppRoute>(
    route.kind === 'search' ? { kind: 'home' } : route,
  )

  const [sort, setSort] = useState<NoteSort>('default')
  const [query, setQuery] = useState(EMPTY_QUERY)
  const [captureId, setCaptureId] = useState<string>()
  useLayoutEffect(() => captureId ? reader.watch(captureId) : undefined, [reader, captureId])
  const [layout, setLayout] = useState(new Map<string, CardSlot>())
  const [viewMode, setViewMode] = useState<WorkspaceView>(loadInitialView)
  const [layoutScope, setLayoutScope] = useState({ session, viewMode, route, query, sort })
  if (layoutScope.session !== session || layoutScope.viewMode !== viewMode ||
      layoutScope.route !== route || layoutScope.query !== query || layoutScope.sort !== sort) {
    setLayoutScope({ session, viewMode, route, query, sort })
    setLayout(new Map())
  }
  const search = useCatalogSearch(snapshot.catalog, reader, query, searchCatalog)
  const { details: titleOrder } = useDirectory(sort === 'title' ? notes : null, reader, false)
  const results = useMemo(() => {
    const grid = !phoneLibrary && viewMode === 'grid'
    const listed = grid && captureId ? notes.filter(note => note.id !== captureId) : notes
    return queryNotes(listed, route, query, sort, grid ? layout : undefined, search.matches, titleOrder)
  }, [notes, route, query, sort, phoneLibrary, viewMode, captureId, layout, search.matches, titleOrder])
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
  const publish = useCallback((next: NoteCatalog, reloaded = false) => {
    const previous = latest.current
    const switched = next.vaultPath !== previous.data?.vaultPath
    if (switched) {
      setExternalEdits(new Map())
      setSelectedIds(EMPTY_SELECTION)
      setToast(null)
    }
    latest.current = {
      data: previous.data?.notes === next.notes ? next : { ...next, notes: sortNotes(next.notes) },
      catalog: next.indexed ? (reloaded ? next : previous.catalog) : null,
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

  const reloadNotes = useCallback(async (path: string, canPublish: () => boolean = () => true, paths?: string[]) => {
    let current = currentWorkspace()
    let workspace: NoteCatalog
    const changed: string[] = []
    // A save can finish between requesting the snapshot and receiving it.
    // Never publish the older copy over its receipt or over a new input.
    for (;;) {
      if (path !== current?.vaultPath) return
      const entries = current.indexed && paths && await refreshCatalog(path, paths)
      workspace = entries ? {
        ...current,
        notes: replaceNotes(current.notes, entries),
        labels: includeLabels(current.labels, entries.flatMap(note => note.labels)),
      } : await readWorkspace(path, phoneLibrary, true)
      if (!canPublish()) return
      const known = new Map(current.notes.map(n => [n.path, n]))
      changed.length = 0
      for (const [i, note] of workspace.notes.entries()) {
        const previous = known.get(note.path)
        if (note === previous || !previous) continue
        if (previous.id !== note.id || previous.revision !== note.revision) {
          // Publish the version and its verified body together. Otherwise
          // the editor could write old text under the new disk revision.
          const body = reader.readOpen(note)
          if (body) {
            try {
              workspace.notes[i] = await body
            } catch {
              // Keep one unreadable file from aborting the rest of the refresh.
              workspace.notes[i] = previous
              continue
            }
          }
          changed.push(note.id)
        } else if (!('content' in note)) {
          if ('content' in previous) reader.remember(note, previous)
          else workspace.notes[i] = previous
        }
      }
      if (!canPublish()) return
      if (current === currentWorkspace()) break
      current = currentWorkspace()
    }
    if (changed.length) setExternalEdits(previous => {
      const next = new Map(previous)
      for (const id of changed) next.set(id, (next.get(id) ?? 0) + 1)
      return next
    })
    if (workspace.indexed && !current.cached && current.indexed &&
      sameItems(workspace.labels, current.labels) &&
      workspace.notes.length === current.notes.length && workspace.notes.every((note, i) => note === current.notes[i])) return
    publish(workspace, true)
  }, [currentWorkspace, publish, reader, phoneLibrary])
  const cloud = useCloudSync(phoneLibrary === 'demo' ? null : cloudApi, vaultPath, reloadNotes, showToast, !!phoneLibrary)
  const { localChange, checkFiles } = cloud
  useEffect(() => {
    if (snapshot.catalog?.cached) checkFiles()
  }, [snapshot.catalog, checkFiles])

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

  const loadRequest = useRef<Promise<NoteCatalog> | null>(null)
  const loadWorkspace = useCallback(async (target?: string, refresh = false) => {
    const request = readWorkspace(target, phoneLibrary, refresh)
    loadRequest.current = request
    try {
      const workspace = await request
      if (request !== loadRequest.current) return false
      publish(workspace, true)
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

  const writeNote = useCallback(
    async (note: SaveNotePayload | CatalogNote, patch?: Partial<SaveNotePayload>,
      onFailure?: (message: string) => void): Promise<Note | null> => {
      if (!vaultPath) return null
      try {
        const original = 'content' in note ? note : await reader.read(note)
        if (!currentWorkspace()) return null
        return await saveNote(vaultPath, savePayload(original, patch))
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
    [currentWorkspace, vaultPath, reader],
  )

  const applyWrites = useCallback((saved: Note[]) => {
    const current = currentWorkspace()
    if (!current || !saved.length) return
    localChange(...(current.indexed ? saved.map(note => note.path) : []))
    publish({
      ...current,
      notes: replaceNotes(current.notes, saved),
      labels: includeLabels(current.labels, saved.flatMap(note => note.labels)),
    })
  }, [currentWorkspace, localChange, publish])

  const upsertNote = useCallback(async (...args: Parameters<typeof writeNote>) => {
    const saved = await writeNote(...args)
    if (saved) applyWrites([saved])
    return saved
  }, [writeNote, applyWrites])

  // Keep multi-select, ordering and undo on the same bounded write path.
  // Only metadata is needed to compare and undo a successful batch.
  const writeChanges = useCallback(async (changes: Map<NoteEntry, Partial<SaveNotePayload>>) => {
    const tasks = [...changes]
    const applied: { before: NoteEntry, saved: UndoReceipt }[] = []
    const failed = new Set<string>()
    for (let i = 0; i < tasks.length && currentWorkspace(); i += 16) {
      const group = tasks.slice(i, i + 16)
      const receipts = await Promise.all(group.map(([before, patch]) => writeNote(before, patch)))
      receipts.forEach((receipt, j) => {
        const [before] = group[j]
        if (!receipt) return failed.add(before.id)
        const { id, path, createdAt, pinned, archived, trashed, labels, color } = receipt
        applied.push({ before, saved: { id, path, createdAt, pinned, archived, trashed, labels, color } })
      })
      applyWrites(receipts.filter(note => note != null))
    }
    return { applied, failed }
  }, [writeNote, currentWorkspace, applyWrites])

  const recovery = useRecovery(phoneLibrary && vaultPath ? `ios-${phoneLibrary}` : vaultPath,
    currentWorkspace, upsertNote, showToast, reader)

  async function moveNoteOrder(id: string, direction: -1 | 1) {
    if (route.kind === 'trash' || sort !== 'default') return
    const section = [results.pinnedNotes, results.otherNotes, results.archivedSearchNotes]
      .find(group => group.some(note => note.id === id))
    if (!section) return
    const orders = moveOrders(section, section.findIndex(note => note.id === id), direction)
    if (!orders.size) return
    setLayout(new Map())
    await writeChanges(new Map([...orders].map(([note, order]) => [note, { order }])))
  }

  const restoreFromTrash = useCallback(
    async (note: NoteEntry) => {
      const saved = await upsertNote(note, { trashed: false })
      if (saved) showToast('已还原')
    },
    [upsertNote, showToast],
  )

  const deleteForever = useCallback(
    async (note: NoteEntry) => {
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

  const emptyTrash = useCallback(async (targets: NoteEntry[]) => {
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
    if (before.indexed) await reloadNotes(before.vaultPath)
    else publish(workspace)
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

  const selectable = useCallback((note: NoteEntry) => !note.trashed, [])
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
  const selectOnly = useCallback((note: NoteEntry) => {
    if (selectable(note)) setSelectedIds(new Set([note.id]))
  }, [selectable])
  const toggleSelectNote = useCallback((note: NoteEntry) => {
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
    target: Target, patch: NoteChange | ((note: NoteEntry) => NoteChange | null), message?: string,
    keepSelection = false,
  ) => {
    const batch = 'notes' in target
    const targets = batch ? target.notes : [target]
    if (!targets.length || targets.some(note => note.trashed)) return
    const changes = new Map<NoteEntry, NoteChange>()
    for (const note of targets) {
      const change = typeof patch === 'function' ? patch(note) : patch
      if (change) changes.set(note, change)
    }
    const { applied, failed } = await writeChanges(changes)
    if (!currentWorkspace()) return
    if (batch && (!keepSelection || failed.size)) {
      setSelectedIds(previous => {
        const remaining = new Set(previous)
        for (const note of targets) if (!failed.has(note.id)) remaining.delete(note.id)
        return remaining
      })
    }
    if (!message || (!batch && !applied.length)) return
    const undo = () => {
      const byPath = new Map(currentWorkspace()?.notes.map(note => [note.path, note]))
      const revert = new Map<NoteEntry, NoteChange>()
      for (const { before, saved } of applied) {
        const current = byPath.get(saved.path)
        if (!current) continue
        const patch = undoChange(before, saved, current)
        if (patch) revert.set(current, patch)
      }
      void writeChanges(revert)
    }
    showToast(failed.size ? `已更新 ${applied.length} 条，${failed.size} 条失败并保留选中` : message,
      applied.length ? undo : undefined)
  }, [currentWorkspace, showToast, writeChanges])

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
    reader, searching: search.pending, searchError: search.error,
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
