import { Check, Pencil, Plus, Tag, Trash2, X } from 'lucide-react'
import { useRef, useState } from 'react'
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
  const [pending, setPending] = useState<{ label: string; mergeInto?: string } | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const createInput = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const name = newLabel.trim()
  const duplicate = labels.includes(name)
  const renamed = editingValue.trim()
  const canRename = renamed !== '' && renamed !== editingLabel

  const focusLabel = (label: string) => {
    requestAnimationFrame(() => {
      const buttons = listRef.current?.querySelectorAll<HTMLButtonElement>('[data-edit-label]')
      const target = Array.from(buttons ?? []).find((button) => button.dataset.editLabel === label)
      target?.focus()
    })
  }

  const cancelRename = () => {
    if (editingLabel) focusLabel(editingLabel)
    setEditingLabel(null)
    setError('')
  }

  const dialogRef = useModalFocus(() => {
    if (saving) return
    if (editingLabel !== null) cancelRename()
    else onClose()
  })

  const save = async (action: () => Promise<void>, success: () => void) => {
    if (saving) return
    setSaving(true)
    setError('')
    try {
      await action()
      success()
    } catch {
      setError('标签保存失败，请检查笔记库后重试')
    } finally {
      setSaving(false)
    }
  }

  const submitCreate = () => {
    if (!name || duplicate) return
    void save(() => onCreateLabel(name), () => {
      setNewLabel('')
      createInput.current?.focus()
    })
  }

  const rename = (from: string, to: string) => {
    void save(() => onRenameLabel(from, to), () => {
      setEditingLabel(null)
      focusLabel(to)
    })
  }

  const submitRename = (label: string) => {
    if (!canRename) return
    if (labels.includes(renamed)) setPending({ label, mergeInto: renamed })
    else rename(label, renamed)
  }

  return (
    <div className="cn-modal-backdrop" onClick={() => { if (!saving) onClose() }} role="presentation">
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="cn-edit-labels-modal"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="修改标签"
        aria-busy={saving}
      >
        <div className="cn-edit-labels-header">修改标签</div>

        <div className="cn-edit-labels-row">
          <button
            type="button"
            className="cn-icon-btn"
            disabled={saving}
            onClick={() => {
              setNewLabel('')
              setError('')
              createInput.current?.focus()
            }}
            title={newLabel ? '清除' : '新建'}
          >
            {newLabel ? <X size={16} /> : <Plus size={16} />}
          </button>
          <input
            type="text"
            className="cn-edit-labels-input"
            ref={createInput}
            placeholder="创建新标签"
            aria-label="创建新标签"
            aria-invalid={duplicate}
            readOnly={saving}
            value={newLabel}
            data-initial-focus
            onChange={(event) => {
              setError('')
              setNewLabel(event.target.value)
            }}
            onKeyDown={(event) => {
              if (isComposing(event.nativeEvent) || event.key !== 'Enter') return
              event.preventDefault()
              submitCreate()
            }}
          />
          <button
            type="button"
            className="cn-icon-btn"
            disabled={!name || duplicate || saving}
            onClick={submitCreate}
            title="创建标签"
          >
            <Check size={16} />
          </button>
        </div>

        {error || duplicate ? (
          <div className="cn-edit-labels-error" role="alert">{error || '该标签已存在'}</div>
        ) : null}

        <div className="cn-edit-labels-list" ref={listRef}>
          {labels.map((label) => {
            const isEditing = editingLabel === label
            const startRename = () => {
              if (saving) return
              setError('')
              setEditingLabel(label)
              setEditingValue(label)
            }
            return (
              <div key={label} className="cn-edit-labels-row cn-edit-labels-item">
                <button
                  type="button"
                  className="cn-icon-btn cn-label-delete-swap"
                  disabled={saving}
                  onClick={() => isEditing ? cancelRename() : setPending({ label })}
                  title={isEditing ? '取消重命名' : '删除标签'}
                  aria-label={isEditing ? '取消重命名' : `删除标签 ${label}`}
                >
                  {isEditing ? <X size={15} /> : (
                    <>
                      <Tag size={15} className="cn-label-swap-tag" />
                      <Trash2 size={15} className="cn-label-swap-trash" />
                    </>
                  )}
                </button>

                {isEditing ? (
                  <input
                    type="text"
                    className="cn-edit-labels-input"
                    value={editingValue}
                    aria-label={`重命名 ${label}`}
                    readOnly={saving}
                    autoFocus
                    onFocus={(event) => event.target.select()}
                    onChange={(event) => {
                      setError('')
                      setEditingValue(event.target.value)
                    }}
                    onKeyDown={(event) => {
                      if (isComposing(event.nativeEvent) || event.key !== 'Enter') return
                      event.preventDefault()
                      submitRename(label)
                    }}
                  />
                ) : (
                  <span
                    className="cn-edit-labels-name"
                    title={label}
                    onClick={startRename}
                  >
                    {label}
                  </span>
                )}

                <button
                  type="button"
                  className="cn-icon-btn"
                  data-edit-label={label}
                  disabled={saving || (isEditing && !canRename)}
                  onClick={() => isEditing ? submitRename(label) : startRename()}
                  aria-label={isEditing ? '保存标签名' : `重命名标签 ${label}`}
                  title={isEditing ? '保存标签名' : '重命名标签'}
                >
                  {isEditing ? <Check size={15} /> : <Pencil size={15} />}
                </button>
              </div>
            )
          })}
        </div>

        <div className="cn-edit-labels-footer">
          <button type="button" className="cn-close-btn" disabled={saving} onClick={onClose}>
            完成
          </button>
        </div>
      </div>

      {pending ? (
        <ConfirmDialog
          title={pending.mergeInto ? '要合并标签吗？' : '要删除标签吗？'}
          message={pending.mergeInto
            ? `“${pending.mergeInto}”已存在。所有“${pending.label}”标签都会替换为“${pending.mergeInto}”，此操作无法撤销。`
            : `将从所有记事中移除“${pending.label}”标签。记事会保留。`}
          confirmLabel={pending.mergeInto ? '合并' : '删除'}
          destructive
          onCancel={() => setPending(null)}
          onConfirm={() => {
            setPending(null)
            if (pending.mergeInto) rename(pending.label, pending.mergeInto)
            else void save(() => onDeleteLabel(pending.label), () => createInput.current?.focus())
          }}
        />
      ) : null}
    </div>
  )
}
