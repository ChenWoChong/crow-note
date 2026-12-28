import type { EditorView } from '@milkdown/kit/prose/view'
import {
  Bold, CheckSquare, Code, CodeXml, Eraser,
  Image, IndentDecrease, IndentIncrease, Italic, Link, List,
  ListOrdered, Minus, Paperclip, Quote, Strikethrough, Table2, Underline,
  type LucideIcon,
} from 'lucide-react'
import type { NoteFormatAction } from './NoteMilkdown'

export type Tool = {
  action: NoteFormatAction | 'undo' | 'redo' | 'link' | 'image' | 'file'
  icon: LucideIcon
  title: string
  mark?: string
  disabled?: boolean
}

export const blocks = ['paragraph', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6'] as const
export const codeBlock: Tool = { action: 'codeBlock', title: '代码块', icon: CodeXml, mark: 'code_block' }
export const table: Tool = { action: 'table', title: '插入表格', icon: Table2 }
export const divider: Tool = { action: 'divider', title: '分隔线', icon: Minus }
export const link: Tool = { action: 'link', title: '插入链接', icon: Link, mark: 'link' }
export const clear: Tool = { action: 'clearFormat', title: '清除格式 (⌘\\)', icon: Eraser }
export const textTools: Tool[] = [
  { action: 'bold', title: '粗体 (⌘B)', icon: Bold, mark: 'strong' },
  { action: 'italic', title: '斜体 (⌘I)', icon: Italic, mark: 'emphasis' },
  { action: 'strike', title: '删除线', icon: Strikethrough, mark: 'strike_through' },
  { action: 'underline', title: '下划线 (⌘U)', icon: Underline, mark: 'underline' },
  { action: 'code', title: '行内代码', icon: Code, mark: 'inlineCode' },
]
export const listTools: Tool[] = [
  { action: 'bullet', title: '无序列表', icon: List, mark: 'bullet_list' },
  { action: 'ordered', title: '有序列表', icon: ListOrdered, mark: 'ordered_list' },
  { action: 'indent', title: '增加缩进 (⌘])', icon: IndentIncrease },
  { action: 'outdent', title: '减少缩进 (⌘[)', icon: IndentDecrease },
]

export const task: Tool = { action: 'task', title: '任务列表', icon: CheckSquare, mark: 'task' }
export const quote: Tool = { action: 'quote', title: '引用', icon: Quote, mark: 'blockquote' }
const files: Tool[] = [
  { action: 'image', title: '图片', icon: Image },
  { action: 'file', title: '附件', icon: Paperclip },
]

const commands = [
  { ...files[0], aliases: 'tp tupian image photo' },
  { ...task, aliases: 'rw renwu task todo checklist' },
  { ...link, aliases: 'lj lianjie link url' },
  { ...files[1], aliases: 'fj fujian file attachment' },
  { ...table, aliases: 'bg biaoge table' },
  { ...codeBlock, aliases: 'dm daima code' },
  { ...quote, aliases: 'yy yinyong quote' },
  { ...listTools[0], aliases: 'wx wuxu bullet list' },
  { ...listTools[1], aliases: 'yx youxu ordered list' },
  { ...divider, aliases: 'fgx fenge divider hr' },
]

export function insertOptions(query: string, inCode?: boolean) {
  const key = query.trim().toLowerCase()
  return commands.filter(item => (!inCode || item.action === 'image' || item.action === 'file') &&
    (item.title.includes(key) || item.aliases.split(' ').some(alias => alias.startsWith(key))))
}

// Let ProseMirror handle ordinary text, undo and IME. A slash is just text
// until a command is chosen at the end of an otherwise empty paragraph.
export function slashQuery(view: EditorView) {
  const { empty, $from } = view.state.selection
  if (!empty || $from.depth !== 1 || $from.parent.type.name !== 'paragraph' ||
    $from.parentOffset !== $from.parent.content.size || $from.parentOffset > 24) return null
  const text = $from.parent.textContent
  if (!text.startsWith('/') || text.length !== $from.parentOffset || /\s/.test(text)) return null
  const query = text.slice(1)
  return insertOptions(query).length ? query : null
}
