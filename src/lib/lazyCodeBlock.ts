import { nodeViewCtx } from '@milkdown/kit/core'
import { codeBlockSchema } from '@milkdown/kit/preset/commonmark'
import { Selection } from '@milkdown/kit/prose/state'
import type { EditorView, NodeView } from '@milkdown/kit/prose/view'
import { $view } from '@milkdown/kit/utils'
import { codeView, setCodeWrapping } from './markdownCode'
import { previewCharacters } from './markdownPreview'

// The browser skips a non-editable preview on arrow keys. Move through
// the document model only at an actual boundary next to a code block.
export function enterCodeBlock(view: EditorView, event: KeyboardEvent) {
  if (event.metaKey || event.altKey || event.ctrlKey || event.shiftKey || event.isComposing) return false
  const { key } = event
  const dir = key === 'ArrowLeft' || key === 'ArrowUp' ? -1 : key === 'ArrowRight' || key === 'ArrowDown' ? 1 : 0
  const { $head, empty } = view.state.selection
  if (!dir || !empty || !$head.depth || !$head.parent.isTextblock) return false
  const edge = dir > 0 ? $head.after() : $head.before()
  const next = Selection.findFrom(view.state.doc.resolve(edge), dir)
  if (next?.$head.parent.type.name !== 'code_block') return false
  const direction = dir > 0 ? key === 'ArrowDown' ? 'down' : 'forward' : key === 'ArrowUp' ? 'up' : 'backward'
  if (!view.endOfTextblock(direction)) return false
  view.dispatch(view.state.tr.setSelection(next).scrollIntoView())
  return true
}

// Small examples need no editor while reading. For a large block the
// original Crepe view is cheaper: CodeMirror only mounts the visible lines,
// whereas a static highlight would create spans for the entire source.
export const lazyCodeBlock = $view(codeBlockSchema.node, ctx => {
  const [, create] = ctx.get(nodeViewCtx).findLast(([name]) => name === codeBlockSchema.node.id)!
  return (node, view, getPos, decorations, inner) => {
    if (node.content.size >= previewCharacters) return create(node, view, getPos, decorations, inner)

    const dom = document.createElement('div')
    let active: NodeView | undefined

    const text = node.textContent
    const block = document.createElement('div')
    block.className = 'milkdown-code-block cn-static-code cn-code-dormant'
    block.dataset.language = node.attrs.language || 'Text'
    block.style.setProperty('--cn-code-digits', String(text.split('\n').length).length + 'ch')
    const pre = document.createElement('pre')
    pre.className = 'milkdown-code-block-placeholder'
    pre.textContent = text
    block.append(pre)
    dom.append(block)

    function edit() {
      if (!active) {
        active = create(node, view, getPos, decorations, inner)
        if (dom.firstElementChild?.hasAttribute('data-nowrap')) {
          (active.dom as HTMLElement).setAttribute('data-nowrap', '')
        }
        dom.replaceChildren(active.dom)
      }
      return active
    }
    dom.onmousedown = event => {
      if (active || !view.editable || event.button !== 0 || (event.target as Element).closest('.tools')) return
      event.preventDefault()
      const scrollLeft = dom.querySelector('.cm-scroller')?.scrollLeft ?? 0
      edit().setSelection?.(0, 0, view.root)
      const cm = codeView(dom)
      if (!cm) return
      if (dom.firstElementChild?.hasAttribute('data-nowrap')) setCodeWrapping(cm, false)
      cm.scrollDOM.scrollLeft = scrollLeft
      // Let CodeMirror handle the original coordinates, drag and click count.
      cm.contentDOM.dispatchEvent(new MouseEvent('mousedown', event))
    }
    return {
      dom,
      update(next, outer, inside) {
        if (next.type !== node.type) return false
        // A replaced, inactive example must be classified by its new size.
        return active ? active.update!(next, outer, inside) : node.eq(next)
      },
      setSelection(anchor, head, root) { edit().setSelection?.(anchor, head, root) },
      selectNode() { edit().selectNode?.() },
      deselectNode() { active?.deselectNode?.() },
      stopEvent: () => true,
      ignoreMutation: () => true,
      destroy() { active?.destroy?.() },
    }
  }
})
