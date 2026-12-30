import { editorStateOptionsCtx, nodeViewCtx, prosePluginsCtx } from '@milkdown/kit/core'
import { headingIdGenerator, headingSchema } from '@milkdown/kit/preset/commonmark'
import { keepTableAlignPlugin } from '@milkdown/kit/preset/gfm'
import { DOMSerializer, Fragment, type Node } from '@milkdown/kit/prose/model'
import { Plugin, PluginKey, type Transaction } from '@milkdown/kit/prose/state'
import { ReplaceStep } from '@milkdown/kit/prose/transform'
import { Decoration, DecorationSet, type EditorView, type NodeView, type NodeViewConstructor } from '@milkdown/kit/prose/view'
import { $prose } from '@milkdown/kit/utils'
import { selectionAtReadingPosition, type ReadingPosition } from './readingPosition'
import {
  estimateCodeBlockHeight, estimateListItemHeight, estimateParagraphHeight, estimateTableHeight,
  estimateTextBlockHeight,
} from './markdownLayout'
import { estimatedLines, largeGroup, rowsPerPage, shouldPageDocument, tableRowHeight } from './markdownPreview'

const deferred = new PluginKey<DecorationSet>('deferredBlocks')
const containers = ['table', 'bullet_list', 'ordered_list', 'blockquote']
const types = [...containers, 'code_block', 'paragraph', 'list_item', 'table_row']

interface RowGroup {
  height: number
  count: number
}

function inlineOnly(tr: Transaction) {
  return tr.steps.every((step, i) => {
    if (!(step instanceof ReplaceStep) || step.slice.openStart || step.slice.openEnd) return false
    const start = tr.docs[i].resolve(step.from)
    return start.parent.isTextblock && step.to <= start.end()
  })
}

// The GFM plugin scans every cell of the affected table. Typing inside a
// paragraph cannot change the column alignment or add a row. Leave structural
// edits (including alignment commands and pasting rows) to the original plugin.
function alignOnStructureChange(plugin: Plugin) {
  const append = plugin.spec.appendTransaction
  if (!append || plugin.spec.key !== keepTableAlignPlugin.key()) return plugin
  return new Plugin({
    ...plugin.spec,
    appendTransaction(transactions, before, after) {
      if (transactions.every(inlineOnly)) return
      return append.call(this, transactions, before, after)
    },
  })
}

function retainTable(table: NodeView, node: Node) {
  // Milkdown selects the entire paragraph on the first click in another
  // cell. Let the browser place the caret when the user points at text.
  const stop = table.stopEvent?.bind(table)
  table.stopEvent = event => {
    if ((event.type === 'mousedown' || event.type === 'pointerdown') &&
      event.target instanceof Element && event.target.closest('td p, th p')) return false
    return stop?.(event) ?? false
  }
  // A row becoming visible only changes decorations. Milkdown would
  // otherwise discard the table and reset its scroll position.
  const update = table.update?.bind(table)
  table.update = (next, decorations, inside) => {
    if (next === node) return true
    if (!update?.(next, decorations, inside)) return false
    node = next
    return true
  }
}

function paragraphImages(node: Node) {
  let count = 0
  node.forEach(child => {
    if (child.type.name === 'image') count++
  })
  return count
}

function blockHeight(node: Node) {
  if (node.type.name === 'code_block') return estimateCodeBlockHeight(node.textContent.split('\n').length)
  if (node.type.name === 'table') return estimateTableHeight(node.childCount)
  if (node.type.name === 'table_row') return tableRowHeight
  const lines = Math.ceil(estimatedLines(node.textContent))
  if (node.type.name === 'list_item') return estimateListItemHeight(lines, node.childCount)
  if (node.type.name === 'paragraph') return estimateParagraphHeight(lines, paragraphImages(node))
  return estimateTextBlockHeight(lines, node.isTextblock ? 1 : node.childCount)
}

// The top of the viewport can be a spacer that this very update replaces.
// Keep the selected text still while it is on screen. Once the user scrolls
// away, follow the visible row instead of pulling the caret back into view.
function scrollAnchor(view: EditorView, frame: DOMRect) {
  const { $head } = view.state.selection
  const line = $head.parent.isTextblock && view.nodeDOM($head.before())
  if (line instanceof HTMLElement) {
    const rect = line.getBoundingClientRect()
    if (rect.bottom > frame.top && rect.top < frame.bottom) return line
  }
  return document.elementFromPoint(frame.left + frame.width / 2, frame.top + 3)
    ?.closest('tr, li, blockquote > *, .ProseMirror > *')
}

// Keep one complete document and history. Only the initial DOM of distant
// blocks is deferred. A visited block keeps its native selection and tools.
export function editorBlocks(characters: number, position?: ReadingPosition, end = false) {
  return $prose(ctx => {
    const nodes = new Map<Element, RowGroup>()
    let observer: IntersectionObserver | undefined

    // Let Milkdown assign heading IDs before the first layout, avoiding a
    // markup change per heading after mount. Its sync plugin still handles
    // duplicates, nested headings and subsequent edits.
    ctx.update(editorStateOptionsCtx, configure => input => {
      const options = configure(input)
      const { doc } = options
      if (!doc || !shouldPageDocument(characters, doc.childCount)) return options
      const heading = headingSchema.type(ctx)
      if (!doc.children.some(node => node.type === heading)) return options
      const getId = ctx.get(headingIdGenerator.key)
      const blocks = doc.children.map(node => node.type === heading && !node.attrs.id
        ? heading.create({ ...node.attrs, id: getId(node) }, node.content, node.marks) : node)
      return { ...options, doc: doc.copy(Fragment.from(blocks)) }
    })
    ctx.update(prosePluginsCtx, plugins => plugins.map(alignOnStructureChange))
    ctx.update(nodeViewCtx, views => {
      const original = new Map(views)
      const wrapped = types.map((name): [string, NodeViewConstructor] => {
        const create = original.get(name)
        return [name, (node, view, getPos, outer, inner) => {
          const pending = outer.find(item => item.spec.deferred)
          if (!pending) {
            if (!create) return DOMSerializer.renderSpec(document, node.type.spec.toDOM!(node))
            const mounted = create(node, view, getPos, outer, inner)
            if (name === 'table') retainTable(mounted, node)
            return mounted
          }
          // Keep a node view for every document position, but just one
          // spacer per group. Thousands of empty list markers otherwise
          // need renumbering whenever a row is inserted in front of them.
          if (pending.spec.hidden) {
            // The table controls address rows by their index in the DOM.
            const dom = document.createElement(name === 'table_row' ? 'tr' : 'template')
            dom.hidden = true
            return { dom }
          }
          const group: RowGroup = pending.spec.deferred
          const dom = document.createElement(name === 'table_row' ? 'tr' : name === 'list_item' ? 'li' : 'div')
          dom.style.height = group.height + 'px'
          if (name === 'list_item') dom.style.counterIncrement = 'list-item ' + group.count
          dom.className = 'cn-deferred-block'
          dom.setAttribute('aria-hidden', 'true')
          nodes.set(dom, group)
          observer?.observe(dom)
          return {
            dom,
            destroy() {
              observer?.unobserve(dom)
              nodes.delete(dom)
            },
          }
        }]
      })
      return [...views, ...wrapped]
    })

    function initial(doc: Node) {
      const focus = position ? selectionAtReadingPosition(doc, position)?.$head : undefined
      const blocks: Decoration[] = []
      function collect(parent: Node, start: number, depth: number) {
        const center = focus?.node(depth) === parent ? focus.index(depth) : end ? parent.childCount - 1 : 0
        const paged = depth > 0 || (parent.childCount >= 2 * rowsPerPage && shouldPageDocument(characters, parent.childCount))
        let group: RowGroup | undefined
        parent.forEach((node, offset, i) => {
          const pos = start + offset
          if (node.childCount > largeGroup && containers.includes(node.type.name)) {
            // Leave the table/list itself intact so its header, numbering
            // and selection always belong to the original document.
            collect(node, pos + 1, depth + 1)
            group = undefined
            return
          }
          if (!paged || !i || i === parent.childCount - 1 || Math.abs(i - center) < rowsPerPage / 2 || !types.includes(node.type.name)) {
            group = undefined
            return
          }
          const row = node.type.name === 'list_item' || node.type.name === 'table_row'
          if (!row || !group || group.count === rowsPerPage) group = { height: 0, count: 0 }
          const hidden = group.count > 0
          group.height += blockHeight(node) + (hidden && node.type.name === 'list_item' ? 4 : 0)
          group.count++
          blocks.push(Decoration.node(pos, pos + node.nodeSize, {}, { deferred: group, hidden }))
        })
      }
      collect(doc, 0, 0)
      return DecorationSet.create(doc, blocks)
    }

    return new Plugin<DecorationSet>({
      key: deferred,
      state: {
        init: (_, { doc }) => initial(doc),
        apply(tr, old) {
          if (tr.getMeta('reopened')) return initial(tr.doc)
          let next = tr.docChanged ? old.map(tr.mapping, tr.doc) : old
          const reveal: Set<RowGroup> = tr.getMeta(deferred) ?? new Set()
          if (tr.selectionSet) {
            for (const item of next.find(tr.selection.from, tr.selection.to)) reveal.add(item.spec.deferred)
          }
          return reveal.size ? next.remove(next.find(undefined, undefined, spec => reveal.has(spec.deferred))) : next
        },
      },
      props: { decorations: state => deferred.getState(state) },
      view(view) {
        const body = view.dom.closest<HTMLElement>('.cn-composer-body')!
        observer = new IntersectionObserver(entries => {
          if (view.isDestroyed) return
          const groups = new Set<RowGroup>()
          let first = Infinity
          for (const entry of entries) {
            if (!entry.isIntersecting) continue
            const group = nodes.get(entry.target)
            if (group == null) continue
            groups.add(group)
            first = Math.min(first, entry.boundingClientRect.top)
          }
          if (!groups.size) return
          // Loading below the viewport needs no measurement after dispatch.
          // Above it, keep the visible row stable as estimates become exact.
          const frame = body.getBoundingClientRect()
          const anchor = first < frame.top ? scrollAnchor(view, frame) : null
          const before = anchor?.getBoundingClientRect().top
          view.dispatch(view.state.tr.setMeta(deferred, groups).setMeta('addToHistory', false))
          if (anchor?.isConnected && before != null) {
            const delta = anchor.getBoundingClientRect().top - before
            if (delta) body.scrollTop += delta
          }
        }, { root: body, rootMargin: '1000px 0px' })
        nodes.forEach((_, node) => observer!.observe(node))
        return { destroy: () => observer?.disconnect() }
      },
    })
  })
}
