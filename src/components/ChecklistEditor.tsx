import type { DraftPlace } from '../hooks/useCardDrafts'
import { ChevronDown, ChevronRight, GripVertical, Plus, X } from 'lucide-react'
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent,
} from 'react'
import { parseChecklist, serializeChecklist } from '../lib/notes'
import { hasPrimaryModifier, isComposing } from '../lib/shortcuts'
import type { ChecklistItem } from '../types/note'
import { Checkbox } from './ui/checkbox'

interface ChecklistEditorProps {
  value: string
  autoFocusNew?: boolean
  touchEditing?: boolean
  resume?: DraftPlace
  readOnly?: boolean
  onChange: (nextMarkdown: string) => void
}

export function ChecklistEditor({
  value,
  autoFocusNew = false,
  touchEditing = false,
  resume,
  readOnly = false,
  onChange,
}: ChecklistEditorProps) {
  const [completedOpen, setCompletedOpen] = useState(resume?.completedOpen ?? true)
  const [newDraft, setNewDraft] = useState('')
  const [dragIndex, setDragIndex] = useState<number | null>(null)
  const [fieldKeys, setFieldKeys] = useState<Record<number, number>>({})
  const nextFieldKey = useRef(0)

  const pendingFocusIdxRef = useRef<number | null>(null)
  const rowInputRefs = useRef<(HTMLInputElement | null)[]>([])
  const checkedInputRefs = useRef<(HTMLInputElement | null)[]>([])
  const newInputRef = useRef<HTMLInputElement>(null)

  const items = useMemo(() => parseChecklist(value), [value])
  const uncheckedItems = useMemo(
    () => items.map((item, idx) => ({ item, idx })).filter(({ item }) => !item.checked),
    [items],
  )
  const checkedItems = useMemo(
    () => items.map((item, idx) => ({ item, idx })).filter(({ item }) => item.checked),
    [items],
  )

  useEffect(() => {
    const body = newInputRef.current?.closest('.cn-composer-body')
    const input = resume?.row == null ? null : body?.querySelectorAll<HTMLInputElement>('.cn-checklist-input')[resume.row]
    const first = touchEditing ? rowInputRefs.current[0] : null
    if (autoFocusNew && !readOnly) (input ?? first ?? newInputRef.current)?.focus()
    if (input && resume?.selection) input.setSelectionRange(resume.selection.anchor, resume.selection.head)
    if (body && resume) body.scrollTop = resume.scroll
  }, [autoFocusNew, readOnly, resume, touchEditing])

  const visibleInputs = () => [
    ...rowInputRefs.current, newInputRef.current, ...checkedInputRefs.current,
  ].filter((input): input is HTMLInputElement => Boolean(input))

  useLayoutEffect(() => {
    const idx = pendingFocusIdxRef.current
    if (idx === null) return
    pendingFocusIdxRef.current = null
    const inputs = visibleInputs()
    const target = inputs[Math.min(inputs.length - 1, Math.max(0, idx))]
    if (target) {
      // Return can keep the original WKWebView responder on the next row.
      // Resetting its selection here can interrupt the next queued keystrokes.
      if (touchEditing && target === document.activeElement && !target.value) return
      target.focus()
      const len = target.value.length
      target.setSelectionRange(len, len)
    }
  }, [items, touchEditing])

  const commitItems = (next: ChecklistItem[]) => {
    onChange(serializeChecklist(next))
  }

  const updateItem = (targetIdx: number, patch: Partial<ChecklistItem>) => {
    commitItems(
      items.map((item, idx) => (idx === targetIdx ? { ...item, ...patch } : item)),
    )
  }

  const toggleItem = (targetIdx: number, checked: boolean) => {
    if (readOnly) return
    const position = uncheckedItems.filter(row => row.idx < targetIdx).length
    // Continue on the next task when checking, or follow the restored task.
    pendingFocusIdxRef.current = checked ? Math.max(0, Math.min(position, uncheckedItems.length - 2)) : position
    updateItem(targetIdx, { checked })
  }

  const removeItem = (targetIdx: number, focusPos: number) => {
    pendingFocusIdxRef.current = focusPos
    commitItems(items.filter((_, idx) => idx !== targetIdx))
  }

  const moveUncheckedItem = (uncheckedPos: number, direction: -1 | 1) => {
    const targetUncheckedPos = uncheckedPos + direction
    if (targetUncheckedPos < 0 || targetUncheckedPos >= uncheckedItems.length) return
    const fromGlobal = uncheckedItems[uncheckedPos].idx
    const toGlobal = uncheckedItems[targetUncheckedPos].idx

    const next = [...items]
    const [moved] = next.splice(fromGlobal, 1)
    next.splice(toGlobal, 0, moved)
    pendingFocusIdxRef.current = targetUncheckedPos
    commitItems(next)
  }

  const focusChecklistAtOffset = (currentPos: number, delta: -1 | 1) => {
    const allTargets = visibleInputs()
    if (allTargets.length === 0) return
    const nextIdx = (currentPos + delta + allTargets.length) % allTargets.length
    allTargets[nextIdx]?.focus()
  }

  const handleNavigation = (event: KeyboardEvent<HTMLInputElement>, pos: number) => {
    if (isComposing(event.nativeEvent) || event.altKey) return
    if (hasPrimaryModifier(event.nativeEvent)) {
      if (event.code !== 'KeyO' && event.code !== 'KeyP') return
      event.preventDefault()
      event.stopPropagation()
      const delta = event.code === 'KeyO' ? 1 : -1
      if (event.shiftKey && !readOnly && pos < uncheckedItems.length) moveUncheckedItem(pos, delta)
      else focusChecklistAtOffset(pos, delta)
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      const delta = event.key === 'ArrowDown' ? 1 : -1
      const count = uncheckedItems.length + Number(!readOnly) + (completedOpen ? checkedItems.length : 0)
      if (pos + delta < 0 || pos + delta >= count) return
      event.preventDefault()
      focusChecklistAtOffset(pos, delta)
    }
  }

  const handleRowKeyDown = (
    event: KeyboardEvent<HTMLInputElement>,
    itemIdx: number,
    uncheckedPos: number,
  ) => {
    handleNavigation(event, uncheckedPos)
    if (readOnly || isComposing(event.nativeEvent)) return

    if (event.key === 'Enter' && !hasPrimaryModifier(event.nativeEvent)) {
      event.preventDefault()
      const next = [...items]
      next.splice(itemIdx + 1, 0, {
        id: `item-${Date.now()}`,
        text: '',
        checked: false,
      })
      if (touchEditing) {
        // Keep the same WKWebView text input and keyboard session across Return.
        // Insert the completed line before it, leaving the responder on the new line.
        const previous = --nextFieldKey.current
        setFieldKeys(keys => ({ ...keys, [itemIdx]: previous, [itemIdx + 1]: keys[itemIdx] ?? itemIdx }))
      }
      pendingFocusIdxRef.current = uncheckedPos + 1
      commitItems(next)
    } else if (event.key === 'Backspace' && items[itemIdx].text === '') {
      event.preventDefault()
      removeItem(itemIdx, Math.max(0, uncheckedPos - 1))
    }
  }

  const handleNewInputChange = (val: string) => {
    if (readOnly) return
    if (!val) {
      setNewDraft('')
      return
    }
    const next = [
      ...items,
      { id: `item-${Date.now()}`, text: val, checked: false },
    ]
    setNewDraft('')
    pendingFocusIdxRef.current = uncheckedItems.length
    commitItems(next)
  }

  const handlePasteLines = (event: ClipboardEvent<HTMLInputElement>, insertAt?: number) => {
    if (readOnly) return
    const text = event.clipboardData.getData('text/plain')
    if (!text.includes('\n')) return
    event.preventDefault()
    const created = parseChecklist(text.replaceAll('\r', '')).filter(item => item.text.trim())
    if (!created.length) return
    const added = created.filter(item => !item.checked).length
    if (added) {
      const pos = insertAt === undefined ? uncheckedItems.length - 1 : uncheckedItems.findIndex(row => row.idx === insertAt)
      pendingFocusIdxRef.current = pos + added
    }
    if (typeof insertAt === 'number') {
      const next = [...items]
      next.splice(insertAt + 1, 0, ...created)
      commitItems(next)
    } else {
      commitItems([...items, ...created])
      setNewDraft('')
    }
  }

  const handleDropOnUnchecked = (targetUncheckedPos: number) => {
    if (dragIndex === null || dragIndex === targetUncheckedPos) return
    const fromGlobal = uncheckedItems[dragIndex]?.idx
    const toGlobal = uncheckedItems[targetUncheckedPos]?.idx
    if (fromGlobal === undefined || toGlobal === undefined) return

    const next = [...items]
    const [moved] = next.splice(fromGlobal, 1)
    next.splice(toGlobal, 0, moved)
    commitItems(next)
    setDragIndex(null)
  }

  return (
    <div className="cn-checklist-editor">
      {uncheckedItems.map(({ item, idx }, uncheckedPos) => (
        <div
          key={touchEditing ? fieldKeys[idx] ?? idx : `${item.id}-${idx}`}
          className="cn-checklist-row"
          draggable={!readOnly}
          onDragStart={() => setDragIndex(uncheckedPos)}
          onDragOver={(event: DragEvent<HTMLDivElement>) => event.preventDefault()}
          onDrop={() => handleDropOnUnchecked(uncheckedPos)}
          onDragEnd={() => setDragIndex(null)}
        >
          {!readOnly ? (
            <span className="cn-checklist-grip" title="拖动排序">
              <GripVertical size={13} />
            </span>
          ) : null}
          <Checkbox
            aria-label={item.text || '清单项'}
            className="cn-checkbox"
            checked={false}
            disabled={readOnly}
            onCheckedChange={() => toggleItem(idx, true)}
          />
          <input
            ref={(el) => {
              rowInputRefs.current[uncheckedPos] = el
            }}
            type="text"
            className="cn-checklist-input"
            value={item.text}
            readOnly={readOnly}
            placeholder="清单项"
            onChange={(event) => updateItem(idx, { text: event.target.value })}
            onKeyDown={(event) => handleRowKeyDown(event, idx, uncheckedPos)}
            onPaste={(event) => handlePasteLines(event, idx)}
          />
          {!readOnly ? (
            <button
              type="button"
              className="cn-checklist-remove"
              onClick={() => removeItem(idx, uncheckedPos - 1)}
              aria-label="删除清单项"
            >
              <X size={14} />
            </button>
          ) : null}
        </div>
      ))}

      {!readOnly ? (
        <div className="cn-checklist-row cn-checklist-add-row">
          <Plus size={15} className="cn-checklist-plus" />
          <input
            ref={newInputRef}
            type="text"
            className="cn-checklist-input"
            value={newDraft}
            placeholder="清单项"
            onCompositionEnd={event => handleNewInputChange(event.currentTarget.value)}
            onChange={event => {
              if ((event.nativeEvent as InputEvent).isComposing) setNewDraft(event.target.value)
              else handleNewInputChange(event.target.value)
            }}
            onPaste={(event) => handlePasteLines(event)}
            onKeyDown={(event) => handleNavigation(event, uncheckedItems.length)}
          />
        </div>
      ) : null}

      {checkedItems.length > 0 ? (
        <div className="cn-checklist-completed-section">
          <button
            type="button"
            className="cn-checklist-completed-toggle"
            aria-expanded={completedOpen}
            onClick={() => setCompletedOpen((prev) => !prev)}
          >
            {completedOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
            <span>{checkedItems.length} 个已完成的清单项</span>
          </button>

          {completedOpen
            ? checkedItems.map(({ item, idx }, checkedPos) => (
                <div key={`${item.id}-${idx}`} className="cn-checklist-row is-checked">
                  <Checkbox
                    aria-label={item.text || '清单项'}
                    className="cn-checkbox"
                    checked
                    disabled={readOnly}
                    onCheckedChange={() => toggleItem(idx, false)}
                  />
                  <input
                    ref={(el) => {
                      checkedInputRefs.current[checkedPos] = el
                    }}
                    type="text"
                    className="cn-checklist-input"
                    value={item.text}
                    readOnly={readOnly}
                    onChange={(event) => updateItem(idx, { text: event.target.value })}
                    onKeyDown={(event) => handleNavigation(event, uncheckedItems.length + Number(!readOnly) + checkedPos)}
                  />
                  {!readOnly ? (
                    <button
                      type="button"
                      className="cn-checklist-remove"
                      onClick={() => removeItem(idx, uncheckedItems.length + 1 + checkedPos)}
                      aria-label="删除清单项"
                    >
                      <X size={14} />
                    </button>
                  ) : null}
                </div>
              ))
            : null}
        </div>
      ) : null}
    </div>
  )
}
