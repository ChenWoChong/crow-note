import { listItemSchema } from '@milkdown/kit/preset/commonmark'
import { Slice, type Node as ProseNode, type ResolvedPos } from '@milkdown/kit/prose/model'
import { closeHistory } from '@milkdown/kit/prose/history'
import { liftListItem, splitListItem, wrapInList } from '@milkdown/kit/prose/schema-list'
import { TextSelection, type Transaction } from '@milkdown/kit/prose/state'
import type { EditorView } from '@milkdown/kit/prose/view'
import { $remark, $view } from '@milkdown/kit/utils'
import { taskMarker } from './markdownIndex'

export type ChangeTask = (toggle: (content: string) => string) => void

// Keep the original source offsets for read-only cards. Re-serializing the
// document on a check would also change unrelated whitespace and code fences.
export function taskListPlugins(mobile: boolean, change?: ChangeTask) {
  const offsets: number[] = []
  const sourcePositions = $remark('taskPositions', () => () => (tree, file) => {
    const source = file.toString()
    offsets.length = 0
    if (!source.includes('[')) return
    function visit(node: typeof tree | typeof tree.children[number]) {
      if (node.type === 'listItem') {
        const start = node.position?.start.offset
        const marker = taskMarker(source, start)
        // GFM requires text after a marker. Preserve empty rows on draft restore.
        if (marker && node.checked == null && node.children.length === 1 && node.children[0].type === 'paragraph'
          && source.slice(start, node.position?.end.offset).trimEnd() === marker[0]) {
          node.checked = marker[1] !== ' '
          node.children[0].children = []
        }
        if (change && node.checked != null) {
          offsets.push(start != null && marker ? start + marker[0].length - 2 : -1)
        }
      }
      if ('children' in node) node.children.forEach(visit)
    }
    visit(tree)
  })

  let dragging: number | undefined
  const listItems = $view(listItemSchema.node, () => (node, view, getPos) => {
    const dom = document.createElement('li')
    if (node.attrs.checked == null) return { dom, contentDOM: dom }

    const toggle = document.createElement('button')
    toggle.type = 'button'
    toggle.contentEditable = 'false'
    toggle.setAttribute('role', 'checkbox')
    const update = (next: ProseNode) => {
      if (next.attrs.checked == null) return false
      toggle.setAttribute('aria-checked', String(next.attrs.checked))
      const action = next.attrs.checked ? '标记为未完成' : '标记为已完成'
      toggle.setAttribute('aria-label', mobile && !view.editable ? next.firstChild?.textContent || action : action)
      return true
    }
    update(node)
    toggle.disabled = !view.editable && !change
    if (mobile || !view.editable) toggle.onmousedown = event => event.preventDefault()
    else {
      // The box doubles as a drag handle. Leave the row's text selectable.
      toggle.draggable = true
      toggle.ondragstart = event => {
        dragging = getPos()
        event.stopPropagation()
        event.dataTransfer?.setData('application/x-crow-task', 'task')
        event.dataTransfer?.setDragImage(dom, 0, 0)
      }
      toggle.ondragend = () => { dragging = undefined }
      dom.ondragover = event => {
        const pos = getPos()
        if (dragging == null || pos == null) return
        event.preventDefault()
        event.stopPropagation()
        if (dragging !== pos) dom.dataset.drop = dragging < pos ? 'after' : 'before'
      }
      dom.ondragleave = event => {
        if (!dom.contains(event.relatedTarget as Node | null)) delete dom.dataset.drop
      }
      dom.ondrop = event => {
        const pos = getPos()
        if (dragging == null || pos == null) return
        event.stopPropagation()
        event.preventDefault()
        delete dom.dataset.drop
        if (dragging !== pos) moveTask(view, dragging, pos)
        dragging = undefined
      }
    }
    toggle.onclick = () => {
      const pos = getPos()
      if (pos == null) return
      if (view.editable) {
        const checked = view.state.doc.nodeAt(pos)?.attrs.checked
        view.dispatch(closeHistory(view.state.tr).setNodeAttribute(pos, 'checked', !checked))
        view.focus()
      } else if (change) {
        const tasks = view.dom.querySelectorAll('.cn-md-task > button')
        const offset = offsets[Array.from(tasks).indexOf(toggle)]
        if (offset >= 0 && tasks.length === offsets.length) {
          change(content => {
            if (!/^\[[ xX]\]$/.test(content.slice(offset - 1, offset + 2))) return content
            return content.slice(0, offset) + (content[offset] === ' ' ? 'x' : ' ') + content.slice(offset + 1)
          })
        }
      }
    }
    const contentDOM = document.createElement('div')
    dom.className = 'cn-md-task'
    dom.append(toggle, contentDOM)
    return { dom, contentDOM, update, stopEvent: event => toggle.contains(event.target as Node) }
  })
  return [...sourcePositions, listItems]
}

function taskRange(tr: Transaction) {
  const { $from, $to } = tr.selection
  return $from.blockRange($to, parent => parent.type.name === 'bullet_list' || parent.type.name === 'ordered_list')
}

function setTaskRows(tr: Transaction, remove = false) {
  const range = taskRange(tr)
  if (!range) return
  let pos = range.start
  for (let i = range.startIndex; i < range.endIndex; i++) {
    const item = range.parent.child(i)
    if (remove || item.attrs.checked == null) tr.setNodeAttribute(pos, 'checked', remove ? null : false)
    pos += item.nodeSize
  }
  return tr
}

export function toggleTasks(view: EditorView) {
  const { state, dispatch } = view
  const { $from, $to } = state.selection
  const { list_item, bullet_list, paragraph } = state.schema.nodes
  if ($from.parent.type !== paragraph || $to.parent.type !== paragraph) return
  const range = taskRange(state.tr)
  if (range) {
    const allTasks = range.parent.children.slice(range.startIndex, range.endIndex)
      .every(item => item.attrs.checked != null)
    // Lifting a nested item would move it out of its parent. Keep its bullet.
    if (allTasks && $from.node(range.depth - 1).type !== list_item) {
      liftListItem(list_item)(state, dispatch)
    } else {
      const next = setTaskRows(state.tr, allTasks)
      if (next) dispatch(next)
    }
    return
  }
  // Work on the selected paragraphs only. Keep source formatting and undo
  // history in one transaction, including when several rows are selected.
  const blocks = $from.blockRange($to)
  if (!blocks) return
  for (let i = blocks.startIndex; i < blocks.endIndex; i++) {
    if (blocks.parent.child(i).type !== paragraph) return
  }
  wrapInList(bullet_list)(state, tr => {
    const next = setTaskRows(tr)
    if (next) dispatch(next)
  })
}

function taskParent($pos: ResolvedPos) {
  return $pos.depth >= 3 && $pos.node(-1).type.name === 'list_item' && $pos.node(-1).attrs.checked != null
}

function enterTask(view: EditorView, backspace: boolean) {
  const { state, dispatch } = view
  const { $from, $to } = state.selection
  if (!taskParent($from) || !$from.sameParent($to)) return false
  const type = state.schema.nodes.list_item
  if (!$from.parent.content.size && $from.node(-1).childCount === 1) return liftListItem(type)(state, dispatch)
  if (backspace) return false
  return splitListItem(type)(state, tr => {
    const { $from: cursor } = tr.selection
    if (taskParent(cursor)) tr.setNodeAttribute(cursor.before(-1), 'checked', false)
    dispatch(tr.scrollIntoView())
  })
}

// iOS can send a cancellable beforeinput without a physical keydown.
export function taskInput(view: EditorView, event: InputEvent) {
  if (event.isComposing || view.composing || !event.cancelable || !view.editable ||
    (event.target as Element).closest('.cm-editor, input, textarea')) return false
  if (event.inputType !== 'insertParagraph' && event.inputType !== 'deleteContentBackward') return false
  if (!enterTask(view, event.inputType === 'deleteContentBackward')) return false
  event.preventDefault()
  return true
}

function moveTask(view: EditorView, from: number, to: number) {
  const { state, dispatch } = view
  const a = state.doc.resolve(from)
  const b = state.doc.resolve(to)
  const source = a.nodeAfter
  const target = b.nodeAfter
  if (!source || !target || !a.sameParent(b) || source.attrs.checked == null || target.attrs.checked == null) return
  const index = from < to ? to + target.nodeSize - source.nodeSize : to
  const tr = closeHistory(state.tr).delete(from, from + source.nodeSize).insert(index, source)
  dispatch(tr.setSelection(TextSelection.create(tr.doc, index + 2)).scrollIntoView())
  view.focus()
}

export function taskKey(view: EditorView, event: KeyboardEvent) {
  const { $from } = view.state.selection
  if (!taskParent($from) || event.altKey) return false
  if (!event.metaKey && !event.ctrlKey) {
    return (event.key === 'Enter' || event.key === 'Backspace') && !event.shiftKey && enterTask(view, event.key === 'Backspace')
  }
  const direction = event.code === 'KeyO' ? 1 : event.code === 'KeyP' ? -1 : 0
  if (!direction) return false
  stepTask(view, direction, event.shiftKey)
  return true
}

export function adjacentTask($from: ResolvedPos, direction: 1 | -1) {
  if (!taskParent($from)) return
  const list = $from.node(-2)
  const index = $from.index(-2) + direction
  if (index < 0 || index >= list.childCount || list.child(index).attrs.checked == null) return
  return $from.posAtIndex(index, $from.depth - 2)
}

export function stepTask(view: EditorView, direction: 1 | -1, move: boolean) {
  const { state, dispatch } = view
  const { $from } = state.selection
  const to = adjacentTask($from, direction)
  if (to == null) return
  if (move) moveTask(view, $from.before(-1), to)
  else dispatch(state.tr.setSelection(TextSelection.create(state.doc, to + 2)).scrollIntoView())
}

export function pasteTasks(view: EditorView, text: string, parse: (value: string) => ProseNode) {
  const { state, dispatch } = view
  const { $from, $to } = state.selection
  if (!taskParent($from) || !$from.sameParent($to)) return false
  const lines = text.trimEnd().split(/\r?\n/)
  // Structured Markdown (including fenced code) belongs to the normal paste handler.
  if (lines.length < 2 || lines.some(line => !line.trim() || /^\s*(?:#|>|~~~|```|\|)/.test(line))) return false
  const markdown = lines.map(line => {
    const row = line.replace(/^\s*[-+*]\s+/, '')
    return /^\[[ xX]\]\s/.test(row) ? '- ' + row : '- [ ] ' + row
  })
  const list = parse(markdown.join('\n')).firstChild
  if (!list || list.type.name !== 'bullet_list' || list.childCount !== lines.length) return false
  const tr = state.tr.replaceSelection(new Slice(list.content, 2, 2))
  if (!$from.parent.content.size) tr.setNodeAttribute($from.before(-1), 'checked', list.firstChild!.attrs.checked)
  dispatch(tr.scrollIntoView())
  return true
}
