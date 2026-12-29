import { useLayoutEffect, useRef } from 'react'
import type { Note } from '../types/note'
import type { Vault } from './device'
import { NoteRow } from './NoteRow'

export function Feed({ vault, covered, open }: {
  vault: Vault
  covered: boolean
  open: (note: Note) => void
}) {
  const list = useRef<HTMLElement>(null)
  const notes = vault.route.kind === 'home' ? vault.visibleNotes : []

  useLayoutEffect(() => {
    const feed = list.current
    if (!covered || !feed) return
    const top = feed.scrollTop
    // WebKit can pan the background when the software keyboard appears.
    return () => { feed.scrollTop = top }
  }, [covered])

  return (
    <main className="cn-ios-scroll" ref={list}>
      {vault.loading ? <div className="cn-ios-empty" role="status">正在读取笔记…</div>
        : !vault.vaultPath ? <div className="cn-ios-empty">
          <strong>无法打开笔记</strong><button onClick={() => void vault.refreshWorkspace()}>重试</button>
        </div>
        : !notes.length ? <div className="cn-ios-empty" role="status">
          <span className="cn-ios-crow" aria-hidden /><strong>写下第一条笔记</strong>
        </div>
        : <div className="cn-ios-feed">
          {notes.map(note => 'content' in note && <NoteRow key={note.id} note={note} covered={covered} open={open} />)}
        </div>}
    </main>
  )
}
