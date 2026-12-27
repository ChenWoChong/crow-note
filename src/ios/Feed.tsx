import { Archive, ArrowDown, Hash, LoaderCircle, Search, Trash2 } from 'lucide-react'
import { useLayoutEffect, useRef, useState, type ReactNode, type TouchEvent } from 'react'
import type { Note } from '../types/note'
import { Empty } from './Controls'
import { feedback, type Vault } from './device'
import { NoteActions, TrashConfirmation } from './NoteActions'
import { NoteRow } from './NoteRow'
import { SearchTools } from './Search'

function usePullToRefresh(vault: Vault) {
  const start = useRef<{ x: number; y: number; ready: boolean } | null>(null)
  const [pull, setPull] = useState(0)
  const ready = pull >= 60
  const reset = () => { start.current = null; setPull(0) }
  const onTouchStart = (event: TouchEvent<HTMLElement>) => {
    if (vault.selecting || vault.syncing || event.currentTarget.scrollTop > 0 || event.touches.length !== 1
      || (event.target as Element).closest('.cn-ios-quick')) return reset()
    const touch = event.touches[0]
    start.current = { x: touch.clientX, y: touch.clientY, ready: false }
  }
  const onTouchMove = (event: TouchEvent<HTMLElement>) => {
    if (!start.current) return
    const touch = event.touches[0]
    const dy = touch.clientY - start.current.y
    if (dy < 0 || Math.abs(touch.clientX - start.current.x) > dy || event.currentTarget.scrollTop > 0) {
      reset()
      return
    }
    const next = Math.min(80, dy * 0.52)
    if (next >= 60 && !start.current.ready) feedback('impact')
    start.current.ready = next >= 60
    setPull(next)
  }
  const onTouchEnd = () => {
    if (start.current?.ready && !vault.syncing) void vault.refreshWorkspace()
    reset()
  }
  const indicator = (pull > 0 || vault.syncing) && (
    <div className="cn-ios-pull" style={{ height: vault.syncing ? 48 : pull }} role="status">
      {vault.syncing ? <LoaderCircle size={18} /> : <ArrowDown size={18} style={{ transform: ready ? 'rotate(180deg)' : '' }} />}
      {vault.syncing ? '正在刷新…' : ready ? '松开刷新' : '下拉刷新'}
    </div>
  )
  return { indicator, handlers: { onTouchStart, onTouchMove, onTouchEnd, onTouchCancel: reset } }
}

function NoNotes({ vault }: { vault: Vault }) {
  const kind = vault.route.kind
  if (!vault.vaultPath) {
    return (
      <Empty title="暂时无法打开笔记库">
        <button onClick={() => window.location.reload()}>重新加载</button>
      </Empty>
    )
  }
  if (kind === 'search' || vault.hasSearchCriteria) {
    if (!vault.hasSearchCriteria) return null
    return (
      <Empty title="没有找到相关笔记" hint="试试其他关键词，或减少筛选条件。" icon={Search}>
        <button onClick={() => vault.setRoute(vault.route)}>清除搜索条件</button>
      </Empty>
    )
  }
  if (kind === 'trash') return <Empty title="回收站是空的" icon={Trash2} />
  if (kind === 'archive') return <Empty title="还没有归档的笔记" icon={Archive} />
  return <Empty title={kind === 'home' ? '记下第一个想法' : '这个标签下还没有笔记'}
    hint="轻点记录区，写下此刻的想法。" icon={kind === 'label' ? Hash : undefined} />
}

// Restoring an absolute scrollTop alone loses the last card when WebKit
// finishes dismissing the keyboard or a deferred Markdown preview resizes.
function useReadingPosition(covered: boolean) {
  const list = useRef<HTMLElement>(null)
  const bookmark = useRef<{ item?: Element; offset: number; top: number; count: number } | null>(null)

  useLayoutEffect(() => {
    const feed = list.current
    if (!feed) return
    const items = feed.querySelectorAll('article')
    const top = feed.getBoundingClientRect().top
    if (covered) {
      const item = feed.scrollTop > 0
        ? Array.from(items).find(row => row.getBoundingClientRect().bottom > top) : undefined
      bookmark.current = { item, offset: item ? item.getBoundingClientRect().top - top : 0,
        top: feed.scrollTop, count: items.length }
      return
    }
    const saved = bookmark.current
    bookmark.current = null
    // A newly saved note has its own scrollIntoView destination.
    if (!saved || saved.count !== items.length) return
    const restore = () => {
      if (saved.item?.isConnected) {
        feed.scrollTop += saved.item.getBoundingClientRect().top - feed.getBoundingClientRect().top - saved.offset
      } else feed.scrollTop = saved.top
    }
    restore()
    if (!saved.item) return
    // Follow the last WebKit scroll correction before the next paint.
    const frame = requestAnimationFrame(restore)
    return () => cancelAnimationFrame(frame)
  }, [covered])
  return list
}

export function Feed({ vault, covered, children }: { vault: Vault; covered: boolean; children?: ReactNode }) {
  const [revealed, setRevealed] = useState<string | null>(null)
  const [actions, setActions] = useState<string | null>(null)
  const [confirmation, setConfirmation] = useState<Note | 'all' | null>(null)
  const { indicator, handlers } = usePullToRefresh(vault)
  const list = useReadingPosition(covered)

  // Sorting and filtering start a new result set. Editing a note or returning
  // from a sheet without changing criteria keeps the reader's position.
  useLayoutEffect(() => {
    list.current?.scrollTo({ top: 0 })
  }, [list, vault.sort, vault.oldestFirst, vault.searchQuery, vault.dateFilter, vault.typeFilter, vault.labelFilter, vault.colorFilter])
  const searching = vault.route.kind === 'search'
  const notes = vault.visibleNotes
  const active = notes.find((note) => note.id === actions)
  const results = searching || (vault.route.kind === 'home' && vault.hasSearchCriteria)
  const pinned = !results && vault.route.kind !== 'trash' ? notes.filter(note => note.pinned) : []
  const archived = results ? notes.filter(note => note.archived) : []
  const others = results ? notes.filter(note => !note.archived) : pinned.length ? notes.filter(note => !note.pinned) : notes
  const divided = pinned.length > 0 && others.length > 0
  const groups = [
    { key: 'pinned', title: divided && '已固定', notes: pinned },
    { key: 'notes', title: divided ? '其他' : archived.length > 0 && '笔记', notes: others },
    { key: 'archived', title: '归档', notes: archived },
  ]

  return (
    <>
      <main ref={list} className="cn-ios-scroll" {...handlers} onPointerDown={(event) => {
        if (revealed && !(event.target as Element).closest('[data-revealed=true]')) setRevealed(null)
      }}>
        {indicator}
        {children}
        {!vault.selecting && (searching || vault.hasSearchCriteria) && <SearchTools vault={vault} />}
        {vault.route.kind === 'trash' && notes.length > 0 && (
          <div className="cn-ios-trash-tools">
            <span>回收站内的笔记只读</span>
            <button onClick={() => setConfirmation('all')}>清空回收站</button>
          </div>
        )}
        {vault.loading ? <Empty title="正在读取笔记…" /> : notes.length === 0 && <NoNotes vault={vault} />}
        {groups.map(({ key, title, notes: group }) => group.length > 0 && (
          <section key={key} className="cn-ios-feed">
            {title && <h2 className="cn-ios-section">{title}</h2>}
            {group.map((note) => (
              <NoteRow key={note.id} covered={covered} vault={vault} note={note} revealed={!vault.selecting && revealed === note.id}
                reveal={(open) => setRevealed(open ? note.id : null)}
                more={() => { setRevealed(null); setActions(note.id) }}
                confirmDelete={() => setConfirmation(note)} />
            ))}
          </section>
        ))}
      </main>
      {active && <NoteActions vault={vault} note={active} close={() => setActions(null)} />}
      {confirmation && <TrashConfirmation vault={vault}
        note={confirmation === 'all' ? undefined : confirmation} close={() => setConfirmation(null)} />}
    </>
  )
}
