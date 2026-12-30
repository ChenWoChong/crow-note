import { EditorView as CodeMirrorView } from '@codemirror/view'
import { nodeViewCtx } from '@milkdown/kit/core'
import { codeBlockSchema } from '@milkdown/kit/preset/commonmark'
import { Selection } from '@milkdown/kit/prose/state'
import type { EditorView, NodeView } from '@milkdown/kit/prose/view'
import { $view } from '@milkdown/kit/utils'
import { codeView, setCodeWrapping } from './markdownCode'
import { textblockOrdinal, type CodeBlockState } from './readingPosition'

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

// Keep code blocks on the lightweight paged static renderer until the user
// clicks or moves the caret into them, preserving wrap and horizontal scroll.
export function lazyCodeBlock(states?: Map<number, CodeBlockState>) {
  return $view(codeBlockSchema.node, ctx => {
    const [, create] = ctx.get(nodeViewCtx).findLast(([name]) => name === codeBlockSchema.node.id)!
    return (node, view, getPos, decorations, inner) => {
      const dom = document.createElement('div')
      let active: NodeView | undefined

      const text = node.textContent
      const block = document.createElement('div')
      block.className = 'milkdown-code-block cn-static-code cn-code-dormant'
      block.dataset.language = node.attrs.language || 'Text'
      block.style.setProperty('--cn-code-digits', String(text.split('\n').length).length + 'ch')

      const pos = typeof getPos === 'function' ? getPos() : undefined
      const ordinal = states?.size && pos != null ? textblockOrdinal(view.state.doc, pos) : -1
      const saved = ordinal >= 0 ? states?.get(ordinal) : undefined
      if (ordinal >= 0) block.dataset.block = String(ordinal)
      if (saved && saved.text === text && !saved.wrap) block.setAttribute('data-nowrap', '')

      const pre = document.createElement('pre')
      pre.className = 'milkdown-code-block-placeholder'
      pre.textContent = text
      block.append(pre)
      dom.append(block)

      function readScrollLeft() {
        const scroller = dom.querySelector<HTMLElement>('.cm-scroller')
        if (scroller) return scroller.scrollLeft
        const current = ordinal >= 0 ? states?.get(ordinal) : undefined
        return current && current.text === text ? current.scrollLeft : 0
      }

      function edit() {
        if (!active) {
          const nowrap = dom.firstElementChild?.hasAttribute('data-nowrap')
          active = create(node, view, getPos, decorations, inner)
          if (nowrap) (active.dom as HTMLElement).setAttribute('data-nowrap', '')
          if (ordinal >= 0) (active.dom as HTMLElement).dataset.block = String(ordinal)
          dom.replaceChildren(active.dom)
          const cm = codeView(dom)
          if (cm && nowrap) setCodeWrapping(cm, false)
        }
        return active
      }

      dom.onmousedown = event => {
        if (active || !view.editable || event.button !== 0 || (event.target as Element).closest('.tools')) return
        event.preventDefault()
        const scrollLeft = readScrollLeft()
        edit().setSelection?.(0, 0, view.root)
        const cm = codeView(dom)
        if (!cm) return
        if (dom.firstElementChild?.hasAttribute('data-nowrap')) setCodeWrapping(cm, false)
        if (scrollLeft > 0) {
          cm.scrollDOM.scrollLeft = scrollLeft
          cm.requestMeasure({
            read: () => null,
            write() {
              if (cm.scrollDOM.scrollLeft === 0) cm.scrollDOM.scrollLeft = scrollLeft
            },
          })
        }
        // Let CodeMirror handle the original coordinates, drag and click count.
        cm.contentDOM.dispatchEvent(new MouseEvent('mousedown', event))
      }

      return {
        dom,
        update(next, outer, inside) {
          if (next.type !== node.type) return false
          return active ? active.update!(next, outer, inside) : node.eq(next)
        },
        setSelection(anchor, head, root) {
          const nowrap = dom.firstElementChild?.hasAttribute('data-nowrap')
          const target = edit()
          target.setSelection?.(anchor, head, root)
          const cm = codeView(dom)
          if (cm) {
            if (nowrap) {
              setCodeWrapping(cm, false)
              const pos = Math.max(0, Math.min(head, cm.state.doc.length))
              cm.dispatch({ effects: CodeMirrorView.scrollIntoView(pos) })
            }
          }
        },
        selectNode() { edit().selectNode?.() },
        deselectNode() { active?.deselectNode?.() },
        stopEvent: () => true,
        ignoreMutation: () => true,
        destroy() { active?.destroy?.() },
      }
    }
  })
}
