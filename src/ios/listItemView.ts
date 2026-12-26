import { listItemSchema } from '@milkdown/kit/preset/commonmark'
import { $view } from '@milkdown/kit/utils'

// Crepe's marker view restores the selection one frame after mounting a row.
// On iOS another character may already have arrived. Leave selection entirely
// with ProseMirror and use the browser's list markers for ordinary rows.
export const listItemView = $view(listItemSchema.node, () => (node, view, getPos) => {
  const dom = document.createElement('li')
  if (node.attrs.checked == null) return { dom, contentDOM: dom }

  // Mixed Markdown tasks are still editable without converting the whole note.
  const checked = Boolean(node.attrs.checked)
  const toggle = document.createElement('button')
  toggle.type = 'button'
  toggle.contentEditable = 'false'
  toggle.setAttribute('role', 'checkbox')
  toggle.setAttribute('aria-checked', String(checked))
  toggle.setAttribute('aria-label', checked ? '标记为未完成' : '标记为已完成')
  toggle.disabled = !view.editable
  toggle.onmousedown = event => event.preventDefault()
  toggle.onclick = () => {
    const pos = getPos()
    if (pos != null && view.editable) view.dispatch(view.state.tr.setNodeAttribute(pos, 'checked', !checked))
  }
  const contentDOM = document.createElement('div')
  dom.className = 'cn-ios-md-task'
  dom.append(toggle, contentDOM)
  return { dom, contentDOM, stopEvent: event => toggle.contains(event.target as Node) }
})
