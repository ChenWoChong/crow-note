import { unified } from 'unified'
import remarkParse from 'remark-parse'
import remarkGfm from 'remark-gfm'
import type { Note, NoteFields } from '../types/note'

// Use Milkdown's parser without mounting an editor for every search result.
export const markdownParser = unified().use(remarkParse).use(remarkGfm)
export type MarkdownTree = ReturnType<typeof markdownParser.parse>
export type Block = MarkdownTree['children'][number]

const folder = '.crow-note/assets/'

function rootPrefix(vault: string | null, path?: string) {
  if (!path) return ''
  if (!vault || !path.startsWith(vault + '/')) return null
  return '../'.repeat(path.slice(vault.length + 1).split('/').length - 1)
}

export function managedLink(src: string, vault: string | null, path?: string) {
  if (src.startsWith('data:')) return src
  const relative = vault && src.startsWith(vault + '/') ? src.slice(vault.length + 1) : src
  const name = relative.slice(folder.length)
  if (!relative.startsWith(folder) || !name || name.startsWith('.') || /[/\\:\0]/.test(name)) return null
  const prefix = rootPrefix(vault, path)
  if (prefix === null) return null
  const encoded = encodeURIComponent(name).replaceAll('(', '%28').replaceAll(')', '%29')
  return prefix + folder + encoded
}

// A recovery copy becomes a new file at the vault root. Adjust only actual
// Markdown destinations, leaving examples, captions and unrelated paths alone.
export function asRootDraft<T extends NoteFields>(draft: T, vault: string | null, path?: string): T {
  const prefix = rootPrefix(vault, path)
  const { content } = draft
  if (!prefix || !content.includes(prefix + folder)) return draft
  const edits: number[] = []
  function visit(node: Block) {
    if ('url' in node && node.url.startsWith(prefix + folder) && node.position) {
      const { start, end } = node.position
      const source = content.slice(start.offset, end.offset)
      // Start after the label, which can itself be an image with the same URL.
      const label = node.type === 'link' && node.children.at(-1)?.position?.end.offset
      const after = label && start.offset != null ? label - start.offset : 0
      const index = source.indexOf(node.url, source.indexOf(']', after) + 1)
      if (index !== -1 && start.offset != null) edits.push(start.offset + index)
    }
    if ('children' in node) node.children.forEach(visit)
  }
  markdownParser.parse(content).children.forEach(visit)
  let copy = content
  for (const index of edits.sort((a, b) => b - a)) {
    copy = copy.slice(0, index) + copy.slice(index + prefix.length)
  }
  return { ...draft, content: copy }
}

// Legacy galleries have no caret positions. Project a complete, local gallery
// after the body, without mutating the note until a real Markdown edit.
export function markdownBody(content: string, images: NoteFields['images'], vault: string | null, path?: string) {
  if (!images.length) return { content, images }
  const links = images.map(src => managedLink(src, vault, path))
  if (links.some(url => !url || (url.startsWith('data:') && !/^data:[^, ]*;base64,[a-z\d+/=]+$/i.test(url)))) {
    return { content, images }
  }
  const body = [content, ...links.map(url => '![](' + url + ')')].filter(Boolean).join('\n\n')
  // Never append into unfinished code or HTML. Keep the unmodified gallery
  // if any image would become literal text instead of a separate paragraph.
  const tail = markdownParser.parse(body).children.slice(-images.length)
  if (tail.length !== images.length || !tail.every((block, i) => {
    const child = block.type === 'paragraph' && block.children.length === 1 && block.children[0]
    return child && child.type === 'image' && child.url === links[i]
  })) return { content, images }
  return { content: body, images: [] }
}

// The marker's original character offset is stable across checkbox changes.
// GFM does not mark empty items, which also occur in restored drafts.
export function taskOffset(source: string, node: Extract<Block, { type: 'listItem' }>) {
  const start = node.position?.start.offset
  if (start == null) return
  const marker = /^(?:[-+*]|\d+[.)])[ \t]+\[([ xX])\](?=\s|$)/.exec(source.slice(start, start + 32))
  if (!marker) return
  if (node.checked == null) {
    if (node.children.length !== 1 || node.children[0].type !== 'paragraph' ||
      source.slice(start, node.position?.end.offset).trimEnd() !== marker[0]) return
    node.checked = marker[1] !== ' '
    node.children[0].children = []
  }
  return start + marker[0].length - 2
}

const tasks = new WeakMap<Note, boolean>()
const images = new WeakMap<Note, boolean>()

function compactImages(text: string) {
  // The browser stores the complete file in the URL. Do not parse megabytes
  // of encoded pixels just to label a row or check for an image.
  return text.replace(/(data:[^,\s()]*;base64,)[a-z\d+/=]+/gi, '$1AA==')
}

export function imageSummarySource(markdown: string) {
  if (!markdown.includes('![')) return markdown
  const source = compactImages(markdown)
  let text = ''
  let offset = 0
  function visit(node: Block) {
    if (node.type === 'image' || node.type === 'imageReference' || node.type === 'definition') {
      const start = node.position?.start.offset
      const end = node.position?.end.offset
      if (start == null || end == null) return
      text += source.slice(offset, start)
      if (node.type !== 'definition') text += node.alt ?? ''
      offset = end
    } else if ('children' in node) node.children.forEach(visit)
  }
  markdownParser.parse(source).children.forEach(visit)
  return text + source.slice(offset)
}

export function noteContainsImages(note: Note) {
  if (note.images.length) return true
  if (!note.content.includes('![')) return false
  const cached = images.get(note)
  if (cached !== undefined) return cached
  function visit(node: Block): boolean {
    if (node.type === 'image' || node.type === 'imageReference') return true
    return 'children' in node && node.children.some(visit)
  }
  const found = markdownParser.parse(compactImages(note.content)).children.some(visit)
  images.set(note, found)
  return found
}

export function noteContainsTasks(note: Note) {
  if (note.isChecklist) return true
  if (!/\[[ xX]\]/.test(note.content)) return false
  const cached = tasks.get(note)
  if (cached !== undefined) return cached
  // Only list items are candidates. Quotes and nested lists count, code does not.
  function visit(node: Block): boolean {
    if (node.type === 'listItem' && taskOffset(note.content, node) != null) return true
    return 'children' in node && node.children.some(visit)
  }
  const found = markdownParser.parse(note.content).children.some(visit)
  tasks.set(note, found)
  return found
}

export interface MdAstNode {
  type: string
  value?: string
  children?: MdAstNode[]
  url?: string
  alt?: string
}

export function pairUnderlineHtmlNodes(tree: MdAstNode) {
  if (!Array.isArray(tree.children)) return
  const nextChildren: MdAstNode[] = []
  let i = 0
  while (i < tree.children.length) {
    const node = tree.children[i]
    if (node.type === 'html' && node.value?.trim().toLowerCase() === '<u>') {
      let closeIdx = -1
      for (let j = i + 1; j < tree.children.length; j += 1) {
        if (tree.children[j].type === 'html' && tree.children[j].value?.trim().toLowerCase() === '</u>') {
          closeIdx = j
          break
        }
      }
      if (closeIdx !== -1) {
        const inner = tree.children.slice(i + 1, closeIdx)
        inner.forEach(pairUnderlineHtmlNodes)
        nextChildren.push({ type: 'underline', children: inner })
        i = closeIdx + 1
        continue
      }
    }
    pairUnderlineHtmlNodes(node)
    nextChildren.push(node)
    i += 1
  }
  tree.children = nextChildren
}

export function isLocalImage(url: string) {
  const path = url.trim().replace(/[\r\n\t]/g, '')
  return /^data:image\//i.test(path) || !/^(?:[a-z][a-z0-9+.-]*:|[/\\])/i.test(path)
}
