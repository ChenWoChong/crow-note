import { ChevronLeft, Menu, RefreshCw, Search } from 'lucide-react'
import { useState } from 'react'
import { useNoteVault } from '../hooks/useNoteVault'
import { routeTitle, toHashRoute } from '../lib/notes'
import { IconButton, Notice } from './Controls'
import { feedback, usePhoneAppearance } from './device'
import { Editor } from './Editor'
import { Feed } from './Feed'
import { Navigation } from './Navigation'
import { SearchHeader } from './Search'
import { useViewport } from './useViewport'

export function MobileApp() {
  const workspace = useNoteVault(import.meta.env.VITE_CROW_PLATFORM === 'iphonesimulator' ? 'demo' : 'device')
  const [activeNoteId, setActiveNoteId] = useState<string | null>(null)
  const vault = { ...workspace, setActiveNoteId }
  const [navigation, setNavigation] = useState(false)
  const { route } = vault
  const activeNote = vault.notes.find(note =>
    note.id === activeNoteId && note.trashed === (route.kind === 'trash'))
  if (activeNoteId && !activeNote) setActiveNoteId(null)
  const home = route.kind === 'home'
  const root = useViewport()
  usePhoneAppearance(vault.theme)

  return (
    <div className="cn-ios" ref={root} onClickCapture={(event) => {
      if ((event.target as Element).closest('button:enabled')) feedback('tap')
    }}>
      <div className="cn-ios-stack" inert={Boolean(activeNote) || navigation}>
        {route.kind === 'search' ? <SearchHeader vault={vault} /> : (
          <header className="cn-ios-header">
            {home
              ? <IconButton label="打开导航" icon={Menu} onClick={() => setNavigation(true)} />
              : <IconButton label="返回全部记事" icon={ChevronLeft} onClick={() => vault.setRoute({ kind: 'home' })} />}
            <h1>{home ? '全部记事' : routeTitle(route)}</h1>
            <IconButton label="刷新" icon={RefreshCw} disabled={vault.syncing} onClick={vault.refreshWorkspace} />
            <IconButton label="搜索" icon={Search} onClick={() => vault.setRoute({ kind: 'search' })} />
          </header>
        )}
        <Feed key={toHashRoute(route)} vault={vault} />
      </div>
      {navigation && <Navigation vault={vault} close={() => setNavigation(false)} />}
      {activeNote && (
        <Editor key={activeNote.id} note={activeNote} initial={activeNote} vault={vault}
          close={() => vault.setActiveNoteId(null)} />
      )}
      <Notice vault={vault} />
    </div>
  )
}
