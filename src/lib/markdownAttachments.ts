import { closeHistory } from '@milkdown/kit/prose/history'
import { Fragment, Slice, type Node } from '@milkdown/kit/prose/model'
import { Plugin, PluginKey, Selection, TextSelection, type SelectionBookmark } from '@milkdown/kit/prose/state'
import { ReplaceStep } from '@milkdown/kit/prose/transform'
import type { EditorView } from '@milkdown/kit/prose/view'
import { $prose } from '@milkdown/kit/utils'
import { emptyGap } from './nativeCaret'

export type Attachment = { href: string, name: string, image: boolean }
export type DropPoint = { left: number, top: number }

// Keep the original range through edits made while the native file write is in flight.
// The bookmark is editor state only. No temporary URL ever enters the note or undo stack.
const anchor = new PluginKey<SelectionBookmark | null>('attachment')
export const attachmentAnchor = $prose(() => new Plugin({
  key: anchor,
  state: {
    init: () => null,
    apply(tr, bookmark: SelectionBookmark | null) {
      const next = tr.getMeta(anchor)
      return next !== undefined ? next : bookmark?.map(tr.mapping) ?? null
    },
  },
  appendTransaction(transactions, previous, state) {
    // ProseMirror moves the inline image, leaving its original paragraph
    // behind. Remove just this empty wrapper in the same undo operation.
    const [tr] = transactions
    if (!['cut', 'drop'].includes(tr.getMeta('uiEvent')) || state.doc.childCount < 2) return null
    const step = tr.steps[0]
    if (!(step instanceof ReplaceStep) || step.to !== step.from + 1 || step.slice.size) return null
    const from = previous.doc.resolve(step.from)
    const { paragraph, image } = state.schema.nodes
    if (from.depth !== 1 || from.parent.type !== paragraph || from.parent.childCount !== 1 ||
        from.nodeAfter?.type !== image) return null
    const pos = transactions.reduce((p, change) => change.mapping.map(p), from.before())
    const block = state.doc.nodeAt(pos)
    if (block?.type === paragraph && !block.content.size) return state.tr.delete(pos, pos + block.nodeSize)
    return null
  },
}))

export function prepareAttachment(view: EditorView, serialize: (doc: Node) => string, point?: DropPoint) {
  const started = view.state
  const hit = point && view.posAtCoords(point)
  const selection = hit ? Selection.near(started.doc.resolve(hit.pos)) : started.selection
  const bookmark = started.tr.setMeta(anchor, selection.getBookmark())
  // The drop commits a new caret immediately, even if a navigation button
  // held focus. Later keystrokes and focus changes belong to the writer.
  if (hit) bookmark.setSelection(selection)
  view.dispatch(bookmark)
  if (hit) view.focus()

  return (files: Attachment[]) => {
    const { state } = view
    const target = anchor.getState(state)?.resolve(state.doc)
    const tr = state.tr.setMeta(anchor, null)
    const live = !view.isDestroyed && view.dom.isConnected
    if (!target || !files.length) {
      if (live) view.dispatch(tr)
      return
    }
    const { schema } = state
    const nodes = files.map(({ href, name, image }) => image
      ? schema.nodes.image.create({ src: href, alt: name.replace(/\.[^.]+$/, '') })
      : schema.text(name, [schema.marks.link.create({ href })]))
    const { $from, $to } = target
    const code = $from.parent.type.spec.code
    const edge = target.empty && $from.depth === 1 && $from.parent.content.size &&
      (!$from.parentOffset || !$from.nodeAfter) && files[0].image
    closeHistory(tr)
    tr.setSelection(target)
    if (code || edge) {
      // At a paragraph boundary give the picture its own line. Never split source code.
      const pos = !code && !$from.parentOffset ? $from.before() : $from.after()
      const paragraphs = Fragment.fromArray(nodes.map(node => schema.nodes.paragraph.create(null, node)))
      tr.insert(pos, paragraphs)
      tr.setSelection(TextSelection.create(tr.doc, pos + paragraphs.size - 1))
    } else if (nodes.length > 1 && $from.depth === 1 && $from.sameParent($to)) {
      const paragraphs = nodes.map(node => schema.nodes.paragraph.create(null, node))
      tr.replaceSelection(new Slice(Fragment.fromArray(paragraphs), 1, 1))
    } else {
      tr.replaceSelection(new Slice(Fragment.fromArray(nodes), 0, 0))
    }
    if (!live) {
      // When the reader has switched documents, finish against its last state.
      // The original document's save queue still owns the path and revision.
      // Applying plugins here would talk to an already destroyed Milkdown context.
      const gap = emptyGap(state)
      if (gap != null) {
        const pos = tr.mapping.map(gap)
        if (tr.doc.nodeAt(pos)?.content.size === 0) tr.delete(pos, pos + 2)
      }
      return serialize(tr.doc)
    }
    // Finish at the original drop position, but leave a newer caret and
    // scroll position alone if the writer has already continued elsewhere.
    const moved = started.doc !== state.doc || !selection.eq(state.selection)
    if (moved) tr.setSelection(state.selection.map(tr.doc, tr.mapping))
    view.dispatch(moved ? tr : tr.scrollIntoView())
    view.dispatch(closeHistory(view.state.tr))
    const active = document.activeElement
    const owner = view.dom.closest('.cn-composer-wrap, .cn-reader')
    if (!moved && (active === document.body || (active?.closest('.cn-note-toolbar, .cn-format-bar') && owner?.contains(active)))) {
      view.focus()
    }
  }
}
