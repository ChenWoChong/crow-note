import { Archive, ArrowDown, Bell, Hash, LoaderCircle, Search, Trash2 } from 'lucide-react'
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
      <Empty title="没有找到相关记事" hint="试试其他关键词，或减少筛选条件。" icon={Search}>
        <button onClick={() => vault.setRoute(vault.route)}>清除搜索条件</button>
      </Empty>
    )
  }
  if (kind === 'trash') return <Empty title="回收站是空的" icon={Trash2} />
  if (kind === 'archive') return <Empty title="还没有归档的记事" icon={Archive} />
  if (kind === 'reminders') return <Empty title="还没有提醒" hint="写记事时，点铃铛设置提醒时间。" icon={Bell} />
  return <Empty title={kind === 'home' ? '记下第一个想法' : '这个标签下还没有记事'}
    hint="轻点记录区，写下此刻的想法。" icon={kind === 'label' ? Hash : undefined} />
}

export function Feed({ vault, covered, children }: { vault: Vault; covered: boolean; children?: ReactNode }) {
  const [revealed, setRevealed] = useState<string | null>(null)
  const [actions, setActions] = useState<string | null>(null)
  const [confirmation, setConfirmation] = useState<Note | 'all' | null>(null)
  const { indicator, handlers } = usePullToRefresh(vault)
  const list = useRef<HTMLElement>(null)
  const readingPosition = useRef(0)
  // WebKit sometimes scrolls the underlying view when an editor takes focus.
  // Restore it before a newly saved note requests its own scrollIntoView.
  useLayoutEffect(() => {
    if (!list.current) return
    if (covered) readingPosition.current = list.current.scrollTop
    else list.current.scrollTop = readingPosition.current
  }, [covered])

  // Sorting and filtering start a new result set. Editing a note or returning
  // from a sheet without changing criteria keeps the reader's position.
  useLayoutEffect(() => {
    if (list.current) list.current.scrollTop = 0
  }, [vault.sort, vault.oldestFirst, vault.searchQuery, vault.dateFilter, vault.typeFilter, vault.labelFilter, vault.colorFilter])
  const searching = vault.route.kind === 'search'
  const notes = vault.visibleNotes
  const active = notes.find((note) => note.id === actions)
  const groups: [string, Note[]][] = searching || (vault.route.kind === 'home' && vault.hasSearchCriteria)
    ? [['记事', notes.filter((note) => !note.archived)], ['归档', notes.filter((note) => note.archived)]]
    : [['', notes]]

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
            <span>回收站内的记事只读</span>
            <button onClick={() => setConfirmation('all')}>清空回收站</button>
          </div>
        )}
        {vault.loading ? <Empty title="正在读取记事…" /> : notes.length === 0 && <NoNotes vault={vault} />}
        {groups.map(([title, group]) => group.length > 0 && (
          <section key={title} className="cn-ios-feed">
            {title && <h2 className="cn-ios-section">{title}</h2>}
            {group.map((note) => (
              <NoteRow key={note.id} vault={vault} note={note} revealed={!vault.selecting && revealed === note.id}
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
