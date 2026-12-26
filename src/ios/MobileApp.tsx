import { ChevronLeft, Menu, RefreshCw, Search } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useNoteVault } from '../hooks/useNoteVault'
import { usePhonePreferences, type PhonePreferences } from '../hooks/usePhonePreferences'
import { routeTitle, toHashRoute } from '../lib/notes'
import { Capture, type Creation } from './Capture'
import { Empty, IconButton, Notice } from './Controls'
import { feedback, usePhoneAppearance } from './device'
import { Feed } from './Feed'
import { Navigation } from './Navigation'
import { SearchHeader } from './Search'
import { Settings } from './Settings'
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
  const workspace = useNoteVault(preferences.library)
  const [activeNoteId, setActiveNoteId] = useState<string | null>(null)
  const vault = { ...workspace, setActiveNoteId }
  const [page, setPage] = useState<'navigation' | 'settings' | null>(null)
  const [creation, setCreation] = useState<Creation | null>(null)
  const { route } = vault
  const activeNote = vault.notes.find(note =>
    note.id === activeNoteId && note.trashed === (route.kind === 'trash'))
  if (activeNoteId && !activeNote) setActiveNoteId(null)
  const home = route.kind === 'home'
  const root = useViewport()
  const canCreate = vault.vaultPath && (home || route.kind === 'label' || route.kind === 'reminders')
  usePhoneAppearance(preferences.appearance, vault.setTheme)

  const closeCreation = (id?: string) => {
    setCreation(null)
    if (!id) return
    requestAnimationFrame(() => {
      document.getElementById('ios-note-' + id)?.scrollIntoView({ block: 'nearest' })
    })
  }

  return (
    <div className="cn-ios" ref={root} onClickCapture={(event) => {
      if ((event.target as Element).closest('button:enabled')) feedback('tap')
    }}>
      <div className="cn-ios-stack" inert={Boolean(activeNote || creation || page)}>
        {route.kind === 'search' ? <SearchHeader vault={vault} /> : (
          <header className="cn-ios-header">
            {home
              ? <IconButton label="打开导航" icon={Menu} onClick={() => setPage('navigation')} />
              : <IconButton label="返回全部记事" icon={ChevronLeft} onClick={() => vault.setRoute({ kind: 'home' })} />}
            <h1>{home ? '全部记事' : routeTitle(route)}</h1>
            <IconButton label="刷新" icon={RefreshCw} disabled={vault.syncing} onClick={vault.refreshWorkspace} />
            <IconButton label="搜索" icon={Search} onClick={() => vault.setRoute({ kind: 'search' })} />
          </header>
        )}
        <Feed key={toHashRoute(route)} vault={vault} />
        {canCreate && Editor && <Capture vault={vault} open={setCreation} />}
      </div>
      {page === 'navigation' && <Navigation vault={vault} preferences={preferences}
        settings={() => setPage('settings')} close={() => setPage(null)} />}
      {page === 'settings' && <Settings vault={vault} preferences={preferences} close={() => setPage(null)} />}
      {editor === null && <div className="cn-ios-notice" role="alert">
        <span>编辑器加载失败</span><button onClick={() => window.location.reload()}>重新加载</button>
      </div>}
      {Editor && creation && <Editor {...creation} vault={vault} close={closeCreation} />}
      {Editor && activeNote && (
        <Editor key={activeNote.id} note={activeNote} initial={activeNote} vault={vault}
          close={() => vault.setActiveNoteId(null)} />
      )}
      {activeNote && !Editor && (
        <div className="cn-ios-editor">
          <Empty title={editor === null ? '无法打开记事' : '正在打开记事…'}>
            <button onClick={() => setActiveNoteId(null)}>返回列表</button>
          </Empty>
        </div>
      )}
      <Notice vault={vault} />
    </div>
  )
}
