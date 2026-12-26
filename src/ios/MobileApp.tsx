import { ChevronLeft, Menu, Search } from 'lucide-react'
import { useState } from 'react'
import { useNoteVault } from '../hooks/useNoteVault'
import { routeTitle, stripMarkdownSyntax } from '../lib/notes'
import { Empty, IconButton, Notice } from './Controls'
import { feedback, usePhoneAppearance } from './device'
import { Navigation } from './Navigation'

export function MobileApp() {
  const vault = useNoteVault()
  const [navigation, setNavigation] = useState(false)
  const { route } = vault
  const searching = route.kind === 'search'
  usePhoneAppearance(vault.theme)

  return (
    <div className="cn-ios" onClickCapture={(event) => {
      if ((event.target as Element).closest('button:enabled')) feedback('tap')
    }}>
      <header className="cn-ios-header">
        {searching ? (
          <>
            <IconButton label="返回" icon={ChevronLeft} onClick={vault.exitSearchMode} />
            <input aria-label="搜索记事" placeholder="搜索记事" autoFocus value={vault.searchQuery}
              onChange={(event) => vault.setSearchQuery(event.target.value)} />
          </>
        ) : (
          <>
            <IconButton label="打开导航" icon={Menu} onClick={() => setNavigation(true)} />
            <h1>{route.kind === 'home' ? '全部记事' : routeTitle(route)}</h1>
            <IconButton label="搜索" icon={Search} onClick={vault.enterSearchMode} />
          </>
        )}
      </header>
      <main className="cn-ios-scroll" key={route.kind}>
        {vault.loading ? <Empty title="正在读取记事…" /> : (
          vault.visibleNotes.length ? vault.visibleNotes.map((note) => (
            <article key={note.id} className="cn-ios-card">
              {note.title && <h2>{note.title}</h2>}
              <p>{stripMarkdownSyntax(note.content)}</p>
            </article>
          )) : <Empty title={searching ? '输入关键词查找记事' : '暂无记事'} icon={searching ? Search : undefined} />
        )}
      </main>
      {navigation && <Navigation vault={vault} close={() => setNavigation(false)} />}
      <Notice vault={vault} />
    </div>
  )
}
