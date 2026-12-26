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
  const rowInputRefs = useRef<(HTMLInputElement | null)[]>([])
  const checkedInputRefs = useRef<(HTMLInputElement | null)[]>([])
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
    const target = rowInputRefs.current[idx]
    if (target) {
      target.focus()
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

  const removeItem = (targetIdx: number, focusUncheckedPos?: number) => {
    if (typeof focusUncheckedPos === 'number') {
      if (focusUncheckedPos >= 0) {
        pendingFocusIdxRef.current = focusUncheckedPos
      } else {
        window.requestAnimationFrame(() => newInputRef.current?.focus())
      }
    }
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
    const allTargets: Array<HTMLInputElement | null> = [
      ...uncheckedItems.map((_, i) => rowInputRefs.current[i] ?? null),
      newInputRef.current,
      ...(completedOpen ? checkedItems.map((_, i) => checkedInputRefs.current[i] ?? null) : []),
    ].filter(Boolean)
    if (allTargets.length === 0) return
    const nextIdx = (currentPos + delta + allTargets.length) % allTargets.length
    allTargets[nextIdx]?.focus()
  }

  const handleRowKeyDown = (
    event: KeyboardEvent<HTMLInputElement>,
    itemIdx: number,
    uncheckedPos: number,
  ) => {
    if (readOnly || isComposing(event.nativeEvent)) return

    if (hasPrimaryModifier(event.nativeEvent) && !event.altKey) {
      const code = event.code
      if (code === 'KeyO' || code === 'KeyP') {
        event.preventDefault()
        event.stopPropagation()
        const delta: -1 | 1 = code === 'KeyO' ? 1 : -1
        if (event.shiftKey) {
          moveUncheckedItem(uncheckedPos, delta)
        } else {
          focusChecklistAtOffset(uncheckedPos, delta)
        }
        return
      }
    }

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
    } else if (event.key === 'ArrowUp' && uncheckedPos > 0) {
      event.preventDefault()
      rowInputRefs.current[uncheckedPos - 1]?.focus()
    } else if (event.key === 'ArrowDown') {
      event.preventDefault()
      if (uncheckedPos + 1 < uncheckedItems.length) {
        rowInputRefs.current[uncheckedPos + 1]?.focus()
      } else {
        newInputRef.current?.focus()
      }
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
            onChange={() => updateItem(idx, { checked: true })}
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
            onKeyDown={(event) => {
              if (isComposing(event.nativeEvent)) return
              if (hasPrimaryModifier(event.nativeEvent) && !event.altKey) {
                if (event.code === 'KeyO' || event.code === 'KeyP') {
                  event.preventDefault()
                  event.stopPropagation()
                  focusChecklistAtOffset(uncheckedItems.length, event.code === 'KeyO' ? 1 : -1)
                  return
                }
              }
              if (event.key === 'ArrowUp' && uncheckedItems.length > 0) {
                event.preventDefault()
                rowInputRefs.current[uncheckedItems.length - 1]?.focus()
              }
            }}
          />
        </div>
      ) : null}

      {checkedItems.length > 0 ? (
        <div className="cn-checklist-completed-section">
          <button
            type="button"
            className="cn-checklist-completed-toggle"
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
                    onChange={() => updateItem(idx, { checked: false })}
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
                    onKeyDown={(event) => {
                      if (isComposing(event.nativeEvent)) return
                      if (hasPrimaryModifier(event.nativeEvent) && !event.altKey) {
                        if (event.code === 'KeyO' || event.code === 'KeyP') {
                          event.preventDefault()
                          event.stopPropagation()
                          focusChecklistAtOffset(
                            uncheckedItems.length + 1 + checkedPos,
                            event.code === 'KeyO' ? 1 : -1,
                          )
                        }
                      }
                    }}
                  />
                  {!readOnly ? (
                    <button
                      type="button"
                      className="cn-checklist-remove"
                      onClick={() => removeItem(idx)}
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
