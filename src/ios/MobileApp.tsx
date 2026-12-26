import { ChevronLeft, Menu, Moon, Search, Sun } from 'lucide-react'
import { useState } from 'react'
import { useModalFocus } from '../hooks/useModalFocus'
import { useNoteVault } from '../hooks/useNoteVault'
import { routeTitle } from '../lib/notes'
import type { AppRoute } from '../types/note'

type Vault = ReturnType<typeof useNoteVault>

function Navigation({ vault, close }: { vault: Vault; close: () => void }) {
  const ref = useModalFocus(close)
  const destinations: AppRoute[] = [
    { kind: 'home' }, { kind: 'reminders' }, { kind: 'archive' }, { kind: 'trash' },
    ...vault.labels.map((label) => ({ kind: 'label' as const, label })),
  ]

  return (
    <div className="cn-ios-backdrop" onClick={close}>
      <div className="cn-ios-sheet" ref={ref} role="dialog" aria-modal="true" aria-label="导航"
        tabIndex={-1} onClick={(event) => event.stopPropagation()}>
        <h2><span className="cn-logo-mark" />Crow Note</h2>
        {destinations.map((route) => (
          <button key={route.kind + routeTitle(route)} onClick={() => { vault.setRoute(route); close() }}>
            {route.kind === 'home' ? '全部记事' : routeTitle(route)}
          </button>
        ))}
        <button onClick={() => vault.setTheme(vault.theme === 'dark' ? 'light' : 'dark')}>
          {vault.theme === 'dark' ? <Sun /> : <Moon />}切换外观
        </button>
      </div>
    </div>
  )
}

export function MobileApp() {
  const vault = useNoteVault()
  const [navigation, setNavigation] = useState(false)
  const { route } = vault
  const searching = route.kind === 'search'

  return (
    <div className="cn-ios">
      <header className="cn-ios-header">
        {searching ? (
          <>
            <button aria-label="返回" onClick={vault.exitSearchMode}><ChevronLeft /></button>
            <input aria-label="搜索记事" placeholder="搜索记事" autoFocus value={vault.searchQuery}
              onChange={(event) => vault.setSearchQuery(event.target.value)} />
          </>
        ) : (
          <>
            <button aria-label="打开导航" onClick={() => setNavigation(true)}><Menu /></button>
            <h1>{route.kind === 'home' ? '全部记事' : routeTitle(route)}</h1>
            <button aria-label="搜索" onClick={vault.enterSearchMode}><Search /></button>
          </>
        )}
      </header>
      <main className="cn-ios-scroll" key={route.kind}>
        {vault.loading ? '正在读取记事…' : vault.error ?? (
          vault.visibleNotes.length ? vault.visibleNotes.map((note) => (
            <article key={note.id}>{note.title || note.content}</article>
          )) : <p>{searching ? '输入关键词查找记事' : '暂无记事'}</p>
        )}
      </main>
      {navigation && <Navigation vault={vault} close={() => setNavigation(false)} />}
    </div>
  )
}
