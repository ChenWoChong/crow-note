import { CheckSquare, ChevronDown, ChevronRight, Plus, Square, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type ClipboardEvent } from 'react'
import { parseChecklist, serializeChecklist } from '../lib/notes'
import type { ChecklistItem } from '../types/note'
import { IconButton } from './Controls'

interface Props {
  initial: string
  autoFocus: boolean
  readOnly: boolean
  onChange: (markdown: string) => void
}

// Keep the WKWebView responder and its text intact across Return, including IME
// composition. A mirror of each line sizes the adjacent 44 pt check/remove controls.
export function TouchChecklist({ initial, autoFocus, readOnly, onChange }: Props) {
  const [items, setItems] = useState(() => parseChecklist(initial))
  const [expanded, setExpanded] = useState(true)
  const input = useRef<HTMLTextAreaElement>(null)
  const focusEnd = useRef(false)
  const open = items.filter(item => !item.checked)
  const done = items.filter(item => item.checked)

  useEffect(() => {
    if (!autoFocus || readOnly || !input.current) return
    const field = input.current
    field.focus()
    field.setSelectionRange(field.value.length, field.value.length)
  }, [autoFocus, readOnly])

  useLayoutEffect(() => {
    if (!focusEnd.current || !input.current) return
    focusEnd.current = false
    const end = input.current.value.length
    input.current.setSelectionRange(end, end)
  }, [items])

  function commit(next: ChecklistItem[]) {
    if (readOnly) return
    setItems(next)
    onChange(serializeChecklist(next))
  }

  function edit(field: HTMLTextAreaElement, checked: boolean) {
    const lines = field.value.split('\n')
    const rows = checked ? done : open
    const delta = lines.length - rows.length
    let next = items.slice()
    // Only insert or remove rows near the caret. Tasks in the other group retain
    // their original positions in the Markdown file when a task is checked again.
    const position = field.value.slice(0, field.selectionStart).split('\n').length - 1
    if (delta > 0) {
      const previous = rows[Math.max(0, position - delta)]
      const index = previous ? items.indexOf(previous) + 1 : items.length
      next.splice(index, 0, ...Array.from({ length: delta }, () => ({ id: '', text: '', checked })))
    } else if (delta < 0) {
      const removed = new Set(rows.slice(position + 1, position + 1 - delta))
      next = next.filter(item => !removed.has(item))
    }
    let index = 0
    commit(next.map(item => item.checked === checked ? { ...item, text: lines[index++] } : item))
  }

  function paste(event: ClipboardEvent<HTMLTextAreaElement>, rows: ChecklistItem[]) {
    const text = event.clipboardData.getData('text/plain').replaceAll('\r', '')
    if (!/^\s*[-*]\s+\[[ xX]\]/m.test(text)) return
    const pasted = parseChecklist(text)
    if (!pasted.length) return
    event.preventDefault()
    const { value, selectionStart, selectionEnd } = event.currentTarget
    const before = value.slice(0, selectionStart).split('\n')
    const after = value.slice(selectionEnd).split('\n')
    const start = before.length - 1
    const replaced = new Set(rows.slice(start, rows.length - after.length + 1))
    const index = rows[start] ? items.indexOf(rows[start]) : items.length
    pasted[0].text = before[start] + pasted[0].text
    pasted[pasted.length - 1].text += after[0]
    const next = items.filter(item => !replaced.has(item))
    next.splice(index, 0, ...pasted)
    commit(next)
  }

  function add() {
    input.current?.focus()
    if (open.length && !open.at(-1)?.text) {
      const end = input.current?.value.length ?? 0
      input.current?.setSelectionRange(end, end)
      return
    }
    focusEnd.current = true
    commit([...items, { id: '', text: '', checked: false }])
  }

  function group(rows: ChecklistItem[], checked: boolean) {
    return (
      <div className="cn-ios-task-group" data-checked={checked} data-readonly={readOnly}>
        {!readOnly && <textarea ref={checked ? undefined : input} rows={1}
          aria-label={checked ? '已完成清单' : '清单内容'} placeholder="清单项"
          value={rows.map(item => item.text).join('\n')}
          onChange={event => edit(event.currentTarget, checked)}
          onPaste={event => paste(event, rows)} />}
        {rows.map((item, index) => (
          <div className="cn-ios-task-line" key={index}>
            <IconButton label={item.text || '清单项'} icon={checked ? CheckSquare : Square}
              aria-pressed={checked} disabled={readOnly}
              onClick={() => commit(items.map(row => row === item ? { ...row, checked: !checked } : row))} />
            <span aria-hidden={!readOnly}>{item.text}</span>
            {!readOnly && <IconButton label="删除清单项" icon={X}
              onClick={() => commit(items.filter(row => row !== item))} />}
          </div>
        ))}
      </div>
    )
  }

  return (
    <div className="cn-ios-checklist">
      {(!readOnly || open.length > 0) && group(open, false)}
      {!readOnly && <button onClick={add}><Plus size={20} />添加清单项</button>}
      {done.length > 0 && <>
        <button aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {expanded ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
          {done.length} 个已完成的清单项
        </button>
        {expanded && group(done, true)}
      </>}
    </div>
  )
}
