import { Archive, ArchiveRestore, Copy, CopyPlus, Pin, PinOff, RotateCcw, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { ConfirmDialog } from '../components/ConfirmDialog'
import type { Note } from '../types/note'
import { Row, Sheet } from './Controls'
import type { Vault } from './device'

export function TrashConfirmation({ vault, note, close }: {
  vault: Vault
  note?: Note
  close: () => void
}) {
  const [targets] = useState(() => vault.notes.filter(item => item.trashed))
  return (
    <ConfirmDialog destructive title={note ? '永久删除这条记事？' : '清空回收站？'}
      message={note
        ? `「${note.title || note.content.slice(0, 40) || '无标题记事'}」的本地文件将被删除，无法恢复。`
        : '将永久删除回收站中的所有记事和不再使用的图片，无法恢复。'}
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
  const run = (operation: () => Promise<unknown>) => {
    close()
    void operation()
  }
  const copy = async () => {
    try {
      await navigator.clipboard.writeText([note.title, note.content].filter(Boolean).join('\n\n'))
      vault.showToast('已复制 Markdown')
    } catch {
      vault.showToast('复制失败，请检查剪贴板权限')
    }
  }
  return (
    <>
      <Sheet title="记事操作" close={close}>
        {detail && <div className="cn-ios-file-info">
          <span>{note.fileName}</span>
          <span>更新于 {new Date(note.updatedAt).toLocaleString('zh-CN')}</span>
        </div>}
        {note.trashed ? (
          <>
            <Row icon={RotateCcw} onClick={() => run(() => vault.restoreFromTrash(note))}>还原</Row>
            <Row icon={Trash2} danger onClick={() => setConfirm(true)}>永久删除</Row>
          </>
        ) : (
          <>
            {!detail && <Row icon={note.pinned ? PinOff : Pin}
              onClick={() => run(() => vault.patchNote(note, { pinned: !note.pinned, archived: false }))}>
              {note.pinned ? '取消置顶' : '置顶'}
            </Row>}
            <Row icon={note.archived ? ArchiveRestore : Archive} onClick={() => run(async () => {
              if (await vault.toggleArchive(note) && detail) vault.setActiveNoteId(null)
            })}>
              {note.archived ? '取消归档' : '归档'}
            </Row>
            <Row icon={Copy} onClick={() => run(copy)}>复制 Markdown</Row>
            <Row icon={CopyPlus} onClick={() => run(() => vault.duplicateNote(note))}>制作副本</Row>
            <Row icon={Trash2} danger onClick={() => run(async () => {
              if (await vault.moveToTrash(note) && detail) vault.setActiveNoteId(null)
            })}>移至回收站</Row>
          </>
        )}
      </Sheet>
      {confirm && <TrashConfirmation vault={vault} note={note} close={() => setConfirm(false)} />}
    </>
  )
}
