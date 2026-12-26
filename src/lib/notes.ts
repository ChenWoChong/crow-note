import { convertFileSrc, isTauri } from '@tauri-apps/api/core'
import { APP_NAME } from './brand'
import type { ChecklistItem, NoteColorId, Note, AppRoute, ThemeMode } from '../types/note'

export interface NoteColorSwatch {
  id: NoteColorId
  label: string
  lightBg: string
  lightBorder: string
  darkBg: string
  darkBorder: string
}

export const NOTE_COLORS: NoteColorSwatch[] = [
  { id: 'default', label: '默认', lightBg: '#ffffff', lightBorder: '#e0e0e0', darkBg: '#202124', darkBorder: '#5f6368' },
  { id: 'coral', label: '珊瑚红', lightBg: '#faafa8', lightBorder: '#faafa8', darkBg: '#77172e', darkBorder: '#77172e' },
  { id: 'peach', label: '桃色', lightBg: '#f39f76', lightBorder: '#f39f76', darkBg: '#692b17', darkBorder: '#692b17' },
  { id: 'sand', label: '沙色', lightBg: '#fff8b8', lightBorder: '#fff8b8', darkBg: '#7c4a03', darkBorder: '#7c4a03' },
  { id: 'mint', label: '薄荷绿', lightBg: '#e2f6d3', lightBorder: '#e2f6d3', darkBg: '#264d3b', darkBorder: '#264d3b' },
  { id: 'sage', label: '鼠尾草绿', lightBg: '#b4ddd3', lightBorder: '#b4ddd3', darkBg: '#0c625d', darkBorder: '#0c625d' },
  { id: 'fog', label: '雾色', lightBg: '#d4e4ed', lightBorder: '#d4e4ed', darkBg: '#256377', darkBorder: '#256377' },
  { id: 'storm', label: '暴风蓝', lightBg: '#aeccdc', lightBorder: '#aeccdc', darkBg: '#284255', darkBorder: '#284255' },
  { id: 'dusk', label: '暮光紫', lightBg: '#d3bfdb', lightBorder: '#d3bfdb', darkBg: '#472e5b', darkBorder: '#472e5b' },
  { id: 'blossom', label: '花朵粉', lightBg: '#f6e2dd', lightBorder: '#f6e2dd', darkBg: '#6c394f', darkBorder: '#6c394f' },
  { id: 'clay', label: '陶土棕', lightBg: '#e9e3d4', lightBorder: '#e9e3d4', darkBg: '#4b443a', darkBorder: '#4b443a' },
  { id: 'chalk', label: '粉笔灰', lightBg: '#efeff1', lightBorder: '#efeff1', darkBg: '#232427', darkBorder: '#232427' },
]

export function getNoteSurface(colorId: string, theme: ThemeMode): { background: string; borderColor: string } {
  const found = NOTE_COLORS.find((item) => item.id === colorId) ?? NOTE_COLORS[0]
  return theme === 'dark'
    ? { background: found.darkBg, borderColor: found.darkBorder }
    : { background: found.lightBg, borderColor: found.lightBorder }
}

export function getColorLabel(colorId: string): string {
  return NOTE_COLORS.find((item) => item.id === colorId)?.label ?? colorId
}

export function parseHashRoute(hash: string): AppRoute {
  const clean = hash.replace(/^#\/?/, '').trim()
  if (!clean) return { kind: 'home' }
  if (clean === 'home' || clean === 'notes') return { kind: 'home' }
  if (clean === 'reminders') return { kind: 'reminders' }
  if (clean === 'archive') return { kind: 'archive' }
  if (clean === 'trash') return { kind: 'trash' }
  if (clean === 'search') return { kind: 'search' }
  if (clean.startsWith('label/')) {
    try {
      const label = decodeURIComponent(clean.slice('label/'.length))
      if (label) return { kind: 'label', label }
    } catch {
      // An incomplete percent escape in a pasted link must not break startup.
      return { kind: 'home' }
    }
  }
  return { kind: 'home' }
}

export function toHashRoute(route: AppRoute): string {
  switch (route.kind) {
    case 'home':
      return '#home'
    case 'reminders':
      return '#reminders'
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
    case 'home':
      return APP_NAME
    case 'reminders':
      return '提醒'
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

export function estimateNoteHeight(note: Note): number {
  let height = 74
  if (note.images.length > 0) height += 170
  if (note.title) height += Math.min(3, Math.ceil(note.title.length / 18)) * 22 + 8
  if (note.isChecklist) {
    const lines = note.content ? note.content.split('\n').length : 1
    height += Math.min(lines, 12) * 24 + 20
  } else {
    const len = note.content.length
    height += Math.min(340, Math.max(24, Math.ceil(len / 22) * 20))
  }
  if (note.labels.length > 0 || note.reminder) height += 34
  height += extractLinks(`${note.title}\n${note.content}`).length * 44
  return height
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

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

export function formatReminderDateTime(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`
}

export function parseReminderTimestamp(reminder: string | null, now = new Date()): number | null {
  if (!reminder) return null
  const text = reminder.trim()
  if (!text) return null

  const isoMatch = text.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})[ T](\d{1,2}):(\d{2})$/)
  if (isoMatch) {
    const [, y, m, d, hh, mm] = isoMatch
    const parsed = new Date(Number(y), Number(m) - 1, Number(d), Number(hh), Number(mm), 0, 0)
    return Number.isNaN(parsed.getTime()) ? null : parsed.getTime()
  }

  const cnDateMatch = text.match(/^(\d{1,2})月(\d{1,2})日\s*(\d{1,2}):(\d{2})$/)
  if (cnDateMatch) {
    const [, m, d, hh, mm] = cnDateMatch
    const parsed = new Date(now.getFullYear(), Number(m) - 1, Number(d), Number(hh), Number(mm), 0, 0)
    return Number.isNaN(parsed.getTime()) ? null : parsed.getTime()
  }

  const relMatch = text.match(/^(今天|明天)\s*(\d{1,2}):(\d{2})$/)
  if (relMatch) {
    const [, dayWord, hh, mm] = relMatch
    const parsed = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() + (dayWord === '明天' ? 1 : 0),
      Number(hh),
      Number(mm),
      0,
      0,
    )
    return Number.isNaN(parsed.getTime()) ? null : parsed.getTime()
  }

  return null
}

export function isReminderOverdue(reminder: string | null, nowMs = Date.now()): boolean {
  const ts = parseReminderTimestamp(reminder, new Date(nowMs))
  return ts !== null && ts <= nowMs
}

export function formatReminderDisplay(reminder: string, now = new Date()): string {
  const ts = parseReminderTimestamp(reminder, now)
  if (ts === null) return reminder

  const target = new Date(ts)
  const hhmm = `${pad2(target.getHours())}:${pad2(target.getMinutes())}`
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const startOfTarget = new Date(target.getFullYear(), target.getMonth(), target.getDate()).getTime()
  const dayDiff = Math.round((startOfTarget - startOfToday) / 86_400_000)

  if (dayDiff === 0) return `今天 ${hhmm}`
  if (dayDiff === 1) return `明天 ${hhmm}`
  if (dayDiff === -1) return `昨天 ${hhmm}`
  if (target.getFullYear() === now.getFullYear()) {
    return `${target.getMonth() + 1}月${target.getDate()}日 ${hhmm}`
  }
  return `${target.getFullYear()}年${target.getMonth() + 1}月${target.getDate()}日 ${hhmm}`
}

export function toDateTimeLocalValue(reminder: string | null, now = new Date()): string {
  const ts = parseReminderTimestamp(reminder, now)
  const date = ts !== null ? new Date(ts) : new Date(now.getTime() + 60 * 60 * 1000)
  if (ts === null) {
    date.setMinutes(0, 0, 0)
  }
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}T${pad2(date.getHours())}:${pad2(date.getMinutes())}`
}

export function getReminderPresets(now = new Date()): { label: string; time: string; value: string }[] {
  const laterToday = new Date(now)
  let laterLabel = '今天晚些时候'
  if (now.getHours() < 20) {
    laterToday.setHours(20, 0, 0, 0)
  } else {
    laterToday.setTime(now.getTime() + 60 * 60 * 1000)
    laterToday.setSeconds(0, 0)
    laterLabel = '1 小时后'
  }

  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 8, 0, 0, 0)

  const dayOfWeek = now.getDay()
  const daysUntilNextMonday = ((8 - dayOfWeek) % 7) || 7
  const nextMonday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + daysUntilNextMonday,
    8,
    0,
    0,
    0,
  )

  return [
    {
      label: laterLabel,
      time: `${pad2(laterToday.getHours())}:${pad2(laterToday.getMinutes())}`,
      value: formatReminderDateTime(laterToday),
    },
    {
      label: '明天',
      time: '08:00',
      value: formatReminderDateTime(tomorrow),
    },
    {
      label: '下周一',
      time: '08:00',
      value: formatReminderDateTime(nextMonday),
    },
  ]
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
