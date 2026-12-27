import { useEffect, useState } from 'react'
import { useNoteVault } from '../hooks/useNoteVault'
import { usePhonePreferences, type PhonePreferences } from '../hooks/usePhonePreferences'
import { toHashRoute } from '../lib/notes'
import { Capture } from './Capture'
import type { Creation } from './captureActions'
import { Empty, Notice } from './Controls'
import { feedback, openNoteLink, usePhoneAppearance, type OpenMode, type Vault } from './device'
import { DraftShelf } from './DraftShelf'
import { Feed } from './Feed'
import { Navigation } from './Navigation'
import { PhotoViewer } from './Photos'
import { FeedHeader, SearchHeader } from './Search'
import { SelectionBar, SelectionHeader } from './Selection'
import { Settings } from './Settings'
import { PhoneKeys } from './PhoneKeys'
import { useFeedKeys } from './useFeedKeys'
import { useFeedPosition } from './useFeedPosition'
import { useViewport } from './useViewport'

type EditorModule = typeof import('./Editor')

export function MobileApp() {
  const preferences = usePhonePreferences()
  const [editor, setEditor] = useState<EditorModule | null>()
  // WKWebView only presents the keyboard if the editor mounts during the tap.
  // Warm the local chunk after first paint and show capture controls when ready.
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      void import('./Editor').then(setEditor, () => setEditor(null))
    })
    return () => cancelAnimationFrame(frame)
  }, [])
  return <PhoneWorkspace key={preferences.library} preferences={preferences} editor={editor} />
}

function PhoneWorkspace({ preferences, editor }: { preferences: PhonePreferences; editor?: EditorModule | null }) {
  const Editor = editor?.Editor
  const QuickComposer = editor?.QuickComposer
  const workspace = useNoteVault(preferences.library)
  const [detail, setDetail] = useState<{ id: string; mode?: OpenMode } | null>(null)
  const setActiveNoteId = (id: string | null, mode?: OpenMode) => setDetail(id ? { id, mode } : null)
  const [picture, setPicture] = useState('')
  const [picking, setPicking] = useState(false)
  const selecting = workspace.route.kind !== 'trash' && (picking || workspace.selectedIds.length > 0)
  const [page, setPage] = useState<'navigation' | 'settings' | 'drafts' | 'keys' | null>(null)
  const [creation, setCreation] = useState<Creation | null>(null)
  const covered = Boolean(detail || creation || page)
  const { list, remember } = useFeedPosition(covered, workspace.viewMode, selecting)
  const vault = {
    ...workspace, setActiveNoteId, selecting,
    showDrafts: () => setPage('drafts'),
    beginSelection(id?: string) {
      if (workspace.route.kind === 'trash') return
      remember()
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
      setPicking(true)
      if (id) workspace.toggleSelectNote(id)
    },
    finishSelection(keepFailed = false) {
      remember()
      setPicking(false)
      if (!keepFailed) workspace.clearSelection()
    },
  }
  const [composerKey, setComposerKey] = useState(0)
  const resetComposer = () => setComposerKey(current => current + 1)
  const { route } = vault
  const activeNote = vault.notes.find(note =>
    note.id === detail?.id && note.trashed === (route.kind === 'trash'))
  if (detail && !activeNote) setActiveNoteId(null)
  const home = route.kind === 'home'
  const root = useViewport()
  const canCreate = !selecting && vault.vaultPath && (home || route.kind === 'label')
  usePhoneAppearance(preferences.appearance, vault.setTheme)

  const changeView = (view: Vault['viewMode']) => {
    if (view === vault.viewMode) return
    remember(true)
    vault.setViewMode(view)
  }

  useFeedKeys({ vault, list, canCreate: Boolean(canCreate && Editor), open: setCreation, changeView, settings: setPage })

  const closeCreation = (id?: string) => {
    setCreation(null)
    resetComposer()
    if (!id) return
    requestAnimationFrame(() => {
      document.getElementById('ios-note-' + id)?.scrollIntoView({ block: 'nearest' })
    })
  }

  return (
    <div className="cn-ios" ref={root} onClickCapture={(event) => {
      const target = event.target as Element
      if (target.closest('button:enabled')) feedback('tap')
      if (target.closest('[data-revealed=true]')) return
      const link = target.closest<HTMLAnchorElement>('.cn-markdown a, .cn-card-links a')
      if (link) {
        event.preventDefault()
        event.stopPropagation()
        if (!openNoteLink(link.getAttribute('href') ?? '', preferences.library)) vault.showToast('无法打开此链接')
      } else if (target instanceof HTMLImageElement && target.closest('.cn-markdown')) {
        event.preventDefault()
        event.stopPropagation()
        setPicture(target.src)
      }
    }}>
      <div className="cn-ios-stack" inert={covered}>
        {selecting ? <SelectionHeader vault={vault} /> : route.kind === 'search' ? <SearchHeader vault={vault} changeView={changeView} /> : (
          <FeedHeader vault={vault} changeView={changeView} navigate={() => setPage('navigation')} />
        )}
        <Feed key={toHashRoute(route)} list={list} vault={vault} covered={covered}>
          {home && canCreate && !vault.hasSearchCriteria && !vault.drafts.current.isChecklist && QuickComposer &&
            <QuickComposer covered={covered} editorKey={composerKey} vault={vault} open={setCreation} reset={resetComposer} />}
        </Feed>
        {canCreate && Editor && <Capture vault={vault} open={setCreation} />}
        {selecting && <SelectionBar vault={vault} />}
      </div>
      {page === 'navigation' && <Navigation vault={vault} preferences={preferences}
        settings={() => setPage('settings')} close={() => setPage(null)} />}
      {page === 'drafts' && <DraftShelf vault={vault} open={draft => { setPage(null); setCreation(draft) }}
        close={() => setPage(null)} reset={resetComposer} />}
      {page === 'keys' && <PhoneKeys close={() => setPage(null)} />}
      {page === 'settings' && <Settings vault={vault} preferences={preferences}
        close={() => { resetComposer(); setPage(null) }} />}
      {editor === null && <div className="cn-ios-notice" role="alert">
        <span>编辑器加载失败</span><button onClick={() => window.location.reload()}>重新加载</button>
      </div>}
      {Editor && creation && <Editor {...creation} vault={vault} close={closeCreation} />}
      {Editor && activeNote && (
        <Editor key={activeNote.id} note={activeNote} initial={activeNote} vault={vault} mode={detail?.mode}
          close={() => { resetComposer(); vault.setActiveNoteId(null) }} />
      )}
      {activeNote && !Editor && (
        <div className="cn-ios-editor">
          <Empty title={editor === null ? '无法打开笔记' : '正在打开笔记…'}>
            <button onClick={() => setActiveNoteId(null)}>返回列表</button>
          </Empty>
        </div>
      )}
      {picture && <PhotoViewer images={[picture]} index={0} resolved close={() => setPicture('')} />}
      <Notice vault={vault} />
    </div>
  )
}
