import { useInteractionFeedback } from './hooks/useInteractionFeedback'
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
import { blankCard, sameCard, type Draft } from './hooks/useCardDrafts'
import { hasCardContent, isReminderOverdue } from './lib/notes'
import { useNoteVault, type WorkspaceView } from './hooks/useNoteVault'
import { APP_NAME } from './lib/brand'
import { hasPrimaryModifier, isEditableTarget } from './lib/shortcuts'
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
  const [zoomPath, setZoomPath] = useState<string | null>(null)
  const [requestedPath, setRequestedPath] = useState<string | null>(null)
  const [openPaths, setOpenPaths] = useState(new Set<string>())
  const [compact, setCompact] = useState(false)
  const [discard, setDiscard] = useState<Draft | null>(null)
  const [savingPath, setSavingPath] = useState<string | null>(null)
  const commitLock = useRef(false)
  const [uploading, setUploading] = useState(false)
  const [session, setSession] = useState({ id: 0, focusRail: false })
  const [newDocument, setNewDocument] = useState<Note | null>(null)
  const split = viewMode === 'split'
  const busy = savingPath !== null || uploading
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
    setZoomPath(null)
    setCompact(false)
    setExpandedPaths(new Set())
    setOpenPaths(new Set())
  }

  const filters = JSON.stringify([searchQuery, typeFilter, colorFilter, labelFilter])
  const [lastFilters, setLastFilters] = useState(filters)
  if (filters !== lastFilters) {
    setLastFilters(filters)
    setZoomPath(null)
    setCompact(hasSearchCriteria)
    setFocusedNoteId(null)
  }

  useLayoutEffect(() => {
    if (mainRef.current) mainRef.current.scrollTop = 0
  }, [scope, filters])

  const enterSearchMode = useCallback(() => {
    setZoomPath(null)
    clearSelection()
    setFocusedNoteId(null)
    requestAnimationFrame(() => document.getElementById('cn-global-search-input')?.focus())
  }, [clearSelection])

  const changeView = (view: WorkspaceView) => {
    if (busy || view === viewMode) return
    setOpenPaths(new Set())
    setViewMode(view)
    setNewDocument(null)
    setFocusedNoteId(null)
    setZoomPath(null)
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

  const lockedPaths = new Set([...openPaths, ...drafts.editing])
  const selection = useMemo(() => {
    const ids = new Set(selectedIds)
    return notes.filter(note => ids.has(note.id))
  }, [notes, selectedIds])
  const allPinned = selection.every(note => note.pinned)
  const allArchived = selection.every(note => note.archived)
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
  const pendingEdit = readingNote && !readingNote.trashed && drafts.edits.has(readingNote.path)
  const [manualPath, setManualPath] = useState<string | null>(null)
  if (manualPath && manualPath !== readingNote?.path) setManualPath(null)
  if (pendingEdit && manualPath !== readingNote.path) setManualPath(readingNote.path)
  const listDraft = readingNote && !readingNote.trashed && manualPath === readingNote.path ? readingNote : undefined
  const editorNote = listDraft ? undefined : readingNote
  const hasDraft = hasCardContent(drafts.current)
  const showComposer = Boolean(vaultPath) && !split && canCreate
  const pane = useSidebar('composer', sidebar.occupied, !hasDraft && !busy)
  const wide = showComposer && pane.fits
  const collapsed = !hasDraft && !busy && (wide ? pane.collapsed : compact)
  const pageNote = zoomPath ? orderedVisibleNotes.find(note => note.path === zoomPath && !note.trashed) : undefined
  const fullscreen = zoomPath === '' ? showComposer : Boolean(pageNote)

  function startSession(focusRail = false) {
    if (!focusRail && document.activeElement instanceof HTMLElement) document.activeElement.blur()
    setSession(value => ({ id: value.id + 1, focusRail }))
    if (pane.collapsed) pane.toggle()
    setCompact(false)
    setZoomPath(null)
    setFocusedNoteId(null)
    clearSelection()
  }

  const editCard = useCallback((note: Note) => {
    if (busy || note.trashed) return
    clearSelection()
    setFocusedNoteId(null)
    setReadingPath(note.path)
    setOpenPaths(paths => new Set(paths).add(note.path))
    setZoomPath(null)
    requestAnimationFrame(() => {
      const editor = mainRef.current?.querySelector<HTMLElement>(`[data-editor="${CSS.escape(note.path)}"]`)
      editor?.scrollIntoView({ block: 'nearest' })
      if (editor && !editor.contains(document.activeElement)) {
        editor.querySelector<HTMLElement>('.ProseMirror, .cn-checklist-input, .cn-checklist-add-row input')?.focus({ preventScroll: true })
      }
    })
  }, [busy, clearSelection])

  const navigateLabel = useCallback((label: string) => {
    if (!busy) setRoute({ kind: 'label', label })
  }, [busy, setRoute])

  function closeEdit(path: string) {
    setOpenPaths(paths => {
      const next = new Set(paths)
      next.delete(path)
      return next
    })
    setManualPath(current => current === path ? null : current)
    setZoomPath(current => current === path ? null : current)
  }

  function finishCard(card: Draft) {
    drafts.finish(card)
    if (card.path) closeEdit(card.path)
    else if (!split && card.draftPosition === drafts.current.draftPosition) {
      if (pageNote) setSession(value => ({ id: value.id + 1, focusRail: false }))
      else startSession()
    }
  }

  function recoverDraft(card: Draft) {
    const copy = { ...blankCard({ kind: 'home' }), title: card.title, content: card.content,
      isChecklist: card.isChecklist, labels: card.labels, color: card.color, images: card.images, reminder: card.reminder }
    drafts.activate(copy)
    setViewMode('grid')
    if (!canCreate) setRoute({ kind: 'home' })
    startSession()
  }

  function openDraft(card: Draft) {
    if (busy) return
    clearSelection()
    setZoomPath(null)
    if (!card.path) {
      if (!canCreate) setRoute({ kind: 'home' })
      setViewMode('grid')
      drafts.activate(card)
      startSession()
      return
    }
    const note = notes.find(n => n.path === card.path && n.id === card.id && !n.trashed)
    if (!note) {
      showToast('原笔记不可用，已保留草稿', () => recoverDraft(card), '复制为新草稿')
      return
    }
    if (!orderedVisibleNotes.includes(note)) setRoute({ kind: note.archived ? 'archive' : 'home' })
    setRequestedPath(note.path)
  }

  useLayoutEffect(() => {
    if (!requestedPath) return
    const note = orderedVisibleNotes.find(n => n.path === requestedPath)
    if (!note) return
    const frame = requestAnimationFrame(() => {
      setRequestedPath(null)
      if (split) {
        setNewDocument(null)
        setReadingPath(note.path)
      } else editCard(note)
    })
    return () => cancelAnimationFrame(frame)
  }, [requestedPath, orderedVisibleNotes, split, editCard])

  async function saveCard(card: Draft) {
    if (busy || commitLock.current || !hasCardContent(card)) return
    const original = notes.find(n => n.path === card.path)
    if (card.path && (!original || original.trashed || original.id !== card.id ||
      original.updatedAt !== card.updatedAt || (card.revision && card.revision !== original.revision))) {
      showToast('原笔记已更改或不存在，已保留草稿', () => recoverDraft(card), '复制为新草稿')
      return
    }
    if (original && sameCard(card, original)) return
    const { draftPosition: _position, ...draft } = card
    commitLock.current = true
    setSavingPath(card.path ?? '')
    const saved = await upsertNote({ ...draft, revision: original?.revision, title: draft.title.trim() })
      .finally(() => {
        commitLock.current = false
        setSavingPath(null)
      })
    if (!saved) return
    finishCard(card)
    setReadingPath(saved.path)
    const hidden = hasSearchCriteria || saved.archived || route.kind !== 'home' || (!split && mainRef.current?.scrollTop)
    if (hidden) {
      showToast(card.path ? '已更新' : '已记下', () => {
        setRoute({ kind: saved.archived ? 'archive' : 'home' })
        requestAnimationFrame(() => {
          setReadingPath(saved.path)
          if (!split) setFocusedNoteId(saved.id)
        })
      }, '查看笔记')
    }
  }

  function createNote(checklist = false) {
    if (busy || !vaultPath) return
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
    } else {
      // Starting a note is navigation. It never writes the card being edited.
      drafts.activate({ ...blankCard(target), isChecklist: checklist })
      setOpenPaths(paths => new Set([...paths].filter(path => drafts.editing.has(path))))
      startSession()
    }
  }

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
      if (event.isComposing || event.defaultPrevented || discard || cloudOpen || editLabelsOpen || confirmEmptyTrash || pendingDeleteForever ||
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
      if (event.key === 'Escape' && fullscreen) {
        setZoomPath(null)
        return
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
          const allIds = orderedVisibleNotes.filter(n => !lockedPaths.has(n.path)).map(n => n.id)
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
      if (event.key === 'Enter' && event.target instanceof Element && event.target.closest('button')) return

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

      if ((code === 'KeyJ' || code === 'KeyK') && orderedVisibleNotes.length > 0) {
        event.preventDefault()
        const delta: -1 | 1 = code === 'KeyJ' ? 1 : -1

        // Shift + j / k: reorder focused note within its section
        if (event.shiftKey) {
          if (route.kind === 'trash' || !focusedNoteId || sort !== 'default') return
          const targetSection = pinnedNotes.some((n) => n.id === focusedNoteId)
            ? pinnedNotes
            : otherNotes.some((n) => n.id === focusedNoteId)
              ? otherNotes
              : archivedSearchNotes
          if (targetSection.some(n => lockedPaths.has(n.path))) {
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
        else if (target) {
          const card = mainRef.current?.querySelector(`[data-note-id="${CSS.escape(target.id)}"]`)
          if (card?.querySelector('.cn-card-toolbar [aria-expanded]')) toggleCard(target.path)
          else editCard(target)
        }
        return
      }

      const focused = orderedVisibleNotes.find(n => n.id === focusedNoteId)
      if (focused && lockedPaths.has(focused.path) && !selectedIds.length) return
      if (code === 'KeyX' && !event.shiftKey && focusedNoteId) {
        if (route.kind !== 'trash' && focused && !lockedPaths.has(focused.path)) {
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

  const handleCopyNoteText = useCallback((note: Note) => {
    const text = note.title ? `${note.title}\n\n${note.content}` : note.content
    void navigator.clipboard
      ?.writeText(text)
      .then(() => showToast('已复制记事内容'))
      .catch(() => showToast('复制失败，请检查剪贴板权限'))
  }, [showToast])

  const showSectionHeaders = pinnedNotes.length > 0 && otherNotes.length > 0

  function renderComposer(original?: Note, page = false) {
    const card: Draft = original ? drafts.edits.get(original.path) ?? original : drafts.current
    const dirty = original ? drafts.editing.has(original.path) : hasDraft
    const hidden = !original && collapsed && !page
    return (
      <NoteComposer
        key={original ? [original.path, card.revision ?? card.updatedAt].join(':') : vaultPath + ':' + session.id}
        ref={original ? undefined : composerRef}
        draft={card}
        draftPosition={card.draftPosition}
        places={drafts.places}
        dirty={dirty}
        onChange={patch => drafts.patch(original, patch)}
        onPause={() => { if (original) closeEdit(original.path) }}
        onDiscard={() => {
          if (dirty) setDiscard(card)
          else if (original) closeEdit(original.path)
        }}
        onOpenShortcuts={() => setShortcutsOpen(true)}
        onSave={() => void saveCard(card)}
        saving={savingPath === (card.path ?? '')}
        compact={hidden}
        onExpand={() => {
          if (wide && pane.collapsed) pane.toggle()
          setCompact(false)
        }}
        fullscreen={page && !split}
        onFullscreen={value => setZoomPath(value ? card.path ?? '' : null)}
        listPage={split}
        autoFocus={!split && (original ? page || (!fullscreen && readingPath === original.path) : !session.focusRail && !pageNote)}
        allLabels={labels}
        onCreateLabel={addLabel}
        onAttachImage={attachImageFromFile}
        onAttachFile={file => attachFile(file, card.path)}
        onBusyChange={setUploading}
      />
    )
  }

  const renderSection = (sectionNotes: Note[], heading?: string) => {
    if (sectionNotes.length === 0) return null
    return (
      <section className="cn-section">
        {heading ? <div className="cn-section-heading">{heading}</div> : null}
        <CardGrid notes={sectionNotes} expandedPaths={expandedPaths} renderCard={(note) =>
          pageNote === note ? <div className="cn-composer-placeholder" aria-hidden="true" /> :
          openPaths.has(note.path) && !note.trashed ? renderComposer(note) : (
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
          />
        )} />
      </section>
    )
  }

  const emptyIcon = () => {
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
        return '您添加的记事会显示在这里'
    }
  }

  return (
    <div className="cn-app" {...feedback} style={{
      '--cn-sidebar-open': sidebar.width + 'px',
      '--cn-index-width': indexPane.width + 'px',
      '--cn-compose-slot': (wide ? pane.occupied : 0) + 'px',
      '--cn-index-slot': indexPane.occupied + 'px',
    } as CSSProperties} data-sidebar-collapsed={sidebar.collapsed} data-resizing={sidebar.resizing || indexPane.resizing || pane.resizing} data-split={split}
      onPointerDownCapture={event => {
        if (!(event.target as Element).closest('[data-note-id]')) setFocusedNoteId(null)
      }}
      onFocusCapture={event => {
        const editor = event.target.closest<HTMLElement>('[data-editor]')?.dataset.editor
        if (editor && editor !== 'new') setReadingPath(editor)
        if (editor || !event.target.closest('[data-note-id]')) setFocusedNoteId(null)
      }}>
      <link rel="icon" type="image/png" sizes="16x16" href={`/favicon-${theme}-16.png`} />
      <link rel="icon" type="image/png" sizes="32x32" href={`/favicon-${theme}-32.png`} />
      <AppHeader
        drafts={drafts.pending}
        onOpenDraft={openDraft}
        onDiscardDraft={card => { if (!busy) setDiscard(card) }}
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

        <div className="cn-workspace" data-page={fullscreen} data-wide={wide && !fullscreen}
          data-index-collapsed={indexPane.collapsed} data-index-preview={indexPane.preview}
          onMouseLeave={event => indexPane.leavePreview(event.relatedTarget)}
          onWheel={event => {
            if (wide || split || hasDraft || fullscreen || busy || event.ctrlKey || (event.target as Element).closest('.cn-popover, .cn-main .cn-composer-wrap')) return
            if (event.deltaY > 0) setCompact(true)
            if (event.deltaY < 0 && !mainRef.current?.scrollTop && !hasSearchCriteria) setCompact(false)
          }}>
          {drafts.warning && <div className="cn-error-banner" role="alert">{drafts.warning}</div>}
          {error ? (
            <div className="cn-error-banner" role="alert">
              <span>{error}</span>
              <button type="button" onClick={clearError}>
                <X size={14} />
              </button>
            </div>
          ) : null}

          {showComposer && (
            <div className="cn-composer-frame" id="cn-composer" hidden={Boolean(pageNote)}
              data-collapsed={wide && collapsed}>
              {renderComposer(undefined, zoomPath === '')}
              {!fullscreen && hasDraft && drafts.newCards.length > 1 && (
                <DraftRail cards={drafts.newCards} key={vaultPath} onSwitch={(card, keyboard) => {
                  if (busy || card.draftPosition === drafts.current.draftPosition) return
                  drafts.activate(card)
                  startSession(keyboard)
                }} />
              )}
              {wide && !fullscreen && <PaneEdge pane={pane} />}
            </div>
          )}
          {pageNote && renderComposer(pageNote, true)}
          <main className="cn-main" ref={mainRef} inert={fullscreen}
            onScroll={event => {
              event.currentTarget.toggleAttribute('data-scrolled', event.currentTarget.scrollTop > 0)
              if (wide || split || hasDraft || fullscreen || uploading) return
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
                <div className="cn-empty-icon">{emptyIcon()}</div>
                <div className="cn-empty-text">{emptyText()}</div>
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

        {listDraft && renderComposer(listDraft, true)}

        {editorNote ? (
          <NoteModal
            key={[vaultPath, editorNote.id, readerVersion, externalEdits.get(editorNote.id)].join(':')}
            embedded
            onCreate={upsertNote}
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
          confirmLabel="放弃修改" destructive onCancel={() => setDiscard(null)}
          onConfirm={() => { finishCard(discard); setDiscard(null) }} />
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
  )
}

export default App
