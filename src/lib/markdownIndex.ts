import { remarkCtx } from '@milkdown/kit/core'
import type { Note, NoteFields } from '../types/note'

// Use Milkdown's parser without mounting an editor for every search result.
const markdownParser = remarkCtx.create(new Map()).get()()
type Block = ReturnType<typeof markdownParser.parse>['children'][number]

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

export function taskMarker(source: string, start: number | undefined) {
  if (start == null) return null
  return /^(?:[-+*]|\d+[.)])[ \t]+\[([ xX])\](?=\s|$)/.exec(source.slice(start, start + 32))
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

// Only navigable links and bare URLs get a card summary. Image destinations,
// unused definitions and code are already represented by the rendered body.
export function markdownLinks(text: string) {
  if (!/https?:\/\//i.test(text)) return []
  const root = markdownParser.parse(text)
  const definitions = new Map<string, string>()
  const links: string[] = []
  function visit(node: Block) {
    if (node.type === 'text') links.push(...node.value.match(/https?:\/\/[^\s)>"'\]`]+/gi) ?? [])
    else if (node.type === 'link' || node.type === 'linkReference') {
      const url = node.type === 'link' ? node.url : definitions.get(node.identifier)
      if (url && /^https?:\/\//i.test(url)) links.push(url)
    } else if ('children' in node) node.children.forEach(visit)
  }
  for (const node of root.children) {
    if (node.type === 'definition' && !definitions.has(node.identifier)) definitions.set(node.identifier, node.url)
  }
  root.children.forEach(visit)
  return links
}

export function noteContainsTasks(note: Note) {
  if (note.isChecklist) return true
  if (!/\[[ xX]\]/.test(note.content)) return false
  const cached = tasks.get(note)
  if (cached !== undefined) return cached
  // Only list items are candidates. Quotes and nested lists count, code does not.
  function visit(node: Block): boolean {
    if (node.type === 'listItem' && taskMarker(note.content, node.position?.start.offset)) return true
    return 'children' in node && node.children.some(visit)
  }
  const found = markdownParser.parse(note.content).children.some(visit)
  tasks.set(note, found)
  return found
}
