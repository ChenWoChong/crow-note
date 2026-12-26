import { ChevronDown, ChevronRight, GripVertical, Plus, X } from 'lucide-react'
import {
  useEffect,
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

interface ChecklistEditorProps {
  value: string
  autoFocusNew?: boolean
  readOnly?: boolean
  onChange: (nextMarkdown: string) => void
}

export function ChecklistEditor({
  value,
  autoFocusNew = false,
  readOnly = false,
  onChange,
}: ChecklistEditorProps) {
  const [completedOpen, setCompletedOpen] = useState(true)
  const [newDraft, setNewDraft] = useState('')
  const [dragIndex, setDragIndex] = useState<number | null>(null)

  const pendingFocusIdxRef = useRef<number | null>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const composingNewItem = useRef(false)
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
    if (autoFocusNew && !readOnly) {
      newInputRef.current?.focus()
    }
  }, [autoFocusNew, readOnly])

  useEffect(() => {
    const idx = pendingFocusIdxRef.current
    if (idx === null) return
    pendingFocusIdxRef.current = null
    const inputs = listRef.current?.querySelectorAll<HTMLInputElement>('.cn-checklist-input')
    const target = inputs?.[Math.min(idx, inputs.length - 1)]
    if (target) {
      target.focus({ preventScroll: true })
      target.scrollIntoView({ block: 'nearest' })
      const len = target.value.length
      target.setSelectionRange(len, len)
    }
  }, [items])

  const commitItems = (next: ChecklistItem[]) => {
    onChange(serializeChecklist(next))
  }

  const updateItem = (targetIdx: number, patch: Partial<ChecklistItem>) => {
    commitItems(
      items.map((item, idx) => (idx === targetIdx ? { ...item, ...patch } : item)),
    )
  }

  const removeItem = (targetIdx: number, nextFocus: number) => {
    pendingFocusIdxRef.current = nextFocus
    commitItems(items.filter((_, idx) => idx !== targetIdx))
  }

  const toggleItem = (targetIdx: number) => {
    // The next incomplete row (or the restored row) occupies this same visible position.
    pendingFocusIdxRef.current = uncheckedItems.filter(({ idx }) => idx < targetIdx).length
    updateItem(targetIdx, { checked: !items[targetIdx].checked })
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

  const handleRowKeyDown = (
    event: KeyboardEvent<HTMLInputElement>,
    uncheckedPos?: number,
  ) => {
    if (isComposing(event.nativeEvent) || event.altKey) return
    const primary = hasPrimaryModifier(event.nativeEvent)
    const next = primary ? event.code === 'KeyO' : event.key === 'ArrowDown'
    const previous = primary ? event.code === 'KeyP' : event.key === 'ArrowUp'
    if (next || previous) {
      if (event.shiftKey && !primary) return
      event.preventDefault()
      event.stopPropagation()
      const delta = next ? 1 : -1
      if (event.shiftKey) {
        if (!readOnly && uncheckedPos !== undefined) moveUncheckedItem(uncheckedPos, delta)
        return
      }
      const inputs = Array.from(listRef.current?.querySelectorAll<HTMLInputElement>('.cn-checklist-input') ?? [])
      const index = inputs.indexOf(event.currentTarget) + delta
      const target = primary ? (index + inputs.length) % inputs.length : index
      inputs[target]?.focus()
      return
    }

    if (readOnly || uncheckedPos === undefined) return
    const itemIdx = uncheckedItems[uncheckedPos].idx
    if (event.key === 'Enter' && !hasPrimaryModifier(event.nativeEvent)) {
      event.preventDefault()
      const next = [...items]
      next.splice(itemIdx + 1, 0, {
        id: `item-${Date.now()}`,
        text: '',
        checked: false,
      })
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
    const lines = text
      .split(/\r?\n/)
      .map((line) => line.replace(/^\s*[-*]\s+\[[ xX]\]\s*/, '').trim())
      .filter(Boolean)
    if (lines.length === 0) return

    const created: ChecklistItem[] = lines.map((line, i) => ({
      id: `item-${Date.now()}-${i}`,
      text: line,
      checked: false,
    }))
    if (typeof insertAt === 'number') {
      const next = [...items]
      next.splice(insertAt + 1, 0, ...created)
      commitItems(next)
    } else {
      pendingFocusIdxRef.current = uncheckedItems.length + created.length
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
    pendingFocusIdxRef.current = targetUncheckedPos
    commitItems(next)
    setDragIndex(null)
  }

  return (
    <div ref={listRef} className="cn-checklist-editor">
      {uncheckedItems.map(({ item, idx }, uncheckedPos) => (
        <div
          key={`${item.id}-${idx}`}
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
          <input
            type="checkbox"
            className="cn-checkbox"
            checked={false}
            disabled={readOnly}
            aria-label={`完成 ${item.text || '清单项'}`}
            onChange={() => toggleItem(idx)}
          />
          <input
            type="text"
            className="cn-checklist-input"
            value={item.text}
            readOnly={readOnly}
            placeholder="清单项"
            onChange={(event) => updateItem(idx, { text: event.target.value })}
            onKeyDown={(event) => handleRowKeyDown(event, uncheckedPos)}
            onPaste={(event) => handlePasteLines(event, idx)}
          />
          {!readOnly ? (
            <button
              type="button"
              className="cn-checklist-remove"
              onClick={() => removeItem(idx, uncheckedPos)}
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
            aria-label="添加清单项"
            placeholder="清单项"
            onCompositionStart={() => { composingNewItem.current = true }}
            onCompositionEnd={(event) => {
              composingNewItem.current = false
              handleNewInputChange(event.currentTarget.value)
            }}
            onChange={(event) => {
              if (composingNewItem.current) setNewDraft(event.target.value)
              else handleNewInputChange(event.target.value)
            }}
            onPaste={(event) => handlePasteLines(event)}
            onKeyDown={(event) => handleRowKeyDown(event)}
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
                  <input
                    type="checkbox"
                    className="cn-checkbox"
                    checked
                    disabled={readOnly}
                    aria-label={`取消完成 ${item.text || '清单项'}`}
                    onChange={() => toggleItem(idx)}
                  />
                  <input
                    type="text"
                    className="cn-checklist-input"
                    value={item.text}
                    aria-label="已完成的清单项"
                    readOnly={readOnly}
                    onChange={(event) => updateItem(idx, { text: event.target.value })}
                    onKeyDown={(event) => handleRowKeyDown(event)}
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
