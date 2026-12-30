import { TextSelection } from '@milkdown/kit/prose/state'
import type { Node as ProseNode } from '@milkdown/kit/prose/model'
import type { EditorView } from '@milkdown/kit/prose/view'
import { codeView, setCodeWrapping } from './markdownCode'

export interface ReadingPosition {
  block: number
  offset: number
  code: boolean
  lineTop: number
  scrollLeft: number
  wrap: boolean
}

export interface CodeBlockState {
  wrap: boolean
  scrollLeft: number
  text: string
}

export function textblockOrdinal(doc: ProseNode, targetPos: number) {
  let ordinal = 0
  let found = -1
  doc.descendants((node, pos) => {
    if (found >= 0 || pos > targetPos) return false
    if (!node.isTextblock) return
    if (pos === targetPos) {
      found = ordinal
      return false
    }
    ordinal++
    return false
  })
  return found
}

// Merge currently mounted reading code block states into the session store
// (in case a wrap/scroll change occurred on a block before unmount).
export function collectCodeBlockStates(root: HTMLElement, states: Map<number, CodeBlockState>) {
  for (const block of root.querySelectorAll<HTMLElement>('.milkdown-code-block[data-block]')) {
    const ordinal = Number(block.dataset.block)
    if (!Number.isFinite(ordinal)) continue
    const wrap = !block.hasAttribute('data-nowrap')
    const scrollLeft = block.querySelector<HTMLElement>('.cm-scroller')?.scrollLeft ?? 0
    const existing = states.get(ordinal)
    const text = block.querySelector('pre')?.textContent ?? existing?.text
    if (!wrap || scrollLeft > 0) {
      if (text != null) states.set(ordinal, { wrap, scrollLeft, text })
    } else if (existing && block.querySelector('.cm-scroller')) {
      states.delete(ordinal)
    }
  }
}

export function applyCodeBlockStates(view: EditorView, states: Map<number, CodeBlockState>, phase: 'wrap' | 'scroll') {
  if (!states.size) return
  let ordinal = 0
  let remaining = states.size
  view.state.doc.descendants((node, pos) => {
    if (!remaining) return false
    if (!node.isTextblock) return
    const index = ordinal++
    if (node.type.name !== 'code_block') return false
    const state = states.get(index)
    if (!state || state.text !== node.textContent) return false
    remaining--
    const dom = view.nodeDOM(pos)
    if (!(dom instanceof HTMLElement)) return false
    const block = dom.classList.contains('milkdown-code-block')
      ? dom
      : dom.querySelector<HTMLElement>('.milkdown-code-block')
    const cm = codeView(dom)
    if (phase === 'wrap') {
      block?.toggleAttribute('data-nowrap', !state.wrap)
      if (cm) setCodeWrapping(cm, state.wrap)
    } else if (state.scrollLeft > 0) {
      if (cm) cm.scrollDOM.scrollLeft = state.scrollLeft
      else {
        const scroller = block?.querySelector<HTMLElement>('.cm-scroller')
        if (scroller) scroller.scrollLeft = state.scrollLeft
      }
    }
    return false
  })
}

// The reading DOM has no Markdown delimiters. Its text blocks, including
// table cell paragraphs, follow the same order as ProseMirror's textblocks.
export function readingPosition(root: HTMLElement, x: number, y: number): ReadingPosition | undefined {
  const point = document.caretPositionFromPoint?.(x, y)
  const caret = point ? new Range() : document.caretRangeFromPoint?.(x, y)
  if (!caret) return
  if (point) {
    caret.setStart(point.offsetNode, point.offset)
    caret.collapse(true)
  }
  const node = caret.startContainer
  const parent = node instanceof Element ? node : node.parentElement
  const block = parent?.closest<HTMLElement>('[data-block]')
  if (!block || !root.contains(block)) return
  const code = block.classList.contains('milkdown-code-block')
  const line = code && parent?.closest('.cm-line')
  const start = line || (code && block.querySelector('pre')) || block
  if (!start.contains(node)) return
  const before = new Range()
  before.setStart(start, 0)
  before.setEnd(node, caret.startOffset)
  // Both count UTF-16 code units, except for inline atoms. A raw HTML
  // literal is atomic even if the browser can put a caret inside the tag.
  const literal = parent?.closest('[data-type="html"]')
  if (literal) {
    const rect = literal.getBoundingClientRect()
    if (x - rect.left < rect.width / 2) before.setEndBefore(literal)
    else before.setEndAfter(literal)
  }
  let offset = before.toString().length
  const atoms = 'img,br,[data-type="html"]'
  if (!code && block.querySelector(atoms)) {
    for (const atom of before.cloneContents().querySelectorAll(atoms)) offset += 1 - atom.textContent.length
  }
  if (line) {
    offset += Number(line.parentElement?.dataset.codeStart ?? 0)
    for (let row = line.previousElementSibling; row; row = row.previousElementSibling) offset += row.textContent.length + 1
  }
  const body = root.closest<HTMLElement>('.cn-composer-body')!
  const frame = body.getBoundingClientRect()
  const top = caret.getClientRects()[0]?.top ?? y
  return {
    block: Number(block.dataset.block), offset, code,
    lineTop: (top - frame.top) * body.offsetHeight / frame.height,
    scrollLeft: block.querySelector('.cm-scroller')?.scrollLeft ?? 0,
    wrap: !block.hasAttribute('data-nowrap'),
  }
}

export function selectionAtReadingPosition(doc: ProseNode, target: ReadingPosition) {
  let ordinal = 0
  let selection: TextSelection | undefined
  doc.descendants((node, pos) => {
    if (ordinal > target.block) return false
    if (!node.isTextblock) return
    if (ordinal++ === target.block && target.code === (node.type.name === 'code_block') && target.offset <= node.content.size) {
      selection = TextSelection.create(doc, pos + 1 + target.offset)
    }
    return false
  })
  return selection
}

// The header and line wrapping can move during the opening animation.
// Restore the clicked line relative to the scrolling paper, not the screen.
export function restoreReadingLine(view: EditorView, target: ReadingPosition) {
  const body = view.dom.closest<HTMLElement>('.cn-composer-body')!
  const { doc, selection } = view.state
  const { $head } = selection
  const block = target.code && view.nodeDOM($head.before())
  const code = block instanceof HTMLElement ? codeView(block) : null
  if (code) {
    code.dom.closest('.milkdown-code-block')?.toggleAttribute('data-nowrap', !target.wrap)
    setCodeWrapping(code, target.wrap)
    code.scrollDOM.scrollLeft = target.scrollLeft
  }
  const align = () => {
    if (view.isDestroyed || doc !== view.state.doc || !selection.eq(view.state.selection)) return
    const caret = code?.coordsAtPos($head.parentOffset) ?? view.coordsAtPos($head.pos)
    const frame = body.getBoundingClientRect()
    if (frame.height) body.scrollTop += (caret.top - frame.top) * body.offsetHeight / frame.height - target.lineTop
  }
  const needsCodeMeasure = Boolean(code && !code.coordsAtPos($head.parentOffset))
  align()

  // A lazy image (or its fallback text) or an unmeasured large CodeMirror block
  // can acquire height after focus. Only follow this opening selection until the
  // next user action.
  const pending = new Set<HTMLImageElement>()
  for (const img of view.dom.querySelectorAll<HTMLImageElement>('.cn-md-image img')) {
    if (!img.complete) pending.add(img)
  }
  if (!pending.size && !needsCodeMeasure) return { align, release: () => {} }
  const controller = new AbortController()
  const release = () => controller.abort()
  const options = { capture: true, passive: true, signal: controller.signal }
  if (needsCodeMeasure && code) {
    code.requestMeasure({
      read: () => code.coordsAtPos($head.parentOffset),
      write(caret) {
        if (controller.signal.aborted) return
        if (caret) align()
        if (!pending.size) release()
      },
    })
  }
  const settled = (event: Event) => {
    if (!(event.target instanceof HTMLImageElement) || !pending.delete(event.target)) return
    if (view.isDestroyed || doc !== view.state.doc || !selection.eq(view.state.selection)) return release()
    align()
    if (!pending.size) release()
  }
  body.addEventListener('load', settled, options)
  body.addEventListener('error', settled, options)
  for (const event of ['pointerdown', 'keydown', 'beforeinput', 'wheel', 'focusout']) {
    document.addEventListener(event, release, options)
  }
  return { align, release }
}
