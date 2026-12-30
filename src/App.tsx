import type { DocumentSnapshot } from './lib/documentMarkdown'
import { MarkdownVault } from './components/previewImageContext'
import { useInteractionFeedback } from './hooks/useInteractionFeedback'
import { Button } from './components/ui/button'
import { PaneEdge } from './components/PaneEdge'
import { Archive, ChevronUp, Search, Tag, Trash2, X } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { flushSync } from 'react-dom'
import { SettingsDialog, type SettingsPage } from './components/SettingsDialog'
import { ConfirmDialog } from './components/ConfirmDialog'
import { EditLabelsModal } from './components/EditLabelsModal'
import { NoteIndex } from './components/NoteIndex'
import { CardOverlay } from './components/CardOverlay'
import { NoteCard, PinnedSummary } from './components/NoteCard'
import { NoteComposer, type NoteComposerHandle } from './components/NoteComposer'
import { AppHeader } from './components/AppHeader'
import { NoteModal } from './components/NoteModal'
import { useSidebar } from './hooks/useSidebar'
import { AppSidebar } from './components/AppSidebar'
import { CardGrid, CardViewport } from './components/CardGrid'
import { useCardMarquee } from './hooks/useCardMarquee'
import { revealNote } from './hooks/useScrollWindow'
import { blankCard } from './hooks/useRecovery'
import { copyNoteText } from './lib/documentText'
import { asRootDraft } from './lib/markdownIndex'
import { rememberCardPosition } from './lib/noteQuery'
import { useDirectory } from './hooks/useDirectory'
import { useNoteVault, type WorkspaceView } from './hooks/useNoteVault'
import { APP_NAME } from './lib/brand'
import { formatShortcut, hasPrimaryModifier, isComposing, isEditableTarget, settingsShortcut } from './lib/shortcuts'
import { useNoteDocument } from './hooks/useNoteDocument'
import type { Note, NoteEntry } from './types/note'

export default function App() {
  const feedback = useInteractionFeedback()
  const sidebar = useSidebar('sidebar')
  const indexPane = useSidebar('index', sidebar.occupied)
  const [editLabelsOpen, setEditLabelsOpen] = useState(false)
  const [settings, setSettings] = useState<SettingsPage | null>(null)
  const [confirmEmptyTrash, setConfirmEmptyTrash] = useState<{ notes: NoteEntry[], hidden: number } | null>(null)
  const [pendingDeleteForever, setPendingDeleteForever] = useState<NoteEntry | null>(null)
  const [focusedNoteId, setFocusedNoteId] = useState<string | null>(null)

  const [readingPath, setReadingPath] = useState<string | null>(null)
  const [readerVersion, setReaderVersion] = useState(0)
  const mainRef = useRef<HTMLDivElement>(null)
  const returningToCard = useRef<string | null>(null)
  const [recentEdit, setRecentEdit] = useState<{ saved: Note, before: DocumentSnapshot } | null>(null)
  const composerRef = useRef<NoteComposerHandle>(null)

  const vault = useNoteVault()
  const {
    vaultPath,
    toggleWindowFullscreen,
    isDefaultVault,
    canPickVaultFolder,
    layout, setLayout, setCaptureId,
    labels,
    route,
    setRoute,

    exitSearchMode,
    theme,
    setTheme,
    viewMode,
    setViewMode,
    query, updateQuery,
    hasSearchCriteria,
    availableSearchColors,
    selectedIds, selection,
    selectCards,
    toggleSelectAll,
    toggleSelectNote, selectOnly,
    clearSelection,
    bulkColor, bulkLabel,
    cloud, externalEdits, recovery, notes, reader, searching, searchError, sort, setSort, attachFile,
    loading,
    syncing,
    error, refreshFailed,
    clearError,
    toast,
    showToast,
    dismissToast,
    refreshWorkspace,
    openVault,
    upsertNote,
    moveNoteOrder,
    togglePin,
    toggleArchive,
    moveToTrash,
    restoreFromTrash,
    deleteForever,
    emptyTrash,
    addLabel,
    changeLabel,
  } = vault

  const [fullscreen, setFullscreen] = useState(false)
  const [compact, setCompact] = useState(false)
  const [busy, setBusy] = useState(false)
  const [hasContent, setHasContent] = useState(false)
  const [capture, setCapture] = useState(() => blankCard(route))
  const [focusCapture, setFocusCapture] = useState(true)
  const [newDocument, setNewDocument] = useState<Note | null>(null)
  const split = viewMode === 'split'
  const [opened, setOpened] = useState<{
    note: NoteEntry, origin: DOMRect, edit: boolean, grid: Pick<typeof vault, 'visibleNotes' | 'pinnedNotes' | 'otherNotes' | 'archivedSearchNotes'>
  } | null>(null)
  const { visibleNotes, pinnedNotes, otherNotes, archivedSearchNotes } = opened?.grid ?? vault
  const overlayEntry = opened && notes.find(note => note.id === opened.note.id && note.trashed === opened.note.trashed)
  // Keep the exact clicked version until the first read is verified. Only
  // a fully loaded document can switch to later saves and external edits.
  const original = opened?.note
  const pendingRead = original && !('content' in original)
  const current = pendingRead || (overlayEntry?.revision && overlayEntry.revision === original?.revision)
    ? original : overlayEntry ?? undefined
  const { note: overlayNote, error: openError, retry: retryRead } = useNoteDocument(reader, current, true, message => {
    if (pendingRead) return
    showToast(message)
    setOpened(null)
  })
  if (opened && !overlayEntry) setOpened(null)
  else if (opened && pendingRead && overlayNote) setOpened({ ...opened, note: overlayNote })
  const canCreate = route.kind !== 'trash' && route.kind !== 'archive'
  const [foldedPin, setFoldedPin] = useState<string | null>(null)
  const singlePin = pinnedNotes.length === 1 ? pinnedNotes[0] : null
  if (foldedPin && foldedPin !== singlePin?.path) setFoldedPin(null)
  const toggleCard = useCallback((path: string, edit = false) => {
    if (path === foldedPin) {
      setFoldedPin(null)
      return
    }
    const entry = visibleNotes.find(item => item.path === path)
    const card = entry && mainRef.current?.querySelector<HTMLElement>(`[data-note-id="${CSS.escape(entry.id)}"]`)
    if (!entry || !card || busy) return
    const note = reader.peek(entry) ?? entry
    const origin = card.getBoundingClientRect()
    setOpened({ note, origin, edit, grid: { visibleNotes, pinnedNotes, otherNotes, archivedSearchNotes } })
    setReadingPath(path)
    clearSelection()
    setFocusedNoteId(null)
  }, [foldedPin, visibleNotes, busy, pinnedNotes, otherNotes, archivedSearchNotes, clearSelection, reader])

  const scope = JSON.stringify([vaultPath, route])
  const [lastScope, setLastScope] = useState(scope)
  if (lastScope !== scope) {
    setLastScope(scope)
    setRecentEdit(null)
    setNewDocument(null)
    setReadingPath(null)
    setFocusedNoteId(null)
    setFullscreen(false)
    setCompact(false)
    setFoldedPin(null)
    setOpened(null)
    setCapture(blankCard(route))
    setHasContent(false)
    setFocusCapture(true)
  }

  const [lastQuery, setLastQuery] = useState(query)
  if (query !== lastQuery) {
    setLastQuery(query)
    setFullscreen(false)
    setCompact(hasSearchCriteria)
    setFocusedNoteId(null)
  }

  useLayoutEffect(() => {
    if (mainRef.current) mainRef.current.scrollTop = 0
  }, [scope, query])

  const enterSearchMode = useCallback(() => {
    setFullscreen(false)
    clearSelection()
    setFocusedNoteId(null)
    requestAnimationFrame(() => document.getElementById('cn-global-search-input')?.focus())
  }, [clearSelection])

  const changeView = (view: WorkspaceView) => {
    if (busy || view === viewMode) return
    setViewMode(view)
    if (view === 'grid') setCapture(blankCard(route))
    setNewDocument(null)
    setFocusedNoteId(null)
    setFullscreen(false)
  }

  const openDocument = (note: NoteEntry) => {
    if (busy) return
    setNewDocument(null)
    setReadingPath(note.path)
    setFocusedNoteId(null)
  }

  const { boxRef: marqueeRef, register, onPointerDown: startMarquee, onClickCapture: preventDragClick } = useCardMarquee(
    split || fullscreen || opened || busy || loading || route.kind === 'trash' ? null : visibleNotes,
    selectedIds,
    ids => {
      setFocusedNoteId(null)
      selectCards(ids)
    },
  )
  const { titles = [] } = useDirectory(split ? visibleNotes : null, reader, true)
  const readingIndex = split && !newDocument ? Math.max(0, visibleNotes.findIndex(note => note.path === readingPath)) : -1
  const readingEntry = split ? newDocument ?? visibleNotes[readingIndex] : undefined
  const { note: readingNote, error: readError } = useNoteDocument(reader, readingEntry, true)
  if (readingNote?.path && !readingPath) setReadingPath(readingNote.path)
  const showComposer = Boolean(vaultPath) && !split && canCreate
  const trash = route.kind === 'trash' ? notes.filter(note => note.trashed) : []
  useLayoutEffect(() => {
    setCaptureId(showComposer ? capture.id : undefined)
  }, [capture.id, showComposer, setCaptureId])

  const navigateLabel = useCallback((label: string) => {
    if (!busy) setRoute({ kind: 'label', label })
  }, [busy, setRoute])

  function resetCapture(next = false, checklist = false) {
    setCapture({ ...blankCard(route), content: checklist ? '- [ ] ' : '' })
    setFullscreen(false)
    setHasContent(false)
    setFocusCapture(next)
    if (next) setCompact(false)
  }

  async function createNote(checklist = false) {
    if (busy || !vaultPath) return
    const target = canCreate ? route : { kind: 'home' as const }
    if (!canCreate) setRoute(target)
    clearSelection()
    setFocusedNoteId(null)
    if (split) {
      if (hasSearchCriteria) exitSearchMode()
      const doc = { ...blankCard(target), content: checklist ? '- [ ] ' : '' }
      if (!canCreate || route.kind === 'search') requestAnimationFrame(() => setNewDocument(doc))
      else setNewDocument(doc)
    } else {
      if (showComposer && composerRef.current && !await composerRef.current.submit('new')) return
      if (checklist || !showComposer) resetCapture(true, checklist)
    }
  }

  useEffect(() => {
    const current = mainRef.current?.querySelector<HTMLElement>('.cn-entry[data-current="true"]')
    if (current) revealNote(current)
  }, [readingNote?.path])

  useEffect(() => {
    document.title = route.kind === 'label' ? `${route.label} · ${APP_NAME}` : APP_NAME
  }, [route])

  useEffect(() => {
    // Once the theme icons are mounted, exclude the static fallbacks from icon selection.
    document.head.querySelectorAll('link[data-default-favicon]').forEach((link) => link.remove())
  }, [])

  const releaseAnchor = useRef<() => void>(undefined)
  const revealFromKeyboard = useCallback((target: HTMLElement) => {
    releaseAnchor.current?.()
    revealNote(target)
    if (!target.matches('.cn-masonry .cn-card')) return
    // Keep keyboard focus in view while previews settle, only until the
    // next input. In particular, a wheel scroll does not blur the card.
    target.dataset.keyboardAnchor = ''
    const controller = new AbortController()
    const stop = () => {
      delete target.dataset.keyboardAnchor
      controller.abort()
      releaseAnchor.current = undefined
    }
    const options = { signal: controller.signal, capture: true, passive: true }
    target.addEventListener('blur', stop, options)
    for (const type of ['wheel', 'pointerdown', 'keydown']) window.addEventListener(type, stop, options)
    releaseAnchor.current = stop
  }, [])

  useEffect(() => () => releaseAnchor.current?.(), [focusedNoteId, foldedPin])

  useEffect(() => {
    if (!focusedNoteId) return
    const returning = returningToCard.current === focusedNoteId
    returningToCard.current = null
    const el = mainRef.current?.querySelector<HTMLElement>(`[data-note-id="${CSS.escape(focusedNoteId)}"]`)
    if (!el || el.contains(document.activeElement)) return
    const target = el.querySelector<HTMLElement>('.cn-entry-content') ?? el
    target.focus({ preventScroll: true })
    // The preview is still mounting. Scrolling its empty shell loses the reading position.
    if (returning) return
    revealFromKeyboard(target)
  }, [focusedNoteId, foldedPin, revealFromKeyboard])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (isComposing(event) || event.defaultPrevented || opened || editLabelsOpen || confirmEmptyTrash || pendingDeleteForever ||
        document.querySelector('.cn-modal[aria-modal="true"]')) {
        return
      }

      if (settings) return
      const page = settingsShortcut(event)
      const command = hasPrimaryModifier(event) && !event.altKey && !event.shiftKey
      if (document.querySelector('.cn-popover, .cn-markdown-positioner')) {
        if (page || (command && (event.code === 'KeyN' || event.code === 'KeyG'))) event.preventDefault()
        return
      }
      if (page) {
        event.preventDefault()
        if (!event.repeat) setSettings(page)
        return
      }
      if (command && event.code === 'KeyN') {
        event.preventDefault()
        if (!event.repeat) void createNote()
        return
      }

      // ⌘G switches between cards and the document index.
      if (command && event.code === 'KeyG') {
        event.preventDefault()
        changeView(split ? 'grid' : 'split')
        return
      }

      if (fullscreen) return

      // A quick drag selects text in the read-only preview but leaves the card focused.
      const text = !split && !isEditableTarget(event.target) ? window.getSelection() : null
      if (text && !text.isCollapsed && (mainRef.current?.contains(text.anchorNode) || mainRef.current?.contains(text.focusNode))) {
        if (event.key === 'Escape') {
          event.preventDefault()
          text.removeAllRanges()
        }
        if (event.key === 'Backspace' || event.key === 'Delete') event.preventDefault()
        return
      }

      // ⌘ + a: select all visible notes when not typing inside an editor/input
      if (command && event.code === 'KeyA' && !isEditableTarget(event.target)) {
        if (route.kind !== 'trash' && visibleNotes.length > 0) {
          event.preventDefault()
          toggleSelectAll()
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
        setSettings('shortcuts')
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
        if (selectedIds.size > 0) {
          clearSelection()
        } else if (focusedNoteId) {
          if (event.target instanceof HTMLElement && event.target.closest('.cn-card')) event.target.blur()
          setFocusedNoteId(null)
        } else if (hasSearchCriteria || route.kind === 'search') {
          exitSearchMode()
        }
        return
      }

      const cardNavigation = !split && !event.shiftKey && event.target instanceof Element &&
        event.target.matches('body, .cn-card')
      if (!event.shiftKey && (key === 'Home' || key === 'End') && visibleNotes.length) {
        const item = event.target instanceof Element && event.target.closest<HTMLElement>('[data-note-id]')
        if (cardNavigation || (split && item && item.matches('.cn-entry'))) {
          event.preventDefault()
          const id = visibleNotes[key === 'Home' ? 0 : visibleNotes.length - 1].id
          // Scrolling away keeps focus. A second End must still bring it back.
          if (item && item.dataset.noteId === id) revealFromKeyboard(item)
          else setFocusedNoteId(id)
          return
        }
      }
      const arrow = cardNavigation && (key === 'ArrowDown' || key === 'ArrowUp')
      if ((code === 'KeyJ' || code === 'KeyK' || arrow) && visibleNotes.length > 0) {
        event.preventDefault()
        const delta: -1 | 1 = code === 'KeyJ' || key === 'ArrowDown' ? 1 : -1

        // Shift + j / k: reorder focused note within its section
        if (event.shiftKey) {
          if (focusedNoteId) void moveNoteOrder(focusedNoteId, delta)
          return
        }

        // j / k: move focus between note cards
        const currentIdx = focusedNoteId
          ? visibleNotes.findIndex((n) => n.id === focusedNoteId)
          : -1
        const nextIdx =
          currentIdx === -1
            ? delta > 0
              ? 0
              : visibleNotes.length - 1
            : (currentIdx + delta + visibleNotes.length) % visibleNotes.length
        setFocusedNoteId(visibleNotes[nextIdx].id)
        return
      }

      const focused = visibleNotes.find(note => note.id === focusedNoteId)
      if (key === 'Enter' && focused) {
        event.preventDefault()
        if (split) openDocument(focused)
        else toggleCard(focused.path, true)
        return
      }
      if (route.kind === 'trash') return
      if (key === 'F2' && !split && focused && !event.shiftKey) {
        event.preventDefault()
        toggleCard(focused.path, true)
        return
      }
      if (code === 'KeyX' && !event.shiftKey && focused) {
        event.preventDefault()
        toggleSelectNote(focused)
        return
      }

      const target = selectedIds.size ? selection : focused
      if (!target) return
      if (code === 'KeyF' && !event.shiftKey) {
        event.preventDefault()
        void togglePin(target)
      } else if (code === 'KeyE' && !event.shiftKey) {
        event.preventDefault()
        void toggleArchive(target)
      } else if (key === 'Delete' || key === 'Backspace' || key === '#') {
        event.preventDefault()
        void moveToTrash(target)
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  })

  const handleCopyNoteText = useCallback(async (entry: NoteEntry) => {
    try {
      const note = reader.peek(entry) ?? await reader.read(entry, { urgent: true })
      await copyNoteText(note, showToast)
    } catch (error) {
      showToast(String(error))
    }
  }, [reader, showToast])

  const showSectionHeaders = pinnedNotes.length > 0 && otherNotes.length > 0

  const renderSection = (sectionNotes: NoteEntry[], heading?: string) => {
    if (sectionNotes.length === 0) return null
    const pin = sectionNotes === pinnedNotes ? singlePin : null
    if (pin && foldedPin === pin.path) {
      return (
        <section aria-label="已固定">
          <PinnedSummary note={pin} selected={selectedIds.has(pin.id)}
            onSelectToggle={toggleSelectNote} onFocusNote={setFocusedNoteId} onOpen={toggleCard} />
        </section>
      )
    }
    return (
      <section className="cn-section">
        {pin ? (
          <button type="button" className="cn-section-heading cn-pin-fold" aria-expanded
            title="收起已固定的笔记" onClick={() => {
              setFocusedNoteId(pin.id)
              setFoldedPin(pin.path)
            }}>
            已固定 <ChevronUp size={14} />
          </button>
        ) : heading ? <div className="cn-section-heading">{heading}</div> : null}
        <CardGrid notes={sectionNotes} focusedId={focusedNoteId} register={register} renderCard={(note, slot) => (
          <NoteCard
            {...slot}
            reader={reader}
            note={note}
            lifted={opened?.note.id === note.id}
            selected={selectedIds.has(note.id)}
            bulkMode={selectedIds.size > 1 || (selectedIds.size === 1 && !selectedIds.has(note.id))}
            onSelectOnly={selectOnly}
            onFocusNote={setFocusedNoteId}
            searchQuery={query.text}
            allLabels={labels}
            onSelectToggle={toggleSelectNote}
            onOpen={toggleCard}
            height={layout.get(note.id)?.height}
            onNavigateLabel={navigateLabel}
            onPatch={upsertNote}
            onTogglePin={togglePin}
            onToggleArchive={toggleArchive}
            onMoveToTrash={moveToTrash}
            onRestore={restoreFromTrash}
            onRequestDeleteForever={setPendingDeleteForever}
            onCopyText={handleCopyNoteText}
            onCreateLabel={addLabel}
          />
        )} />
      </section>
    )
  }

  const emptyIcon = () => {
    if (hasSearchCriteria) return <Search size={96} strokeWidth={1.1} />
    switch (route.kind) {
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
    if (hasSearchCriteria) return '没有匹配的笔记'
    switch (route.kind) {
      case 'archive':
        return '暂无归档笔记'
      case 'trash':
        return '回收站为空'
      case 'label':
        return `尚无带有“${route.label}”标签的笔记`
      default:
        if (split || compact) return '还没有笔记'
        return '在上方写下第一篇笔记'
    }
  }

  const writingFirstNote = showComposer && hasContent && !hasSearchCriteria && !visibleNotes.length &&
    (route.kind === 'home' || route.kind === 'search')
  const composer = showComposer && (
    <NoteComposer key={capture.id} ref={composerRef} note={capture} vault={vault}
      compact={compact && !hasContent && !busy} onExpand={() => setCompact(false)}
      fullscreen={fullscreen} onFullscreen={setFullscreen}
      autoFocus={!settings && focusCapture} onContent={setHasContent}
      onAttachFile={file => attachFile(file)} onUploadChange={setBusy}
      onFinish={(saved, next) => {
        if (composerRef.current?.id !== capture.id) return
        if (saved) {
          setReadingPath(saved.path)
          if (hasSearchCriteria || saved.archived || (route.kind === 'label' && !saved.labels.includes(route.label))) {
            showToast('笔记已写入', () => {
              setRoute({ kind: saved.archived ? 'archive' : 'home' })
              requestAnimationFrame(() => setFocusedNoteId(saved.id))
            }, '查看笔记')
          }
        }
        resetCapture(next)
      }} />
  )

  const workspace = (
    <div className="cn-app" {...feedback} style={{
      '--cn-sidebar-open': sidebar.width + 'px',
      '--cn-index-width': indexPane.width + 'px',
      '--cn-index-slot': indexPane.occupied + 'px',
    } as CSSProperties} data-sidebar-collapsed={sidebar.collapsed} data-resizing={sidebar.resizing || indexPane.resizing} data-split={split}
      onDragOver={event => { if (event.dataTransfer.types.includes('Files')) event.preventDefault() }}
      onDrop={event => { if (event.dataTransfer.files.length) event.preventDefault() }}
      onPointerDownCapture={event => {
        if (!(event.target as Element).closest('[data-note-id]')) setFocusedNoteId(null)
      }}
      onFocusCapture={event => {
        if (!event.target.closest('[data-note-id]')) setFocusedNoteId(null)
      }}>
      <link rel="icon" type="image/png" sizes="16x16" href={`/favicon-${theme}-16.png`} />
      <link rel="icon" type="image/png" sizes="32x32" href={`/favicon-${theme}-32.png`} />
      <div className="cn-workspace-root" inert={!!opened}>
      <AppHeader
        key={scope + ':' + Boolean(selectedIds.size)}
        onLeaveHeader={sidebar.leavePreview}
        onToggleWindowFullscreen={toggleWindowFullscreen}
        route={route}
        query={query}
        onQueryChange={updateQuery}
        onEnterSearch={enterSearchMode}
        onExitSearch={exitSearchMode}
        onFocusResult={hasSearchCriteria && visibleNotes.length && !loading && !busy
          ? edge => setFocusedNoteId(visibleNotes[edge === 'first' ? 0 : visibleNotes.length - 1].id)
          : undefined}
        viewMode={viewMode}
        onViewChange={changeView}
        sort={sort}
        onSortChange={setSort}
        availableSearchColors={availableSearchColors}
        selection={selection}
        onClearSelection={clearSelection}
        onBulkPin={() => void togglePin(selection)}
        onBulkColor={bulkColor}
        onBulkToggleLabel={bulkLabel}
        onBulkCreateLabel={async label => {
          await addLabel(label)
          await bulkLabel(label)
        }}
        onBulkArchive={() => void toggleArchive(selection)}
        onBulkTrash={() => void moveToTrash(selection)}
        allLabels={labels}
      />

      <div className="cn-shell-body">
        <div className="cn-sidebar-slot">
          <AppSidebar
            onToggleWindowFullscreen={toggleWindowFullscreen}
            sidebar={sidebar}
            route={route}
            labels={labels}
            cloudError={cloud.error}
            onNew={vaultPath ? () => void createNote() : undefined}
            onSearch={enterSearchMode}
            onOpenSettings={() => setSettings('general')}
            onNavigate={next => { if (!busy) setRoute(next) }}
            onOpenEditLabels={() => setEditLabelsOpen(true)}
          />
        </div>

        <div className="cn-workspace" data-page={fullscreen}
          data-index-collapsed={indexPane.collapsed} data-index-preview={indexPane.preview}
          onPointerDown={startMarquee}
          onClickCapture={preventDragClick}
          onMouseLeave={event => indexPane.leavePreview(event.relatedTarget)}
          onWheel={event => {
            const history = mainRef.current
            if (!history || history.hasAttribute('data-selecting')) return
            if (split || hasContent || fullscreen || busy || event.ctrlKey || (event.target as Element).closest('.cn-popover')) return
            if (event.deltaY > 0 && visibleNotes.length && history.scrollHeight > history.clientHeight) setCompact(true)
            if (event.deltaY < 0 && !history.scrollTop && !hasSearchCriteria) setCompact(false)
          }}>
          {!split && composer && (
            <div className="cn-composer-frame">
              {composer}
            </div>
          )}
          <main className="cn-main" ref={mainRef} inert={fullscreen} data-scrollbar=""
            onScroll={event => {
              event.currentTarget.toggleAttribute('data-scrolled', event.currentTarget.scrollTop > 0)
              if (event.currentTarget.hasAttribute('data-selecting')) return
              // Replacing a long article can reset scrollTop without a user gesture.
              if (split || hasContent || fullscreen || busy || !visibleNotes.length) return
              const { scrollTop, scrollHeight, clientHeight } = event.currentTarget
              // Shrinking the editor can eliminate overflow and reset scrollTop by itself.
              if (scrollHeight <= clientHeight) return
              // Let every section measure the same pane height, even when
              // the first scroll is followed by an immediate reversal.
              const next = scrollTop > 0 || hasSearchCriteria
              if (next !== compact) flushSync(() => setCompact(next))
            }}>
            {route.kind === 'trash' ? (
              <div className="cn-trash-banner">
                <span>笔记保留在本地，可还原或永久删除。</span>
                {visibleNotes.length > 0 ? (
                  <button
                    type="button"
                    className="cn-trash-empty-btn"
                    onClick={() => setConfirmEmptyTrash({ notes: trash, hidden: trash.length - visibleNotes.length })}
                  >
                    {hasSearchCriteria ? `清空全部 ${trash.length} 篇` : '清空回收站'}
                  </button>
                ) : null}
              </div>
            ) : null}

            {loading || (!vaultPath && syncing) ? (
              <div className="cn-empty-state">
                <div className="cn-empty-text">正在加载笔记…</div>
              </div>
            ) : !vaultPath ? (
              <div className="cn-empty-state">
                <div className="cn-empty-text">无法打开笔记库</div>
                <p className="cn-vault-error" role="alert">{error || '请检查目录是否可用后重试。'}</p>
                <div className="cn-vault-actions">
                  <Button size="sm" onClick={() => void refreshWorkspace()}>重试</Button>
                  {canPickVaultFolder && <Button variant="outline" size="sm" onClick={() => void openVault()}>
                    选择笔记库
                  </Button>}
                </div>
              </div>
            ) : searching || searchError ? (
              <div className="cn-empty-state" role="status">{searchError || '正在搜索…'}</div>
            ) : readingEntry ? (
              <NoteIndex
                pane={indexPane}
                notes={visibleNotes}
                titles={titles}
                currentPath={readingEntry.path}
                focusedId={focusedNoteId}
                onFocusNote={setFocusedNoteId}
                selectedIds={selectedIds}
                onOpen={openDocument}
                onToggle={toggleSelectNote}
              />
            ) : writingFirstNote ? null : visibleNotes.length === 0 ? (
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
                ) : canCreate && split && !sidebar.collapsed ? (
                  <span className="cn-empty-hint">点击侧栏「新建笔记」或按 <kbd>{formatShortcut('⌘N')}</kbd></span>
                ) : canCreate && (split || compact) ? (
                  <Button size="sm" onClick={() => void createNote()}>新建笔记</Button>
                ) : null}
              </div>
            ) : (
              <CardViewport>
                {renderSection(pinnedNotes, showSectionHeaders ? '已固定' : undefined)}
                {renderSection(otherNotes, showSectionHeaders ? '其他' : archivedSearchNotes.length ? '笔记' : undefined)}
                {renderSection(archivedSearchNotes, '归档')}
              </CardViewport>
            )}
            {!split && <div className="cn-card-marquee" ref={marqueeRef} aria-hidden="true" />}
          </main>
          {readingEntry && !loading && <PaneEdge pane={indexPane} />}
        </div>

        {readError && <div className="cn-empty-state" role="alert">{readError}
          <Button size="sm" onClick={() => void refreshWorkspace()}>刷新</Button>
        </div>}
        {readingNote ? (
          <NoteModal
            key={[vaultPath, readingNote.id, readerVersion].join(':')}
            indexExpanded={!indexPane.collapsed}
            indexCaption={titles[readingIndex]?.caption}
            externalVersion={externalEdits.get(readingNote.id)}
            holdSync={cloud.hold}
            onSave={upsertNote}
            recoveryWarning={recovery.warning}
            onRecover={(input, previous, lateFailure) => {
              const backup = recovery.recover(input && asRootDraft(input, vaultPath, readingNote.path), previous)
              if (lateFailure && backup) showToast(`原文未写入。${lateFailure}`)
              return backup
            }}
            onEmpty={vault.discardEmpty}
            onCreated={saved => {
              setNewDocument(prev => prev?.id === saved.id ? null : prev)
              setReadingPath(prev => newDocument?.id === saved.id ? saved.path : prev)
            }}
            note={readingNote}
            onClose={() => setNewDocument(null)}
            onRestore={restoreFromTrash}
            onRequestDeleteForever={setPendingDeleteForever}
            onCopyText={handleCopyNoteText}
            onAttachFile={file => attachFile(file, readingNote.path)}
          />
        ) : null}
      </div>

      </div>
      {opened && <CardOverlay note={overlayNote ?? opened.note} error={openError} onRetry={retryRead} origin={opened.origin}
        edit={opened.edit} vault={vault} onCopy={handleCopyNoteText} onUploadChange={setBusy}
        previousDocument={recentEdit?.saved === opened.note ? recentEdit.before : undefined}
        onClose={(next, saved, before) => {
          if (saved && saved !== opened.note) {
            const { note, origin } = opened
            setLayout(current => rememberCardPosition(current, opened.grid.visibleNotes, note.id, origin.height))
          }
          if (before && saved && 'content' in opened.note && before.content === opened.note.content && !opened.note.images.length &&
              !saved.images.length && !externalEdits.has(saved.id)) {
            setRecentEdit({ saved, before })
          }
          setOpened(null)
          if (next) {
            resetCapture(true)
            if (!canCreate) setRoute({ kind: 'home' })
          } else {
            returningToCard.current = opened.note.id
            setFocusedNoteId(opened.note.id)
          }
        }} />}

      {editLabelsOpen ? (
        <EditLabelsModal
          labels={labels}
          onClose={() => setEditLabelsOpen(false)}
          onCreateLabel={addLabel}
          onChangeLabel={changeLabel}
        />
      ) : null}

      {settings && (
        <SettingsDialog
          page={settings} onNavigate={setSettings} onClose={() => setSettings(null)}
          vaultPath={vaultPath} isDefaultVault={isDefaultVault}
          canPickVault={canPickVaultFolder} onOpenVault={openVault}
          busy={busy || syncing || Boolean(recovery.warning)}
          error={error || recovery.warning}
          refreshFailed={refreshFailed}
          onRefresh={async () => {
            const refreshed = await refreshWorkspace()
            if (refreshed) setReaderVersion(version => version + 1)
            return refreshed
          }}
          theme={theme} onTheme={setTheme}
          sidebar={sidebar} indexPane={indexPane}
          cloud={cloud}
        />
      )}

      {confirmEmptyTrash ? (
        <ConfirmDialog
          title="要清空回收站吗？"
          message={`将从本地磁盘永久删除全部 ${confirmEmptyTrash.notes.length} 篇笔记${confirmEmptyTrash.hidden ? `，含未显示的 ${confirmEmptyTrash.hidden} 篇` : ''}。${cloud.url ? '同步后也会删除云端原文和历史版本。' : ''}此操作无法撤销。`}
          confirmLabel="清空回收站"
          destructive
          onCancel={() => setConfirmEmptyTrash(null)}
          onConfirm={() => {
            void emptyTrash(confirmEmptyTrash.notes)
            setConfirmEmptyTrash(null)
          }}
        />
      ) : null}

      {pendingDeleteForever ? (
        <ConfirmDialog
          title="要永久删除笔记吗？"
          subject={pendingDeleteForever.title.trim() || pendingDeleteForever.fileName}
          message={`将从本地磁盘永久删除这篇笔记。${cloud.url ? '同步后也会删除云端原文和历史版本。' : ''}此操作无法撤销。`}
          confirmLabel="永久删除"
          destructive
          onCancel={() => setPendingDeleteForever(null)}
          onConfirm={() => {
            void deleteForever(pendingDeleteForever)
            setPendingDeleteForever(null)
          }}
        />
      ) : null}

      <div className="cn-feedback">
        {!settings && recovery.warning && <div className="cn-error-banner" role="alert"><span>{recovery.warning}</span></div>}
        {!settings && error && vaultPath && (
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
                  {toast.action}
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
  return <MarkdownVault value={vaultPath}>{workspace}</MarkdownVault>
}
