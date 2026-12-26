import { useInteractionFeedback } from './hooks/useInteractionFeedback'
import { Button } from './components/ui/button'
import { PaneEdge } from './components/PaneEdge'
import { Archive, Bell, Search, Tag, Trash2, X } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { CloudDialog } from './components/CloudDialog'
import { ConfirmDialog, ShortcutsModal } from './components/ConfirmDialog'
import { EditLabelsModal } from './components/EditLabelsModal'
import { NoteIndex } from './components/NoteIndex'
import { DraftRail } from './components/DraftRail'
import { NoteCard } from './components/NoteCard'
import { NoteComposer, type NoteComposerHandle } from './components/NoteComposer'
import { AppHeader } from './components/AppHeader'
import { NoteModal } from './components/NoteModal'
import { useSidebar } from './hooks/useSidebar'
import { AppSidebar } from './components/AppSidebar'
import { CardGrid } from './components/CardGrid'
import { blankCard } from './hooks/useCardDrafts'
import { hasCardContent, isReminderOverdue } from './lib/notes'
import { useNoteVault, type WorkspaceView } from './hooks/useNoteVault'
import { APP_NAME } from './lib/brand'
import { hasPrimaryModifier, isComposing, isEditableTarget } from './lib/shortcuts'
import type { Note } from './types/note'

export function App() {
  const feedback = useInteractionFeedback()
  const sidebar = useSidebar('sidebar')
  const indexPane = useSidebar('index', sidebar.occupied)
  const [editLabelsOpen, setEditLabelsOpen] = useState(false)
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  const [cloudOpen, setCloudOpen] = useState(false)
  const [confirmEmptyTrash, setConfirmEmptyTrash] = useState<Note[] | null>(null)
  const [pendingDeleteForever, setPendingDeleteForever] = useState<Note | null>(null)
  const [focusedNoteId, setFocusedNoteId] = useState<string | null>(null)

  const [readingPath, setReadingPath] = useState<string | null>(null)
  const [readerVersion, setReaderVersion] = useState(0)
  const mainRef = useRef<HTMLDivElement>(null)
  const composerRef = useRef<NoteComposerHandle>(null)

  const {
    vaultPath,
    toggleWindowFullscreen,
    isDefaultVault,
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
    toggleSelectNote,
    clearSelection,
    bulkUpdate,
    cloud, externalEdits, drafts, notes, sort, setSort, toastAction, attachFile,
    loading,
    syncing,
    error,
    clearError,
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
  } = useNoteVault()

  const [expandedPaths, setExpandedPaths] = useState(new Set<string>())
  const [fullscreen, setFullscreen] = useState(false)
  const [compact, setCompact] = useState(false)
  const [discard, setDiscard] = useState(false)
  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [session, setSession] = useState({ id: 0, focusRail: false })
  const [newDocument, setNewDocument] = useState<Note | null>(null)
  const split = viewMode === 'split'
  const busy = saving || uploading
  const searching = hasSearchCriteria && (route.kind === 'home' || route.kind === 'search')
  const canCreate = route.kind !== 'trash' && route.kind !== 'archive'
  const toggleCard = useCallback((path: string) => {
    setExpandedPaths(old => {
      const next = new Set(old)
      if (next.has(path)) next.delete(path)
      else next.add(path)
      return next
    })
  }, [])

  const scope = JSON.stringify([vaultPath, route])
  const [lastScope, setLastScope] = useState(scope)
  if (lastScope !== scope) {
    setLastScope(scope)
    setNewDocument(null)
    setReadingPath(null)
    setFocusedNoteId(null)
    setFullscreen(false)
    setCompact(false)
    setExpandedPaths(new Set())
  }

  const filters = JSON.stringify([searchQuery, typeFilter, colorFilter, labelFilter])
  const [lastFilters, setLastFilters] = useState(filters)
  if (filters !== lastFilters) {
    setLastFilters(filters)
    setFullscreen(false)
    setCompact(hasSearchCriteria)
    setFocusedNoteId(null)
  }

  useLayoutEffect(() => {
    if (mainRef.current) mainRef.current.scrollTop = 0
  }, [scope, filters])

  const enterSearchMode = useCallback(() => {
    setFullscreen(false)
    clearSelection()
    setFocusedNoteId(null)
    requestAnimationFrame(() => document.getElementById('cn-global-search-input')?.focus())
  }, [clearSelection])

  const changeView = (view: WorkspaceView) => {
    if (busy || view === viewMode) return
    if (view === 'split' && drafts.current.path) setReadingPath(drafts.current.path)
    setViewMode(view)
    setNewDocument(null)
    setFocusedNoteId(null)
    setFullscreen(false)
  }

  const openDocument = (note: Note) => {
    if (busy) return
    setNewDocument(null)
    setReadingPath(note.path)
    setFocusedNoteId(null)
  }

  const pinnedNotes = useMemo(() => route.kind === 'trash' || searching
    ? [] : visibleNotes.filter(n => n.pinned), [route.kind, searching, visibleNotes])
  const otherNotes = useMemo(() => {
    if (route.kind === 'trash') return visibleNotes
    return visibleNotes.filter(n => searching ? !n.archived : !n.pinned)
  }, [route.kind, searching, visibleNotes])
  const archivedSearchNotes = useMemo(() =>
    searching ? visibleNotes.filter(n => n.archived) : [], [searching, visibleNotes])

  const orderedVisibleNotes = useMemo(
    () => [...pinnedNotes, ...otherNotes, ...archivedSearchNotes],
    [archivedSearchNotes, otherNotes, pinnedNotes],
  )

  const selection = useMemo(() => {
    const ids = new Set(selectedIds)
    return notes.filter(note => ids.has(note.id))
  }, [notes, selectedIds])
  const allPinned = selection.every(note => note.pinned)
  const allArchived = selection.every(note => note.archived)
  const commonColor = selection.length && selection.every(note => note.color === selection[0].color)
    ? selection[0].color : null
  const commonLabels = selection[0]?.labels.filter(label => selection.every(note => note.labels.includes(label))) ?? []
  const bulkPin = () => void bulkUpdate(() => ({ pinned: !allPinned, archived: false }),
    allPinned ? '已取消置顶' : '已置顶选中记事', true)
  const bulkArchive = () => void bulkUpdate(() => ({ archived: !allArchived, pinned: false }),
    allArchived ? '已取消归档' : '记事已归档', true)
  const bulkLabel = (label: string) => bulkUpdate(n => ({
    labels: commonLabels.includes(label)
      ? n.labels.filter(l => l !== label)
      : [...new Set([...n.labels, label])],
  }), '已更新标签', true)

  const readingNote = split
    ? newDocument ?? orderedVisibleNotes.find(note => note.path === readingPath) ?? orderedVisibleNotes[0]
    : undefined
  if (readingNote?.path && !readingPath) setReadingPath(readingNote.path)
  const draftIndex = split
    ? drafts.cards.findIndex(card => card.path && card.path === readingNote?.path && !readingNote.trashed)
    : 0
  const { draftPosition, ...draft } = drafts.cards[draftIndex] ?? drafts.current
  const hasDraft = hasCardContent(draft)
  const readDraft = () => drafts.read(draftIndex)
  const showComposer = Boolean(vaultPath) && (split ? draftIndex >= 0 :
    canCreate || (route.kind === 'archive' && drafts.cards.length > 0))
  const editorNote = showComposer ? undefined : readingNote

  const startSession = useCallback((focusRail = false) => {
    if (!focusRail && document.activeElement instanceof HTMLElement) document.activeElement.blur()
    setSession(value => ({ id: value.id + 1, focusRail }))
    setCompact(false)
    setFullscreen(false)
    setFocusedNoteId(null)
    clearSelection()
  }, [clearSelection])

  const { edit } = drafts
  const editCard = useCallback((note: Note) => {
    if (busy || note.trashed) return
    edit(note)
    startSession()
  }, [busy, edit, startSession])

  const navigateLabel = useCallback((label: string) => {
    if (!busy) setRoute({ kind: 'label', label })
  }, [busy, setRoute])

  function finishCard(blank = false) {
    drafts.finish(draftIndex, blank)
    startSession()
  }

  async function saveCard(nextBlank = false, archive?: boolean) {
    if (busy || !showComposer) return
    // ProseMirror publishes DOM edits in a mutation observer before the next microtask.
    await Promise.resolve()
    const draft = readDraft()
    if (!hasCardContent(draft)) {
      if (nextBlank) finishCard(true)
      return
    }
    const original = notes.find(n => n.path === draft.path)
    if (draft.path && (!original || original.trashed || original.id !== draft.id ||
      original.updatedAt !== draft.updatedAt || (draft.revision && draft.revision !== original.revision))) {
      showToast('原笔记已更改或不存在，已保留草稿', () => {
        drafts.activate({ ...draft, draftPosition: undefined, id: undefined, path: undefined, revision: undefined, trashed: false })
      }, '复制为新草稿')
      return
    }
    setSaving(true)
    const saved = await upsertNote({
      ...draft, revision: original?.revision, title: draft.title.trim(), archived: archive ?? draft.archived,
      pinned: archive ? false : draft.pinned,
    })
    setSaving(false)
    if (!saved) return
    finishCard(nextBlank)
    setReadingPath(saved.path)
    if (hasSearchCriteria || saved.archived || route.kind !== 'home') {
      showToast('已保存', () => {
        setRoute({ kind: saved.archived ? 'archive' : 'home' })
        requestAnimationFrame(() => {
          setReadingPath(saved.path)
          if (!split) {
            setExpandedPaths(new Set([saved.path]))
            setFocusedNoteId(saved.id)
          }
        })
      }, '查看笔记')
    }
  }

  async function createNote(checklist = false) {
    if (busy || !vaultPath) return
    await Promise.resolve()
    const target = canCreate ? route : { kind: 'home' as const }
    if (!canCreate) setRoute(target)
    if (split) {
      if (hasSearchCriteria) exitSearchMode()
      const now = Date.now()
      const doc = {
        ...blankCard(target), id: crypto.randomUUID?.() ?? 'note-' + now, fileName: '', path: '',
        isChecklist: checklist, createdAt: now, updatedAt: now,
      }
      if (!canCreate || route.kind === 'search') requestAnimationFrame(() => setNewDocument(doc))
      else setNewDocument(doc)
      clearSelection()
    } else if (checklist) {
      drafts.activate({ ...blankCard(target), isChecklist: true })
      startSession()
    } else if (showComposer && hasCardContent(readDraft())) {
      await saveCard(true)
    } else {
      if (!canCreate || drafts.cards.length) drafts.activate(blankCard(target))
      startSession()
    }
  }

  useEffect(() => {
    if (!showComposer || discard || cloudOpen || editLabelsOpen || shortcutsOpen || pendingDeleteForever || confirmEmptyTrash) return
    const handleSave = (event: KeyboardEvent) => {
      if (document.querySelector('dialog[open]')) return
      if (isComposing(event) || !hasPrimaryModifier(event) || event.shiftKey || event.altKey) return
      if (event.target instanceof Element && event.target.closest('.cn-popover, [aria-modal="true"], .cn-header-search') && event.code !== 'KeyN') return
      if (event.code === 'KeyS' || event.key === 'Enter' || (!split && event.code === 'KeyN')) {
        event.preventDefault()
        event.stopPropagation()
        if (event.repeat) return
        if (event.code === 'KeyN') void createNote()
        else void saveCard()
      }
    }
    window.addEventListener('keydown', handleSave, true)
    return () => window.removeEventListener('keydown', handleSave, true)
  })

  useEffect(() => {
    mainRef.current?.querySelector('.cn-entry[data-current="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [readingNote?.path])

  useEffect(() => {
    document.title = route.kind === 'label' ? `${route.label} · ${APP_NAME}` : APP_NAME
  }, [route])

  useEffect(() => {
    // Once the theme icons are mounted, exclude the static fallbacks from icon selection.
    document.head.querySelectorAll('link[data-default-favicon]').forEach((link) => link.remove())
  }, [])

  useEffect(() => {
    if (!focusedNoteId) return
    const el = mainRef.current?.querySelector<HTMLElement>(`[data-note-id="${CSS.escape(focusedNoteId)}"]`)
    if (!el || el.contains(document.activeElement)) return
    const target = el.querySelector<HTMLElement>('.cn-entry-content') ?? el
    target.focus({ preventScroll: true })
    target.scrollIntoView({ block: 'nearest' })
  }, [focusedNoteId])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (isComposing(event) || event.defaultPrevented || discard || cloudOpen || editLabelsOpen || confirmEmptyTrash || pendingDeleteForever ||
        document.querySelector('.cn-modal[aria-modal="true"]')) {
        return
      }

      // ⌘ + / works globally to toggle Keyboard Shortcuts help
      if (
        hasPrimaryModifier(event) &&
        !event.altKey &&
        !event.shiftKey &&
        (event.code === 'Slash' || event.key === '/')
      ) {
        event.preventDefault()
        setShortcutsOpen((prev) => !prev)
        return
      }

      if (shortcutsOpen) return
      if (event.key === 'Escape' && showComposer) {
        if (fullscreen) {
          setFullscreen(false)
          return
        }
        if (event.target instanceof HTMLElement && event.target.closest('.cn-composer-wrap')) {
          event.target.blur()
          return
        }
      }

      if (hasPrimaryModifier(event) && !event.altKey && !event.shiftKey && event.code === 'KeyN') {
        event.preventDefault()
        if (!event.repeat) void createNote()
        return
      }

      // ⌘G switches between cards and the document index.
      if (hasPrimaryModifier(event) && !event.altKey && !event.shiftKey && event.code === 'KeyG') {
        event.preventDefault()
        changeView(split ? 'grid' : 'split')
        return
      }

      if (fullscreen || document.querySelector('.cn-popover')) return

      // ⌘ + a: select all visible notes when not typing inside an editor/input
      if (
        hasPrimaryModifier(event) &&
        !event.altKey &&
        !event.shiftKey &&
        event.code === 'KeyA' &&
        !isEditableTarget(event.target)
      ) {
        if (route.kind !== 'trash' && orderedVisibleNotes.length > 0) {
          event.preventDefault()
          const allIds = orderedVisibleNotes.filter(n => !drafts.editing.has(n.path)).map(n => n.id)
          const missing = allIds.filter((id) => !selectedIds.includes(id))
          if (missing.length === 0) {
            clearSelection()
          } else {
            missing.forEach((id) => toggleSelectNote(id))
          }
        }
        return
      }

      if (hasPrimaryModifier(event) || event.altKey) return
      if (isEditableTarget(event.target)) return
      if (event.key === 'Enter' && event.target instanceof Element && event.target.closest('button, a[href]')) return

      const code = event.code
      const key = event.key

      if (key === '?') {
        event.preventDefault()
        setShortcutsOpen(true)
        return
      }

      if ((code === 'KeyC' || key === 'c' || key === 'C') && !event.shiftKey) {
        if (route.kind !== 'trash' && route.kind !== 'archive' && route.kind !== 'search') {
          event.preventDefault()
          if (split) void createNote()
          else composerRef.current?.focus()
        }
        return
      }

      if ((code === 'KeyL' || key === 'l' || key === 'L') && !event.shiftKey) {
        if (route.kind !== 'trash' && route.kind !== 'archive' && route.kind !== 'search') {
          event.preventDefault()
          void createNote(true)
        }
        return
      }

      if (key === '/' && !event.shiftKey) {
        event.preventDefault()
        enterSearchMode()
        return
      }

      if (key === 'Escape') {
        if (selectedIds.length > 0) {
          clearSelection()
        } else if (focusedNoteId) {
          setFocusedNoteId(null)
        } else if (hasSearchCriteria || route.kind === 'search') {
          exitSearchMode()
        }
        return
      }

      const cardNavigation = !split && !event.shiftKey && event.target instanceof Element &&
        event.target.matches('body, .cn-card')
      if (cardNavigation && (key === 'Home' || key === 'End') && orderedVisibleNotes.length) {
        event.preventDefault()
        setFocusedNoteId(orderedVisibleNotes[key === 'Home' ? 0 : orderedVisibleNotes.length - 1].id)
        return
      }
      const arrow = cardNavigation && (key === 'ArrowDown' || key === 'ArrowUp')
      if ((code === 'KeyJ' || code === 'KeyK' || arrow) && orderedVisibleNotes.length > 0) {
        event.preventDefault()
        const delta: -1 | 1 = code === 'KeyJ' || key === 'ArrowDown' ? 1 : -1

        // Shift + j / k: reorder focused note within its section
        if (event.shiftKey) {
          if (route.kind === 'trash' || !focusedNoteId || sort !== 'default') return
          const targetSection = pinnedNotes.some((n) => n.id === focusedNoteId)
            ? pinnedNotes
            : otherNotes.some((n) => n.id === focusedNoteId)
              ? otherNotes
              : archivedSearchNotes
          if (targetSection.some(n => drafts.editing.has(n.path))) {
            showToast('请先保存或放弃该分区正在编辑的笔记')
            return
          }
          void moveNoteOrder(focusedNoteId, delta, targetSection)
          return
        }

        // j / k: move focus between note cards
        const currentIdx = focusedNoteId
          ? orderedVisibleNotes.findIndex((n) => n.id === focusedNoteId)
          : -1
        const nextIdx =
          currentIdx === -1
            ? delta > 0
              ? 0
              : orderedVisibleNotes.length - 1
            : (currentIdx + delta + orderedVisibleNotes.length) % orderedVisibleNotes.length
        setFocusedNoteId(orderedVisibleNotes[nextIdx].id)
        return
      }

      if (key === 'Enter' && focusedNoteId) {
        event.preventDefault()
        const target = orderedVisibleNotes.find((note) => note.id === focusedNoteId)
        if (split && target) openDocument(target)
        else if (target) toggleCard(target.path)
        return
      }

      const focused = orderedVisibleNotes.find(n => n.id === focusedNoteId)
      if (focused && drafts.editing.has(focused.path) && !selectedIds.length) return
      if (code === 'KeyX' && !event.shiftKey && focusedNoteId) {
        if (route.kind !== 'trash' && focused && !drafts.editing.has(focused.path)) {
          event.preventDefault()
          toggleSelectNote(focusedNoteId)
        }
        return
      }

      if (code === 'KeyF' && !event.shiftKey && (selectedIds.length > 0 || focusedNoteId)) {
        if (route.kind === 'trash') return
        event.preventDefault()
        if (selectedIds.length > 0) {
          bulkPin()
        } else if (focusedNoteId) {
          const target = orderedVisibleNotes.find((n) => n.id === focusedNoteId)
          if (target && !target.trashed) {
            void patchNote(target, { pinned: !target.pinned, archived: false })
          }
        }
        return
      }

      if (code === 'KeyE' && !event.shiftKey && (selectedIds.length > 0 || focusedNoteId)) {
        if (route.kind === 'trash') return
        event.preventDefault()
        if (selectedIds.length > 0) {
          bulkArchive()
        } else if (focusedNoteId) {
          const target = orderedVisibleNotes.find((n) => n.id === focusedNoteId)
          if (target && !target.trashed) void toggleArchive(target)
        }
        return
      }

      if ((key === 'Delete' || key === 'Backspace' || key === '#') && (selectedIds.length > 0 || focusedNoteId)) {
        if (route.kind === 'trash') return
        event.preventDefault()
        if (selectedIds.length > 0) {
          void bulkUpdate(() => ({ trashed: true, pinned: false }), '记事已移至回收站', true)
        } else if (focusedNoteId) {
          const target = orderedVisibleNotes.find((n) => n.id === focusedNoteId)
          if (target && !target.trashed) void moveToTrash(target)
        }
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  })

  const handleCopyNoteText = useCallback(async (note: Note) => {
    const text = note.title ? `${note.title}\n\n${note.content}` : note.content
    if (!navigator.clipboard?.writeText) {
      showToast('当前环境无法访问剪贴板，请选中文字后手动复制')
      return
    }
    try {
      await navigator.clipboard.writeText(text)
      showToast('已复制记事内容')
    } catch {
      showToast('复制失败，请检查剪贴板权限')
    }
  }, [showToast])

  const showSectionHeaders = pinnedNotes.length > 0 && otherNotes.length > 0

  const renderSection = (sectionNotes: Note[], heading?: string) => {
    if (sectionNotes.length === 0) return null
    return (
      <section className="cn-section">
        {heading ? <div className="cn-section-heading">{heading}</div> : null}
        <CardGrid notes={sectionNotes} expandedPaths={expandedPaths} renderCard={(note) => (
          <NoteCard
            key={note.id}
            note={note}
            selected={selectedIds.includes(note.id)}
            focused={focusedNoteId === note.id}
            onFocusNote={setFocusedNoteId}
            searchQuery={searchQuery}
            allLabels={labels}
            onSelectToggle={toggleSelectNote}
            onOpen={toggleCard}
            overdue={isReminderOverdue(note.reminder)}
            onEdit={editCard}
            expanded={expandedPaths.has(note.path)}
            editing={drafts.editing.has(note.path)}
            onNavigateLabel={navigateLabel}
            onPatch={patchNote}
            onToggleTask={toggleNoteTask}
            onToggleArchive={toggleArchive}
            onMoveToTrash={moveToTrash}
            onRestore={restoreFromTrash}
            onRequestDeleteForever={setPendingDeleteForever}
            onDuplicate={duplicateNote}
            onCopyText={handleCopyNoteText}
            onCreateLabel={addLabel}
            onAttachImage={attachImageFromFile}
          />
        )} />
      </section>
    )
  }

  const emptyIcon = () => {
    if (hasSearchCriteria) return <Search size={96} strokeWidth={1.1} />
    switch (route.kind) {
      case 'reminders':
        return <Bell size={96} strokeWidth={1.1} />
      case 'archive':
        return <Archive size={96} strokeWidth={1.1} />
      case 'trash':
        return <Trash2 size={96} strokeWidth={1.1} />
      case 'label':
        return <Tag size={96} strokeWidth={1.1} />
      case 'search':
        return <Search size={96} strokeWidth={1.1} />
      default:
        return <span className="cn-empty-crow" aria-hidden="true" />
    }
  }

  const emptyText = () => {
    if (hasSearchCriteria) return '没有匹配的记事'
    switch (route.kind) {
      case 'reminders':
        return '带有即将到来提醒的记事会显示在这里'
      case 'archive':
        return '您归档的记事会显示在这里'
      case 'trash':
        return '回收站中没有任何记事'
      case 'label':
        return `尚无带有“${route.label}”标签的记事`
      default:
        if (split || compact) return '还没有笔记'
        return hasDraft ? '保存后，笔记会出现在这里' : '在上方写下第一篇笔记，点击「保存」'
    }
  }

  const composer = showComposer && (
    <NoteComposer
      key={vaultPath + ':' + session.id + ':' + (draft.path ?? draft.id ?? '')}
      ref={composerRef}
      draft={draft}
      readDraft={readDraft}
      draftPosition={draftPosition}
      places={drafts.places}
      drafts={split ? [] : drafts.cards.slice(1)}
      onChange={patch => drafts.patch(draftIndex, patch)}
      onSwitch={index => {
        drafts.activate(drafts.cards[index + 1])
        startSession()
      }}
      onDiscard={() => setDiscard(true)}
      onOpenShortcuts={() => setShortcutsOpen(true)}
      onSave={saveCard}
      saving={saving}
      compact={compact && !hasDraft && !uploading}
      onExpand={() => setCompact(false)}
      fullscreen={fullscreen}
      onFullscreen={setFullscreen}
      listPage={split}
      autoFocus={!split && !session.focusRail}
      allLabels={labels}
      onCreateLabel={addLabel}
      onAttachImage={attachImageFromFile}
      onAttachFile={file => attachFile(file, draft.path)}
      onBusyChange={setUploading}
    />
  )

  return (
    <div className="cn-app" {...feedback} style={{
      '--cn-sidebar-open': sidebar.width + 'px',
      '--cn-index-width': indexPane.width + 'px',
      '--cn-index-slot': indexPane.occupied + 'px',
    } as CSSProperties} data-sidebar-collapsed={sidebar.collapsed} data-resizing={sidebar.resizing || indexPane.resizing} data-split={split}
      onPointerDownCapture={event => {
        if (!(event.target as Element).closest('[data-note-id]')) setFocusedNoteId(null)
      }}
      onFocusCapture={event => {
        if (!event.target.closest('[data-note-id]')) setFocusedNoteId(null)
      }}>
      <link rel="icon" type="image/png" sizes="16x16" href={`/favicon-${theme}-16.png`} />
      <link rel="icon" type="image/png" sizes="32x32" href={`/favicon-${theme}-32.png`} />
      <AppHeader
        key={scope + ':' + Boolean(selectedIds.length)}
        onLeaveHeader={sidebar.leavePreview}
        onToggleWindowFullscreen={toggleWindowFullscreen}
        route={route}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        colorFilter={colorFilter}
        onColorFilterChange={setColorFilter}
        labelFilter={labelFilter}
        onLabelFilterChange={setLabelFilter}
        typeFilter={typeFilter}
        onTypeFilterChange={setTypeFilter}
        onEnterSearch={enterSearchMode}
        onExitSearch={exitSearchMode}
        viewMode={viewMode}
        onViewChange={changeView}
        sort={sort}
        onSortChange={setSort}
        availableSearchColors={availableSearchColors}
        theme={theme}
        onToggleTheme={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
        syncing={syncing}
        cloudError={cloud.error}
        onOpenCloud={() => setCloudOpen(true)}
        onRefresh={async () => {
          await refreshWorkspace()
          setReaderVersion((version) => version + 1)
        }}
        onOpenVault={() => { if (!busy && !drafts.warning) void openVault() }}
        onOpenShortcuts={() => setShortcutsOpen(true)}
        selectedCount={selectedIds.length}
        allPinned={allPinned}
        allArchived={allArchived}
        commonLabels={commonLabels}
        commonColor={commonColor}
        onClearSelection={clearSelection}
        onBulkPin={bulkPin}
        onBulkColor={(color) => void bulkUpdate(() => ({ color }), '已更新背景颜色', true)}
        onBulkToggleLabel={bulkLabel}
        onBulkCreateLabel={async label => {
          await addLabel(label)
          await bulkLabel(label)
        }}
        onBulkArchive={bulkArchive}
        onBulkTrash={() =>
          void bulkUpdate(() => ({ trashed: true, pinned: false }), '记事已移至回收站', true)
        }
        allLabels={labels}
      />

      <div className="cn-shell-body">
        <div className="cn-sidebar-slot">
          <AppSidebar
            onToggleWindowFullscreen={toggleWindowFullscreen}
            sidebar={sidebar}
            route={route}
            labels={labels}
            vaultPath={vaultPath}
            isDefaultVault={isDefaultVault}
            onNew={() => void createNote()}
            onSearch={enterSearchMode}
            onOpenVault={() => { if (!busy && !drafts.warning) void openVault() }}
            onNavigate={next => { if (!busy) setRoute(next) }}
            onOpenEditLabels={() => setEditLabelsOpen(true)}
          />
        </div>

        <div className="cn-workspace" data-page={fullscreen}
          data-index-collapsed={indexPane.collapsed} data-index-preview={indexPane.preview}
          onMouseLeave={event => indexPane.leavePreview(event.relatedTarget)}
          onWheel={event => {
            if (split || hasDraft || fullscreen || busy || event.ctrlKey || (event.target as Element).closest('.cn-popover')) return
            if (event.deltaY > 0) setCompact(true)
            if (event.deltaY < 0 && !mainRef.current?.scrollTop && !hasSearchCriteria) setCompact(false)
          }}>
          {!split && composer && (
            <div className="cn-composer-frame">
              {composer}
              {!fullscreen && drafts.cards.length > 1 && (hasDraft || !compact) && (
                <DraftRail cards={drafts.cards} key={vaultPath} onSwitch={(card, keyboard) => {
                  if (busy || card.draftPosition === draftPosition) return
                  drafts.activate(card)
                  startSession(keyboard)
                }} />
              )}
            </div>
          )}
          <main className="cn-main" ref={mainRef} inert={fullscreen}
            onScroll={event => {
              event.currentTarget.toggleAttribute('data-scrolled', event.currentTarget.scrollTop > 0)
              if (split || hasDraft || fullscreen || uploading) return
              const { scrollTop, scrollHeight, clientHeight } = event.currentTarget
              // Shrinking the editor can eliminate overflow and reset scrollTop by itself.
              if (scrollHeight > clientHeight) setCompact(scrollTop > 0 || hasSearchCriteria)
            }}>
            {route.kind === 'trash' ? (
              <div className="cn-trash-banner">
                <span>回收站中的记事会在本地目录保留，可随时还原或彻底删除。</span>
                {visibleNotes.length > 0 ? (
                  <button
                    type="button"
                    className="cn-trash-empty-btn"
                    onClick={() => setConfirmEmptyTrash(notes.filter(n => n.trashed))}
                  >
                    清空回收站
                  </button>
                ) : null}
              </div>
            ) : null}

            {loading ? (
              <div className="cn-empty-state">
                <div className="cn-empty-text">正在加载记事…</div>
              </div>
            ) : readingNote ? (
              <NoteIndex
                pane={indexPane}
                notes={orderedVisibleNotes}
                currentPath={readingNote.path}
                focusedId={focusedNoteId}
                onFocusNote={setFocusedNoteId}
                editing={drafts.editing}
                selectedIds={selectedIds}
                onOpen={openDocument}
                onToggle={toggleSelectNote}
              />
            ) : visibleNotes.length === 0 ? (
              <div className="cn-empty-state">
                <div className="cn-empty-icon" aria-hidden="true">{emptyIcon()}</div>
                <div className="cn-empty-text" role="status" title={route.kind === 'label' ? route.label : undefined}>
                  {emptyText()}
                </div>
                {hasSearchCriteria ? (
                  <Button variant="outline" size="sm" onClick={() => {
                    exitSearchMode()
                    enterSearchMode()
                  }}>清除搜索条件</Button>
                ) : canCreate && (split || compact) ? (
                  <Button size="sm" onClick={() => void createNote()}>新建笔记</Button>
                ) : null}
              </div>
            ) : searching ? (
              <div className="cn-notes-container">
                {renderSection(otherNotes, archivedSearchNotes.length > 0 ? '记事' : undefined)}
                {renderSection(archivedSearchNotes, '归档')}
              </div>
            ) : (
              <div className="cn-notes-container">
                {renderSection(pinnedNotes, showSectionHeaders ? '已固定' : undefined)}
                {renderSection(otherNotes, showSectionHeaders ? '其他' : undefined)}
              </div>
            )}
          </main>
          {readingNote && !loading && <PaneEdge pane={indexPane} />}
        </div>

        {split && composer}

        {editorNote ? (
          <NoteModal
            key={[vaultPath, editorNote.id, readerVersion, externalEdits.get(editorNote.id)].join(':')}
            embedded
            onCreate={upsertNote}
            onRecoverNew={input => {
              drafts.recoverNew(editorNote.id, input)
              if (input) showToast('创建失败，输入已保留在卡片草稿中')
              else {
                clearError()
                dismissToast()
              }
            }}
            onCreated={saved => {
              setNewDocument(prev => prev?.id === saved.id ? null : prev)
              setReadingPath(prev => newDocument?.id === saved.id ? saved.path : prev)
            }}
            note={editorNote}
            onOpenShortcuts={() => setShortcutsOpen(true)}
            allLabels={labels}
            onClose={() => setNewDocument(null)}
            onPatch={async (note, changes) => {
              const saved = await patchNote(note, changes)
              if (!saved && (changes.title !== undefined || changes.content !== undefined)) {
                const copy = { ...note, ...changes, id: undefined, path: undefined, revision: undefined, trashed: false }
                drafts.activate(copy)
                showToast('原文未写入，已将输入保留为独立草稿')
              }
              return saved
            }}
            onToggleArchive={toggleArchive}
            onMoveToTrash={moveToTrash}
            onRestore={restoreFromTrash}
            onRequestDeleteForever={setPendingDeleteForever}
            onDuplicate={duplicateNote}
            onCopyText={handleCopyNoteText}
            onCreateLabel={addLabel}
            onAttachImage={attachImageFromFile}
          />
        ) : null}
      </div>

      {discard && (
        <ConfirmDialog title="放弃修改？" message="将删除当前草稿，已保存的笔记保持不变。"
          confirmLabel="放弃修改" destructive onCancel={() => setDiscard(false)}
          onConfirm={() => { finishCard(); setDiscard(false) }} />
      )}

      {editLabelsOpen ? (
        <EditLabelsModal
          labels={labels}
          onClose={() => setEditLabelsOpen(false)}
          onCreateLabel={addLabel}
          onRenameLabel={renameLabel}
          onDeleteLabel={deleteLabel}
        />
      ) : null}

      {shortcutsOpen ? <ShortcutsModal onClose={() => setShortcutsOpen(false)} /> : null}

      {cloudOpen && vaultPath && (
        <CloudDialog key={vaultPath} vault={vaultPath} cloud={cloud} onClose={() => setCloudOpen(false)} />
      )}

      {confirmEmptyTrash ? (
        <ConfirmDialog
          title="要清空回收站吗？"
          message={`将从本地磁盘永久删除这 ${confirmEmptyTrash.length} 篇记事。${cloud.url ? '同步后也会删除云端原文和历史版本。' : ''}此操作无法撤销。`}
          confirmLabel="清空回收站"
          destructive
          onCancel={() => setConfirmEmptyTrash(null)}
          onConfirm={() => {
            void emptyTrash(confirmEmptyTrash)
            setConfirmEmptyTrash(null)
          }}
        />
      ) : null}

      {pendingDeleteForever ? (
        <ConfirmDialog
          title="要永久删除记事吗？"
          message={`将从本地磁盘永久删除“${pendingDeleteForever.title || pendingDeleteForever.fileName}”。${cloud.url ? '同步后也会删除云端原文和历史版本。' : ''}此操作无法撤销。`}
          confirmLabel="删除"
          destructive
          onCancel={() => setPendingDeleteForever(null)}
          onConfirm={() => {
            void deleteForever(pendingDeleteForever)
            setPendingDeleteForever(null)
          }}
        />
      ) : null}

      <div className="cn-feedback">
        {drafts.warning && <div className="cn-error-banner" role="alert"><span>{drafts.warning}</span></div>}
        {error && (
          <div className="cn-error-banner" role="alert">
            <span>{error}</span>
            <Button variant="ghost" size="icon-sm" aria-label="关闭错误提示" onClick={clearError}>
              <X size={14} />
            </Button>
          </div>
        )}
        {toast ? (
          <div className="cn-snackbar" role="status">
            <span>{toast.message}</span>
            <div className="cn-snackbar-actions">
              {toast.undo ? (
                <button
                  type="button"
                  className="cn-snackbar-undo"
                  onClick={() => {
                    toast.undo?.()
                    dismissToast()
                  }}
                >
                  {toastAction}
                </button>
              ) : null}
              <button
                type="button"
                className="cn-snackbar-close"
                onClick={dismissToast}
                aria-label="关闭通知"
              >
                <X size={15} />
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  )
}

export default App
