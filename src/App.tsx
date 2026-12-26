import { Archive, Bell, Search, Tag, Trash2, X } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ConfirmDialog, ShortcutsModal } from './components/ConfirmDialog'
import { EditLabelsModal } from './components/EditLabelsModal'
import { NoteCard } from './components/NoteCard'
import { NoteComposer, type NoteComposerHandle } from './components/NoteComposer'
import { AppHeader } from './components/AppHeader'
import { NoteModal } from './components/NoteModal'
import { AppSidebar } from './components/AppSidebar'
import { SearchExploreView } from './components/SearchExploreView'
import { useNoteVault } from './hooks/useNoteVault'
import { APP_NAME } from './lib/brand'
import { estimateNoteHeight, toHashRoute } from './lib/notes'
import { hasPrimaryModifier, isComposing, isEditableTarget } from './lib/shortcuts'
import type { Note } from './types/note'

const CARD_WIDTH = 240
const COLUMN_GAP = 16

function useMasonryColumnCount(
  containerRef: React.RefObject<HTMLDivElement | null>,
  viewMode: 'grid' | 'list',
) {
  const [gridColumns, setGridColumns] = useState(3)

  useEffect(() => {
    if (viewMode === 'list') return
    const element = containerRef.current
    if (!element) return

    const observer = new ResizeObserver(([entry]) => {
      const available = entry.contentRect.width + COLUMN_GAP
      const next = Math.floor(available / (CARD_WIDTH + COLUMN_GAP))
      setGridColumns(Math.max(1, Math.min(5, next)))
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [containerRef, viewMode])

  return viewMode === 'list' ? 1 : gridColumns
}

function distributeMasonryColumns(notes: Note[], columnCount: number): Note[][] {
  const cols: Note[][] = Array.from({ length: columnCount }, () => [])
  const heights = Array.from({ length: columnCount }, () => 0)

  for (const note of notes) {
    let shortestIdx = 0
    for (let i = 1; i < columnCount; i += 1) {
      if (heights[i] < heights[shortestIdx]) {
        shortestIdx = i
      }
    }
    cols[shortestIdx].push(note)
    heights[shortestIdx] += estimateNoteHeight(note) + COLUMN_GAP
  }

  return cols
}

export function App() {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [editLabelsOpen, setEditLabelsOpen] = useState(false)
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  const [confirmEmptyTrash, setConfirmEmptyTrash] = useState(false)
  const [pendingDeleteForever, setPendingDeleteForever] = useState<Note | null>(null)
  const [focusedCard, setFocusedCard] = useState<{
    id: string
    routeKey: string
    vaultPath: string | null
  } | null>(null)

  const mainRef = useRef<HTMLDivElement>(null)
  const composerRef = useRef<NoteComposerHandle>(null)

  const {
    vaultPath,
    isDefaultVault,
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

  const columnCount = useMasonryColumnCount(mainRef, viewMode)

  const pinnedNotes = useMemo(() => {
    if (route.kind === 'trash' || route.kind === 'search') return []
    return visibleNotes.filter((n) => n.pinned)
  }, [route.kind, visibleNotes])

  const otherNotes = useMemo(() => {
    if (route.kind === 'trash') return visibleNotes
    if (route.kind === 'search') return visibleNotes.filter((n) => !n.archived)
    return visibleNotes.filter((n) => !n.pinned)
  }, [route.kind, visibleNotes])

  const archivedSearchNotes = useMemo(
    () => (route.kind === 'search' ? visibleNotes.filter((n) => n.archived) : []),
    [route.kind, visibleNotes],
  )

  const orderedVisibleNotes = useMemo(
    () => [...pinnedNotes, ...otherNotes, ...archivedSearchNotes],
    [archivedSearchNotes, otherNotes, pinnedNotes],
  )

  const selectedNotes = useMemo(() => {
    const ids = new Set(selectedIds)
    return orderedVisibleNotes.filter((note) => ids.has(note.id) && !note.trashed)
  }, [orderedVisibleNotes, selectedIds])
  const allPinned = selectedNotes.every((note) => note.pinned)
  const allArchived = selectedNotes.every((note) => note.archived)
  const firstColor = selectedNotes[0]?.color
  const selectedColor = selectedNotes.every((note) => note.color === firstColor) ? firstColor : null

  const toggleBulkPin = useCallback(() => {
    void bulkUpdate(
      () => ({ pinned: !allPinned, archived: false }),
      allPinned ? '已取消置顶' : '已置顶选中记事',
      true,
    )
  }, [allPinned, bulkUpdate])

  const toggleBulkArchive = useCallback(() => {
    void bulkUpdate(
      () => ({ archived: !allArchived, pinned: false }),
      allArchived ? '已取消归档记事' : '记事已归档',
      true,
    )
  }, [allArchived, bulkUpdate])

  useEffect(() => {
    document.title = route.kind === 'label' ? `${route.label} · ${APP_NAME}` : APP_NAME
  }, [route])

  useEffect(() => {
    // Once the theme icons are mounted, exclude the static fallbacks from icon selection.
    document.head.querySelectorAll('link[data-default-favicon]').forEach((link) => link.remove())
  }, [])

  const routeKey = toHashRoute(route)
  const focusedNoteId =
    focusedCard && focusedCard.routeKey === routeKey && focusedCard.vaultPath === vaultPath &&
    orderedVisibleNotes.some((n) => n.id === focusedCard.id) ? focusedCard.id : null
  if (focusedCard && !focusedNoteId) setFocusedCard(null)

  const focusNote = useCallback((id: string) => {
    const card = mainRef.current?.querySelector<HTMLElement>(`[data-note-id="${CSS.escape(id)}"]`)
    card?.focus({ preventScroll: true })
    card?.scrollIntoView({ block: 'nearest' })
  }, [])

  useLayoutEffect(() => {
    // Moving a card to another masonry column can remount its DOM node.
    if (focusedNoteId && document.activeElement === document.body) focusNote(focusedNoteId)
  }, [columnCount, focusedNoteId, focusNote, orderedVisibleNotes])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (isComposing(event)) return
      if (editLabelsOpen || confirmEmptyTrash || pendingDeleteForever) {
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

      if (shortcutsOpen) {
        if (event.key === '?') setShortcutsOpen(false)
        return
      }
      if (activeNote) return
      if (hasPrimaryModifier(event) && !event.altKey && !event.shiftKey && event.code === 'KeyK') {
        event.preventDefault()
        enterSearchMode()
        window.requestAnimationFrame(() => document.getElementById('cn-global-search-input')?.focus())
        return
      }
      if (composerRef.current?.isExpanded()) return
      if (event.target instanceof Element && event.target.closest('.cn-popover')) return

      // ⌘ + g: toggle Grid <-> List view
      if (hasPrimaryModifier(event) && !event.altKey && !event.shiftKey && event.code === 'KeyG') {
        event.preventDefault()
        setViewMode((prev) => (prev === 'grid' ? 'list' : 'grid'))
        return
      }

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
          const allIds = orderedVisibleNotes.map((n) => n.id)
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
          composerRef.current?.openNote()
        }
        return
      }

      if ((code === 'KeyL' || key === 'l' || key === 'L') && !event.shiftKey) {
        if (route.kind !== 'trash' && route.kind !== 'archive' && route.kind !== 'search') {
          event.preventDefault()
          composerRef.current?.openChecklist()
        }
        return
      }

      if (key === '/' && !event.shiftKey) {
        event.preventDefault()
        enterSearchMode()
        window.requestAnimationFrame(() => {
          document.getElementById('cn-global-search-input')?.focus()
        })
        return
      }

      if (key === 'Escape') {
        if (selectedIds.length > 0) {
          clearSelection()
        } else if (focusedNoteId) {
          if (event.target instanceof HTMLElement) event.target.blur()
          setFocusedCard(null)
        } else if (route.kind === 'search') {
          exitSearchMode()
        }
        return
      }

      const onCard = event.target instanceof HTMLElement && event.target.matches('.cn-card')
      const arrow = !event.shiftKey && (onCard || event.target === document.body) &&
        (key === 'ArrowDown' || key === 'ArrowUp')
      if ((code === 'KeyJ' || code === 'KeyK' || arrow) && orderedVisibleNotes.length > 0) {
        event.preventDefault()
        const delta: -1 | 1 = code === 'KeyJ' || key === 'ArrowDown' ? 1 : -1

        // Shift + j / k: reorder focused note within its section
        if (event.shiftKey) {
          if (route.kind === 'trash' || !focusedNoteId) return
          const targetSection = pinnedNotes.some((n) => n.id === focusedNoteId)
            ? pinnedNotes
            : otherNotes.some((n) => n.id === focusedNoteId)
              ? otherNotes
              : archivedSearchNotes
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
        focusNote(orderedVisibleNotes[nextIdx].id)
        return
      }

      if (key === 'Enter' && onCard && focusedNoteId) {
        event.preventDefault()
        setActiveNoteId(focusedNoteId)
        return
      }

      if (code === 'KeyX' && !event.shiftKey && focusedNoteId) {
        if (route.kind !== 'trash') {
          event.preventDefault()
          toggleSelectNote(focusedNoteId)
        }
        return
      }

      if (code === 'KeyF' && !event.shiftKey && (selectedIds.length > 0 || focusedNoteId)) {
        if (route.kind === 'trash') return
        event.preventDefault()
        if (selectedIds.length > 0) {
          toggleBulkPin()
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
          toggleBulkArchive()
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
  }, [
    activeNote,
    archivedSearchNotes,
    bulkUpdate,
    clearSelection,
    confirmEmptyTrash,
    editLabelsOpen,
    enterSearchMode,
    exitSearchMode,
    focusedNoteId,
    focusNote,
    moveNoteOrder,
    moveToTrash,
    orderedVisibleNotes,
    otherNotes,
    patchNote,
    pendingDeleteForever,
    pinnedNotes,
    route.kind,
    selectedIds,
    setActiveNoteId,
    setViewMode,
    shortcutsOpen,
    toggleBulkPin,
    toggleBulkArchive,
    toggleArchive,
    toggleSelectNote,
  ])

  const handleCopyNoteText = (note: Note) => {
    const text = note.title ? `${note.title}\n\n${note.content}` : note.content
    void navigator.clipboard
      ?.writeText(text)
      .then(() => showToast('已复制记事内容'))
      .catch(() => showToast('复制失败，请检查剪贴板权限'))
  }

  const showSectionHeaders = pinnedNotes.length > 0 && otherNotes.length > 0

  const renderSection = (sectionNotes: Note[], heading?: string) => {
    if (sectionNotes.length === 0) return null
    const cols = distributeMasonryColumns(sectionNotes, columnCount)
    const maxWidth = viewMode === 'grid'
      ? columnCount * (CARD_WIDTH + COLUMN_GAP) - COLUMN_GAP
      : 'var(--cn-composer-width)'

    return (
      <section className="cn-section" style={{ maxWidth }}>
        {heading ? <div className="cn-section-heading">{heading}</div> : null}
        <div
          className={`cn-masonry ${viewMode === 'list' ? 'is-list' : ''}`}
          style={
            viewMode === 'grid'
              ? { gridTemplateColumns: `repeat(${columnCount}, minmax(0, 1fr))`, columnGap: COLUMN_GAP }
              : undefined
          }
        >
          {cols.map((colNotes, colIdx) => (
            <div key={colIdx} className="cn-masonry-col">
              {colNotes.map((note) => (
                <NoteCard
                  key={note.id}
                  note={note}
                  theme={theme}
                  selected={selectedIds.includes(note.id)}
                  onFocusCard={() => setFocusedCard({ id: note.id, routeKey, vaultPath })}
                  onBlurCard={() => setFocusedCard(null)}
                  searchQuery={route.kind === 'search' ? searchQuery : ''}
                  allLabels={labels}
                  onSelectToggle={toggleSelectNote}
                  onOpen={setActiveNoteId}
                  onNavigateLabel={(label) => setRoute({ kind: 'label', label })}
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
              ))}
            </div>
          ))}
        </div>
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
    if (route.kind === 'search') return '没有匹配的记事'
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
        return '还没有记事'
    }
  }

  return (
    <div className="cn-app" data-sidebar-collapsed={sidebarCollapsed}>
      <link rel="icon" type="image/png" sizes="16x16" href={`/favicon-${theme}-16.png`} />
      <link rel="icon" type="image/png" sizes="32x32" href={`/favicon-${theme}-32.png`} />
      <AppHeader
        key={selectedIds.length ? 'selection' : 'navigation'}
        route={route}
        vaultPath={vaultPath}
        isDefaultVault={isDefaultVault}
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
        onClearSearch={clearSearch}
        viewMode={viewMode}
        onToggleViewMode={() => setViewMode((prev) => (prev === 'grid' ? 'list' : 'grid'))}
        theme={theme}
        onToggleTheme={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
        syncing={syncing}
        onRefresh={() => void refreshWorkspace()}
        onOpenVault={() => void openVault()}
        onOpenShortcuts={() => setShortcutsOpen(true)}
        sidebarCollapsed={sidebarCollapsed}
        onToggleSidebar={() => setSidebarCollapsed((prev) => !prev)}
        selectedCount={selectedIds.length}
        onClearSelection={clearSelection}
        allPinned={allPinned}
        allArchived={allArchived}
        selectedColor={selectedColor}
        onBulkPin={toggleBulkPin}
        onBulkColor={(color) => void bulkUpdate(() => ({ color }), '已更新背景颜色', true)}
        onBulkToggleLabel={(label) =>
          void bulkUpdate(
            (n) => ({
              labels: n.labels.includes(label) ? n.labels : [...n.labels, label],
            }),
            `已添加标签“${label}”`,
            true,
          )
        }
        onBulkCreateLabel={addLabel}
        onBulkArchive={toggleBulkArchive}
        onBulkTrash={() =>
          void bulkUpdate(() => ({ trashed: true, pinned: false }), '记事已移至回收站', true)
        }
        allLabels={labels}
      />

      <div className="cn-shell-body">
        <AppSidebar
          collapsed={sidebarCollapsed}
          route={route}
          labels={labels}
          vaultPath={vaultPath}
          onNavigate={setRoute}
          onOpenEditLabels={() => setEditLabelsOpen(true)}
        />

        <main className="cn-main" ref={mainRef}>
          {error && !activeNote ? (
            <div className="cn-error-banner" role="alert">
              <span>{error}</span>
              <button type="button" onClick={clearError}>
                <X size={14} />
              </button>
            </div>
          ) : null}

          {route.kind === 'trash' ? (
            <div className="cn-trash-banner">
              <span>回收站中的记事会在本地目录保留，可随时还原或彻底删除。</span>
              {visibleNotes.length > 0 ? (
                <button
                  type="button"
                  className="cn-trash-empty-btn"
                  onClick={() => setConfirmEmptyTrash(true)}
                >
                  清空回收站
                </button>
              ) : null}
            </div>
          ) : null}

          <NoteComposer
            ref={composerRef}
            route={route}
            theme={theme}
            allLabels={labels}
            onSaveNewNote={upsertNote}
            onSaveFailed={setRoute}
            onCreateLabel={addLabel}
            onAttachImage={attachImageFromFile}
          />

          {loading ? (
            <div className="cn-empty-state">
              <div className="cn-empty-text">正在加载记事…</div>
            </div>
          ) : route.kind === 'search' && !hasSearchCriteria ? (
            <SearchExploreView
              theme={theme}
              labels={labels}
              availableColors={availableSearchColors}
              onSelectType={setTypeFilter}
              onSelectLabel={setLabelFilter}
              onSelectColor={setColorFilter}
            />
          ) : visibleNotes.length === 0 ? (
            <div className="cn-empty-state">
              <div className="cn-empty-icon" aria-hidden="true">{emptyIcon()}</div>
              <div className="cn-empty-text" role="status">{emptyText()}</div>
              {route.kind === 'search' ? (
                <button
                  type="button"
                  className="cn-empty-action"
                  onClick={() => {
                    clearSearch()
                    document.getElementById('cn-global-search-input')?.focus()
                  }}
                >
                  清除搜索条件
                </button>
              ) : route.kind !== 'archive' && route.kind !== 'trash' ? (
                <div className="cn-empty-actions">
                  <button type="button" className="cn-empty-action" onClick={() => composerRef.current?.openNote()}>
                    新建记事 <kbd>C</kbd>
                  </button>
                  <button type="button" className="cn-empty-action" onClick={() => composerRef.current?.openChecklist()}>
                    新建清单 <kbd>L</kbd>
                  </button>
                </div>
              ) : null}
            </div>
          ) : route.kind === 'search' ? (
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
      </div>

      {activeNote ? (
        <NoteModal
          key={activeNote.id}
          note={activeNote}
          error={error}
          theme={theme}
          allLabels={labels}
          onClose={() => setActiveNoteId(null)}
          onPatch={patchNote}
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

      {confirmEmptyTrash ? (
        <ConfirmDialog
          title="要清空回收站吗？"
          message="回收站中的所有记事都将被永久删除（磁盘上的对应 .md 文件也会移除），此操作无法撤销。"
          confirmLabel="清空回收站"
          destructive
          onCancel={() => setConfirmEmptyTrash(false)}
          onConfirm={() => {
            void emptyTrash()
            setConfirmEmptyTrash(false)
          }}
        />
      ) : null}

      {pendingDeleteForever ? (
        <ConfirmDialog
          title="要永久删除记事吗？"
          message={`将从本地磁盘永久删除“${pendingDeleteForever.title || pendingDeleteForever.fileName}”，此操作无法撤销。`}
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
                撤销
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
