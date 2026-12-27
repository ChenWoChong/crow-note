import { remarkCtx } from '@milkdown/kit/core'
import type { Note } from '../types/note'

// Use Milkdown's parser without mounting an editor for every search result.
export const markdownParser = remarkCtx.create(new Map()).get()()
type Block = ReturnType<typeof markdownParser.parse>['children'][number]

export function taskMarker(source: string, start: number | undefined) {
  if (start == null) return null
  return /^(?:[-+*]|\d+[.)])[ \t]+\[([ xX])\](?=\s|$)/.exec(source.slice(start, start + 32))
}

const tasks = new WeakMap<Note, boolean>()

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
