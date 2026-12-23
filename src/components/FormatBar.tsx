import {
  Bold,
  Code,
  Heading1,
  Heading2,
  Italic,
  List,
  ListOrdered,
  Quote,
  Undo2,
  Redo2,
  RemoveFormatting,
  Strikethrough,
  Type,
  Underline,
} from 'lucide-react'
import type { NoteFormatAction } from './NoteMilkdown'
import { Button } from './ui/button'

interface FormatBarProps {
  canUndo?: boolean
  canRedo?: boolean
  onAction: (action: NoteFormatAction | 'undo' | 'redo') => void
}

const FORMAT_BUTTONS: { action: NoteFormatAction; title: string; icon: typeof Bold }[] = [
  { action: 'h1', title: '1 级标题 (⌘⌥1)', icon: Heading1 },
  { action: 'h2', title: '2 级标题 (⌘⌥2)', icon: Heading2 },
  { action: 'paragraph', title: '普通文本 (⌘⌥0)', icon: Type },
  { action: 'bold', title: '粗体 (⌘B)', icon: Bold },
  { action: 'italic', title: '斜体 (⌘I)', icon: Italic },
  { action: 'underline', title: '下划线 (⌘U)', icon: Underline },
  { action: 'strike', title: '删除线', icon: Strikethrough },
  { action: 'code', title: '行内代码', icon: Code },
  { action: 'bullet', title: '无序列表', icon: List },
  { action: 'ordered', title: '有序列表', icon: ListOrdered },
  { action: 'quote', title: '引用', icon: Quote },
  { action: 'clearFormat', title: '清除格式 (⌘\\)', icon: RemoveFormatting },
]

export function FormatBar({ onAction, canUndo, canRedo }: FormatBarProps) {
  return (
    <div
      className="cn-format-bar"
      onMouseDown={(event) => event.preventDefault()}
      role="toolbar"
      aria-label="格式设置"
    >
      <Button variant="ghost" size="icon" className="cn-format-btn" title="撤销" aria-label="撤销"
        disabled={!canUndo} onClick={() => onAction('undo')}><Undo2 /></Button>
      <Button variant="ghost" size="icon" className="cn-format-btn" title="重做" aria-label="重做"
        disabled={!canRedo} onClick={() => onAction('redo')}><Redo2 /></Button>
      {FORMAT_BUTTONS.map(({ action, title, icon: Icon }) => (
        <Button
          key={action}
          variant="ghost"
          size="icon"
          className="cn-format-btn"
          title={title}
          aria-label={title}
          onClick={() => onAction(action)}
        >
          <Icon size={15} />
        </Button>
      ))}
    </div>
  )
}
