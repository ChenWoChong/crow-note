import { PreviewImage } from './previewImageContext'
import { MarkdownTools } from './MarkdownTools'
import { orderedListAttrs } from '../lib/markdown'
import { markdownCodeConfig } from '../lib/markdownCode'
import type { DraftPlace } from '../hooks/useCardDrafts'
import { adjacentTask, pasteTasks, stepTask, taskInput, taskKey, taskListPlugins, toggleTasks, type ChangeTask } from '../lib/markdownTasks'
import { imageBlockSchema } from '@milkdown/kit/component/image-block'
import { Crepe } from '@milkdown/crepe'
import '@milkdown/crepe/theme/common/style.css'
import {
  EditorStatus,
  editorViewCtx,
  editorViewOptionsCtx,
  parserCtx,
  serializerCtx,
  remarkStringifyOptionsCtx,
} from '@milkdown/kit/core'
import { redoCommand, undoCommand } from '@milkdown/kit/plugin/history'
import { trailingConfig } from '@milkdown/kit/plugin/trailing'
import {
  createCodeBlockCommand,
  insertHrCommand,
  linkAttr,
  liftListItemCommand,
  orderedListAttr,
  sinkListItemCommand,
  toggleEmphasisCommand,
  toggleInlineCodeCommand,
  toggleStrongCommand,
  turnIntoTextCommand,
  wrapInBlockquoteCommand,
  wrapInBulletListCommand,
  wrapInHeadingCommand,
  wrapInOrderedListCommand,
} from '@milkdown/kit/preset/commonmark'
import { insertTableCommand, toggleStrikethroughCommand } from '@milkdown/kit/preset/gfm'
import { toggleMark } from '@milkdown/kit/prose/commands'
import { redoDepth, undoDepth } from '@milkdown/kit/prose/history'
import { emptyGap, nativeCaret, noteDocument } from '../lib/nativeCaret'
import { Plugin, Selection, TextSelection, type EditorState } from '@milkdown/kit/prose/state'
import type { EditorView } from '@milkdown/kit/prose/view'
import { resolveMarkdownImage } from '../lib/notes'
import { $prose, $command, $markSchema, $remark, callCommand } from '@milkdown/kit/utils'
import {
  forwardRef,
  useCallback,
  useContext,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react'
import { hasPrimaryModifier, isComposing } from '../lib/shortcuts'

export type NoteFormatAction =
  | `h${1 | 2 | 3 | 4 | 5 | 6}`
  | 'paragraph'
  | 'bold'
  | 'italic'
  | 'underline'
  | 'strike'
  | 'code'
  | 'codeBlock'
  | 'table'
  | 'divider'
  | 'task'
  | 'taskUp'
  | 'taskDown'
  | 'bullet'
  | 'ordered'
  | 'quote'
  | 'indent'
  | 'outdent'
  | 'clearFormat'

export interface EditorFormat {
  block: string
  inCode: boolean
  marks: string[]
  canUndo: boolean
  canRedo: boolean
  canMoveTaskUp: boolean
  canMoveTaskDown: boolean
}

function readFormat(state: EditorState): EditorFormat {
  // A whole-document selection starts outside the first paragraph.
  const start = state.selection.$from
  const $from = start.depth ? start : Selection.findFrom(start, 1, true)?.$from ?? start
  const active = state.selection.empty ? state.storedMarks ?? $from.marks() : $from.nodeAfter?.marks ?? $from.marks()
  const marks = active.map(mark => mark.type.name)
  for (let depth = 1; depth <= $from.depth; depth++) marks.push($from.node(depth).type.name)
  if ($from.depth > 1 && $from.node(-1).attrs.checked != null) marks.push('task')
  return {
    block: $from.parent.attrs.level ? '标题 ' + $from.parent.attrs.level
      : $from.parent.type.name === 'code_block' ? '代码块' : '正文',
    inCode: start.parent.type.name === 'code_block' && start.sameParent(state.selection.$to),
    marks,
    canUndo: undoDepth(state) > 0,
    canRedo: redoDepth(state) > 0,
    canMoveTaskUp: adjacentTask($from, -1) != null,
    canMoveTaskDown: adjacentTask($from, 1) != null,
  }
}

export interface NoteEditorHandle {
  selection: () => DraftPlace['selection']
  exec: (action: NoteFormatAction) => void
  insertLink: (text: string, href: string) => void
  undo: () => void
  redo: () => void
  focus: () => void
}

interface NoteMilkdownProps {
  mobile?: boolean
  onToggleTask?: ChangeTask
  notePath?: string
  resume?: DraftPlace
  initialValue: string
  externalVersion?: number
  placeholder?: string
  autoFocus?: boolean
  readOnly?: boolean
  onChange: (markdown: string) => void
  onFormatChange?: (format: EditorFormat) => void
}

const underlineSchema = $markSchema('underline', () => ({
  parseDOM: [
    { tag: 'u' },
    {
      style: 'text-decoration',
      getAttrs: (value) => (typeof value === 'string' && value.includes('underline') ? null : false),
    },
  ],
  toDOM: () => ['u', 0],
  parseMarkdown: {
    match: (node) => node.type === 'underline',
    runner: (state, node, markType) => {
      state.openMark(markType)
      state.next(node.children)
      state.closeMark(markType)
    },
  },
  toMarkdown: {
    match: (mark) => mark.type.name === 'underline',
    runner: (state, mark) => {
      state.withMark(mark, 'underline')
    },
  },
}))

const toggleUnderlineCommand = $command('ToggleUnderline', (ctx) => () => {
  return toggleMark(underlineSchema.type(ctx))
})

interface MdAstNode {
  type: string
  value?: string
  children?: MdAstNode[]
  url?: string
  alt?: string
}

function pairUnderlineHtmlNodes(tree: MdAstNode) {
  if (!Array.isArray(tree.children)) return
  const nextChildren: MdAstNode[] = []
  let i = 0
  while (i < tree.children.length) {
    const node = tree.children[i]
    if (node.type === 'html' && node.value?.trim().toLowerCase() === '<u>') {
      let closeIdx = -1
      for (let j = i + 1; j < tree.children.length; j += 1) {
        if (tree.children[j].type === 'html' && tree.children[j].value?.trim().toLowerCase() === '</u>') {
          closeIdx = j
          break
        }
      }
      if (closeIdx !== -1) {
        const inner = tree.children.slice(i + 1, closeIdx)
        inner.forEach(pairUnderlineHtmlNodes)
        nextChildren.push({ type: 'underline', children: inner })
        i = closeIdx + 1
        continue
      }
    }
    pairUnderlineHtmlNodes(node)
    nextChildren.push(node)
    i += 1
  }
  tree.children = nextChildren
}

const remarkUnderline = $remark('underline', () => () => (tree) => {
  pairUnderlineHtmlNodes(tree as unknown as MdAstNode)
})

// Scrolling past a note must not contact a third-party image server.
// Keep source offsets intact for task toggles, including after an image.
function previewMedia(node: MdAstNode) {
  if ((node.type === 'image-block' || node.type === 'image') && node.url && !isLocalImage(node.url)) {
    const text = { type: 'text', value: `〔图片 · ${node.alt || '打开全文查看'}〕` }
    if (node.type === 'image') Object.assign(node, text)
    else Object.assign(node, { type: 'paragraph', children: [text] })
    return
  }
  node.children?.forEach(previewMedia)
}

function isLocalImage(url: string) {
  const path = url.trim().replace(/[\r\n\t]/g, '')
  return /^data:image\//i.test(path) || !/^(?:[a-z][a-z0-9+.-]*:|[/\\])/i.test(path)
}

const offlineImages = $remark('offlineImages', () => () => tree => previewMedia(tree as MdAstNode))

// Apply a saved version without replacing the focused DOM. Positions after
// the changed range follow the text, including backwards selections.
function updateDocument(crepe: Crepe, markdown: string, editable: boolean) {
  crepe.editor.action(ctx => {
    const view = ctx.get(editorViewCtx)
    const { state } = view
    const doc = ctx.get(parserCtx)(markdown)
    if (doc.eq(state.doc)) return
    const tr = state.tr.replaceWith(0, state.doc.content.size, doc.content)
    if (editable) {
      const end = state.doc.content.findDiffEnd(doc.content)
      const resolve = (pos: number) => {
        const mapped = end && pos >= end.a ? pos + end.b - end.a : pos
        return tr.doc.resolve(Math.min(mapped, tr.doc.content.size))
      }
      tr.setSelection(TextSelection.between(resolve(state.selection.anchor), resolve(state.selection.head)))
    }
    view.updateState(state.apply(tr.setMeta('addToHistory', false)))
  })
}

export const NoteMilkdown = forwardRef<NoteEditorHandle, NoteMilkdownProps>(
  function NoteMilkdown(
    {
      notePath,
      initialValue,
      externalVersion,
      resume,
      placeholder = '写点什么…',
      autoFocus = false,
      readOnly = false,
      mobile = false,
      onToggleTask,
      onChange,
      onFormatChange,
    },
    ref,
  ) {
    const preview = useContext(PreviewImage)
    const toggleRef = useRef(onToggleTask)
    const canToggle = Boolean(onToggleTask)
    const containerRef = useRef<HTMLDivElement>(null)
    const crepeRef = useRef<Crepe | null>(null)
    const onChangeRef = useRef(onChange)
    const formatRef = useRef(onFormatChange)
    const initialPlace = useRef(resume)
    const initialValueRef = useRef(initialValue)
    const versionRef = useRef(externalVersion)
    const applying = useRef(false)
    const notePathRef = useRef(notePath)

    // A new document acquires its path on first save. Keep its cursor and undo history.
    useEffect(() => {
      notePathRef.current = notePath
    }, [notePath])

    useEffect(() => {
      onChangeRef.current = onChange
      formatRef.current = onFormatChange
      toggleRef.current = onToggleTask
    }, [onChange, onFormatChange, onToggleTask])

    useLayoutEffect(() => {
      if (readOnly ? initialValue === initialValueRef.current : versionRef.current === externalVersion) return
      versionRef.current = externalVersion
      initialValueRef.current = initialValue
      const crepe = crepeRef.current
      if (crepe?.editor.status !== EditorStatus.Created) return
      applying.current = true
      try { updateDocument(crepe, initialValue, !readOnly) }
      finally { applying.current = false }
    }, [readOnly, initialValue, externalVersion])

    const runAction = useCallback((action: NoteFormatAction) => {
      const crepe = crepeRef.current
      if (!crepe || readOnly || crepe.editor.status !== EditorStatus.Created) return
      try {
        switch (action) {
          case 'h1':
          case 'h2':
          case 'h3':
          case 'h4':
          case 'h5':
          case 'h6':
            crepe.editor.action(callCommand(wrapInHeadingCommand.key, Number(action[1])))
            break
          case 'paragraph':
            crepe.editor.action(callCommand(turnIntoTextCommand.key))
            break
          case 'bold':
            crepe.editor.action(callCommand(toggleStrongCommand.key))
            break
          case 'italic':
            crepe.editor.action(callCommand(toggleEmphasisCommand.key))
            break
          case 'underline':
            crepe.editor.action(callCommand(toggleUnderlineCommand.key))
            break
          case 'strike':
            crepe.editor.action(callCommand(toggleStrikethroughCommand.key))
            break
          case 'code':
            crepe.editor.action(callCommand(toggleInlineCodeCommand.key))
            break
          case 'codeBlock':
            crepe.editor.action(callCommand(createCodeBlockCommand.key))
            break
          case 'table':
            crepe.editor.action(callCommand(insertTableCommand.key, { row: 3, col: 3 }))
            break
          case 'divider':
            crepe.editor.action(callCommand(insertHrCommand.key))
            break
          case 'task':
            crepe.editor.action(ctx => toggleTasks(ctx.get(editorViewCtx)))
            break
          case 'taskUp':
          case 'taskDown':
            crepe.editor.action(ctx => stepTask(ctx.get(editorViewCtx), action === 'taskUp' ? -1 : 1, true))
            break
          case 'bullet':
            crepe.editor.action(callCommand(wrapInBulletListCommand.key))
            break
          case 'ordered':
            crepe.editor.action(callCommand(wrapInOrderedListCommand.key))
            break
          case 'quote':
            crepe.editor.action(callCommand(wrapInBlockquoteCommand.key))
            break
          case 'indent':
            crepe.editor.action(callCommand(sinkListItemCommand.key))
            break
          case 'outdent':
            crepe.editor.action(callCommand(liftListItemCommand.key))
            break
          case 'clearFormat':
            crepe.editor.action(callCommand(turnIntoTextCommand.key))
            crepe.editor.action((ctx) => {
              const view = ctx.get(editorViewCtx)
              const { state, dispatch } = view
              const { from, to } = state.selection
              let tr = state.tr
              if (from < to) {
                state.doc.nodesBetween(from, to, (node, pos) => {
                  if (node.isText) {
                    node.marks.forEach((mark) => {
                      tr = tr.removeMark(
                        Math.max(from, pos),
                        Math.min(to, pos + node.nodeSize),
                        mark.type,
                      )
                    })
                  }
                })
              }
              tr = tr.setStoredMarks([])
              dispatch(tr)
            })
            break
        }
      } catch (err) {
        console.error(err)
      }
    }, [readOnly])

    useEffect(() => {
      const root = containerRef.current
      if (!root) return

      let disposed = false
      const defaultValue = initialValueRef.current
      const crepe = new Crepe({
        root,
        defaultValue,
        features: {
          [Crepe.Feature.BlockEdit]: false,
          [Crepe.Feature.ListItem]: false,
          [Crepe.Feature.Cursor]: false,
          [Crepe.Feature.TopBar]: false,
          [Crepe.Feature.Latex]: false,
          [Crepe.Feature.LinkTooltip]: !mobile,
        },
        featureConfigs: {
          [Crepe.Feature.CodeMirror]: {
            searchPlaceholder: '搜索语言',
            noResultText: '没有匹配的语言',
            ...markdownCodeConfig,
          },
          [Crepe.Feature.Toolbar]: {
            boldLabel: '粗体', italicLabel: '斜体', strikethroughLabel: '删除线',
            codeLabel: '行内代码', linkLabel: '链接',
            buildToolbar(builder) {
              builder.getGroup('formatting').addItem('heading', {
                label: '二级标题',
                icon: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 5v14M4 12h9M13 5v14M16 13a3 3 0 1 1 5 2l-5 5h6"/></svg>',
                active: ctx => ctx.get(editorViewCtx).state.selection.$from.parent.attrs.level === 2,
                onRun: ctx => {
                  const parent = ctx.get(editorViewCtx).state.selection.$from.parent
                  runAction(parent.attrs.level === 2 ? 'paragraph' : 'h2')
                },
              })
            },
          },
          [Crepe.Feature.ImageBlock]: {
            proxyDomURL: url => mobile && readOnly && !isLocalImage(url) ? '' : resolveMarkdownImage(url, notePathRef.current),
            // T3 bounds Markdown media to 30rem on both axes. Crepe uses this
            // same intrinsic size for its resize handle and relative ratios.
            maxWidth: 480, maxHeight: 480,
          },
          [Crepe.Feature.Placeholder]: {
            text: placeholder,
            mode: 'doc',
          },
        },
      })

      crepe.editor
        .config((ctx) => {
          ctx.set(orderedListAttr.key, orderedListAttrs)
          if (readOnly) {
            ctx.set(linkAttr.key, () => ({ target: '_blank', rel: 'noreferrer' }))
            // A preview has no caret. Omit the editing line after a list or code block.
            ctx.update(trailingConfig.key, options => ({ ...options, shouldAppend: () => false }))
            ctx.update(editorViewOptionsCtx, options => ({
              ...options,
              dispatchTransaction(this: EditorView, tr) {
                if (!tr.docChanged) this.updateState(this.state.apply(tr))
              },
            }))
          }
          // Crepe stores its resize ratio in the Markdown alt field. Keep author text
          // separate so that editing a paragraph cannot replace it with "1.00".
          ctx.update(imageBlockSchema.key, (base) => (context) => {
            const schema = base(context)
            return {
              ...schema,
              attrs: { ...schema.attrs, alt: { default: '' } },
              parseMarkdown: {
                ...schema.parseMarkdown,
                runner(state, node, type) {
                  const alt = String(node.alt ?? '')
                  const ratio = Number(alt)
                  state.addNode(type, {
                    src: node.url,
                    caption: node.title ?? '',
                    alt,
                    ratio: Number.isFinite(ratio) && ratio > 0 && ratio <= 1 ? ratio : 1,
                  })
                },
              },
              toMarkdown: {
                ...schema.toMarkdown,
                runner(state, node) {
                  const { alt, ratio, caption, src } = node.attrs
                  const resized = ratio !== 1 && (!alt || Number(alt) > 0)
                  state.openNode('paragraph')
                  state.addNode('image', undefined, undefined, {
                    title: caption,
                    url: src,
                    alt: resized ? ratio.toFixed(2) : alt,
                  })
                  state.closeNode()
                },
              },
            }
          })
          ctx.update(remarkStringifyOptionsCtx, (prev) => ({
            ...prev,
            handlers: {
              ...(prev.handlers ?? {}),
              underline: (
                node: MdAstNode,
                _parent: unknown,
                state: {
                  containerPhrasing: (n: MdAstNode, info: { before: string; after: string }) => string
                },
              ) => {
                const inner = state.containerPhrasing(node, { before: '<u>', after: '</u>' })
                return `<u>${inner}</u>`
              },
            },
          }))
        })
        .use(remarkUnderline)
        .use(underlineSchema)
        .use(toggleUnderlineCommand)

      crepe.editor.use(taskListPlugins(mobile, canToggle ? toggle => toggleRef.current?.(toggle) : undefined))
      if (mobile && readOnly) crepe.editor.use(offlineImages)
      if (!readOnly) crepe.editor.use(nativeCaret)
      crepe.setReadonly(readOnly)

      // Inline cards scroll with the grid. The formatting bar can be toggled
      // without recreating the editor, so read the tools' combined height live.
      const inline = root.closest('.is-inline')
      const history = inline?.closest('.cn-main')
      const tools = inline?.querySelector<HTMLElement>('.cn-composer-tools')
      const footer = inline?.querySelector<HTMLElement>('.cn-composer-footer')
      const inset = {
        get top() {
          const format = inline?.querySelector<HTMLElement>('.cn-format-bar')
          return (tools?.offsetHeight ?? 0) + (format?.offsetHeight ?? 0) + 8
        },
        get bottom() { return (footer?.offsetHeight ?? 0) + 10 },
        right: 0, left: 0,
      }

      // The bundled Markdown listener waits 200 ms and drops pending changes on destroy.
      // Keep the draft current even when the next index entry is clicked immediately.
      let initialized = false
      const syncFormat = (state: EditorState) => formatRef.current?.(readFormat(state))
      crepe.editor.use($prose((ctx) => new Plugin({
        props: {
          ...(history && { scrollThreshold: inset, scrollMargin: inset }),
          // Let the browser select read-only text. ProseMirror otherwise
          // interprets the second card click as a word-selection gesture.
          handleDOMEvents: readOnly ? { mousedown: () => true } : mobile ? { beforeinput: taskInput } : {},
        },
        view: view => {
          if (!readOnly) syncFormat(view.state)
          return {
            update(view, previous) {
              if (disposed || readOnly || view.state === previous) return
              syncFormat(view.state)
              if (!initialized || applying.current || view.state.doc === previous.doc) return
              const doc = noteDocument(view.state)
              if (!doc.eq(noteDocument(previous))) onChangeRef.current(ctx.get(serializerCtx)(doc))
            },
          }
        },
      })))

      crepeRef.current = crepe

      void crepe.create().then(() => {
        if (disposed) {
          void crepe.destroy()
          return
        }
        // Normalize Crepe's trailing paragraph before listening for user edits.
        // Focusing a list must never rewrite a file or create a draft.
        crepe.editor.action(ctx => {
          const view = ctx.get(editorViewCtx)
          if (mobile && readOnly) view.dom.removeAttribute('role')
          view.dispatch(view.state.tr.setMeta('addToHistory', false))
        })
        if (defaultValue !== initialValueRef.current) updateDocument(crepe, initialValueRef.current, !readOnly)
        initialized = true
        if (readOnly) return
        const place = initialPlace.current
        const focus = autoFocus && !readOnly && !document.activeElement?.matches('input, textarea')
        if (!focus && !place) return
        crepe.editor.action(ctx => {
          const view = ctx.get(editorViewCtx)
          const doc = view.state.doc
          const saved = place?.selection
          const valid = (pos: number) => Number.isInteger(pos) && pos >= 0 && pos <= doc.content.size
          const emptyTask = /^[-*+] \[ \]\s*(?:<br \/>)?\s*$/.test(initialValueRef.current)
          let selection = emptyTask ? Selection.atStart(doc) : Selection.atEnd(doc)
          if (saved && valid(saved.anchor) && valid(saved.head)) {
            const anchor = doc.resolve(saved.anchor)
            const head = doc.resolve(saved.head)
            selection = view.someProp('createSelectionBetween', create => create(view, anchor, head))
              ?? TextSelection.between(anchor, head)
          } else if (history) {
            // The pencil and F2 have no click offset. Start in the visible text
            // instead of jumping to the last line of a long article.
            const pane = history.getBoundingClientRect()
            let text = root.getBoundingClientRect()
            // Opening a card near the bottom can leave only the heading between
            // the sticky tools. Reveal a few lines without moving a mid-page caret.
            const room = pane.height - inset.top - inset.bottom
            const visible = pane.bottom - inset.bottom - text.top
            const desired = Math.min(160, text.height, room)
            if (visible < desired && text.top >= pane.top) {
              history.scrollTop += desired - visible
              text = root.getBoundingClientRect()
            }
            if (text.bottom > pane.bottom - inset.bottom || text.top < pane.top) {
              const hit = view.posAtCoords({ left: text.left + 4, top: Math.max(text.top + 8, pane.top + inset.top + 32) })
              selection = hit ? Selection.near(doc.resolve(hit.pos)) : Selection.atStart(doc)
            }
          }
          if (focus) view.focus()
          const tr = view.state.tr.setSelection(selection)
          const body = root.closest(mobile ? '.cn-ios-writing' : '.cn-composer-body')
          if (place && body && !history) {
            view.dispatch(tr)
            body.scrollTop = place.scroll
          } else view.dispatch(tr.scrollIntoView())
        })
      })

      return () => {
        disposed = true
        crepeRef.current = null
        void crepe.destroy()
      }
    }, [autoFocus, mobile, canToggle, placeholder, readOnly, runAction])

    useImperativeHandle(ref, () => ({
      selection() {
        const editor = crepeRef.current?.editor
        if (!editor || editor.status !== EditorStatus.Created) return
        return editor.action(ctx => {
          const view = ctx.get(editorViewCtx)
          const { state } = view
          const gap = emptyGap(state)
          if (gap != null) return { anchor: gap, head: gap }
          // A fast arrow key followed by Esc can precede selectionchange.
          // Use the live text endpoints before switching editor surfaces.
          const range = view.dom.ownerDocument.getSelection()
          if (view.dom === document.activeElement && range?.anchorNode && range.focusNode &&
            view.dom.contains(range.anchorNode) && view.dom.contains(range.focusNode)) {
            return {
              anchor: view.posAtDOM(range.anchorNode, range.anchorOffset),
              head: view.posAtDOM(range.focusNode, range.focusOffset),
            }
          }
          const { anchor, head } = state.selection
          return { anchor, head }
        })
      },
      exec: runAction,
      insertLink(text, href) {
        crepeRef.current?.editor.action((ctx) => {
          const view = ctx.get(editorViewCtx)
          const { schema, tr, selection } = view.state
          const link = schema.marks.link.create({ href })
          if (!text && !selection.empty) tr.addMark(selection.from, selection.to, link)
          else tr.replaceSelectionWith(schema.text(text || href, [link]), false)
          view.dispatch(tr.scrollIntoView())
        })
      },
      undo() {
        const crepe = crepeRef.current
        if (!crepe) return
        try {
          crepe.editor.action(callCommand(undoCommand.key))
        } catch {
          // Ignore when history is empty
        }
      },
      redo() {
        const crepe = crepeRef.current
        if (!crepe) return
        try {
          crepe.editor.action(callCommand(redoCommand.key))
        } catch {
          // Ignore when history is empty
        }
      },
      focus() {
        const editable = containerRef.current?.querySelector<HTMLElement>('.ProseMirror')
        editable?.focus()
      },
    }), [runAction])

    const handleKeyDownCapture = (event: ReactKeyboardEvent<HTMLDivElement>) => {
      if (readOnly || isComposing(event.nativeEvent)) return
      // CodeMirror owns its shortcuts. Applying a paragraph command here
      // replaces the enclosing code block, including its language and spacing.
      if ((event.target as Element).closest('.cm-editor')) return

      const code = event.code
      if (mobile && hasPrimaryModifier(event.nativeEvent)) return
      if (!event.defaultPrevented && !(event.target as Element).closest('button')
        && ['Enter', 'NumpadEnter', 'Backspace', 'KeyO', 'KeyP'].includes(code)
        && crepeRef.current?.editor.action(ctx => taskKey(ctx.get(editorViewCtx), event.nativeEvent))) {
        event.preventDefault()
        event.stopPropagation()
        return
      }
      if (!hasPrimaryModifier(event.nativeEvent)) return
      if (event.altKey && !event.shiftKey) {
        if (code === 'Digit0') {
          event.preventDefault()
          event.stopPropagation()
          runAction('paragraph')
        } else if (code === 'Digit1') {
          event.preventDefault()
          event.stopPropagation()
          runAction('h1')
        } else if (code === 'Digit2') {
          event.preventDefault()
          event.stopPropagation()
          runAction('h2')
        }
        return
      }

      if (!event.altKey && !event.shiftKey) {
        if (code === 'KeyU') {
          event.preventDefault()
          event.stopPropagation()
          runAction('underline')
        } else if (code === 'Backslash') {
          event.preventDefault()
          event.stopPropagation()
          runAction('clearFormat')
        } else if (code === 'BracketRight') {
          event.preventDefault()
          event.stopPropagation()
          runAction('indent')
        } else if (code === 'BracketLeft') {
          event.preventDefault()
          event.stopPropagation()
          runAction('outdent')
        }
      }
    }

    return (
      <>
        <div
          ref={containerRef}
          className="cn-milkdown-host cn-markdown"
          onDoubleClick={event => {
            if (event.target instanceof HTMLImageElement && !event.target.closest('a')) {
              event.stopPropagation()
              preview(event.target.src)
            }
          }}
          onKeyDownCapture={handleKeyDownCapture}
          onPasteCapture={event => {
            if (readOnly || event.defaultPrevented || event.clipboardData.types.includes('text/html') ||
              (event.target as Element).closest('.cm-editor')) return
            const text = event.clipboardData.getData('text/plain')
            if (text.includes('\n') && crepeRef.current?.editor.action(ctx =>
              pasteTasks(ctx.get(editorViewCtx), text, ctx.get(parserCtx)))) {
              event.preventDefault()
              event.stopPropagation()
            }
          }}
        />
        {!mobile && <MarkdownTools host={containerRef} editor={crepeRef} readOnly={readOnly} />}
      </>
    )
  },
)
