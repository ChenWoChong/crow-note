import type { Node } from '@milkdown/kit/prose/model'
import { defaultHandlers, type Handle } from 'mdast-util-to-markdown'

type Serialize = (doc: Node) => string

// Top-level text blocks have no list-marker or indentation state shared
// with a neighbour. Their inline children still go through Milkdown.
function changedBlock(before: Node, after: Node) {
  if (before.childCount !== after.childCount) return -1
  let index = -1
  for (let i = 0; i < before.childCount; i++) {
    const old = before.child(i)
    const next = after.child(i)
    if (old === next) continue
    if (index !== -1 || !old.sameMarkup(next) || !old.content.size || !next.content.size ||
      !['paragraph', 'heading', 'code_block'].includes(next.type.name)) return -1
    index = i
  }
  return index
}

function join(blocks: string[]) {
  const text = blocks.join('\n\n')
  return text && !/[\r\n]$/.test(text) ? text + '\n' : text
}

export function documentMarkdown() {
  let previous: { doc: Node, blocks: string[] } | undefined
  let capture: string[] | undefined

  // Observe the actual output of the configured remark handlers. Invocations
  // for clipboard slices, attachments, etc. never modify the document cache.
  const root: Handle = (node, parent, state, info) => {
    const parts = capture
    if (!parts) return defaultHandlers.root(node, parent, state, info)
    const handle = state.handle
    const record: Handle = (child, container, context, position) => {
      const value = handle.call(state, child, container, context, position)
      if (container === node) parts.push(value)
      return value
    }
    // Inline emphasis and escaping also consult the dispatcher's handlers.
    state.handle = Object.assign(record, handle)
    try {
      return defaultHandlers.root(node, parent, state, info)
    } finally {
      state.handle = handle
    }
  }

  function render(doc: Node, serialize: Serialize) {
    const blocks: string[] = []
    capture = blocks
    try {
      const markdown = serialize(doc)
      // Milkdown drops a trailing empty typing paragraph. Custom rules can
      // also change separators or output more than one block per input.
      const last = doc.lastChild
      const count = doc.childCount - Number(last?.type.name === 'paragraph' && !last.content.size)
      return { markdown, blocks: blocks.length === count && join(blocks) === markdown ? blocks : undefined }
    } finally {
      capture = undefined
    }
  }

  function write(doc: Node, serialize: Serialize) {
    if (doc.content.size < 4096 || doc.childCount < 2) {
      previous = undefined
      return serialize(doc)
    }
    if (previous) {
      const index = changedBlock(previous.doc, doc)
      if (index >= 0) {
        const block = doc.type.create(doc.attrs, doc.child(index))
        const { blocks } = render(block, serialize)
        if (blocks?.length === 1) {
          previous.doc = doc
          previous.blocks[index] = blocks[0]
          return join(previous.blocks)
        }
      }
    }
    const { markdown, blocks } = render(doc, serialize)
    previous = blocks && { doc, blocks }
    return markdown
  }
  return { root, write }
}
