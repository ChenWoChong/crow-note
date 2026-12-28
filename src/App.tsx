import { MarkdownVault } from './components/previewImageContext'
import { useInteractionFeedback } from './hooks/useInteractionFeedback'
import { Button } from './components/ui/button'
import { PaneEdge } from './components/PaneEdge'
import { Archive, ChevronUp, Search, Tag, Trash2, X } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { SettingsDialog, type SettingsPage } from './components/SettingsDialog'
import { ConfirmDialog } from './components/ConfirmDialog'
import { EditLabelsModal } from './components/EditLabelsModal'
import { NoteIndex } from './components/NoteIndex'
import { DraftRail } from './components/DraftRail'
import { NoteCard, PinnedSummary } from './components/NoteCard'
import { NoteComposer, type NoteComposerHandle } from './components/NoteComposer'
import { AppHeader } from './components/AppHeader'
import { NoteModal } from './components/NoteModal'
import { useSidebar } from './hooks/useSidebar'
import { AppSidebar } from './components/AppSidebar'
import { CardGrid } from './components/CardGrid'
import { useCardMarquee } from './hooks/useCardMarquee'
import { blankCard } from './hooks/useCardDrafts'
import { copyNoteText } from './lib/documentText'
import { asRootDraft } from './lib/markdownIndex'
import { hasCardContent } from './lib/notes'
import { useNoteVault, type WorkspaceView } from './hooks/useNoteVault'
import { APP_NAME } from './lib/brand'
import { formatShortcut, hasPrimaryModifier, isComposing, isEditableTarget, settingsShortcut } from './lib/shortcuts'
import type { Note } from './types/note'

export default function App() {
  const feedback = useInteractionFeedback()
  const sidebar = useSidebar('sidebar')
  const indexPane = useSidebar('index', sidebar.occupied)
  const [editLabelsOpen, setEditLabelsOpen] = useState(false)
  const [settings, setSettings] = useState<SettingsPage | null>(null)
  const [confirmEmptyTrash, setConfirmEmptyTrash] = useState<{ notes: Note[], hidden: number } | null>(null)
  const [pendingDeleteForever, setPendingDeleteForever] = useState<Note | null>(null)
  const [focusedNoteId, setFocusedNoteId] = useState<string | null>(null)

  const [readingPath, setReadingPath] = useState<string | null>(null)
  const [readerVersion, setReaderVersion] = useState(0)
  const mainRef = useRef<HTMLDivElement>(null)
  const returningToCard = useRef<string | null>(null)
  const composerRef = useRef<NoteComposerHandle>(null)

  const {
    vaultPath,
    toggleWindowFullscreen,
    isDefaultVault,
    canPickVaultFolder,
    visibleNotes, pinnedNotes, otherNotes, archivedSearchNotes,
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
    cloud, externalEdits, drafts, notes, sort, setSort, attachFile,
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
  } = useNoteVault()

  const [expandedPaths, setExpandedPaths] = useState(new Set<string>())
  const [fullscreen, setFullscreen] = useState(false)
  const [compact, setCompact] = useState(false)
  const [draftCollapsed, setDraftCollapsed] = useState(false)
  const [activeEditor, setActiveEditor] = useState(0)
  const [inlineEdit, setInlineEdit] = useState<{ path: string, focusTop?: boolean } | null>(null)
  const [discard, setDiscard] = useState<number | null>(null)
  // Both composers share one draft stack. Lock it until the owner's write finishes.
  const [operation, setOperation] = useState<{ index: number, type: 'save' | 'upload' } | null>(null)
  const [session, setSession] = useState({ id: 0, focusRail: false })
  const [newDocument, setNewDocument] = useState<Note | null>(null)
  const split = viewMode === 'split'
  const busy = operation !== null
  const canCreate = route.kind !== 'trash' && route.kind !== 'archive'
  const [foldedPin, setFoldedPin] = useState<string | null>(null)
  const singlePin = pinnedNotes.length === 1 ? pinnedNotes[0] : null
  if (foldedPin && foldedPin !== singlePin?.path) setFoldedPin(null)
  const toggleCard = useCallback((path: string) => {
    if (path === foldedPin) {
      setFoldedPin(null)
      return
    }
    setExpandedPaths(old => {
      const next = new Set(old)
      if (next.has(path)) next.delete(path)
      else next.add(path)
      return next
    })
  }, [foldedPin])

  const scope = JSON.stringify([vaultPath, route])
  const [lastScope, setLastScope] = useState(scope)
  if (lastScope !== scope) {
    setLastScope(scope)
    setNewDocument(null)
    setReadingPath(null)
    setInlineEdit(null)
    setFocusedNoteId(null)
    setFullscreen(false)
    setCompact(false)
    setDraftCollapsed(false)
    setFoldedPin(null)
    setExpandedPaths(new Set())
  }

  const [lastQuery, setLastQuery] = useState(query)
  if (query !== lastQuery) {
    setLastQuery(query)
    setInlineEdit(null)
    setFullscreen(false)
    setCompact(hasSearchCriteria)
    if (!hasSearchCriteria) setDraftCollapsed(false)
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
    const path = inlineEdit?.path ?? drafts.current.path
    if (view === 'split' && path) setReadingPath(path)
    setInlineEdit(null)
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

  const { boxRef: marqueeRef, onPointerDown: startMarquee, onClickCapture: preventDragClick } = useCardMarquee(
    split || fullscreen || busy || loading || route.kind === 'trash' ? null : visibleNotes,
    selectedIds,
    ids => {
      setFocusedNoteId(null)
      selectCards(ids)
    },
  )
  const readingNote = split
    ? newDocument ?? visibleNotes.find(note => note.path === readingPath) ?? visibleNotes[0]
    : undefined
  if (readingNote?.path && !readingPath) setReadingPath(readingNote.path)
  const inlineNote = inlineEdit && drafts.cards[1]?.path === inlineEdit.path
    ? visibleNotes.find(note => note.path === inlineEdit.path && !note.trashed)
    : undefined
  const draftIndex = split
    ? drafts.cards.findIndex(card => card.path && card.path === readingNote?.path && !readingNote.trashed)
    : fullscreen && inlineNote ? 1 : 0
  const hasDraft = hasCardContent(drafts.cards[draftIndex] ?? drafts.current)
  const compactTop = hasDraft ? draftCollapsed && hasSearchCriteria && !fullscreen && !split
    : compact || Boolean(inlineNote && !inlineEdit?.focusTop)
  const dualEditors = Boolean(inlineNote && hasDraft && !compactTop && !fullscreen && !split)
  const readDraft = () => drafts.read(draftIndex)
  const showComposer = Boolean(vaultPath) && (split ? draftIndex >= 0 :
    canCreate || (route.kind === 'archive' && drafts.cards.length > 0))
  const editorNote = showComposer ? undefined : readingNote
  const createIndex = inlineNote ? 1 : draftIndex
  const savesBeforeCreating = !split && showComposer && hasCardContent(drafts.cards[createIndex] ?? drafts.current)
  const trash = route.kind === 'trash' ? notes.filter(note => note.trashed) : []

  const startSession = useCallback((focusRail = false) => {
    if (!focusRail && document.activeElement instanceof HTMLElement) document.activeElement.blur()
    setSession(value => ({ id: value.id + 1, focusRail }))
    setInlineEdit(null)
    setDraftCollapsed(false)
    setCompact(false)
    setFullscreen(false)
    setFocusedNoteId(null)
    clearSelection()
  }, [clearSelection])

  const { editInline, closeInline } = drafts
  useEffect(() => {
    // Search and navigation can also dismiss the inline editor.
    if (!inlineEdit) closeInline()
  }, [inlineEdit, closeInline])

  const editCard = useCallback((note: Note) => {
    if (busy || note.trashed) return
    setExpandedPaths(paths => paths.has(note.path) ? paths : new Set(paths).add(note.path))
    setFoldedPin(null)
    editInline(note)
    setInlineEdit({ path: note.path })
    setActiveEditor(1)
    setFocusedNoteId(null)
    clearSelection()
  }, [busy, editInline, clearSelection])

  const navigateLabel = useCallback((label: string) => {
    if (!busy) setRoute({ kind: 'label', label })
  }, [busy, setRoute])

  function leaveInline() {
    setInlineEdit(null)
    setFullscreen(false)
    if (inlineNote) {
      returningToCard.current = inlineNote.id
      setFocusedNoteId(inlineNote.id)
    }
  }

  function finishCard(blank = false, index = draftIndex) {
    if (inlineNote && index === 0) {
      // Clearing the top input must not promote or remount the live card.
      drafts.finish(0, true)
      setInlineEdit(current => current && { ...current, focusTop: true })
      setSession(value => ({ id: value.id + 1, focusRail: false }))
      return
    }
    drafts.finish(index, blank)
    if (!blank && inlineNote && index === 1) leaveInline()
    else startSession()
  }

  async function saveCard(nextBlank = false, archive?: boolean, index = draftIndex) {
    if (busy || !showComposer) return
    // ProseMirror publishes DOM edits in a mutation observer before the next microtask.
    await Promise.resolve()
    const draft = drafts.read(index)
    if (!hasCardContent(draft)) {
      if (nextBlank) finishCard(true, index)
      return
    }
    const original = notes.find(n => n.path === draft.path)
    if (draft.path && (!original || original.trashed || original.id !== draft.id ||
      original.updatedAt !== draft.updatedAt || (draft.revision && draft.revision !== original.revision))) {
      showToast('原笔记已更改或不存在，已保留草稿', () => {
        drafts.activate({ ...asRootDraft(draft, vaultPath, draft.path), draftPosition: undefined,
          id: undefined, path: undefined, revision: undefined, trashed: false })
        startSession()
      }, '复制为新草稿')
      return
    }
    setOperation({ index, type: 'save' })
    const saved = await upsertNote({
      ...draft, revision: original?.revision, title: draft.title.trim(), archived: archive ?? draft.archived,
      pinned: archive ? false : draft.pinned,
    })
    setOperation(null)
    if (!saved) return
    finishCard(nextBlank, index)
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

  async function createNote(checklist = false, index = createIndex) {
    if (busy || !vaultPath) return
    await Promise.resolve()
    const target = canCreate ? route : { kind: 'home' as const }
    if (!canCreate) setRoute(target)
    if (split) {
      if (hasSearchCriteria) exitSearchMode()
      const now = Date.now()
      const doc = {
        ...blankCard(target), id: crypto.randomUUID?.() ?? 'note-' + now, fileName: '', path: '',
        content: checklist ? '- [ ] ' : '', createdAt: now, updatedAt: now,
      }
      if (!canCreate || route.kind === 'search') requestAnimationFrame(() => setNewDocument(doc))
      else setNewDocument(doc)
      clearSelection()
    } else if (checklist) {
      drafts.activate({ ...blankCard(target), content: '- [ ] ' })
      startSession()
    } else if (inlineNote) {
      await saveCard(true, undefined, index)
    } else if (showComposer && hasCardContent(readDraft())) {
      await saveCard(true)
    } else {
      if (!canCreate || drafts.cards.length) drafts.activate(blankCard(target))
      startSession()
    }
  }

  useEffect(() => {
    if (!showComposer || discard !== null || settings || editLabelsOpen || pendingDeleteForever || confirmEmptyTrash) return
    const handleSave = (event: KeyboardEvent) => {
      if (document.querySelector('dialog[open]')) return
      if (isComposing(event) || !hasPrimaryModifier(event) || event.shiftKey || event.altKey) return
      if (event.target instanceof Element && event.target.closest('.cn-popover, [aria-modal="true"], .cn-header-search') && event.code !== 'KeyN') return
      if (event.code === 'KeyS' || event.key === 'Enter' || (!split && event.code === 'KeyN')) {
        event.preventDefault()
        event.stopPropagation()
        if (event.repeat) return
        const top = event.target instanceof Element && event.target.closest('.cn-composer-frame')
        const index = inlineNote && !top ? 1 : draftIndex
        if (event.code === 'KeyN') void createNote(false, index)
        else void saveCard(false, undefined, index)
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
    const returning = returningToCard.current === focusedNoteId
    returningToCard.current = null
    const el = mainRef.current?.querySelector<HTMLElement>(`[data-note-id="${CSS.escape(focusedNoteId)}"]`)
    if (!el || el.contains(document.activeElement)) return
    const target = el.querySelector<HTMLElement>('.cn-entry-content') ?? el
    target.focus({ preventScroll: true })
    // The preview is still mounting. Scrolling its empty shell loses the reading position.
    if (returning) return
    const reveal = () => target.scrollIntoView({ block: 'nearest' })
    reveal()
    // Home/End can jump past unmeasured previews. Follow only keyboard
    // navigation while the card grid settles, never a user's next scroll.
    const grid = target.closest('.cn-masonry')
    if (!grid || !target.matches('.cn-card')) return
    const resize = new ResizeObserver(reveal)
    resize.observe(grid)
    resize.observe(target)
    const controller = new AbortController()
    const stop = () => {
      resize.disconnect()
      controller.abort()
    }
    const options = { signal: controller.signal, capture: true, passive: true }
    target.addEventListener('blur', stop, options)
    for (const type of ['wheel', 'pointerdown', 'keydown']) window.addEventListener(type, stop, options)
    return stop
  }, [focusedNoteId, foldedPin])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (isComposing(event) || event.defaultPrevented || discard !== null || editLabelsOpen || confirmEmptyTrash || pendingDeleteForever ||
        document.querySelector('.cn-modal[aria-modal="true"]')) {
        return
      }

      if (settings) return
      const page = settingsShortcut(event)
      if (page) {
        event.preventDefault()
        if (!event.repeat) setSettings(page)
        return
      }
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
        event.target.matches('body, .cn-card, .cn-composer-wrap.is-inline')
      if (cardNavigation && (key === 'Home' || key === 'End') && visibleNotes.length) {
        event.preventDefault()
        setFocusedNoteId(visibleNotes[key === 'Home' ? 0 : visibleNotes.length - 1].id)
        return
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
        else toggleCard(focused.path)
        return
      }
      if (route.kind === 'trash') return
      if (key === 'F2' && !split && focused && !event.shiftKey) {
        event.preventDefault()
        editCard(focused)
        return
      }
      if (code === 'KeyX' && !event.shiftKey && focused && !drafts.isEditing(focused.path)) {
        event.preventDefault()
        toggleSelectNote(focused)
        return
      }

      const target = selectedIds.size ? selection : focused
      if (!target || ('path' in target && drafts.isEditing(target.path))) return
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

  const handleCopyNoteText = useCallback((note: Note) => copyNoteText(note, showToast), [showToast])

  const showSectionHeaders = pinnedNotes.length > 0 && otherNotes.length > 0

  const renderSection = (sectionNotes: Note[], heading?: string) => {
    if (sectionNotes.length === 0) return null
    const pin = sectionNotes === pinnedNotes ? singlePin : null
    if (pin && foldedPin === pin.path) {
      return (
        <section aria-label="已固定">
          <PinnedSummary note={pin} selected={selectedIds.has(pin.id)} editing={drafts.isEditing(pin.path)}
            onSelectToggle={toggleSelectNote} onFocusNote={setFocusedNoteId} onOpen={toggleCard} />
        </section>
      )
    }
    return (
      <section className="cn-section">
        {pin && pin !== inlineNote ? (
          <button type="button" className="cn-section-heading cn-pin-fold" aria-expanded
            title="收起已固定的笔记" onClick={() => {
              setFocusedNoteId(pin.id)
              setFoldedPin(pin.path)
            }}>
            已固定 <ChevronUp size={14} />
          </button>
        ) : heading ? <div className="cn-section-heading">{heading}</div> : null}
        <CardGrid notes={sectionNotes} expandedPaths={expandedPaths} renderCard={(note) => (
          note === inlineNote && !fullscreen ? renderComposer(1, true) :
          <NoteCard
            key={note.id}
            note={note}
            selected={selectedIds.has(note.id)}
            bulkMode={selectedIds.size > 1 || (selectedIds.size === 1 && !selectedIds.has(note.id))}
            onSelectOnly={selectOnly}
            onFocusNote={setFocusedNoteId}
            searchQuery={query.text}
            allLabels={labels}
            onSelectToggle={toggleSelectNote}
            onOpen={toggleCard}
            onEdit={editCard}
            expanded={expandedPaths.has(note.path)}
            editing={drafts.isEditing(note.path)}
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
        return hasDraft ? '保存后，笔记会出现在这里' : '在上方写下第一篇笔记，点击「保存」'
    }
  }

  function renderComposer(index: number, inline = false) {
    const { draftPosition, ...draft } = drafts.cards[index] ?? drafts.current
    const others = split || inline ? [] : drafts.cards.filter((card, i) => i !== index && hasCardContent(card))
    return (
      <NoteComposer
        key={vaultPath + ':' + (inline ? 'inline' : session.id) + ':' + (draft.path ?? draft.id ?? '')}
        ref={inline ? undefined : composerRef}
        draft={draft}
        draftPosition={draftPosition}
        places={drafts.places}
        drafts={others}
        onChange={patch => drafts.patch(index, patch)}
        onSwitch={next => {
          if (busy) return
          drafts.activate(others[next])
          startSession()
        }}
        onCloseInline={inline ? leaveInline : undefined}
        inlineChanged={inline && drafts.inlineChanged}
        saveEmphasis={dualEditors ? activeEditor === index ? 'primary' : 'secondary' : undefined}
        onActivate={() => setActiveEditor(index)}
        onCollapse={!inline && !split && !fullscreen && hasSearchCriteria && hasDraft ? () => {
          setDraftCollapsed(true)
          document.getElementById('cn-global-search-input')?.focus()
        } : undefined}
        onDiscard={() => setDiscard(index)}
        onSave={(blank, archive) => saveCard(blank, archive, index)}
        pending={operation && (operation.index === index ? operation.type : 'blocked')}
        compact={!inline && compactTop && !(operation?.type === 'upload' && operation.index === index)}
        onExpand={() => {
          setCompact(false)
          setDraftCollapsed(false)
          if (inlineNote) setInlineEdit({ path: inlineNote.path, focusTop: true })
        }}
        fullscreen={fullscreen}
        onFullscreen={value => {
          if (value) setInlineEdit(inline && inlineNote ? { path: inlineNote.path } : null)
          setFullscreen(value)
        }}
        listPage={split}
        indexExpanded={!indexPane.collapsed}
        autoFocus={!settings && (inline || (!split && !session.focusRail && (!inlineNote || inlineEdit?.focusTop || fullscreen)))}
        allLabels={labels}
        onCreateLabel={addLabel}
        onAttachFile={file => attachFile(file, draft.path)}
        onUploadChange={uploading => setOperation(uploading ? { index, type: 'upload' } : null)}
      />
    )
  }

  // An empty top slot should not push down an archive that had no input.
  const archiveOnly = !split && !fullscreen && route.kind === 'archive' && !hasDraft && inlineNote
  const composer = showComposer && !archiveOnly && renderComposer(draftIndex)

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
      <AppHeader
        key={scope + ':' + Boolean(selectedIds.size)}
        onLeaveHeader={sidebar.leavePreview}
        onToggleWindowFullscreen={toggleWindowFullscreen}
        route={route}
        query={query}
        onQueryChange={updateQuery}
        onEnterSearch={enterSearchMode}
        onExitSearch={exitSearchMode}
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
            savesBeforeCreating={savesBeforeCreating}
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
            if (mainRef.current?.hasAttribute('data-selecting')) return
            if (split || hasDraft || fullscreen || busy || event.ctrlKey || (event.target as Element).closest('.cn-popover, .is-inline')) return
            if (event.deltaY > 0) setCompact(true)
            if (event.deltaY < 0 && !mainRef.current?.scrollTop && !hasSearchCriteria) setCompact(false)
          }}>
          {!split && composer && (
            <div className="cn-composer-frame">
              {composer}
              {!fullscreen && drafts.cards.filter(hasCardContent).length > 1 && !compactTop && (
                <DraftRail cards={drafts.cards} key={vaultPath} onSwitch={(card, keyboard) => {
                  if (busy || card.draftPosition === drafts.current.draftPosition) return
                  drafts.activate(card)
                  startSession(keyboard)
                }} />
              )}
            </div>
          )}
          <main className="cn-main" ref={mainRef} inert={fullscreen}
            onScroll={event => {
              event.currentTarget.toggleAttribute('data-scrolled', event.currentTarget.scrollTop > 0)
              if (event.currentTarget.hasAttribute('data-selecting')) return
              // Replacing a long article can reset scrollTop without a user gesture.
              if (split || hasDraft || fullscreen || busy || inlineNote) return
              const { scrollTop, scrollHeight, clientHeight } = event.currentTarget
              // Shrinking the editor can eliminate overflow and reset scrollTop by itself.
              if (scrollHeight > clientHeight) setCompact(scrollTop > 0 || hasSearchCriteria)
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
            ) : readingNote ? (
              <NoteIndex
                pane={indexPane}
                notes={visibleNotes}
                currentPath={readingNote.path}
                focusedId={focusedNoteId}
                onFocusNote={setFocusedNoteId}
                isEditing={drafts.isEditing}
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
                ) : canCreate && split && !sidebar.collapsed ? (
                  <span className="cn-empty-hint">点击侧栏「新建笔记」或按 <kbd>{formatShortcut('⌘N')}</kbd></span>
                ) : canCreate && (split || compact) ? (
                  <Button size="sm" onClick={() => void createNote()}>新建笔记</Button>
                ) : null}
              </div>
            ) : (
              <div className="cn-notes-container">
                {renderSection(pinnedNotes, showSectionHeaders ? '已固定' : undefined)}
                {renderSection(otherNotes, showSectionHeaders ? '其他' : archivedSearchNotes.length ? '笔记' : undefined)}
                {renderSection(archivedSearchNotes, '归档')}
              </div>
            )}
            {!split && <div className="cn-card-marquee" ref={marqueeRef} aria-hidden="true" />}
          </main>
          {readingNote && !loading && <PaneEdge pane={indexPane} />}
        </div>

        {split && composer}

        {editorNote ? (
          <NoteModal
            key={[vaultPath, editorNote.id, readerVersion].join(':')}
            indexExpanded={!indexPane.collapsed}
            externalVersion={externalEdits.get(editorNote.id)}
            holdSync={cloud.hold}
            onSave={upsertNote}
            draftWarning={drafts.warning}
            onRecover={(input, previous, lateFailure) => {
              const backup = drafts.recover(input && asRootDraft(input, vaultPath, editorNote.path), previous)
              if (lateFailure && backup) showToast(`原文未写入，输入已留在卡片草稿中。${lateFailure}`)
              return backup
            }}
            onCreated={saved => {
              setNewDocument(prev => prev?.id === saved.id ? null : prev)
              setReadingPath(prev => newDocument?.id === saved.id ? saved.path : prev)
            }}
            note={editorNote}
            onClose={() => setNewDocument(null)}
            onRestore={restoreFromTrash}
            onRequestDeleteForever={setPendingDeleteForever}
            onCopyText={handleCopyNoteText}
            onAttachFile={file => attachFile(file, editorNote.path)}
          />
        ) : null}
      </div>

      {discard !== null && (
        <ConfirmDialog title="放弃修改？" message="将删除当前草稿，已保存的笔记保持不变。"
          confirmLabel="放弃修改" destructive onCancel={() => setDiscard(null)}
          onConfirm={() => { finishCard(false, discard); setDiscard(null) }} />
      )}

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
          busy={busy || syncing || Boolean(drafts.warning)}
          error={error || drafts.warning}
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
          message={`将从本地磁盘永久删除“${pendingDeleteForever.title || pendingDeleteForever.fileName}”。${cloud.url ? '同步后也会删除云端原文和历史版本。' : ''}此操作无法撤销。`}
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
        {!settings && drafts.warning && <div className="cn-error-banner" role="alert"><span>{drafts.warning}</span></div>}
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
