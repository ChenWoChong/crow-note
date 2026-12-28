import { convertFileSrc, isTauri } from '@tauri-apps/api/core'
import { APP_NAME } from './brand.ts'
import { imageSummarySource, markdownLinks, noteContainsImages } from './markdownIndex.ts'
import type { NoteColorId, Note, AppRoute, SaveNotePayload } from '../types/note'

export const NOTE_COLORS: { id: NoteColorId; label: string }[] = [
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
  if (clean === 'archive' || clean === 'trash' || clean === 'search') return { kind: clean }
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
  return route.kind === 'label' ? `#label/${encodeURIComponent(route.label)}` : `#${route.kind}`
}

export function routeTitle(route: AppRoute): string {
  switch (route.kind) {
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

interface LinkPreview {
  url: string
  host: string
  display: string
}

export function extractLinks(text: string, limit = 3): LinkPreview[] {
  const matches = markdownLinks(text)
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
    if (result.length >= limit) break
  }
  return result
}

export function noteContainsUrl(note: Note): boolean {
  return /https?:\/\/[^\s)>"'\]`]+/.test(`${note.title}\n${note.content}`)
}

export function stripMarkdownSyntax(markdown: string): string {
  return imageSummarySource(markdown)
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*[-*+]\s+\[[ xX]\]\s*/gm, '')
    .replace(/<\/?u>/gi, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/`{1,3}([^`]+)`{1,3}/g, '$1')
    .replace(/(\*\*|__|\*|_|~~)/g, '')
    .trim()
}

function summaryText(content: string) {
  return stripMarkdownSyntax(content).replace(/\s+/g, ' ')
}

// Slice only the short fragment we need, without splitting supplementary characters.
function firstChars(text: string, count: number) {
  if (text.length <= count) return text
  return Array.from(text.slice(0, count * 2)).slice(0, count).join('')
}

export function indexTitle(note: Note, body?: string) {
  const title = note.title.trim()
  const summary = title || (body ?? summaryText(note.content))
  const fallback = !summary && noteContainsImages(note) ? '图片' : note.fileName
  const caption = title || (summary ? firstChars(summary, 5) + '...' : fallback)
  return { caption, description: firstChars(summary, 100) || caption }
}

// Identical short captions need only a few words around the first difference.
// In lexical order, the longest shared prefix is always with a neighbour.
function distinctSummaries(values: string[], captions: string[], prefix: number) {
  const groups = new Map<string, Set<string>>()
  for (const [index, value] of values.entries()) {
    if (!value) continue
    const key = firstChars(captions[index], prefix)
    const group = groups.get(key)
    if (group) group.add(value)
    else groups.set(key, new Set([value]))
  }

  const replacements = new Map<string, string>()
  for (const group of groups.values()) {
    if (group.size < 2) continue
    const sorted = [...group].sort()
    let preceding = 0
    sorted.forEach((text, i) => {
      const next = sorted[i + 1]
      let following = 0
      for (const char of text) {
        if (!next?.startsWith(char, following)) break
        following += char.length
      }
      const offset = Math.max(preceding, following)
      preceding = following
      const tail = firstChars(text.slice(offset), 4)
      const end = offset + tail.length
      // If this text is a prefix of its neighbour, show its actual ending.
      const excerpt = offset <= 8 ? text.slice(0, end)
        : firstChars(text, 4) + '…' + (tail.trim() || Array.from(text.slice(-8)).slice(-4).join(''))
      replacements.set(text, excerpt.trimEnd() + (end < text.length ? '…' : ''))
    })
  }
  return captions.map((caption, i) => replacements.get(values[i]) ?? caption)
}

export function indexTitles(notes: Note[]) {
  const bodies = notes.map(note => note.title.trim() ? '' : summaryText(note.content))
  const titles = notes.map((note, i) => indexTitle(note, bodies[i]))
  const captions = distinctSummaries(bodies, titles.map(item => item.caption), 5)
  return titles.map((item, i) => ({ ...item, caption: captions[i] }))
}

export function draftSummaries(drafts: SaveNotePayload[]) {
  const bodies = drafts.map(item => summaryText(item.content))
  const captions = drafts.map((item, i) => item.title.trim() || firstChars(bodies[i], 80) || '图片')
  const values = drafts.map((item, i) => [item.title.trim(), bodies[i]].filter(Boolean).join(' · '))
  return distinctSummaries(values, captions, 10)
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
export function resolveMarkdownImage(url: string, notePath?: string, vaultPath?: string | null): string {
  if (!isTauri() || /^(?:[a-z][a-z0-9+.-]*:|[/\\])/i.test(url)) return url
  const directory = notePath ? notePath.slice(0, notePath.lastIndexOf('/')) : vaultPath
  if (!directory) return url
  try {
    const relative = decodeURIComponent(url.split(/[?#]/)[0])
    if (!relative || /^[/\\]/.test(relative) || /[\\\0]/.test(relative)) return url
    if (relative.split('/').includes('..')) {
      // A nested note may point back to this vault's managed asset folder only.
      if (!vaultPath || !directory.startsWith(vaultPath + '/')) return url
      const depth = directory.slice(vaultPath.length + 1).split('/').length
      const prefix = '../'.repeat(depth)
      const asset = relative.slice(prefix.length)
      if (!relative.startsWith(prefix) || !/^\.crow-note\/assets\/[^./][^/]*$/.test(asset)) return url
      return convertFileSrc(vaultPath + '/' + asset)
    }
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
