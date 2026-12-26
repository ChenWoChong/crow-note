import { isComposing } from '../lib/shortcuts'
import { Check, Pencil, Plus, Tag, Trash2, X } from 'lucide-react'
import { useRef, useState } from 'react'
import { useDialogFocus } from '../hooks/useDialogFocus'
import { ConfirmDialog } from './ConfirmDialog'
import { Button } from './ui/button'

interface EditLabelsModalProps {
  labels: string[]
  onClose: () => void
  onCreateLabel: (name: string) => Promise<void>
  onRenameLabel: (oldName: string, newName: string) => Promise<void>
  onDeleteLabel: (name: string) => Promise<void>
}

export function EditLabelsModal({
  labels,
  onClose,
  onCreateLabel,
  onRenameLabel,
  onDeleteLabel,
}: EditLabelsModalProps) {
  const [newLabel, setNewLabel] = useState('')
  const [editingLabel, setEditingLabel] = useState<string | null>(null)
  const [editingValue, setEditingValue] = useState('')
  const [pendingDelete, setPendingDelete] = useState<string | null>(null)
  const [confirmMerge, setConfirmMerge] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const dialog = useRef<HTMLDivElement>(null)
  const newInput = useRef<HTMLInputElement>(null)
  const duplicate = labels.includes(newLabel.trim())
  const emptyRename = editingLabel !== null && !editingValue.trim()
  const validation = emptyRename ? '标签名称不能为空' : duplicate ? '该标签已存在' : ''
  useDialogFocus(dialog, true, () => {
    if (busy) return
    if (editingLabel) {
      setEditingLabel(null)
      setError('')
      newInput.current?.focus()
    } else onClose()
  })

  const save = async (action: () => Promise<void>, close = false) => {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await action()
      if (close) onClose()
      else newInput.current?.focus()
    } catch {
      setError('未能保存标签，请重试')
    } finally {
      setBusy(false)
    }
  }

  const submit = (oldName: string | null, close = false) => {
    const clean = (oldName ? editingValue : newLabel).trim()
    if (!clean) {
      setError('标签名称不能为空')
      return
    }
    if (!confirmMerge && oldName !== clean && labels.includes(clean)) {
      if (oldName) setConfirmMerge(true)
      else setError('该标签已存在')
      return
    }
    setConfirmMerge(false)
    void save(async () => {
      if (oldName) {
        if (clean !== oldName) await onRenameLabel(oldName, clean)
        setEditingLabel(null)
      } else {
        await onCreateLabel(clean)
        setNewLabel('')
      }
    }, close)
  }

  return (
    <div className="cn-modal-backdrop" onClick={() => !busy && onClose()} role="presentation">
      <div
        ref={dialog}
        className="cn-edit-labels-modal"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="修改标签"
      >
        <div className="cn-edit-labels-header">修改标签</div>

        <div className="cn-edit-labels-row">
          <Button
            variant="ghost"
            size="icon"
            disabled={busy}
            onClick={() => {
              setNewLabel('')
              setError('')
              newInput.current?.focus()
            }}
            title={newLabel ? '清除' : '新建'}
          >
            {newLabel ? <X size={16} /> : <Plus size={16} />}
          </Button>
          <input
            type="text"
            className="cn-edit-labels-input"
            placeholder="创建新标签"
            aria-label="创建新标签"
            aria-invalid={duplicate}
            aria-describedby={duplicate ? 'cn-label-validation' : undefined}
            value={newLabel}
            ref={newInput}
            data-initial-focus
            readOnly={busy}
            onChange={(event) => {
              setNewLabel(event.target.value)
              setError('')
            }}
            onKeyDown={(event) => {
              if (isComposing(event.nativeEvent) || event.key !== 'Enter') return
              event.preventDefault()
              if (newLabel.trim() && !duplicate) submit(null)
            }}
          />
          <Button
            variant="ghost"
            size="icon"
            disabled={!newLabel.trim() || duplicate || busy}
            onClick={() => submit(null)}
            title="创建标签"
          >
            <Check size={16} />
          </Button>
        </div>

        <div className="cn-edit-labels-list">
          {labels.map((label) => {
            const isEditing = editingLabel === label
            return (
              <div key={label} className="cn-edit-labels-row cn-edit-labels-item">
                <Button
                  variant="ghost"
                  size="icon"
                  className="cn-label-delete-swap"
                  disabled={busy}
                  onClick={() => setPendingDelete(label)}
                  title="删除标签"
                >
                  <Tag size={15} className="cn-label-swap-tag" />
                  <Trash2 size={15} className="cn-label-swap-trash" />
                </Button>

                {isEditing ? (
                  <input
                    type="text"
                    className="cn-edit-labels-input"
                    value={editingValue}
                    aria-label={`重命名标签 ${label}`}
                    aria-invalid={emptyRename}
                    aria-describedby={emptyRename ? 'cn-label-validation' : undefined}
                    autoFocus
                    readOnly={busy}
                    onChange={(event) => {
                      setEditingValue(event.target.value)
                      setError('')
                    }}
                    onKeyDown={(event) => {
                      if (isComposing(event.nativeEvent) || event.key !== 'Enter') return
                      event.preventDefault()
                      submit(label)
                    }}
                  />
                ) : (
                  <span
                    className="cn-edit-labels-name"
                    title={label}
                    onClick={() => {
                      if (busy) return
                      setEditingLabel(label)
                      setEditingValue(label)
                    }}
                  >
                    {label}
                  </span>
                )}

                <Button
                  variant="ghost"
                  size="icon"
                  disabled={busy || (isEditing && (emptyRename || editingValue.trim() === label))}
                  onClick={() => {
                    if (isEditing) {
                      submit(label)
                    } else {
                      setEditingLabel(label)
                      setEditingValue(label)
                    }
                  }}
                  title={isEditing ? '保存标签名' : '重命名标签'}
                >
                  {isEditing ? <Check size={15} /> : <Pencil size={15} />}
                </Button>
              </div>
            )
          })}
        </div>

        <div className="cn-edit-labels-footer">
          {(error || validation) && (
            <span id="cn-label-validation" className="cn-danger-text" role="status">{error || validation}</span>
          )}
          <Button size="sm" disabled={busy || emptyRename || (!editingLabel && duplicate)} onClick={() => {
            if (editingLabel) submit(editingLabel, !newLabel.trim())
            else if (newLabel.trim()) submit(null, true)
            else onClose()
          }}>
            完成
          </Button>
        </div>
      </div>

      {confirmMerge && editingLabel && (
        <ConfirmDialog
          title="合并同名标签？"
          message={`所有使用“${editingLabel}”的笔记将改用已有标签“${editingValue.trim()}”。`}
          confirmLabel="合并"
          destructive
          onCancel={() => setConfirmMerge(false)}
          onConfirm={() => submit(editingLabel)}
        />
      )}

      {pendingDelete ? (
        <ConfirmDialog
          title="要删除标签吗？"
          message={`我们将删除“${pendingDelete}”标签并从您的所有记事中移除该标签。系统不会删除您的记事。`}
          confirmLabel="删除"
          destructive
          onCancel={() => setPendingDelete(null)}
          onConfirm={() => {
            void save(async () => {
              await onDeleteLabel(pendingDelete)
              if (editingLabel === pendingDelete) setEditingLabel(null)
            })
            setPendingDelete(null)
          }}
        />
      ) : null}
    </div>
  )
}
