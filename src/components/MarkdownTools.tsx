import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactPortal, type RefObject } from 'react'
import { createPortal, flushSync } from 'react-dom'
import { Combobox } from '@base-ui/react/combobox'
import { Menu } from '@base-ui/react/menu'
import { Popover } from '@base-ui/react/popover'
import type { Crepe } from '@milkdown/crepe'
import { editorViewCtx, serializerCtx } from '@milkdown/kit/core'
import { DOMSerializer } from '@milkdown/kit/prose/model'
import { closeHistory } from '@milkdown/kit/prose/history'
import { Check, ChevronDown, Copy, Maximize, TextCursorInput, Trash2, WrapText, X } from 'lucide-react'
import { languageIcon, tableCsv } from '../lib/markdown'
import { cachedCodeTokens, codeTokens, codeView, markdownCodeConfig, setCodeWrapping, type CodeTokenLines } from '../lib/markdownCode'
import { isComposing } from '../lib/shortcuts'
import { Button } from './ui/button'
import { Input } from './ui/input'
import { CodeBlockStates, PreviewImage } from './previewImageContext'
import { ReadingPage } from './ReadingBlocks'

type Editor = RefObject<Crepe | null>
export type Format = 'Markdown' | 'CSV' | 'HTML'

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

function LanguageLabel({ language }: { language: string }) {
  const icon = languageIcon(language)
  return (
    <>
      {icon && (
        <svg aria-hidden="true" className="cn-language-icon" data-language={icon} width="14" height="14">
          <use href={`/markdown/languages.svg#${icon}`} />
        </svg>
      )}
      <span>{language}</span>
    </>
  )
}

function CodeLanguage({ block, editor, readOnly }: {
  block: HTMLElement, editor: Editor, readOnly: boolean
}) {
  const button = block.querySelector<HTMLElement>('.tools > .language-button')
  const [language, setLanguage] = useState(block.dataset.language ?? button?.textContent.trim() ?? 'Text')
  const [query, setQuery] = useState('')
  const results = useMemo(() => matchingLanguages(query), [query])
  const { open, onOpenChange, trigger, closeReason } = useBlockMenu()
  useEffect(() => {
    if (!button) return
    const observer = new MutationObserver(() => setLanguage(button.textContent.trim()))
    observer.observe(button, { characterData: true, childList: true, subtree: true })
    return () => observer.disconnect()
  }, [button])
  const label = <LanguageLabel language={language} />
  if (readOnly) return <span className="cn-code-language" title={language}>{label}</span>

  function changeLanguage(name: string) {
    if (!block.isConnected) return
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
      <Combobox.Portal container={block.closest<HTMLElement>('.cn-ios-editor, .cn-ios') ?? undefined}>
        <Combobox.Positioner className="cn-markdown-positioner" align="start" sideOffset={4}>
          <Combobox.Popup className="cn-popover cn-language-picker" aria-label="代码语言"
            finalFocus={() => {
              if (closeReason.current === 'escape-key') return trigger.current
              if (closeReason.current === 'item-press') {
                return codeView(block)?.contentDOM ?? trigger.current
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

function CodeRows({ language, text }: { language: string, text: string }) {
  const sync = useMemo(() => cachedCodeTokens(language, text), [language, text])
  const [loaded, setLoaded] = useState<{ language: string, text: string, lines?: CodeTokenLines }>()
  const tokens = sync ?? (loaded?.language === language && loaded.text === text ? loaded.lines : undefined)
  useEffect(() => {
    if (sync) return
    let current = true
    void codeTokens(language, text).then(lines => {
      if (current) setLoaded({ language, text, lines })
    }, () => {}) // The original text is readable even if an optional grammar fails to load.
    return () => { current = false }
  }, [language, text, sync])
  return text.split('\n').map((line, i) => (
    <div className="cm-line" key={i}>{tokens?.[i]?.map(({ text, style }, j) =>
      style ? <span className={style} key={j}>{text}</span> : text) ?? line}</div>
  ))
}

function CodeLines({ language, text }: { language: string, text: string }) {
  const lines = text.split('\n')
  if (lines.length <= 160) return <CodeRows language={language} text={text} />
  const groups = []
  let start = 0
  for (let i = 0; i < lines.length; i += 24) {
    const rows = lines.slice(i, i + 24)
    const part = rows.join('\n')
    const offset = start
    groups.push(<ReadingPage key={i} estimate={rows.length * 21} initial={i < 48}>
      {() => <div data-code-start={offset} style={{ counterSet: 'line ' + i }}>
        <CodeRows language={language} text={part} />
      </div>}
    </ReadingPage>)
    start += part.length + 1
  }
  return groups
}

export function StaticCode({ language, text, block, ordinal, editor, readOnly, mobile, read }: {
  language: string, text: string, block?: HTMLElement, ordinal?: number, editor?: Editor, readOnly?: boolean, mobile?: boolean
  read: () => string | undefined | Promise<string | undefined>
}) {
  const states = useContext(CodeBlockStates)
  const scrollerRef = useRef<HTMLDivElement>(null)
  const restoredRef = useRef(false)
  const blockIndex = ordinal ?? (block?.dataset.block != null ? Number(block.dataset.block) : NaN)

  useLayoutEffect(() => {
    const scroller = scrollerRef.current
    if (!scroller || !states || !Number.isFinite(blockIndex)) {
      restoredRef.current = true
      return
    }
    const saved = states.get(blockIndex)
    if (saved && saved.text === text && saved.scrollLeft > 0) {
      scroller.scrollLeft = saved.scrollLeft
    }
    restoredRef.current = true
    return () => {
      if (!scroller.isConnected) return
      const target = block ?? scroller.closest<HTMLElement>('.milkdown-code-block')
      const wrap = !target?.hasAttribute('data-nowrap')
      const scrollLeft = scroller.scrollLeft
      if (!wrap || scrollLeft > 0) states.set(blockIndex, { wrap, scrollLeft, text })
    }
  }, [states, blockIndex, text, block])

  return <>
    <div className="tools">
      {editor && block ? <CodeLanguage block={block} editor={editor} readOnly={!!readOnly} /> :
        <span className="cn-code-language" title={language}><LanguageLabel language={language} /></span>}
      {!mobile && <BlockActions block={block} code text={text} ordinal={Number.isFinite(blockIndex) ? blockIndex : undefined} read={read} />}
    </div>
    <div className="cm-scroller" ref={scrollerRef} onScroll={event => {
      if (!restoredRef.current || !states || !Number.isFinite(blockIndex)) return
      const target = block ?? event.currentTarget.closest<HTMLElement>('.milkdown-code-block')
      const wrap = !target?.hasAttribute('data-nowrap')
      const scrollLeft = event.currentTarget.scrollLeft
      if (wrap && scrollLeft <= 0) states.delete(blockIndex)
      else states.set(blockIndex, { wrap, scrollLeft, text })
    }}><div className="cm-content">
      <CodeLines key={language + text} language={language} text={text} />
    </div></div>
  </>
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

export function BlockActions({ block, code, text, ordinal, read }: {
  block?: HTMLElement
  code: boolean
  text?: string
  ordinal?: number
  read: (format?: Format) => string | undefined | Promise<string | undefined>
}) {
  const states = useContext(CodeBlockStates)
  const actions = useRef<HTMLDivElement>(null)
  const { open, onOpenChange, trigger, closeReason } = useBlockMenu()
  const [wrap, setWrap] = useState(!block?.hasAttribute('data-nowrap'))
  const [status, setStatus] = useState('')
  const reset = useRef<number>(undefined)
  useEffect(() => () => window.clearTimeout(reset.current), [])

  // The outer node view survives when Crepe releases an off-screen CodeMirror.
  useLayoutEffect(() => {
    if (!code) return
    const target = block ?? actions.current?.closest<HTMLElement>('.milkdown-code-block')
    const view = block && codeView(block)
    target?.toggleAttribute('data-nowrap', !wrap)
    if (view) setCodeWrapping(view, wrap)
  }, [code, block, wrap])

  function toggleWrap() {
    const next = !wrap
    setWrap(next)
    if (!code || !states) return
    const target = block ?? actions.current?.closest<HTMLElement>('.milkdown-code-block')
    const index = ordinal ?? (target?.dataset.block != null ? Number(target.dataset.block) : NaN)
    if (!Number.isFinite(index)) return
    const view = block && codeView(block)
    const scrollLeft = next ? 0 : (view ? view.scrollDOM.scrollLeft : target?.querySelector<HTMLElement>('.cm-scroller')?.scrollLeft ?? states.get(index)?.scrollLeft ?? 0)
    const content = text ?? view?.state.doc.toString() ?? target?.querySelector('pre')?.textContent ?? states.get(index)?.text
    if (next && scrollLeft <= 0) states.delete(index)
    else if (content != null) states.set(index, { wrap: next, scrollLeft, text: content })
  }

  async function copy(format?: Format) {
    try {
      const text = await read(format)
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
    <div className="cn-markdown-actions" ref={actions} contentEditable={false}
      onMouseDown={event => { if (code) event.preventDefault() }} onClick={event => event.stopPropagation()}>
      {code ? (
        <>
          <Button size="icon-sm" variant="ghost" title={wrapLabel} aria-label={wrapLabel}
            aria-pressed={wrap} onClick={toggleWrap}>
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
          <Menu.Portal container={block?.closest<HTMLElement>('.cn-ios-editor, .cn-ios') ?? undefined}>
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
  const [small, setSmall] = useState(false)

  // Keep tools out of the centre of a small image. WebKit can resize
  // the paper if an observer directly moves the tools during layout.
  useEffect(() => {
    const size = new ResizeObserver(([{ contentRect }]) => {
      setSmall(contentRect.width < 100 || contentRect.height < 80)
    })
    size.observe(image)
    return () => size.disconnect()
  }, [image])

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
    <span className="cn-image-tools" data-small={small || undefined} contentEditable={false} onClick={event => {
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

const hosts = '.milkdown-table-block, .tools-button-group, .cn-md-image, .cn-code-dormant'

// Crepe mounts and discards CodeMirror as blocks enter and leave the viewport.
// Portal only into non-editable parts of its node views, outside the Markdown.
export function MarkdownTools({ host, editor, readOnly, flushVisibleRef }: {
  host: RefObject<HTMLElement | null>
  editor?: Editor
  readOnly: boolean
  flushVisibleRef?: RefObject<(() => void) | null>
}) {
  const [actions, setActions] = useState<(ReactPortal | null)[]>([])
  useEffect(() => {
    const root = host.current
    if (!root) return
    const portals = new Map<Element, ReactPortal | null>()
    let count = 0
    // A plain pre has the same line breaks as the enhanced block. Avoid
    // building hundreds of syntax spans for code that just passes through.
    const pane = root.closest('[data-scrollbar]')
    const nearby = new Set<HTMLElement>()
    let timer: number | undefined
    const enhance = () => {
      timer = undefined
      if (!nearby.size) return
      for (const target of nearby) {
        visible.unobserve(target)
        if (!root.contains(target)) continue
        const text = target.querySelector('pre')!.textContent
        portals.set(target, createPortal(
          <StaticCode block={target} editor={editor} readOnly={readOnly}
            language={target.dataset.language!} text={text} read={() => text} />, target, ++count))
      }
      nearby.clear()
      setActions([...portals.values()])
    }
    const scrolling = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(enhance, 80)
    }
    const visible = new IntersectionObserver(entries => {
      for (const { target, isIntersecting } of entries) {
        if (!(target instanceof HTMLElement) || portals.get(target) !== null) continue
        if (isIntersecting) nearby.add(target)
        else nearby.delete(target)
      }
      if (timer === undefined) enhance()
    }, { root: pane, rootMargin: '360px' })
    const sync = () => {
      for (const target of portals.keys()) {
        if (root.contains(target)) continue
        visible.unobserve(target)
        portals.delete(target)
      }
      for (const target of root.querySelectorAll<HTMLElement>(editor ? hosts : '.cn-code-dormant')) {
        if (portals.has(target)) continue
        if (target.classList.contains('cn-code-dormant')) {
          portals.set(target, null)
          visible.observe(target)
          continue
        }
        if (!editor) continue
        if (target.classList.contains('cn-md-image')) {
          if (!readOnly) portals.set(target, createPortal(<ImageActions block={target} editor={editor} />, target, ++count))
          continue
        }
        const block = target.closest<HTMLElement>('.milkdown-code-block') ?? target
        const toolbar = target.closest('.tools') ?? target
        const code = block.classList.contains('milkdown-code-block')
        portals.set(target, createPortal(<>
          {code && <CodeLanguage block={block} editor={editor} readOnly={readOnly} />}
          <BlockActions block={block} code={code}
            read={format => format ? tableText(editor, block, format) : codeView(block)?.state.doc.toString()} />
        </>, toolbar, ++count))
      }
      setActions([...portals.values()])
    }
    const flushVisible = () => {
      window.clearTimeout(timer)
      timer = undefined
      flushSync(() => {
        sync()
        const frame = pane?.getBoundingClientRect()
        for (const [target, portal] of portals) {
          if (portal !== null || !root.contains(target) || !(target instanceof HTMLElement)) continue
          if (!frame) {
            nearby.add(target)
            continue
          }
          const rect = target.getBoundingClientRect()
          if (rect.bottom >= frame.top - 360 && rect.top <= frame.bottom + 360) nearby.add(target)
        }
        enhance()
      })
    }
    if (flushVisibleRef) flushVisibleRef.current = flushVisible
    const observer = new MutationObserver(records => {
      for (const { target, addedNodes, removedNodes } of records) {
        if (target instanceof Element && target.closest('.cn-code-dormant')) continue
        for (const node of [...addedNodes, ...removedNodes]) {
          if (node instanceof Element && (node.matches(hosts) || node.querySelector(hosts))) {
            sync()
            return
          }
        }
      }
    })
    observer.observe(root, { childList: true, subtree: true })
    pane?.addEventListener('scroll', scrolling, { passive: true })
    sync()
    return () => {
      if (flushVisibleRef) flushVisibleRef.current = null
      pane?.removeEventListener('scroll', scrolling)
      window.clearTimeout(timer)
      observer.disconnect()
      visible.disconnect()
    }
  }, [host, editor, readOnly, flushVisibleRef])
  return actions
}
