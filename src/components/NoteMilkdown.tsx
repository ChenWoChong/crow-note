import { pairUnderlineHtmlNodes, isLocalImage, type MdAstNode } from '../lib/markdownIndex'
import { MarkdownVault, PreviewImage } from './previewImageContext'
import { MarkdownTools } from './MarkdownTools'
import { slashQuery } from './formatTools'
import { CaretPopover, type CaretMenu } from './InsertMenu'
import { orderedListAttrs } from '../lib/markdown'
import { enterCodeBlock, lazyCodeBlock } from '../lib/lazyCodeBlock'
import { markdownCodeConfig } from '../lib/markdownCode'

import { adjacentTask, pasteTasks, stepTask, taskInput, taskKey, taskListPlugins, toggleTasks } from '../lib/markdownTasks'
import { attachmentAnchor, prepareAttachment, type DropPoint } from '../lib/markdownAttachments'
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
import { uploadConfig } from '@milkdown/kit/plugin/upload'
import {
  createCodeBlockCommand,
  imageSchema,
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
import { closeHistory, redoDepth, undoDepth } from '@milkdown/kit/prose/history'
import { nativeCaret, noteDocument } from '../lib/nativeCaret'
import { documentMarkdown } from '../lib/documentMarkdown'
import { Plugin, Selection, TextSelection, type EditorState } from '@milkdown/kit/prose/state'
import type { EditorView } from '@milkdown/kit/prose/view'
import { takeDocument } from '../lib/previewQueue'
import { previewCharacters } from '../lib/markdownPreview'
import { resolveMarkdownImage } from '../lib/notes'
import { OpeningText, type OpeningInput } from './OpeningText'
import { $view, $prose, $command, $markSchema, $remark, callCommand } from '@milkdown/kit/utils'
import {
  forwardRef,
  useCallback,
  useContext,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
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
  exec: (action: NoteFormatAction) => void
  openLink: () => void
  prepareAttachment: (point?: DropPoint) => ReturnType<typeof prepareAttachment> | undefined
  undo: () => void
  redo: () => void
  focus: (edge?: 'start' | 'end') => void
  pendingInput: () => Promise<void> | undefined
}

interface NoteMilkdownProps {
  mobile?: boolean
  notePath?: string
  previousContent?: string
  initialValue: string
  externalVersion?: number
  placeholder?: string
  autoFocus?: boolean
  openingInput?: OpeningInput
  readOnly?: boolean
  imageClick?: 'preview' | 'select'
  onChange: (markdown: string) => void
  onFormatChange?: (format: EditorFormat) => void
  insert?: { onImage: () => void, onFile: () => void }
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

const remarkUnderline = $remark('underline', () => () => (tree) => {
  pairUnderlineHtmlNodes(tree as unknown as MdAstNode)
})

// Scrolling past a note must not contact a third-party image server.
// Keep source offsets intact for task toggles, including after an image.
function previewMedia(node: MdAstNode) {
  if (node.type === 'image' && node.url && !isLocalImage(node.url)) {
    const text = { type: 'text', value: `〔图片 · ${node.alt || '打开全文查看'}〕` }
    Object.assign(node, text)
    return
  }
  node.children?.forEach(previewMedia)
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
      previousContent,
      placeholder = '写点什么…',
      autoFocus = false,
      openingInput,
      readOnly = false,
      imageClick = readOnly ? 'preview' : 'select',
      mobile = false,
      onChange,
      onFormatChange,
      insert,
    },
    ref,
  ) {
    const preview = useContext(PreviewImage)
    const vaultPath = useContext(MarkdownVault)
    const containerRef = useRef<HTMLDivElement>(null)
    const crepeRef = useRef<Crepe | null>(null)
    const onChangeRef = useRef(onChange)
    const formatRef = useRef(onFormatChange)
    const undoSource = useRef(previousContent)
    const initialValueRef = useRef(initialValue)
    const versionRef = useRef(externalVersion)
    const applying = useRef(false)
    const notePathRef = useRef(notePath)
    const [menu, setMenu] = useState<CaretMenu | null>(null)
    const [opening, setOpening] = useState(!!openingInput && !readOnly &&
      (!!openingInput.text || initialValue.length >= previewCharacters))
    const firstInput = useRef<HTMLTextAreaElement>(null)
    const ready = useRef<Promise<void> | undefined>(undefined)
    const composing = useRef(false)
    const committed = useRef<(() => void) | undefined>(undefined)
    const closeMenu = useCallback(() => setMenu(null), [])

    // A new document acquires its path on first save. Keep its cursor and undo history.
    useEffect(() => {
      notePathRef.current = notePath
    }, [notePath])

    useEffect(() => {
      onChangeRef.current = onChange
      formatRef.current = onFormatChange
    }, [onChange, onFormatChange])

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
      const first = firstInput.current
      const markdown = documentMarkdown()
      const crepe = new Crepe({
        root,
        defaultValue,
        features: {
          [Crepe.Feature.BlockEdit]: false,
          [Crepe.Feature.ImageBlock]: false,
          [Crepe.Feature.ListItem]: false,
          [Crepe.Feature.Cursor]: false,
          [Crepe.Feature.TopBar]: false,
          [Crepe.Feature.Latex]: false,
          [Crepe.Feature.LinkTooltip]: !mobile,
        },
        featureConfigs: {
          [Crepe.Feature.LinkTooltip]: { inputPlaceholder: '粘贴链接地址' },
          [Crepe.Feature.CodeMirror]: {
            searchPlaceholder: '搜索语言',
            noResultText: '没有匹配的语言',
            ...markdownCodeConfig,
          },
          [Crepe.Feature.Toolbar]: {
            boldLabel: '粗体', italicLabel: '斜体', strikethroughLabel: '删除线',
            codeLabel: '行内代码', linkLabel: '链接',
            buildToolbar(builder) {
              const link = builder.getGroup('function').group.items.find(item => item.key === 'link')
              if (link && !mobile) {
                const editExisting = link.onRun
                link.onRun = ctx => {
                  if (link.active(ctx)) return editExisting?.(ctx)
                  setMenu({ view: ctx.get(editorViewCtx), query: null })
                }
              }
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
          [Crepe.Feature.Placeholder]: {
            text: placeholder,
            mode: 'doc',
          },
        },
      })

      crepe.editor
        .config((ctx) => {
          ctx.set(orderedListAttr.key, orderedListAttrs)
          // The vault handles file events in capture. Crepe's fallback would
          // otherwise write session-only blob: URLs into the Markdown.
          ctx.update(uploadConfig.key, config => ({ ...config, uploader: async () => [] }))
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
          } else {
            // Match the document's scroll padding when ProseMirror reveals a caret.
            ctx.update(editorViewOptionsCtx, options => ({
              ...options,
              scrollMargin: { top: 18, right: 5, bottom: 46, left: 5 },
            }))
          }
          ctx.update(remarkStringifyOptionsCtx, (prev) => ({
            ...prev,
            handlers: {
              ...(prev.handlers ?? {}),
              root: markdown.root,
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

      const prepared = takeDocument(defaultValue)
      if (openingInput && defaultValue.length >= previewCharacters) {
        // A cached parse can resolve before the next paint. Give the real
        // excerpt and input a frame before creating the full document view.
        // Background windows can suspend animation frames while saving.
        crepe.editor.config(() => new Promise<void>(resolve => {
          const fallback = window.setTimeout(resolve, 80)
          requestAnimationFrame(() => {
            window.clearTimeout(fallback)
            window.setTimeout(resolve)
          })
        }))
      }
      if (prepared) {
        // Reuse the exact remark-parse + GFM tree, once. All editor-specific
        // transforms still run, including links, task rows and underline.
        let tree: Awaited<typeof prepared>
        crepe.editor.config(async () => { tree = await prepared })
          .use($remark('preparedDocument', () => function () {
            const parse = this.parser!
            this.parser = (text, file) => {
              if (!tree || text !== defaultValue) return parse(text, file)
              const initial = tree
              tree = undefined
              return initial
            }
          }))
      }
      const deferCode = !mobile && defaultValue.length >= 4096
      if (deferCode) crepe.editor.use(lazyCodeBlock)
      crepe.editor.use(taskListPlugins(mobile))
      if (mobile && readOnly) crepe.editor.use(offlineImages)
      // Keep the CommonMark image node, including its alt text, in every surface.
      // Only its DOM view gets a WebView URL. Clipboard and Markdown keep the source.
      crepe.editor.use($view(imageSchema.node, () => node => {
        const dom = document.createElement('span')
        dom.className = 'cn-md-image'
        const img = document.createElement('img')
        img.alt = node.attrs.alt ?? ''
        // Keep the centre clear for selection and preview. A
        // wide panorama can become short when the document column narrows.
        const size = !readOnly && !mobile ? new ResizeObserver(([{ contentRect }]) => {
          dom.toggleAttribute('data-small', contentRect.width < 100 || contentRect.height < 80)
        }) : null
        size?.observe(img)
        if (node.attrs.title) img.title = node.attrs.title
        img.decoding = 'async'
        img.loading = 'lazy'
        if (node.attrs.src && !(mobile && readOnly && !isLocalImage(node.attrs.src))) {
          img.src = resolveMarkdownImage(node.attrs.src, notePathRef.current, vaultPath)
        }
        if ((mobile || (readOnly && imageClick === 'preview')) && img.src && !node.marks.some(mark => mark.type.name === 'link')) {
          img.tabIndex = 0
          img.setAttribute('role', 'button')
          img.setAttribute('aria-label', img.alt ? '预览图片 ' + img.alt : '预览图片')
          img.onkeydown = event => {
            if (event.key !== 'Enter' && event.key !== ' ') return
            event.stopPropagation()
            event.preventDefault()
            img.click()
          }
        }
        dom.append(img)
        return {
          dom,
          stopEvent: event => Boolean((event.target as Element).closest('.cn-image-tools')),
          destroy: () => size?.disconnect(),
        }
      }))
      if (!readOnly) crepe.editor.use(nativeCaret).use(attachmentAnchor)
      crepe.setReadonly(readOnly)

      // The bundled Markdown listener waits 200 ms and drops pending changes on destroy.
      // Keep the draft current even when the next index entry is clicked immediately.
      let initialized = false
      const syncFormat = (state: EditorState) => formatRef.current?.(readFormat(state))
      crepe.editor.use($prose((ctx) => new Plugin({
        props: {
          handleKeyDown: deferCode && !readOnly ? enterCodeBlock : undefined,
          // A selected inline image cannot form a document by itself. Wrap
          // it for the plain-text clipboard only, leaving HTML copy intact.
          clipboardTextSerializer({ content }, { state: { schema } }) {
            if (!content.firstChild?.isInline || !content.content.some(n => n.type === schema.nodes.image)) return ''
            const paragraph = schema.nodes.paragraph.create(null, content)
            return ctx.get(serializerCtx)(schema.topNodeType.create(null, paragraph)).trimEnd()
          },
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
              if (!mobile && initialized && !applying.current && view.hasFocus()) {
                const query = slashQuery(view)
                if (query !== null && view.state.doc !== previous.doc) setMenu({ view, query })
                else if (query === null) setMenu(null)
              }
              if (!initialized || applying.current || view.state.doc === previous.doc) return
              const doc = noteDocument(view.state)
              if (!doc.eq(noteDocument(previous))) onChangeRef.current(markdown.write(doc, ctx.get(serializerCtx)))
            },
          }
        },
      })))

      crepeRef.current = crepe

      ready.current = crepe.create().then(async () => {
        // Keep the native input alive until the IME commits or cancels.
        // Do not send provisional characters into the editor or its history.
        if (!disposed && composing.current) await new Promise<void>(resolve => { committed.current = resolve })
        if (disposed) {
          void crepe.destroy()
          return
        }
        // Normalize Crepe's trailing paragraph before listening for user edits.
        // Focusing a list must never rewrite a file or create a draft.
        crepe.editor.action(ctx => {
          const view = ctx.get(editorViewCtx)
          // Reopen the last saved body with one undo step. Apply both
          // transactions before mounting the result, without emitting edits.
          if (!readOnly && undoSource.current != null && defaultValue === initialValueRef.current) {
            const before = ctx.get(parserCtx)(undoSource.current)
            const current = view.state.doc
            if (!before.eq(current)) {
              const base = view.state.apply(view.state.tr.replaceWith(0, current.content.size, before.content)
                .setMeta('addToHistory', false))
              const restored = base.apply(base.tr.replaceWith(0, base.doc.content.size, current.content))
              view.updateState(restored.apply(closeHistory(restored.tr)))
            }
          }
          if (mobile && readOnly) view.dom.removeAttribute('role')
          view.dispatch(view.state.tr.setMeta('addToHistory', false))
        })
        if (defaultValue !== initialValueRef.current) updateDocument(crepe, initialValueRef.current, !readOnly)
        initialized = true
        if (readOnly) return
        const focus = autoFocus && (first === document.activeElement || !document.activeElement?.matches('input, textarea'))
        const typed = first?.value
        if (first) {
          first.hidden = true
          setOpening(false)
        }
        if (!focus && !typed) return
        crepe.editor.action(ctx => {
          const view = ctx.get(editorViewCtx)
          const doc = view.state.doc
          const emptyTask = /^[-*+] \[ \]\s*(?:<br \/>)?\s*$/.test(initialValueRef.current)
          const atStart = emptyTask || !!root.closest('.cn-card-sheet')
          const selection = atStart ? Selection.atStart(doc) : Selection.atEnd(doc)
          // A new sheet starts at the top. Measuring the caret and scrolling
          // through all its ancestors would force a second full layout.
          if (!view.state.selection.eq(selection)) {
            const tr = view.state.tr.setSelection(selection)
            view.dispatch(atStart ? tr : tr.scrollIntoView())
          }
          if (typed) {
            if (!typed.includes('\n') || !view.pasteText(typed)) view.dispatch(view.state.tr.insertText(typed))
            openingInput?.record('')
          }
          if (focus) view.focus()
        })
      })

      return () => {
        disposed = true
        committed.current?.()
        committed.current = undefined
        crepeRef.current = null
        void crepe.destroy()
      }
    }, [autoFocus, mobile, openingInput, placeholder, readOnly, imageClick, runAction, vaultPath])

    useImperativeHandle(ref, () => ({
      exec: runAction,
      pendingInput() {
        return firstInput.current?.value || composing.current ? ready.current : undefined
      },
      prepareAttachment(point) {
        const editor = crepeRef.current?.editor
        if (readOnly || editor?.status !== EditorStatus.Created) return
        return editor.action(ctx => prepareAttachment(ctx.get(editorViewCtx), ctx.get(serializerCtx), point))
      },
      openLink() {
        if (readOnly || crepeRef.current?.editor.status !== EditorStatus.Created) return
        crepeRef.current.editor.action(ctx => {
          const view = ctx.get(editorViewCtx)
          view.dispatch(view.state.tr.scrollIntoView())
          setMenu({ view, query: null })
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
      focus(edge) {
        const editor = crepeRef.current?.editor
        if (readOnly || editor?.status !== EditorStatus.Created) return
        editor.action(ctx => {
          const view = ctx.get(editorViewCtx)
          // ProseMirror scrolls the DOM selection only when the editor owns focus.
          view.focus()
          if (edge) {
            const selection = edge === 'start' ? Selection.atStart(view.state.doc) : Selection.atEnd(view.state.doc)
            view.dispatch(view.state.tr.setSelection(selection).scrollIntoView())
          }
        })
      },
    }), [runAction, readOnly])

    const handleKeyDownCapture = (event: ReactKeyboardEvent<HTMLDivElement>) => {
      if (readOnly || isComposing(event.nativeEvent) || (event.target as Element).closest('.cn-popover')) return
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

    const previewImage = (event: ReactMouseEvent<HTMLDivElement>) => {
      const image = event.target
      if (!(image instanceof HTMLImageElement) || !image.src || image.closest('a')) return
      event.stopPropagation()
      preview(image.src)
    }

    return (
      <>
        <div
          ref={containerRef}
          className="cn-milkdown-host cn-markdown"
          data-image-click={mobile ? undefined : imageClick}
          onClick={!mobile && imageClick === 'preview' ? previewImage : undefined}
          onDoubleClick={!mobile && imageClick === 'select' ? previewImage : undefined}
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
        <OpeningText field={firstInput} input={opening ? openingInput : undefined}
          content={initialValueRef.current.length >= previewCharacters ? initialValueRef.current : undefined}
          onCompose={active => {
            composing.current = active
            if (!active) {
              committed.current?.()
              committed.current = undefined
            }
          }} />
        {!mobile && <MarkdownTools host={containerRef} editor={crepeRef} readOnly={readOnly} />}
        {menu && insert && <CaretPopover menu={menu} close={closeMenu} run={action => {
          const { view, query } = menu
          closeMenu()
          if (view.isDestroyed || query == null || slashQuery(view) !== query) return
          const { $from } = view.state.selection
          view.dispatch(view.state.tr.delete($from.start(), $from.pos).setMeta('addToHistory', false))
          if (action === 'image') insert.onImage()
          else if (action === 'file') insert.onFile()
          else if (action === 'link') setMenu({ view, query: null })
          else if (action !== 'undo' && action !== 'redo') runAction(action)
        }} />}
      </>
    )
  },
)
