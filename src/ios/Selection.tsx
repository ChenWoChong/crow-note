import {
  Archive, ArchiveRestore, Check, Hash, Minus, Palette, Pin, PinOff, Plus, Trash2,
} from 'lucide-react'
import { useRef, useState } from 'react'
import { ConfirmDialog } from '../components/ConfirmDialog'
import type { Note } from '../types/note'
import { BottomBar, Row, Sheet } from './Controls'
import { feedback, type Vault } from './device'
import { ColorPicker } from './Metadata'

export function SelectionHeader({ vault }: { vault: Vault }) {
  const all = vault.selectedIds.length === vault.visibleNotes.length
  return (
    <header className="cn-ios-header cn-ios-select-header">
      <button onClick={all ? vault.clearSelection : vault.selectVisibleNotes}>{all ? '取消全选' : '全选'}</button>
      <h1 aria-live="polite">已选 {vault.selectedIds.length} 条笔记</h1>
      <button onClick={() => vault.finishSelection()}>完成</button>
    </header>
  )
}

function BatchLabels({ labels, selected, apply, close }: {
  labels: string[]
  selected: Note[]
  apply: (patch: Map<string, boolean>) => void
  close: () => void
}) {
  const [changes, setChanges] = useState(new Map<string, boolean>())
  const [input, setInput] = useState('')
  const name = input.trim().replace(/^#+/, '').trim()
  const choices = [...new Set([...labels, ...changes.keys()])]
  const toggle = (label: string) => {
    const all = selected.every(note => note.labels.includes(label))
    const mixed = !all && selected.some(note => note.labels.includes(label))
    const next = new Map(changes)
    // For mixed sets offer "add to all", "remove from all", then "leave unchanged".
    if (!next.has(label)) next.set(label, !all)
    else if (mixed && next.get(label)) next.set(label, false)
    else next.delete(label)
    setChanges(next)
  }
  const add = () => {
    if (!name) return
    setChanges(new Map(changes).set(name, true))
    setInput('')
  }
  return (
    <Sheet title="批量标签" close={close} action={<button disabled={!changes.size}
      onClick={() => apply(changes)}>应用</button>}>
      <form className="cn-ios-label-form" onSubmit={event => { event.preventDefault(); add() }}>
        <Hash size={18} />
        <input aria-label="查找或新建标签" placeholder="查找或新建标签" value={input}
          onChange={event => setInput(event.target.value)} enterKeyHint="done" />
        <button type="submit" aria-label="添加至全部" disabled={!name}><Plus size={20} /></button>
      </form>
      {choices.filter(key => key.toLowerCase().includes(name.toLowerCase())).map(label => {
        const total = selected.filter(note => note.labels.includes(label)).length
        const on = changes.get(label) ?? total === selected.length
        const mixed = !changes.has(label) && !on && total > 0
        return (
          <Row key={label} icon={Hash} aria-label={label} aria-pressed={mixed ? 'mixed' : on}
            trailing={on ? <Check size={19} /> : mixed ? <><Minus size={16} />部分已有</>
              : changes.has(label) ? '移除' : null} onClick={() => toggle(label)}>
            {label}
          </Row>
        )
      })}
    </Sheet>
  )
}

export function SelectionBar({ vault }: { vault: Vault }) {
  const [panel, setPanel] = useState<'labels' | 'color' | 'trash' | null>(null)
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const ids = new Set(vault.selectedIds)
  const selected = vault.visibleNotes.filter(note => !note.trashed && ids.has(note.id))
  const disabled = !selected.length || busy
  const pinned = !disabled && selected.every(note => note.pinned)
  const archived = !disabled && selected.every(note => note.archived)
  const color = selected[0]?.color
  const close = () => setPanel(null)
  const update = async (patch: Parameters<Vault['bulkUpdate']>[0], message: string) => {
    if (lock.current || disabled) return
    lock.current = true
    setBusy(true)
    close()
    try {
      await vault.bulkUpdate(patch, message, true)
      // bulkUpdate clears only successful IDs. Failures stay selectable for retry.
      vault.finishSelection(true)
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  const label = (changes: Map<string, boolean>) => {
    void update(note => {
      const labels = new Set(note.labels)
      for (const [key, add] of changes) {
        if (add) labels.add(key)
        else labels.delete(key)
      }
      return { labels: [...labels] }
    }, '已更新标签')
  }

  return (
    <>
      <div className="cn-ios-batch" aria-busy={busy}>
        <BottomBar label="批量操作">
          <button data-batch="pin" disabled={disabled} onClick={() => void update(() => ({ pinned: !pinned, archived: false }),
            pinned ? '已取消置顶' : '已置顶')}>
            {pinned ? <PinOff size={21} /> : <Pin size={21} />}{pinned ? '取消置顶' : '置顶'}
          </button>
          <button disabled={disabled} onClick={() => setPanel('labels')}><Hash size={21} />标签</button>
          <button disabled={disabled} onClick={() => setPanel('color')}><Palette size={21} />背景色</button>
          <button data-batch="archive" disabled={disabled} onClick={() => void update(() => ({ archived: !archived, pinned: false }),
            archived ? '已取消归档' : '已归档')}>
            {archived ? <ArchiveRestore size={21} /> : <Archive size={21} />}{archived ? '取消归档' : '归档'}
          </button>
          <button data-batch="trash" disabled={disabled} onClick={() => { feedback('impact'); setPanel('trash') }}>
            <Trash2 size={21} />回收站
          </button>
        </BottomBar>
      </div>
      {panel === 'labels' && <BatchLabels labels={vault.labels} selected={selected} close={close} apply={label} />}
      {panel === 'color' && <ColorPicker color={selected.every(n => n.color === color) ? color : undefined}
        choose={color => void update(() => ({ color }), '已更新背景色')} close={close} />}
      {panel === 'trash' && <ConfirmDialog destructive title={`将 ${selected.length} 条笔记移至回收站？`}
        message="可以在回收站还原这些笔记。" confirmLabel="移至回收站" onCancel={close}
        onConfirm={() => void update(() => ({ trashed: true, pinned: false }), '已移至回收站')} />}
    </>
  )
}
