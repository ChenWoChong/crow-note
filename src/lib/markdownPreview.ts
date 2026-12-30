import { markdownParser, pairUnderlineHtmlNodes, taskOffset, type Block, type MdAstNode } from './markdownIndex.ts'

export const previewCharacters = 2048
export const longDocumentCharacters = 12000
export const rowsPerPage = 20
export const largeGroup = 3 * rowsPerPage
export const tableRowHeight = 42

// Match Milkdown's remarkLineBreak transform: soft line breaks inside Markdown
// text nodes render as a single space (and occupy 1 ProseMirror atom), never
// as hard line breaks under .ProseMirror's white-space: break-spaces rule.
const SOFT_LINE_BREAK = /(?<![\t ])[\t ]*(?:\r?\n|\r)/g

// Keep short notes fully selectable even if they have many short paragraphs.
// A single large table or list can still page its own rows independently.
export function shouldPageDocument(characters: number, blocks: number) {
  return characters >= longDocumentCharacters || (characters >= previewCharacters && blocks > largeGroup)
}

// The sheet fits about 40 CJK or 80 Latin characters on one line. This
// estimate is only for offscreen space, never for wrapping rendered text.
export function estimatedLines(text: string) {
  return (text.length + (text.match(/\P{ASCII}/gu)?.length ?? 0)) / 80
}

interface LinkPreview {
  url: string
  host: string
  display: string
}

type Definitions = Map<string, Extract<Block, { type: 'definition' }>>

function definitionsOf(blocks: readonly Block[]) {
  const definitions: Definitions = new Map()
  function visit(node: Block) {
    if (node.type === 'definition' && !definitions.has(node.identifier)) definitions.set(node.identifier, node)
    else if ('children' in node) node.children.forEach(visit)
  }
  blocks.forEach(visit)
  return definitions
}

// Count unique navigable URLs in the entire note but keep only the three
// visible rows. Image targets, unused definitions and code are not links.
function summarizeLinks(title: string, content: string, blocks: Block[], definitions: Definitions) {
  const seen = new Set<string>()
  const links: LinkPreview[] = []
  function add(raw: string | undefined) {
    if (!raw || !/^https?:\/\//i.test(raw)) return
    const url = raw.replace(/[.,;!?]+$/, '')
    if (seen.has(url)) return
    try {
      const { hostname, pathname } = new URL(url)
      seen.add(url)
      if (links.length < 3) links.push({ url, host: hostname, display: (hostname + (pathname === '/' ? '' : pathname)).slice(0, 48) })
    } catch {
      // Ignore malformed URLs.
    }
  }
  function visit(node: Block) {
    if (node.type === 'text') node.value.match(/https?:\/\/[^\s)>"'\]\x60]+/gi)?.forEach(add)
    else if (node.type === 'link') add(node.url)
    else if (node.type === 'linkReference') add(definitions.get(node.identifier)?.url)
    else if ('children' in node) node.children.forEach(visit)
  }
  if (/https?:\/\//i.test(title)) markdownParser.parse(title).children.forEach(visit)
  if (/https?:\/\//i.test(content)) blocks.forEach(visit)
  return { linkCount: seen.size, links }
}

export interface PreviewNode extends MdAstNode {
  children?: PreviewNode[]
  title?: string | null
  depth?: number
  align?: Extract<Block, { type: 'table' }>['align']
  lang?: string | null
  codeLines?: number
  start?: number
  spread?: boolean
  checked?: boolean
  block?: number
  task?: number
  offset?: number
  end?: number
}

export interface MarkdownPreview {
  blocks: PreviewNode[]
  clipped: boolean
  links: LinkPreview[]
  linkCount: number
}

export function toggleMarker(content: string, offset: number) {
  if (!/^\[[ xX]\]$/.test(content.slice(offset - 1, offset + 2))) return content
  return content.slice(0, offset) + (content[offset] === ' ' ? 'x' : ' ') + content.slice(offset + 1)
}

// A checkbox edit changes one ASCII character. Verify the entire input
// before keeping its other nodes (and the focused control) mounted.
export function updatedPreview(preview: MarkdownPreview, before: string, after: string) {
  if (before === after) return preview
  if (before.length !== after.length) return
  let changed = false
  function update(node: PreviewNode): PreviewNode {
    if (changed) return node
    if (node.type === 'listItem' && node.offset != null && before[node.offset] !== after[node.offset] &&
      toggleMarker(before, node.offset) === after) {
      changed = true
      return { ...node, checked: after[node.offset] !== ' ' }
    }
    if (!node.children) return node
    const children = node.children.map(update)
    return changed ? { ...node, children } : node
  }
  const blocks = preview.blocks.map(update)
  if (changed) return { ...preview, blocks }
}

// Always resolve references against the entire source. Cards are bounded,
// reading requests the complete projection, copy requests one source block.
export function markdownPreview({ title, content }: { title: string, content: string }, fullBlock?: number | 'document',
  tree = markdownParser.parse(content)): MarkdownPreview {
  const definitions = content.includes(']:') ? definitionsOf(tree.children) : new Map()
  const summary = fullBlock == null
    ? summarizeLinks(title, content, tree.children, definitions) : { links: [], linkCount: 0 }
  let remaining = fullBlock == null ? previewCharacters : Infinity
  let nodes = fullBlock == null ? 180 : Infinity
  let lines = fullBlock == null ? rowsPerPage : Infinity
  let clipped = false
  let block = 0
  let task = 0

  function project(node: Block, parent = 'root'): PreviewNode {
    const offset = node.position?.start.offset
    let result: PreviewNode = { type: node.type }
    if (/^(paragraph|heading|code|tableCell)$/.test(node.type)) result.block = block++
    if ('value' in node) {
      let value = node.type === 'text' ? node.value.replace(SOFT_LINE_BREAK, ' ') : node.value
      if (value.length > remaining) {
        value = value.slice(0, remaining).replace(/[\uD800-\uDBFF]$/, '')
        clipped = true
      }
      if (node.type === 'code') {
        const parts = value.split('\n')
        result.codeLines = parts.length
        if (parts.length > lines) {
          value = parts.slice(0, lines).join('\n')
          clipped = true
        }
        lines -= parts.length
        result.lang = node.lang
        result.offset = offset
      }
      result.value = value
      remaining -= value.length
    }
    if (node.type === 'table') {
      result.align = node.align
      result.offset = offset
      result.end = node.position?.end.offset
    }
    if (node.type === 'heading') result.depth = node.depth
    if (node.type === 'list') {
      result.spread = !!node.spread
      if (node.ordered) result.start = node.start ?? 1
    }
    if (node.type === 'listItem') {
      const index = taskOffset(content, node)
      if (index != null) {
        result.checked = content[index] !== ' '
        result.offset = index
        result.task = task++
      }
      // ProseMirror's list_item schema ("paragraph block*") inserts an empty
      // leading paragraph when a list item is empty or begins with another block.
      const first = node.children.find(child => child.type !== 'definition')
      if (!first || (first.type !== 'paragraph' && first.type !== 'html')) block++
    }
    if ((node.type === 'blockquote' || node.type === 'footnoteDefinition') &&
      !node.children.some(child => child.type !== 'definition')) {
      // ProseMirror's "block+" container inserts an empty paragraph when empty.
      block++
    }
    if (node.type === 'image' || node.type === 'imageReference' || node.type === 'link' || node.type === 'linkReference') {
      const target = 'url' in node ? node : definitions.get(node.identifier)
      result = { type: 'alt' in node ? 'image' : 'link', url: target?.url, title: target?.title }
      if ('alt' in node) result.alt = node.alt ?? ''
    }
    // Milkdown wraps a standalone raw HTML fragment in a paragraph. Its
    // literal value is one inline atom, even if it occupies many glyphs.
    if (node.type === 'html' && /^(root|blockquote|listItem|footnoteDefinition)$/.test(parent)) {
      return { type: 'paragraph', block: block++, children: [result] }
    }
    if ('children' in node) result.children = children(node.children, node.type)
    // Finish the last line's inline content, then stop at the next sibling
    // at any depth. A clipped list must not emit a run of empty bullets.
    if (node.type === 'paragraph' || node.type === 'heading' || node.type === 'tableRow') lines--
    return result
  }

  function children(input: readonly Block[], parent = 'root') {
    const output: PreviewNode[] = []
    for (const node of input) {
      if (node.type === 'definition') continue
      if (clipped || nodes-- <= 0 || remaining <= 0 || lines <= 0) {
        clipped = true
        break
      }
      const child = project(node, parent)
      if (clipped && 'children' in node && node.children.length && !child.children?.length) break
      output.push(child)
    }
    return output
  }

  // Copying a clipped table or fence only materializes that block in full.
  function find(input: readonly Block[]): PreviewNode[] {
    for (const node of input) {
      if (node.position?.start.offset === fullBlock && (node.type === 'code' || node.type === 'table')) return [project(node)]
      if ('children' in node) {
        const nested = find(node.children)
        if (nested.length) return nested
      }
    }
    return []
  }
  const blocks = typeof fullBlock === 'number' ? find(tree.children) : children(tree.children)
  pairUnderlineHtmlNodes({ type: 'root', children: blocks })
  return { blocks, clipped, ...summary }
}
