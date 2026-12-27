import { useEffect, useLayoutEffect, useRef, useState, type ReactPortal, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import type { Crepe } from '@milkdown/crepe'
import { editorViewCtx, serializerCtx } from '@milkdown/kit/core'
import { DOMSerializer } from '@milkdown/kit/prose/model'
import { Check, Copy, WrapText, X } from 'lucide-react'
import { usePopover } from '../hooks/usePopover'
import { languageIcon, tableCsv } from '../lib/listMarkdown'
import { codeView, setCodeWrapping } from '../lib/markdownCode'
import { Button } from './ui/button'

type Editor = RefObject<Crepe | null>
type Format = 'Markdown' | 'CSV' | 'HTML'

function LanguageIcon({ button }: { button: HTMLElement }) {
  const [language, setLanguage] = useState(button.textContent)
  useEffect(() => {
    const observer = new MutationObserver(() => setLanguage(button.textContent))
    observer.observe(button, { characterData: true, childList: true, subtree: true })
    return () => observer.disconnect()
  }, [button])
  const icon = languageIcon(language)
  if (!icon) return null
  return (
    <svg aria-hidden="true" className="cn-language-icon" data-language={icon} width="14" height="14">
      <use href={`/markdown/languages.svg#${icon}`} />
    </svg>
  )
}

function tableText(editor: Editor, block: HTMLElement, format: Format) {
  const body = block.querySelector('tbody[data-content-dom]')
  if (!body || !editor.current) return
  return editor.current.editor.action(ctx => {
    const view = ctx.get(editorViewCtx)
    const table = view.state.doc.resolve(view.posAtDOM(body, 0)).parent
    if (table.type.name !== 'table') return
    const { schema } = view.state
    if (format === 'Markdown') return ctx.get(serializerCtx)(schema.topNodeType.create(null, table)).trim()
    if (format === 'CSV') return tableCsv(table)
    // Serialize the document model, never the editor's drag handles or buttons.
    const html = DOMSerializer.fromSchema(schema).serializeNode(table)
    return html instanceof HTMLElement ? html.outerHTML : undefined
  })
}

function BlockActions({ block, editor }: { block: HTMLElement, editor: Editor }) {
  const code = block.classList.contains('milkdown-code-block')
  const owner = useRef<HTMLDivElement>(null)
  const [menu, setMenu] = usePopover<'copy'>(owner)
  const [wrap, setWrap] = useState(!block.hasAttribute('data-nowrap'))
  const [status, setStatus] = useState('')
  const reset = useRef<number>(undefined)
  useEffect(() => () => window.clearTimeout(reset.current), [])

  // The outer node view survives when Crepe releases an off-screen CodeMirror.
  useLayoutEffect(() => {
    if (!code) return
    const view = codeView(block)
    block.toggleAttribute('data-nowrap', !wrap)
    if (view) setCodeWrapping(view, wrap)
  }, [code, block, wrap])

  useLayoutEffect(() => {
    if (!menu) return
    const panel = owner.current?.querySelector<HTMLElement>('.cn-popover')
    const scroll = block.closest('.cn-modal-scroll, .cn-composer-body')
    if (panel && scroll && panel.getBoundingClientRect().top < scroll.getBoundingClientRect().top) {
      panel.style.inset = 'calc(100% + 4px) 0 auto auto'
    }
  }, [block, menu])

  async function copy(format?: Format) {
    setMenu(null)
    try {
      const text = format ? tableText(editor, block, format) : codeView(block)?.state.doc.toString()
      if (text == null) throw new Error('Missing Markdown block')
      if (format === 'HTML' && window.ClipboardItem && navigator.clipboard.write) {
        await navigator.clipboard.write([new ClipboardItem({
          'text/plain': new Blob([text], { type: 'text/plain' }),
          'text/html': new Blob(['<meta charset="utf-8">', text], { type: 'text/html' }),
        })])
      } else await navigator.clipboard.writeText(text)
      setStatus('已复制')
    } catch {
      setStatus('复制失败')
    }
    window.clearTimeout(reset.current)
    reset.current = window.setTimeout(() => setStatus(''), 1200)
  }

  const label = status || (code ? '复制代码' : '复制表格')
  const wrapLabel = wrap ? '关闭自动换行' : '自动换行'
  const Icon = !status ? Copy : status === '已复制' ? Check : X
  return (
    <div className="cn-markdown-actions" ref={owner} contentEditable={false}
      onMouseDown={event => event.preventDefault()} onClick={event => event.stopPropagation()}>
      {code && (
        <Button size="icon-sm" variant="ghost" title={wrapLabel} aria-label={wrapLabel}
          aria-pressed={wrap} onClick={() => setWrap(!wrap)}>
          <WrapText />
        </Button>
      )}
      <Button size="icon-sm" variant="ghost" title={label} aria-label={label}
        aria-expanded={code ? undefined : Boolean(menu)}
        onClick={() => code ? void copy() : setMenu(menu ? null : 'copy')}>
        <Icon />
      </Button>
      {menu && (
        <div className="cn-popover">
          {(['Markdown', 'CSV', 'HTML'] as const).map(format => (
            <button key={format} type="button" className="cn-menu-item" onClick={() => void copy(format)}>
              复制为 {format}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

const hosts = '.milkdown-table-block, .tools-button-group, .language-button'

// Crepe mounts and discards CodeMirror as blocks enter and leave the viewport.
// Portal only into non-editable parts of its node views, outside the Markdown.
export function ListMarkdownTools({ host, editor }: { host: RefObject<HTMLElement | null>, editor: Editor }) {
  const [actions, setActions] = useState<ReactPortal[]>([])
  useEffect(() => {
    const root = host.current
    if (!root) return
    const portals = new Map<Element, ReactPortal>()
    let count = 0
    const sync = () => {
      for (const target of portals.keys()) {
        if (!root.contains(target)) portals.delete(target)
      }
      for (const target of root.querySelectorAll<HTMLElement>(hosts)) {
        if (portals.has(target)) continue
        const block = target.closest<HTMLElement>('.milkdown-code-block') ?? target
        const content = target.matches('.language-button')
          ? <LanguageIcon button={target} />
          : <BlockActions block={block} editor={editor} />
        portals.set(target, createPortal(content, target, ++count))
      }
      setActions([...portals.values()])
    }
    const observer = new MutationObserver(records => {
      for (const { addedNodes, removedNodes } of records) {
        for (const node of [...addedNodes, ...removedNodes]) {
          if (node instanceof Element && (node.matches(hosts) || node.querySelector(hosts))) {
            sync()
            return
          }
        }
      }
    })
    observer.observe(root, { childList: true, subtree: true })
    sync()
    return () => observer.disconnect()
  }, [host, editor])
  return actions
}
