import { pairUnderlineHtmlNodes, isLocalImage, type MdAstNode } from '../lib/markdownIndex'
import { CodeBlockStates, MarkdownVault, PreviewImage } from './previewImageContext'
import { MarkdownTools } from './MarkdownTools'
import { slashQuery } from './formatTools'
import { CaretPopover, type CaretMenu } from './InsertMenu'
import { orderedListAttrs } from '../lib/markdown'
import { enterCodeBlock, lazyCodeBlock } from '../lib/lazyCodeBlock'
import { markdownCodeConfig } from '../lib/markdownCode'

import { adjacentTask, pasteTasks, stepTask, taskInput, taskKey, taskListPlugins, taskPosition, toggleTaskAt, toggleTasks } from '../lib/markdownTasks'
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
import { listener } from '@milkdown/kit/plugin/listener'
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
import { documentMarkdown, type DocumentSnapshot } from '../lib/documentMarkdown'
import { AllSelection, Plugin, Selection, TextSelection, type EditorState } from '@milkdown/kit/prose/state'
import type { EditorView } from '@milkdown/kit/prose/view'
import { afterOpeningPaint, takeDocument } from '../lib/previewQueue'
import { previewCharacters } from '../lib/markdownPreview'
import { resolveMarkdownImage } from '../lib/notes'
import { OpeningText, type OpeningInput } from './OpeningText'
import { ReadingBody, type ReadingIntent } from './ReadingBody'
import { editorBlocks } from '../lib/editorBlocks'
import { cachedImageDimensions, forgetImageDimensions, rememberImageDimensions } from '../lib/markdownLayout'
import {
  applyCodeBlockStates, collectCodeBlockStates, readingPosition, restoreReadingLine, selectionAtReadingPosition,
  type CodeBlockState,
} from '../lib/readingPosition'
import type { Note } from '../types/note'
import { flushSync } from 'react-dom'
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
  type ClipboardEvent as ReactClipboardEvent,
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
  snapshot: (current: string) => DocumentSnapshot | undefined
  exec: (action: NoteFormatAction) => void
  openLink: () => void
  prepareAttachment: (point?: DropPoint) => Promise<ReturnType<typeof prepareAttachment> | undefined>
  undo: () => void
  redo: () => void
  focus: (edge?: 'start' | 'end' | 'resume') => void
  pendingInput: () => Promise<void> | undefined
}

interface NoteMilkdownProps {
  mobile?: boolean
  notePath?: string
  previousDocument?: DocumentSnapshot
  initialValue: string
  externalVersion?: number
  placeholder?: string
  autoFocus?: boolean
  openingInput?: OpeningInput
  readFirst?: Note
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
  return crepe.editor.action(ctx => {
    const view = ctx.get(editorViewCtx)
    const { state } = view
    const doc = ctx.get(parserCtx)(markdown)
    if (doc.eq(state.doc)) return noteDocument(state)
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
    return noteDocument(view.state)
  })
}

export const NoteMilkdown = forwardRef<NoteEditorHandle, NoteMilkdownProps>(
  function NoteMilkdown(
    {
      notePath,
      initialValue,
      externalVersion,
      previousDocument,
      placeholder = '写点什么…',
      autoFocus = false,
      openingInput,
      readFirst,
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
    const undoSource = useRef(previousDocument)
    const [markdown] = useState(documentMarkdown)
    const initialValueRef = useRef(initialValue)
    const versionRef = useRef(externalVersion)
    const applying = useRef(false)
    const notePathRef = useRef(notePath)
    const [menu, setMenu] = useState<CaretMenu | null>(null)
    const [phase, setPhase] = useState<'reading' | 'opening' | 'editor'>(() => {
      if (readFirst && !openingInput?.text) return 'reading'
      if (openingInput && !readOnly && (openingInput.text || initialValue.length >= previewCharacters)) return 'opening'
      return 'editor'
    })
    const reading = phase === 'reading'
    const opening = phase !== 'editor'
    const reader = useRef<HTMLDivElement>(null)
    const startedReading = useRef(Boolean(readFirst))
    const flushToolsRef = useRef<(() => void) | null>(null)
    const codeStates = useRef(new Map<number, CodeBlockState>())
    const target = useRef<(ReadingIntent & { version?: number }) | null>(null)
    const firstInput = useRef<HTMLTextAreaElement>(null)
    const ready = useRef<Promise<void> | undefined>(undefined)
    const activation = useRef<{ promise: Promise<void>, resolve: () => void } | undefined>(undefined)
    const commands = useRef<((editor: Crepe['editor']) => void)[]>([])
    const composing = useRef(false)
    const committed = useRef<(() => void) | undefined>(undefined)
    const closeMenu = useCallback(() => setMenu(null), [])

    // flushSync commits the DOM and layout effects, not the passive effect
    // that creates Crepe. Create the readiness gate eagerly so callers in
    // the same event (e.g. prepareAttachment, pendingInput) await mount.
    const ensureReady = useCallback(() => {
      if (!ready.current && !crepeRef.current) {
        let resolve!: () => void
        const promise = new Promise<void>(done => { resolve = done })
        activation.current = { promise, resolve }
        ready.current = promise
      }
      return ready.current
    }, [])

    useEffect(() => () => {
      activation.current?.resolve()
      activation.current = undefined
    }, [])

    // Keep the same native input through reading, composition and editor
    // startup. A command issued in this event can await the creation promise.
    const activate = useCallback((intent?: ReadingIntent) => {
      if (readOnly) return
      if (reading && !crepeRef.current) {
        if (reader.current) collectCodeBlockStates(reader.current, codeStates.current)
        target.current = { ...intent, version: versionRef.current }
        firstInput.current?.focus({ preventScroll: true })
        ensureReady()
        flushSync(() => setPhase('opening'))
      }
      return ready.current ?? ensureReady()
    }, [readOnly, reading, ensureReady])

    // A shortcut can precede both the first character and the editor. Run
    // it at the resolved selection before consuming the native input.
    const withEditor = useCallback((command: (editor: Crepe['editor']) => void) => {
      if (readOnly) return
      if (opening) {
        commands.current.push(command)
        void activate()
      } else if (crepeRef.current?.editor.status === EditorStatus.Created) {
        command(crepeRef.current.editor)
      }
    }, [readOnly, opening, activate])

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
      try { markdown.reset(updateDocument(crepe, initialValue, !readOnly), initialValue) }
      finally { applying.current = false }
    }, [readOnly, initialValue, externalVersion, markdown])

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
      if (reading || !root) return

      let disposed = false
      let releaseLine: (() => void) | undefined
      const defaultValue = initialValueRef.current
      const first = firstInput.current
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
      if (openingInput && !reader.current && defaultValue.length >= previewCharacters) {
        crepe.editor.config(afterOpeningPaint)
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
              markdown.sourceBlocks(text, initial)
              tree = undefined
              return initial
            }
          }))
      }
      const deferCode = !mobile && (startedReading.current || defaultValue.length >= 4096)
      if (deferCode) crepe.editor.use(lazyCodeBlock(codeStates.current))
      crepe.editor.use(taskListPlugins(mobile))
      if (openingInput) {
        crepe.editor.use(editorBlocks(defaultValue.length, target.current?.position, target.current?.edge === 'end'))
      }
      if (mobile && readOnly) crepe.editor.use(offlineImages)
      // Keep the CommonMark image node, including its alt text, in every surface.
      // Only its DOM view gets a WebView URL. Clipboard and Markdown keep the source.
      crepe.editor.use($view(imageSchema.node, () => node => {
        const dom = document.createElement('span')
        dom.className = 'cn-md-image'
        const img = document.createElement('img')
        img.alt = node.attrs.alt ?? ''
        if (node.attrs.title) img.title = node.attrs.title
        img.decoding = 'async'
        img.loading = 'lazy'
        if (node.attrs.src && !(mobile && readOnly && !isLocalImage(node.attrs.src))) {
          const resolved = resolveMarkdownImage(node.attrs.src, notePathRef.current, vaultPath)
          const dimensions = cachedImageDimensions(resolved)
          if (dimensions) {
            img.width = dimensions.width
            img.height = dimensions.height
          }
          img.addEventListener('load', () => {
            rememberImageDimensions(resolved, img.naturalWidth, img.naturalHeight)
            if (img.naturalWidth > 0 && img.naturalHeight > 0 &&
              (!img.hasAttribute('width') || !img.hasAttribute('height') ||
                img.width !== img.naturalWidth || img.height !== img.naturalHeight)) {
              img.width = img.naturalWidth
              img.height = img.naturalHeight
            }
          })
          img.addEventListener('error', () => {
            forgetImageDimensions(resolved)
            img.removeAttribute('width')
            img.removeAttribute('height')
          })
          img.src = resolved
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
              if (disposed || readOnly) return
              // Revealing a distant block or scrolling to the caret changes
              // plugin state only. Leave formatting and the link dialog alone.
              const { doc: current, selection, storedMarks } = view.state
              if (current === previous.doc && selection.eq(previous.selection) && storedMarks === previous.storedMarks) return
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

      // Crepe's optional listener serializes the entire initial document
      // even with no subscribers. The synchronous plugin above owns changes.
      ready.current = crepe.editor.remove(listener).then(() => {
        if (!disposed) return crepe.create()
      }).then(async () => {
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
          let previous
          if (!readOnly && undoSource.current != null && defaultValue === initialValueRef.current) {
            const before = view.state.schema.nodeFromJSON(undoSource.current.json)
            previous = { doc: before, content: undoSource.current.content }
            const current = view.state.doc
            if (!before.eq(current)) {
              const base = view.state.apply(view.state.tr.replaceWith(0, current.content.size, before.content)
                .setMeta('addToHistory', false))
              const restored = base.apply(base.tr.replaceWith(0, base.doc.content.size, current.content))
              view.updateState(restored.apply(closeHistory(restored.tr).setMeta('reopened', true)))
            }
          }
          if (mobile && readOnly) view.dom.removeAttribute('role')
          view.dispatch(view.state.tr.setMeta('addToHistory', false))
          const initial = defaultValue === initialValueRef.current ? noteDocument(view.state) :
            updateDocument(crepe, initialValueRef.current, !readOnly)
          markdown.reset(initial, initialValueRef.current, previous)
        })
        initialized = true
        if (readOnly) return
        const focus = autoFocus && (first === document.activeElement || !document.activeElement?.matches('input, textarea'))
        const typed = first?.value
        const intent = target.current
        target.current = null
        const states = codeStates.current
        // Retire the reader and native input before focus and shortcuts
        // can reach the editor. A hidden reader still owns its controls.
        if (first) flushSync(() => setPhase('editor'))
        const pending = commands.current.splice(0)
        let restoredLine: ReturnType<typeof restoreReadingLine> | undefined
        if (focus || typed || intent || pending.length || states.size) {
          crepe.editor.action(ctx => {
            const view = ctx.get(editorViewCtx)
            if (states.size) applyCodeBlockStates(view, states, 'wrap')
            if (!focus && !typed && !intent && !pending.length) return
            const doc = view.state.doc
            const emptyTask = /^[-*+] \[ \]\s*(?:<br \/>)?\s*$/.test(initialValueRef.current)
            const atStart = intent?.edge ? intent.edge === 'start' : emptyTask || !!root.closest('.cn-card-sheet')
            const selection = intent?.position ? selectionAtReadingPosition(doc, intent.position)
              : atStart ? Selection.atStart(doc) : Selection.atEnd(doc)
            const task = intent?.task != null ? taskPosition(doc, intent.task) : undefined
            if (!selection || (intent?.task != null && task == null) || (intent && intent.version !== versionRef.current)) {
              openingInput?.lostPosition()
              return
            }
            // A new sheet starts at the top. Measuring the caret and scrolling
            // through all its ancestors would force a second full layout.
            if (!view.state.selection.eq(selection)) {
              const tr = view.state.tr.setSelection(selection)
              view.dispatch(atStart || intent?.position ? tr : tr.scrollIntoView())
            }
            if (task != null) toggleTaskAt(view, task)
            for (const command of pending) command(crepe.editor)
            if (typed) {
              if (!typed.includes('\n') || !view.pasteText(typed)) view.dispatch(view.state.tr.insertText(typed))
              openingInput?.record('')
            }
            if (focus) view.focus()
            if (intent?.position) {
              restoredLine = restoreReadingLine(view, intent.position)
              releaseLine = restoredLine.release
            }
          })
        }
        // Synchronously mount visible static code/table portals before the
        // first painted editor frame so highlighted blocks do not flash raw pre.
        if (first) flushToolsRef.current?.()
        if (states.size) {
          crepe.editor.action(ctx => applyCodeBlockStates(ctx.get(editorViewCtx), states, 'scroll'))
        }
        restoredLine?.align()
      }).finally(() => {
        activation.current?.resolve()
        activation.current = undefined
      })

      return () => {
        disposed = true
        releaseLine?.()
        committed.current?.()
        committed.current = undefined
        activation.current?.resolve()
        activation.current = undefined
        crepeRef.current = null
        void crepe.destroy()
      }
    }, [autoFocus, mobile, openingInput, placeholder, readOnly, imageClick, runAction, vaultPath, reading, markdown])

    useImperativeHandle(ref, () => ({
      snapshot: markdown.snapshot,
      exec(action) {
        withEditor(() => runAction(action))
      },
      pendingInput() {
        return firstInput.current?.value || composing.current || commands.current.length || target.current?.task != null
          ? ready.current ?? ensureReady() : undefined
      },
      async prepareAttachment(point) {
        if (reading || opening) {
          const position = reader.current && point ? readingPosition(reader.current, point.left, point.top) : undefined
          await activate({ position })
          if (position) point = undefined
        }
        const editor = crepeRef.current?.editor
        if (readOnly || editor?.status !== EditorStatus.Created) return
        return editor.action(ctx => prepareAttachment(ctx.get(editorViewCtx), ctx.get(serializerCtx), point))
      },
      openLink() {
        withEditor(editor => editor.action(ctx => {
          const view = ctx.get(editorViewCtx)
          view.dispatch(view.state.tr.scrollIntoView())
          setMenu({ view, query: null })
        }))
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
        if (opening && edge === 'resume') {
          firstInput.current?.focus({ preventScroll: true })
          return
        }
        if (reading && edge !== 'resume') {
          void activate({ edge })
          return
        }
        const editor = crepeRef.current?.editor
        if (readOnly || editor?.status !== EditorStatus.Created) return
        editor.action(ctx => {
          const view = ctx.get(editorViewCtx)
          // ProseMirror scrolls the DOM selection only when the editor owns focus.
          view.focus()
          if (edge && edge !== 'resume') {
            const selection = edge === 'start' ? Selection.atStart(view.state.doc) : Selection.atEnd(view.state.doc)
            view.dispatch(view.state.tr.setSelection(selection).scrollIntoView())
          }
        })
      },
    }), [runAction, readOnly, activate, ensureReady, withEditor, reading, opening, markdown])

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

    const previewImage = useCallback((event: ReactMouseEvent<HTMLDivElement>) => {
      const image = event.target
      if (!(image instanceof HTMLImageElement) || !image.src || image.closest('a')) return
      event.stopPropagation()
      preview(image.src)
    }, [preview])

    const openingShortcut = useCallback((event: ReactKeyboardEvent<HTMLElement>) => {
      if (isComposing(event.nativeEvent) || !hasPrimaryModifier(event.nativeEvent) || event.altKey) return
      if (event.currentTarget instanceof HTMLTextAreaElement && event.currentTarget.value) return
      const { code, shiftKey } = event
      if (!['KeyA', 'KeyZ', 'KeyB', 'KeyI', 'KeyU'].includes(code)) return
      event.preventDefault()
      event.stopPropagation()
      withEditor(editor => {
        if (code === 'KeyZ') editor.action(callCommand(shiftKey ? redoCommand.key : undoCommand.key))
        else if (code === 'KeyA') editor.action(ctx => {
          const view = ctx.get(editorViewCtx)
          view.dispatch(view.state.tr.setSelection(new AllSelection(view.state.doc)))
        })
        else runAction(code === 'KeyB' ? 'bold' : code === 'KeyI' ? 'italic' : 'underline')
      })
    }, [runAction, withEditor])

    const readingKeyDown = useCallback((event: ReactKeyboardEvent<HTMLDivElement>) => {
      if (readOnly || !reading || event.defaultPrevented) return
      if ((event.target as Element).closest('input, textarea, .cn-popover')) return
      if (hasPrimaryModifier(event.nativeEvent)) {
        openingShortcut(event)
        return
      }
      if (event.ctrlKey || event.altKey || event.metaKey) return
      if ((event.target as Element).closest('button, a, [role="checkbox"]')) return
      if (event.key === 'Process' || (event.key.length === 1 && event.key !== ' ')) {
        firstInput.current?.focus({ preventScroll: true })
      }
    }, [readOnly, reading, openingShortcut])

    const readingPaste = useCallback((event: ReactClipboardEvent<HTMLDivElement>) => {
      if (readOnly || !reading || event.defaultPrevented) return
      if ((event.target as Element).closest('input, textarea')) return
      const text = event.clipboardData.getData('text/plain')
      if (!text || !firstInput.current) return
      event.preventDefault()
      firstInput.current.focus({ preventScroll: true })
      firstInput.current.value += text
      openingInput?.record(firstInput.current.value)
      void activate()
    }, [readOnly, reading, openingInput, activate])
    const showReader = opening && readFirst

    return (
      <>
        {!reading && <div
          ref={containerRef}
          hidden={!!showReader}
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
        />}
        {(opening || !openingInput) && (
          <OpeningText field={firstInput} input={readOnly ? undefined : openingInput}
            content={!showReader && initialValueRef.current.length >= previewCharacters ? initialValueRef.current : undefined}
            onType={reading ? () => { void activate() } : undefined} onKeyDown={openingShortcut}
            onCompose={active => {
              composing.current = active
              if (!active) {
                committed.current?.()
                committed.current = undefined
              }
            }} />
        )}
        <CodeBlockStates.Provider value={codeStates.current}>
          {showReader && <ReadingBody host={reader} note={showReader} content={initialValue} onImage={previewImage}
            onEdit={readOnly || !reading ? undefined : activate}
            onKeyDown={readOnly || !reading ? undefined : readingKeyDown}
            onPaste={readOnly || !reading ? undefined : readingPaste} />}
          {!mobile && !reading && <MarkdownTools host={containerRef} editor={crepeRef} readOnly={readOnly} flushVisibleRef={flushToolsRef} />}
        </CodeBlockStates.Provider>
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
