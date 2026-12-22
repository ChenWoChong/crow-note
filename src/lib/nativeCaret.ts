import { GapCursor, gapCursor } from '@milkdown/kit/prose/gapcursor'
import { Plugin, PluginKey, TextSelection, type EditorState } from '@milkdown/kit/prose/state'
import { $prose } from '@milkdown/kit/utils'

// Native input, including IME composition, needs a text block between adjacent
// tables or images. Track only paragraphs created for that purpose, even across
// undo, so an empty one never becomes a <br /> in saved Markdown.
const gaps = new PluginKey<number[]>('nativeCaret')

export function emptyGap(state: EditorState) {
  return gaps.getState(state)?.find(pos => state.doc.nodeAt(pos)?.content.size === 0)
}

export function noteDocument(state: EditorState) {
  const pos = emptyGap(state)
  return pos == null ? state.doc : state.tr.delete(pos, pos + 2).doc
}

export const nativeCaret = $prose(() => {
  const { handleClick, handleKeyDown, createSelectionBetween } = gapCursor().props
  return new Plugin<number[]>({
    key: gaps,
    props: {
      handleClick, handleKeyDown, createSelectionBetween,
      handleDOMEvents: {
        // Leave text drag feedback to the browser and the drop to ProseMirror.
        dragenter: (_, event) => event.dataTransfer?.types.includes('text/plain'),
        dragover: (_, event) => event.dataTransfer?.types.includes('text/plain'),
      },
    },
    state: {
      init: () => [],
      apply(tr, positions) {
        if (!tr.docChanged) return positions
        const next: number[] = []
        for (const pos of positions) {
          const mapped = tr.mapping.mapResult(pos)
          if (!mapped.deleted && tr.doc.nodeAt(mapped.pos)?.type === tr.doc.type.schema.nodes.paragraph) {
            next.push(mapped.pos)
          }
        }
        const inserted = tr.getMeta(gaps)
        if (inserted != null) next.push(inserted)
        return next
      },
    },
    appendTransaction(_transactions, _previous, state) {
      const pos = emptyGap(state)
      const { selection } = state
      if (pos == null && !(selection instanceof GapCursor)) return null
      if (pos != null && selection.empty && selection.head === pos + 1) return null
      const tr = state.tr
      if (pos != null) tr.delete(pos, pos + 2)
      if (selection instanceof GapCursor) {
        const at = tr.mapping.map(selection.head)
        tr.insert(at, state.schema.nodes.paragraph.create())
        tr.setSelection(TextSelection.create(tr.doc, at + 1))
        tr.setMeta(gaps, at)
      }
      return tr.setMeta('addToHistory', false)
    },
  })
})
