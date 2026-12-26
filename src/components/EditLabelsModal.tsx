import { Check, Pencil, Plus, Tag, Trash2, X } from 'lucide-react'
import { useState } from 'react'
import { useModalFocus } from '../hooks/useModalFocus'
import { isComposing } from '../lib/shortcuts'
import { ConfirmDialog } from './ConfirmDialog'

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

  const dialogRef = useModalFocus(() => {
    if (editingLabel !== null) setEditingLabel(null)
    else onClose()
  })

  const submitCreate = () => {
    const clean = newLabel.trim()
    if (!clean) return
    void onCreateLabel(clean)
    setNewLabel('')
  }

  const submitRename = (oldName: string) => {
    const clean = editingValue.trim()
    setEditingLabel(null)
    if (clean && clean !== oldName) {
      void onRenameLabel(oldName, clean)
    }
  }

  return (
    <div className="cn-modal-backdrop" onClick={onClose} role="presentation">
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="cn-edit-labels-modal"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="修改标签"
      >
        <div className="cn-edit-labels-header">修改标签</div>

        <div className="cn-edit-labels-row">
          <button
            type="button"
            className="cn-icon-btn"
            onClick={() => setNewLabel('')}
            title={newLabel ? '清除' : '新建'}
          >
            {newLabel ? <X size={16} /> : <Plus size={16} />}
          </button>
          <input
            type="text"
            className="cn-edit-labels-input"
            placeholder="创建新标签"
            value={newLabel}
            data-initial-focus
            onChange={(event) => setNewLabel(event.target.value)}
            onKeyDown={(event) => {
              if (!isComposing(event.nativeEvent) && event.key === 'Enter') submitCreate()
            }}
          />
          <button
            type="button"
            className="cn-icon-btn"
            onClick={submitCreate}
            title="创建标签"
          >
            <Check size={16} />
          </button>
        </div>

        <div className="cn-edit-labels-list">
          {labels.map((label) => {
            const isEditing = editingLabel === label
            return (
              <div key={label} className="cn-edit-labels-row cn-edit-labels-item">
                <button
                  type="button"
                  className="cn-icon-btn cn-label-delete-swap"
                  onClick={() => setPendingDelete(label)}
                  title="删除标签"
                >
                  <Tag size={15} className="cn-label-swap-tag" />
                  <Trash2 size={15} className="cn-label-swap-trash" />
                </button>

                {isEditing ? (
                  <input
                    type="text"
                    className="cn-edit-labels-input"
                    value={editingValue}
                    autoFocus
                    onChange={(event) => setEditingValue(event.target.value)}
                    onKeyDown={(event) => {
                      if (!isComposing(event.nativeEvent) && event.key === 'Enter') submitRename(label)
                    }}
                  />
                ) : (
                  <span
                    className="cn-edit-labels-name"
                    onClick={() => {
                      setEditingLabel(label)
                      setEditingValue(label)
                    }}
                  >
                    {label}
                  </span>
                )}

                <button
                  type="button"
                  className="cn-icon-btn"
                  onClick={() => {
                    if (isEditing) {
                      submitRename(label)
                    } else {
                      setEditingLabel(label)
                      setEditingValue(label)
                    }
                  }}
                  title={isEditing ? '保存标签名' : '重命名标签'}
                >
                  {isEditing ? <Check size={15} /> : <Pencil size={15} />}
                </button>
              </div>
            )
          })}
        </div>

        <div className="cn-edit-labels-footer">
          <button type="button" className="cn-close-btn" onClick={onClose}>
            完成
          </button>
        </div>
      </div>

      {pendingDelete ? (
        <ConfirmDialog
          title="要删除标签吗？"
          message={`我们将删除“${pendingDelete}”标签并从您的所有记事中移除该标签。系统不会删除您的记事。`}
          confirmLabel="删除"
          destructive
          onCancel={() => setPendingDelete(null)}
          onConfirm={() => {
            void onDeleteLabel(pendingDelete)
            setPendingDelete(null)
          }}
        />
      ) : null}
    </div>
  )
}
