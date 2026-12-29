import { isComposing } from '../lib/shortcuts'
import { MoreHorizontal, Pencil, Plus, Tag, Trash2, X } from 'lucide-react'
import { useRef, useState } from 'react'
import { useDialogFocus } from '../hooks/useDialogFocus'
import { usePopover } from '../hooks/usePopover'
import { ConfirmDialog } from './ConfirmDialog'
import { Button } from './ui/button'

interface EditLabelsModalProps {
  labels: string[]
  onClose: () => void
  onCreateLabel: (name: string) => Promise<void>
  onChangeLabel: (name: string, replacement: string | null) => Promise<void>
}

export function EditLabelsModal({
  labels,
  onClose,
  onCreateLabel,
  onChangeLabel,
}: EditLabelsModalProps) {
  const [editingLabel, setEditingLabel] = useState<string | null>(null)
  const [value, setValue] = useState('')
  const [pendingDelete, setPendingDelete] = useState<string | null>(null)
  const [confirmMerge, setConfirmMerge] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const dialog = useRef<HTMLDivElement>(null)
  const newInput = useRef<HTMLInputElement>(null)
  const menuAnchor = useRef<HTMLDivElement>(null)
  const [menu, setMenu] = usePopover<string>(menuAnchor)
  const clean = value.trim()
  const pending = Boolean(editingLabel || clean)
  const duplicate = !editingLabel && labels.includes(clean)
  const validation = editingLabel && !clean ? '标签名称不能为空' : duplicate ? '该标签已存在' : ''

  const reset = () => {
    setEditingLabel(null)
    setValue('')
    setError('')
    requestAnimationFrame(() => newInput.current?.focus())
  }
  const cancel = () => {
    if (busy) return
    if (pending) reset()
    else onClose()
  }
  useDialogFocus(dialog, true, cancel)

  const save = async (action: () => Promise<void>) => {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await action()
      reset()
    } catch {
      setError('未能保存标签，请重试')
    } finally {
      setBusy(false)
    }
  }

  const submit = () => {
    if (busy || validation) return
    if (!pending) return onClose()
    if (editingLabel === clean) return reset()
    if (editingLabel && !confirmMerge && labels.includes(clean)) {
      setConfirmMerge(true)
      return
    }
    setConfirmMerge(false)
    void save(() => editingLabel ? onChangeLabel(editingLabel, clean) : onCreateLabel(clean))
  }

  const inputProps = {
    className: 'cn-edit-labels-input',
    value,
    readOnly: busy,
    'aria-invalid': Boolean(validation),
    'aria-describedby': validation ? 'cn-label-validation' : undefined,
    onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
      setValue(event.target.value)
      setError('')
    },
    onKeyDown: (event: React.KeyboardEvent<HTMLInputElement>) => {
      if (isComposing(event.nativeEvent) || event.key !== 'Enter' || event.repeat) return
      event.preventDefault()
      if (pending) submit()
    },
  }

  return (
    <div className="cn-modal-backdrop" onClick={cancel} role="presentation">
      <div
        ref={dialog}
        className="cn-edit-labels-modal"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="管理全库标签"
      >
        <div className="cn-edit-labels-header">管理全库标签</div>
        <div className="cn-edit-labels-row">
          <Plus size={16} className="cn-label-marker" />
          <input {...inputProps} type="text" placeholder="创建新标签" aria-label="创建新标签"
            ref={newInput} data-initial-focus disabled={Boolean(editingLabel)}
            value={editingLabel ? '' : value} aria-invalid={duplicate}
            aria-describedby={duplicate ? 'cn-label-validation' : undefined} />
          {!editingLabel && value && (
            <Button variant="ghost" size="icon" disabled={busy} onClick={reset} aria-label="清除">
              <X size={16} />
            </Button>
          )}
        </div>

        <div className="cn-edit-labels-list" data-scrollbar="">
          {labels.map(label => {
            const rename = () => {
              if (pending || busy) return
              setEditingLabel(label)
              setValue(label)
              setError('')
            }
            return (
              <div key={label} className="cn-edit-labels-row cn-edit-labels-item">
                <Tag size={15} className="cn-label-marker" />
                {editingLabel === label ? (
                  <>
                    <input {...inputProps} type="text" autoFocus aria-label={`重命名标签 ${label}`} />
                    <Button variant="ghost" size="icon" disabled={busy} title="取消重命名" onClick={reset}>
                      <X size={15} />
                    </Button>
                  </>
                ) : (
                  <>
                    <button type="button" className="cn-edit-labels-name" title={label} disabled={pending || busy}
                      onClick={rename}>{label}</button>
                    {!pending && (
                      <div className="cn-label-row-actions">
                        <Button variant="ghost" size="icon-sm" disabled={busy}
                          aria-label={`重命名标签 ${label}`} title="重命名标签" onClick={rename}>
                          <Pencil size={15} />
                        </Button>
                        <div className="cn-popover-anchor" ref={menu === label ? menuAnchor : null}>
                          <Button variant="ghost" size="icon-sm" disabled={busy}
                            title="更多" aria-label={`${label}的更多操作`} aria-expanded={menu === label}
                            aria-haspopup="menu" onClick={() => setMenu(menu === label ? null : label)}>
                            <MoreHorizontal size={15} />
                          </Button>
                          {menu === label && (
                            <div className="cn-popover cn-more-menu" role="menu">
                              <button type="button" role="menuitem" className="cn-menu-item" onClick={() => {
                                setMenu(null)
                                setPendingDelete(label)
                              }}>
                                <Trash2 size={15} />删除全库标签
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>
            )
          })}
        </div>

        <div className="cn-edit-labels-footer">
          {(error || validation) && (
            <span id="cn-label-validation" className="cn-danger-text" role="status">{error || validation}</span>
          )}
          <Button size="sm" disabled={busy || Boolean(validation)} onClick={submit}>
            {editingLabel ? '保存名称' : clean ? '创建标签' : '完成'}
          </Button>
        </div>
      </div>

      {confirmMerge && editingLabel && (
        <ConfirmDialog
          title="合并同名标签？"
          message={`所有使用“${editingLabel}”的笔记将改用已有标签“${clean}”。`}
          confirmLabel="合并"
          destructive
          onCancel={() => setConfirmMerge(false)}
          onConfirm={submit}
        />
      )}

      {pendingDelete && (
        <ConfirmDialog
          title="要删除标签吗？"
          message={`将从所有笔记中移除“${pendingDelete}”，笔记会保留。`}
          confirmLabel="删除"
          destructive
          onCancel={() => setPendingDelete(null)}
          onConfirm={() => {
            void save(() => onChangeLabel(pendingDelete, null))
            setPendingDelete(null)
          }}
        />
      )}
    </div>
  )
}
