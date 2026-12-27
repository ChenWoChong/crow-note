import {
  Archive, ArchiveRestore, ArrowDown, ArrowUp, CircleCheck, Copy, Hash, Palette, Pencil, Pin, PinOff, RotateCcw, Trash2,
} from 'lucide-react'
import { useState } from 'react'
import { ConfirmDialog } from '../components/ConfirmDialog'
import type { Note } from '../types/note'
import { copyNoteText, documentLength } from '../lib/documentText'
import { Row, Sheet } from './Controls'
import type { OpenMode, Vault } from './device'
import { groupMove } from './feedActions'

export function TrashConfirmation({ vault, note, close }: {
  vault: Vault
  note?: Note
  close: () => void
}) {
  const [targets] = useState(() => vault.notes.filter(item => item.trashed))
  return (
    <ConfirmDialog destructive title={note ? '永久删除这条笔记？' : '清空回收站？'}
      message={note
        ? `「${note.title || note.content.slice(0, 40) || '无标题笔记'}」的本地文件将被删除，无法恢复。`
        : '将永久删除回收站中的所有笔记和不再使用的图片，无法恢复。'}
      confirmLabel={note ? '永久删除' : '清空回收站'} onCancel={close}
      onConfirm={() => {
        if (note?.trashed) void vault.deleteForever(note)
        else if (!note) void vault.emptyTrash(targets)
        close()
      }} />
  )
}

export function NoteActions({ vault, note, close, detail = false }: {
  vault: Vault
  note: Note
  close: () => void
  detail?: boolean
}) {
  const [confirm, setConfirm] = useState(false)
  const order = !detail && groupMove(vault, note)
  const edit = (mode: OpenMode) => {
    if (note.trashed) return
    close()
    vault.setActiveNoteId(note.id, mode)
  }
  const run = (operation: () => Promise<unknown>) => {
    close()
    void operation()
  }
  return (
    <>
      <Sheet title="笔记操作" close={close}>
        {note.trashed ? (
          <>
            <Row icon={RotateCcw} onClick={() => run(() => vault.restoreFromTrash(note))}>还原</Row>
            <Row icon={Trash2} danger onClick={() => setConfirm(true)}>永久删除</Row>
          </>
        ) : (
          <>
            {!detail && <Row icon={Pencil} onClick={() => edit('edit')}>编辑</Row>}
            {!detail && <Row icon={CircleCheck} onClick={() => { close(); vault.beginSelection(note.id) }}>多选笔记</Row>}
            <Row icon={Copy} onClick={() => run(() => copyNoteText(note, vault.showToast))}>复制</Row>
            {!detail && <Row icon={note.pinned ? PinOff : Pin}
              onClick={() => run(() => vault.patchNote(note, { pinned: !note.pinned, archived: false }))}>
              {note.pinned ? '取消置顶' : '置顶'}
            </Row>}
            {order && <div className="cn-ios-move" role="group" aria-label="调整组内顺序">
              <Row icon={ArrowUp} disabled={!order.up} onClick={() => run(() => order.move(-1))}>上移笔记</Row>
              <Row icon={ArrowDown} disabled={!order.down} onClick={() => run(() => order.move(1))}>下移笔记</Row>
            </div>}
            <Row icon={note.archived ? ArchiveRestore : Archive} onClick={() => run(async () => {
              if (await vault.toggleArchive(note) && detail) vault.setActiveNoteId(null)
            })}>
              {note.archived ? '取消归档' : '归档'}
            </Row>
            {!detail && <>
              <Row icon={Hash} onClick={() => edit('labels')}>标签</Row>
              <Row icon={Palette} onClick={() => edit('color')}>背景色</Row>
            </>}
            <Row icon={Trash2} danger onClick={() => run(async () => {
              if (await vault.moveToTrash(note) && detail) vault.setActiveNoteId(null)
            })}>移至回收站</Row>
          </>
        )}
        <div className="cn-ios-file-info">
          {detail && <span>{note.fileName}</span>}
          <span>{documentLength(note.content)} 字 · 更新于 {new Date(note.updatedAt).toLocaleString('zh-CN')}</span>
        </div>
      </Sheet>
      {confirm && <TrashConfirmation vault={vault} note={note} close={() => setConfirm(false)} />}
    </>
  )
}
