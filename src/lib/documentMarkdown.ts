import type { Node } from '@milkdown/kit/prose/model'
import { defaultHandlers, type Handle } from 'mdast-util-to-markdown'
import type { Block, MarkdownTree } from './markdownIndex.ts'

type Serialize = (doc: Node) => string
export interface DocumentSnapshot {
  content: string
  json: unknown
}

interface Span {
  start: number
  end: number
}
interface SourceBlock extends Span {
  type: string
  rows?: (Span | undefined)[][]
}

// Only the contents of a single paragraph are independent of the surrounding
// marker, indentation or cell delimiters. Preserve those bytes in the source.
function inlineSpan(node: Block): Span | undefined {
  if (node.type === 'listItem' && node.children.length === 1) node = node.children[0]
  if (node.type !== 'paragraph' && node.type !== 'tableCell') return
  const start = node.children[0]?.position?.start.offset
  const end = node.children.at(-1)?.position?.end.offset
  if (start != null && end != null && start < end) return { start, end }
}

function sourceBlock(node: Block): SourceBlock {
  const start = node.position?.start.offset ?? -1
  const end = node.position?.end.offset ?? -1
  const type = node.type === 'code' ? 'code_block' : node.type === 'list'
    ? node.ordered ? 'ordered_list' : 'bullet_list' : node.type
  const rows = node.type === 'table' ? node.children.map(row => row.children.map(inlineSpan))
    : node.type === 'list' || node.type === 'blockquote' ? node.children.map(row => [inlineSpan(row)]) : undefined
  return { start, end, type, rows }
}

function changedChild(before: Node, after: Node) {
  if (before.childCount !== after.childCount) return -1
  let index = -1
  for (let i = 0; i < before.childCount; i++) {
    const old = before.child(i)
    const next = after.child(i)
    // Undo recreates a node even when its markup and contents are restored.
    // Treat it as unchanged so the previous save keeps its source spelling.
    if (old.eq(next)) continue
    if (index !== -1 || !old.sameMarkup(next) || !old.content.size || !next.content.size) return -1
    index = i
  }
  return index
}

function changedParagraph(span: SourceBlock, before: Node, after: Node) {
  if (span.rows?.length !== before.childCount) return
  const row = changedChild(before, after)
  const cells = span.rows[row]
  if (!cells) return
  let old = before.child(row)
  let next = after.child(row)
  let column = 0
  if (span.type === 'table') {
    if (cells.length !== old.childCount) return
    column = changedChild(old, next)
    if (column < 0) return
    old = old.child(column)
    next = next.child(column)
  }
  if (span.type !== 'blockquote') {
    if (old.childCount !== 1 || next.childCount !== 1) return
    old = old.child(0)
    next = next.child(0)
  }
  const range = cells[column]
  if (range && range.start >= span.start && range.end <= span.end && old.type.name === 'paragraph' && old.sameMarkup(next)) {
    return { ...range, paragraphs: [old, next] }
  }
}

function independent(node: Node) {
  return ['paragraph', 'heading', 'code_block'].includes(node.type.name)
}

// Milkdown omits the empty paragraph it adds at the end for typing.
function blockCount(doc: Node) {
  const last = doc.lastChild
  return doc.childCount - Number(last?.type.name === 'paragraph' && !last.content.size)
}

function join(blocks: string[]) {
  const text = blocks.join('\n\n')
  return text && !/[\r\n]$/.test(text) ? text + '\n' : text
}

export function documentMarkdown() {
  let previous: { doc: Node, blocks: string[] } | undefined
  let original: { doc: Node, content: string } | undefined
  let reopened: typeof original
  let source: { content: string, spans: SourceBlock[] } | undefined
  let capture: string[] | undefined

  // Keep only the offsets, before Milkdown transforms the worker tree.
  function sourceBlocks(content: string, tree: MarkdownTree) {
    source = { content, spans: tree.children.filter(child => child.type !== 'definition').map(sourceBlock) }
  }

  function reset(doc: Node, content: string, before?: typeof original) {
    // A file can change between the worker parse and the first editor state.
    if (source?.content !== content) source = undefined
    original = { doc, content }
    reopened = before
    previous = undefined
  }

  function snapshot(current: string): DocumentSnapshot | undefined {
    if (!original || original.content === current) return
    // Never retain a closed view, its schema or plugin instances.
    return { content: original.content, json: original.doc.toJSON() }
  }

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
      // Custom rules can change separators or output more than one block per input.
      return { markdown, blocks: blocks.length === blockCount(doc) && join(blocks) === markdown ? blocks : undefined }
    } finally {
      capture = undefined
    }
  }

  // Replace a single, isolated edit in the original Markdown. Preserve all
  // other bytes, including reference definitions, list markers and CRLF.
  function sourceEdit(doc: Node, serialize: Serialize) {
    if (!original || !source) return
    const { spans } = source
    const { content, doc: baseline } = original
    if (spans.length !== blockCount(baseline)) return
    const index = changedChild(baseline, doc)
    const span = spans[index]
    if (!span || span.start < 0 || span.end <= span.start || span.end > content.length) return
    if (span.start && !/\n\r?\n$/.test(content.slice(Math.max(0, span.start - 3), span.start))) return
    if (span.end < content.length && !/^\r?\n(?:\r?\n|$)/.test(content.slice(span.end, span.end + 4))) return

    const next = doc.child(index)
    if (span.type !== next.type.name) return
    if (independent(next)) {
      const { blocks } = render(doc.type.create(doc.attrs, next), serialize)
      if (blocks?.length === 1) return content.slice(0, span.start) + blocks[0] + content.slice(span.end)
      return
    }
    const change = changedParagraph(span, baseline.child(index), next)
    if (!change) return
    // Check that the configured serializer round-trips the original cell
    // on its own. Pipes, line breaks and task markers need the full context.
    const { start, end, paragraphs } = change
    const { blocks } = render(doc.type.create(doc.attrs, paragraphs), serialize)
    if (blocks?.length !== 2 || blocks[0] !== content.slice(start, end)) return
    if (!blocks[1] || /[\r\n|]|^\s|\s$|^\[[ xX]\](?:\s|$)/.test(blocks[1])) return
    return content.slice(0, start) + blocks[1] + content.slice(end)
  }

  function write(doc: Node, serialize: Serialize) {
    // Undo can restore the exact document without reproducing its source
    // spelling (references, fences, surrounding whitespace or final LF).
    if (original?.doc.eq(doc)) return original.content
    if (reopened?.doc.eq(doc)) return reopened.content
    if (doc.content.size < 4096) {
      previous = undefined
      return serialize(doc)
    }
    const updated = sourceEdit(doc, serialize)
    if (updated != null) return updated
    if (previous) {
      const index = changedChild(previous.doc, doc)
      if (index >= 0 && independent(doc.child(index))) {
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
  return { root, write, reset, snapshot, sourceBlocks }
}
