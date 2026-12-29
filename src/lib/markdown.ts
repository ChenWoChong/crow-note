import type { Node } from '@milkdown/kit/prose/model'

// Adapted from T3 Code's ChatMarkdown, pierre-icons and markdown-clipboard.
// See public/licenses/t3-code.txt and public/licenses/pierre-trees.txt.
const icons = new Map([
  'python py', 'typescript ts', 'javascript js', 'react jsx tsx', 'go', 'rust rs', 'swift',
  'c', 'cpp c++', 'csharp cs c#', 'java', 'kotlin kt', 'lua', 'ruby rb', 'php',
  'html', 'css', 'sass scss', 'vue', 'bash shell sh shellscript', 'powershell ps1',
  'database sql', 'json', 'toml', 'yml yaml', 'markdown md', 'xml', 'docker dockerfile',
].flatMap(names => {
  const keys = names.split(' ')
  return keys.map(key => [key, keys[0]] as const)
}))

export function languageIcon(language: string) {
  return icons.get(language.trim().toLowerCase())
}

// Both toolbars protect a code block from rich-text commands. Explicitly
// picking a new block type in the paragraph menu is still allowed.
export function isTextFormat(action: string) {
  return ['bold', 'italic', 'underline', 'strike', 'code', 'link', 'clearFormat'].includes(action)
}

// ProseMirror's ordered list stores the start value and numbers consecutively.
export function listGutter(order: number, length: number) {
  const digits = String(order + length - 1).length
  return digits > 1 ? (digits + 2) + 'ch' : undefined
}

export function orderedListAttrs(node: Node) {
  const gutter = listGutter(Number(node.attrs.order), node.childCount)
  return gutter ? { style: '--cn-md-list-gutter: ' + gutter } : {}
}

export function csvCell(value: string) {
  const normalized = value.replace(/\s+/g, ' ').trim()
  return /[",\n]/.test(normalized) ? `"${normalized.replaceAll('"', '""')}"` : normalized
}

export function tableCsv(table: Node) {
  const lines: string[] = []
  table.forEach(row => {
    const cells: string[] = []
    row.forEach(cell => cells.push(csvCell(cell.textBetween(0, cell.content.size, ' ', ' '))))
    lines.push(cells.join(','))
  })
  return lines.join('\n')
}
