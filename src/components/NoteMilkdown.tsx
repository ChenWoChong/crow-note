import { Crepe } from '@milkdown/crepe'
import '@milkdown/crepe/theme/common/style.css'
import { setCodeMirrorTheme } from '@milkdown/crepe/feature/code-mirror'
import {
  editorViewCtx,
  remarkStringifyOptionsCtx,
} from '@milkdown/kit/core'
import { redoCommand, undoCommand } from '@milkdown/kit/plugin/history'
import {
  liftListItemCommand,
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
import { toggleStrikethroughCommand } from '@milkdown/kit/preset/gfm'
import type { Node as ProseNode } from '@milkdown/kit/prose/model'
import { toggleMark } from '@milkdown/kit/prose/commands'
import { $command, $markSchema, $remark, callCommand } from '@milkdown/kit/utils'
import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react'
import { hasPrimaryModifier, isComposing } from '../lib/shortcuts'

export type NoteFormatAction =
  | 'h1'
  | 'h2'
  | 'paragraph'
  | 'bold'
  | 'italic'
  | 'underline'
  | 'strike'
  | 'code'
  | 'bullet'
  | 'ordered'
  | 'quote'
  | 'indent'
  | 'outdent'
  | 'clearFormat'

export interface NoteEditorHandle {
  exec: (action: NoteFormatAction) => void
  undo: () => void
  redo: () => void
  focus: () => void
  readMarkdown: () => string
}

interface NoteMilkdownProps {
  initialValue: string
  placeholder?: string
  autoFocus?: boolean
  readOnly?: boolean
  onChange: (markdown: string) => void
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

export const NoteMilkdown = forwardRef<NoteEditorHandle, NoteMilkdownProps>(
  function NoteMilkdown(
    {
      initialValue,
      placeholder = '添加记事...',
      autoFocus = false,
      readOnly = false,
      onChange,
    },
    ref,
  ) {
    const containerRef = useRef<HTMLDivElement>(null)
    const crepeRef = useRef<Crepe | null>(null)
    const onChangeRef = useRef(onChange)
    const initialValueRef = useRef(initialValue)
    const initialDocRef = useRef<ProseNode | null>(null)

    useEffect(() => {
      onChangeRef.current = onChange
    }, [onChange])

    const runAction = (action: NoteFormatAction) => {
      const crepe = crepeRef.current
      if (!crepe) return
      try {
        switch (action) {
          case 'h1':
            crepe.editor.action(callCommand(wrapInHeadingCommand.key, 1))
            break
          case 'h2':
            crepe.editor.action(callCommand(wrapInHeadingCommand.key, 2))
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
    }

    useEffect(() => {
      const root = containerRef.current
      if (!root) return

      let disposed = false
      const crepe = new Crepe({
        root,
        defaultValue: initialValueRef.current,
        features: {
          [Crepe.Feature.BlockEdit]: false,
          [Crepe.Feature.TopBar]: false,
          [Crepe.Feature.Latex]: false,
        },
        featureConfigs: {
          [Crepe.Feature.CodeMirror]: {
            searchPlaceholder: '搜索语言',
            noResultText: '未找到语言',
            copyText: '复制代码',
          },
          [Crepe.Feature.Placeholder]: {
            text: placeholder,
            mode: 'doc',
          },
        },
      })

      crepe.editor
        .config((ctx) => {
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

      crepe.setReadonly(readOnly)

      crepe.on((listener) => {
        listener.markdownUpdated((_ctx, markdown, prevMarkdown) => {
          if (!disposed && markdown !== prevMarkdown) {
            onChangeRef.current(markdown)
          }
        })
      })

      crepeRef.current = crepe

      const initialFocus = document.activeElement
      let created = false
      // A StrictMode mount can be disposed before the asynchronous editor is ready.
      queueMicrotask(async () => {
        if (disposed) return
        await crepe.create()
        if (disposed) {
          await crepe.destroy()
          return
        }
        created = true
        // Crepe ships with a dark-only syntax theme. Use the default light highlighter on light surfaces.
        if (document.documentElement.dataset.theme !== 'dark') crepe.editor.action(setCodeMirrorTheme([]))
        const view = crepe.editor.action((ctx) => ctx.get(editorViewCtx))
        initialDocRef.current = view.state.doc
        view.dom.setAttribute('aria-label', '记事正文')
        if (autoFocus && !readOnly && (document.activeElement === initialFocus || document.activeElement === document.body)) {
          view.focus()
          root.closest('.cn-composer-wrap')?.scrollIntoView({ block: 'nearest' })
        }
      })

      return () => {
        disposed = true
        crepeRef.current = null
        initialDocRef.current = null
        if (created) void crepe.destroy()
      }
    }, [autoFocus, placeholder, readOnly])

    useImperativeHandle(ref, () => ({
      exec: runAction,
      readMarkdown() {
        // Milkdown delays markdownUpdated by 200 ms. Read the live document at commit boundaries.
        const crepe = crepeRef.current
        const initial = initialDocRef.current
        if (!crepe || !initial) return initialValueRef.current
        const doc = crepe.editor.action((ctx) => ctx.get(editorViewCtx).state.doc)
        return doc.eq(initial) ? initialValueRef.current : crepe.getMarkdown()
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
        if (initialDocRef.current) crepeRef.current?.editor.action((ctx) => ctx.get(editorViewCtx).focus())
      },
    }))

    const handleKeyDownCapture = (event: ReactKeyboardEvent<HTMLDivElement>) => {
      if (readOnly || isComposing(event.nativeEvent) || !hasPrimaryModifier(event.nativeEvent)) return

      const code = event.code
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
      <div
        ref={containerRef}
        className="cn-milkdown-host"
        onKeyDownCapture={handleKeyDownCapture}
      />
    )
  },
)
