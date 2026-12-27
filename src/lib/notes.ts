import { convertFileSrc, isTauri } from '@tauri-apps/api/core'
import { APP_NAME } from './brand.ts'
import type { ChecklistItem, NoteColorId, Note, AppRoute, SaveNotePayload } from '../types/note'

export interface NoteColorSwatch {
  id: NoteColorId
  label: string
}

export const NOTE_COLORS: NoteColorSwatch[] = [
  { id: 'default', label: '默认' },
  { id: 'coral', label: '珊瑚红' },
  { id: 'peach', label: '桃色' },
  { id: 'sand', label: '沙色' },
  { id: 'mint', label: '薄荷绿' },
  { id: 'sage', label: '鼠尾草绿' },
  { id: 'fog', label: '雾色' },
  { id: 'storm', label: '暴风蓝' },
  { id: 'dusk', label: '暮光紫' },
  { id: 'blossom', label: '花朵粉' },
  { id: 'clay', label: '陶土棕' },
  { id: 'chalk', label: '粉笔灰' },
]

export function getNoteSurface(colorId: string): string {
  const swatch = NOTE_COLORS.find((item) => item.id === colorId) ?? NOTE_COLORS[0]
  return `var(--cn-paper-${swatch.id})`
}

export function getColorLabel(colorId: string): string {
  return NOTE_COLORS.find((item) => item.id === colorId)?.label ?? colorId
}

export function parseHashRoute(hash: string): AppRoute {
  const clean = hash.replace(/^#\/?/, '').trim()
  if (!clean) return { kind: 'home' }
  if (clean === 'home' || clean === 'notes') return { kind: 'home' }
  if (clean === 'archive') return { kind: 'archive' }
  if (clean === 'trash') return { kind: 'trash' }
  if (clean === 'search') return { kind: 'search' }
  if (clean.startsWith('label/')) {
    try {
      const label = decodeURIComponent(clean.slice('label/'.length))
      if (label) return { kind: 'label', label }
    } catch {
      // A truncated or malformed label link should still open the workspace.
      return { kind: 'home' }
    }
  }
  return { kind: 'home' }
}

export function toHashRoute(route: AppRoute): string {
  switch (route.kind) {
    case 'reminders':
    case 'home':
      return '#home'
    case 'archive':
      return '#archive'
    case 'trash':
      return '#trash'
    case 'search':
      return '#search'
    case 'label':
      return `#label/${encodeURIComponent(route.label)}`
  }
}

export function routeTitle(route: AppRoute): string {
  switch (route.kind) {
    case 'reminders':
    case 'home':
      return APP_NAME
    case 'archive':
      return '归档'
    case 'trash':
      return '回收站'
    case 'search':
      return '搜索'
    case 'label':
      return route.label
  }
}

export function hasCardContent(card: SaveNotePayload) {
  const text = card.content.replace(/^[ \t]*[-*+] \[[ xX]\][ \t]*(?:<br \/>)?[ \t]*$/gm, '')
  return Boolean(card.path || card.title.trim() || text.trim() || card.images.length)
}

export function parseChecklist(markdown: string): ChecklistItem[] {
  if (!markdown) return []
  const lines = markdown.split('\n')
  const items: ChecklistItem[] = []
  lines.forEach((rawLine, index) => {
    const trimmed = rawLine.trim()
    if (!trimmed) return
    const taskMatch = rawLine.match(/^\s*[-*]\s+\[([ xX])\]\s*(.*)$/)
    if (taskMatch) {
      items.push({
        id: `item-${index}`,
        checked: taskMatch[1].toLowerCase() === 'x',
        text: taskMatch[2],
      })
    } else {
      items.push({
        id: `item-${index}`,
        checked: false,
        text: trimmed.replace(/^[-*]\s+/, ''),
      })
    }
  })
  return items
}

export function serializeChecklist(items: ChecklistItem[]): string {
  return items
    .map((item) => `- [${item.checked ? 'x' : ' '}] ${item.text}`)
    .join('\n')
}

export function toggleChecklistMarkdown(markdown: string, targetIndex: number): string {
  const items = parseChecklist(markdown)
  if (!items[targetIndex]) return markdown
  items[targetIndex] = { ...items[targetIndex], checked: !items[targetIndex].checked }
  return serializeChecklist(items)
}

export function markdownToChecklist(markdown: string): string {
  const items = parseChecklist(markdown)
  return serializeChecklist(items)
}

export function checklistToMarkdown(markdown: string): string {
  return markdown
    .split('\n')
    .map((line) => line.replace(/^\s*[-*]\s+\[[ xX]\]\s*/, ''))
    .join('\n')
}

export interface LinkPreview {
  url: string
  host: string
  display: string
}

export function extractLinks(text: string): LinkPreview[] {
  const matches = text.match(/https?:\/\/[^\s)>"'\]`]+/g) ?? []
  const seen = new Set<string>()
  const result: LinkPreview[] = []
  for (const raw of matches) {
    const cleaned = raw.replace(/[.,;!?]+$/, '')
    if (seen.has(cleaned)) continue
    seen.add(cleaned)
    try {
      const parsed = new URL(cleaned)
      const tail = parsed.pathname && parsed.pathname !== '/' ? parsed.pathname : ''
      result.push({
        url: cleaned,
        host: parsed.hostname,
        display: `${parsed.hostname}${tail}`.slice(0, 48),
      })
    } catch {
      // Ignore malformed URLs
    }
    if (result.length >= 3) break
  }
  return result
}

export function noteContainsUrl(note: Note): boolean {
  return /https?:\/\/[^\s)>"'\]`]+/.test(`${note.title}\n${note.content}`)
}

export function stripMarkdownSyntax(markdown: string): string {
  return markdown
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*[-*+]\s+\[[ xX]\]\s*/gm, '')
    .replace(/<\/?u>/gi, '')
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/`{1,3}([^`]+)`{1,3}/g, '$1')
    .replace(/(\*\*|__|\*|_|~~)/g, '')
    .trim()
}

export function indexTitle(note: Note) {
  const title = note.title.trim()
  const summary = title || stripMarkdownSyntax(note.content).replace(/\s+/g, ' ')
  const fallback = note.images.length ? '图片' : note.fileName
  const caption = title || (summary ? `${summary.match(/^.{1,5}/u)?.[0]}...` : fallback)
  return { caption, description: summary.slice(0, 100) || caption }
}

export function formatEditedTime(timestamp: number): string {
  if (!timestamp) return ''
  const date = new Date(timestamp)
  const now = new Date()
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()

  if (sameDay) {
    return `上次修改时间：${date.toLocaleTimeString('zh-CN', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    })}`
  }

  return `上次修改时间：${date.toLocaleDateString('zh-CN', {
    month: 'numeric',
    day: 'numeric',
  })}`
}

// Only rewrite the rendered URL. The Markdown serializer keeps the original relative link.
export function resolveMarkdownImage(url: string, notePath?: string): string {
  if (!notePath || !isTauri() || /^(?:[a-z][a-z0-9+.-]*:|\/)/i.test(url)) return url
  const directory = notePath.slice(0, notePath.lastIndexOf('/'))
  try {
    const relative = decodeURIComponent(url.split(/[?#]/)[0])
    if (!relative || relative.split('/').includes('..')) return url
    return convertFileSrc(directory + '/' + relative.replace(/^\.\//, ''))
  } catch {
    return url
  }
}

export function resolveImageSrc(src: string): string {
  if (!src) return src
  if (src.startsWith('data:') || src.startsWith('http://') || src.startsWith('https://')) {
    return src
  }
  if (isTauri()) {
    return convertFileSrc(src)
  }
  return src
}
