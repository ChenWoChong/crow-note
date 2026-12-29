import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactPortal, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { Combobox } from '@base-ui/react/combobox'
import { Menu } from '@base-ui/react/menu'
import { Popover } from '@base-ui/react/popover'
import type { Crepe } from '@milkdown/crepe'
import { editorViewCtx, serializerCtx } from '@milkdown/kit/core'
import { DOMSerializer } from '@milkdown/kit/prose/model'
import { closeHistory } from '@milkdown/kit/prose/history'
import { Check, ChevronDown, Copy, Maximize, TextCursorInput, Trash2, WrapText, X } from 'lucide-react'
import { languageIcon, tableCsv } from '../lib/markdown'
import { codeView, markdownCodeConfig, setCodeWrapping } from '../lib/markdownCode'
import { isComposing } from '../lib/shortcuts'
import { Button } from './ui/button'
import { Input } from './ui/input'
import { PreviewImage } from './previewImageContext'

type Editor = RefObject<Crepe | null>
type Format = 'Markdown' | 'CSV' | 'HTML'

const plainText = { name: '纯文本', alias: ['纯文本', 'text', 'plain', 'plaintext', 'txt'] }
const languages: { name: string, alias: readonly string[] }[] = [plainText, ...markdownCodeConfig.languages]

function matchingLanguages(query: string) {
  const term = query.trim().toLowerCase()
  if (!term) return languages
  // Enter picks the first result. Prefer exact aliases like ts, sh and sql
  // over earlier partial matches such as TSX, C# and MariaDB SQL.
  return languages.filter(item => item.alias.some(alias => alias.includes(term)))
    .sort((a, b) => Number(b.alias.includes(term)) - Number(a.alias.includes(term)))
}

// Crepe's picker waits for a bubbling window click. Editor clicks can stop
// earlier. Portal both menus outside the scroll pane and dismiss them when
// the trigger leaves the visible part of a document or card.
function useBlockMenu() {
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const closeReason = useRef('none')
  useEffect(() => {
    if (!open || !trigger.current) return
    const dismiss = () => setOpen(false)
    const observer = new IntersectionObserver(entries => {
      if (!entries.at(-1)?.isIntersecting) dismiss()
    })
    observer.observe(trigger.current)
    window.addEventListener('blur', dismiss)
    return () => {
      observer.disconnect()
      window.removeEventListener('blur', dismiss)
    }
  }, [open])
  function onOpenChange(next: boolean, details: { reason: string }) {
    closeReason.current = next ? 'none' : details.reason
    setOpen(next)
  }
  return { open, onOpenChange, trigger, closeReason }
}

function CodeLanguage({ button, editor, readOnly }: {
  button: HTMLElement, editor: Editor, readOnly: boolean
}) {
  const [language, setLanguage] = useState(button.textContent.trim())
  const [query, setQuery] = useState('')
  const results = useMemo(() => matchingLanguages(query), [query])
  const { open, onOpenChange, trigger, closeReason } = useBlockMenu()
  useEffect(() => {
    const observer = new MutationObserver(() => setLanguage(button.textContent.trim()))
    observer.observe(button, { characterData: true, childList: true, subtree: true })
    return () => observer.disconnect()
  }, [button])
  const icon = languageIcon(language)
  const label = (
    <>
      {icon && (
        <svg aria-hidden="true" className="cn-language-icon" data-language={icon} width="14" height="14">
          <use href={`/markdown/languages.svg#${icon}`} />
        </svg>
      )}
      <span>{language}</span>
    </>
  )
  if (readOnly) return <span className="cn-code-language" title={language}>{label}</span>

  function changeLanguage(name: string) {
    const block = button.closest('.milkdown-code-block')
    if (!block?.isConnected) return
    editor.current?.editor.action(ctx => {
      const view = ctx.get(editorViewCtx)
      const pos = view.state.doc.resolve(view.posAtDOM(block, 0))
      if (!view.editable || pos.parent.type.name !== 'code_block') return
      view.dispatch(view.state.tr.setNodeAttribute(pos.before(), 'language', name))
    })
  }

  const current = languages.find(item => item.alias.includes(language.toLowerCase()))
  return (
    <Combobox.Root items={languages} value={current ?? null} autoHighlight modal={false} open={open}
      onOpenChange={onOpenChange}
      itemToStringLabel={item => item.name}
      onInputValueChange={setQuery} filteredItems={results}
      onValueChange={item => { if (item && item !== current) changeLanguage(item === plainText ? '' : item.name) }}>
      <Combobox.Trigger ref={trigger} className="cn-code-language" aria-label={`代码语言，${language}`} title={language}>
        {label}<ChevronDown size={14} />
      </Combobox.Trigger>
      <Combobox.Portal container={button.closest<HTMLElement>('.cn-ios-editor, .cn-ios') ?? undefined}>
        <Combobox.Positioner className="cn-markdown-positioner" align="start" sideOffset={4}>
          <Combobox.Popup className="cn-popover cn-language-picker" aria-label="代码语言"
            finalFocus={() => {
              if (closeReason.current === 'escape-key') return trigger.current
              if (closeReason.current === 'item-press') {
                const block = button.closest<HTMLElement>('.milkdown-code-block')
                return block && codeView(block)?.contentDOM
              }
              // An outside click owns its new focus, even on a toolbar that
              // deliberately prevents default mousedown to keep the selection.
              return false
            }}
            onKeyDown={event => event.stopPropagation()}>
            <Combobox.Input placeholder="搜索语言" aria-label="搜索语言" onKeyDownCapture={event => {
              if (isComposing(event.nativeEvent)) event.stopPropagation()
              else if (event.key === 'Enter' && !event.currentTarget.hasAttribute('aria-activedescendant')) {
                event.preventDefault()
                event.stopPropagation()
              }
            }} />
            <Combobox.Empty>没有匹配的语言</Combobox.Empty>
            <Combobox.List data-scrollbar="">
              {item => (
                <Combobox.Item className="cn-menu-item" key={item.name} value={item}>
                  {item.name}
                  <Combobox.ItemIndicator><Check size={14} /></Combobox.ItemIndicator>
                </Combobox.Item>
              )}
            </Combobox.List>
          </Combobox.Popup>
        </Combobox.Positioner>
      </Combobox.Portal>
    </Combobox.Root>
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
  const { open, onOpenChange, trigger, closeReason } = useBlockMenu()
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

  async function copy(format?: Format) {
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
    <div className="cn-markdown-actions" contentEditable={false}
      onMouseDown={event => { if (code) event.preventDefault() }} onClick={event => event.stopPropagation()}>
      {code ? (
        <>
          <Button size="icon-sm" variant="ghost" title={wrapLabel} aria-label={wrapLabel}
            aria-pressed={wrap} onClick={() => setWrap(!wrap)}>
            <WrapText />
          </Button>
          <Button size="icon-sm" variant="ghost" title={label} aria-label={label} onClick={() => void copy()}>
            <Icon />
          </Button>
        </>
      ) : (
        <Menu.Root modal={false} open={open} onOpenChange={onOpenChange}>
          <Menu.Trigger ref={trigger} render={<Button size="icon-sm" variant="ghost" />}
            title={label} aria-label={label}>
            <Icon />
          </Menu.Trigger>
          <Menu.Portal container={block.closest<HTMLElement>('.cn-ios-editor, .cn-ios') ?? undefined}>
            <Menu.Positioner className="cn-markdown-positioner" align="end" sideOffset={4}>
              <Menu.Popup className="cn-popover cn-table-menu" aria-label="复制表格"
                onFocus={event => {
                  const menu = event.currentTarget
                  if (event.target === menu) menu.querySelector<HTMLElement>('[role="menuitem"]')?.focus({ preventScroll: true })
                }}
                finalFocus={() => ['escape-key', 'item-press'].includes(closeReason.current) && trigger.current}>
                {(['Markdown', 'CSV', 'HTML'] as const).map(format => (
                  <Menu.Item key={format} className="cn-menu-item" onClick={() => void copy(format)}>
                    复制为 {format}
                  </Menu.Item>
                ))}
              </Menu.Popup>
            </Menu.Positioner>
          </Menu.Portal>
        </Menu.Root>
      )}
    </div>
  )
}

function ImageActions({ block, editor }: { block: HTMLElement, editor: Editor }) {
  const preview = useContext(PreviewImage)
  const [open, setOpen] = useState(false)
  const image = block.querySelector('img')!

  function update(description?: { alt: string, title: string }) {
    if (!block.isConnected) return
    editor.current?.editor.action(ctx => {
      const view = ctx.get(editorViewCtx)
      const { state } = view
      const pos = view.posAtDOM(block, 0)
      const node = state.doc.nodeAt(pos)
      if (!view.editable || node?.type !== state.schema.nodes.image) return
      const tr = closeHistory(state.tr)
      const $pos = state.doc.resolve(pos)
      if (description) {
        if (description.alt === node.attrs.alt && description.title === node.attrs.title) return
        tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...description })
      } else if ($pos.depth === 1 && $pos.parent.childCount === 1 && state.doc.childCount > 1) {
        tr.delete($pos.before(), $pos.after())
      } else tr.delete(pos, pos + node.nodeSize)
      view.dispatch(tr)
      view.focus()
    })
  }

  return (
    <span className="cn-image-tools" contentEditable={false} onClick={event => {
      event.preventDefault()
      event.stopPropagation()
    }}>
      <Button size="icon-sm" variant="ghost" title="预览图片" aria-label="预览图片"
        onClick={() => preview(image.src)}><Maximize /></Button>
      <Popover.Root open={open} onOpenChange={setOpen}>
        <Popover.Trigger render={<Button size="icon-sm" variant="ghost" />}
          title="图片说明" aria-label="图片说明"><TextCursorInput /></Popover.Trigger>
        <Popover.Portal>
          <Popover.Positioner className="cn-markdown-positioner" align="end" sideOffset={4}>
            <Popover.Popup className="cn-popover cn-image-details" aria-label="图片说明"
              onClick={event => event.stopPropagation()}>
              <form onSubmit={event => {
                event.preventDefault()
                const data = new FormData(event.currentTarget)
                setOpen(false)
                update({ alt: String(data.get('alt')), title: String(data.get('title')) })
              }}>
                <label>替代文字<Input name="alt" defaultValue={image.alt} autoFocus /></label>
                <label>图片标题<Input name="title" defaultValue={image.title} placeholder="可选" /></label>
                <Button size="sm" type="submit">完成</Button>
              </form>
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
      <Button size="icon-sm" variant="ghost" title="移除图片" aria-label="移除图片"
        onClick={() => update()}><Trash2 /></Button>
    </span>
  )
}

const hosts = '.milkdown-table-block, .tools-button-group, .cn-md-image'

// Crepe mounts and discards CodeMirror as blocks enter and leave the viewport.
// Portal only into non-editable parts of its node views, outside the Markdown.
export function MarkdownTools({ host, editor, readOnly }: {
  host: RefObject<HTMLElement | null>, editor: Editor, readOnly: boolean
}) {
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
        if (target.classList.contains('cn-md-image')) {
          if (!readOnly) portals.set(target, createPortal(<ImageActions block={target} editor={editor} />, target, ++count))
          continue
        }
        const block = target.closest<HTMLElement>('.milkdown-code-block') ?? target
        const toolbar = target.closest('.tools') ?? target
        const language = toolbar.querySelector<HTMLElement>(':scope > .language-button')
        portals.set(target, createPortal(<>
          {language && <CodeLanguage button={language} editor={editor} readOnly={readOnly} />}
          <BlockActions block={block} editor={editor} />
        </>, toolbar, ++count))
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
  }, [host, editor, readOnly])
  return actions
}
