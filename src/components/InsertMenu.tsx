import type { EditorView } from '@milkdown/kit/prose/view'
import { useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Search } from 'lucide-react'
import { isComposing } from '../lib/shortcuts'
import { insertOptions, type Tool } from './formatTools'
import { Button } from './ui/button'
import { Input } from './ui/input'

export function InsertMenu({ slash, inCode, run }: {
  slash?: string
  inCode?: boolean
  run: (action: Tool['action']) => void
}) {
  const [input, setInput] = useState('')
  const [index, setIndex] = useState(0)
  const options = insertOptions(slash ?? input, inCode)
  const list = useRef<HTMLDivElement>(null)
  const id = useId()
  const current = Math.min(index, options.length - 1)

  useLayoutEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (isComposing(event) || event.defaultPrevented || event.altKey || event.metaKey || event.ctrlKey ||
        event.shiftKey || !options.length) return
      if (slash === undefined && !list.current?.parentElement?.contains(event.target as Node)) return
      const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
      if (!step && event.key !== 'Enter') return
      event.preventDefault()
      event.stopPropagation()
      if (!step) return run(options[current].action)
      const next = (current + step + options.length) % options.length
      setIndex(next)
      list.current?.children[next]?.scrollIntoView({ block: 'nearest' })
    }
    document.addEventListener('keydown', keydown, true)
    return () => document.removeEventListener('keydown', keydown, true)
  })

  return (
    <>
      {slash === undefined && <div className="cn-insert-search">
        <Search size={15} />
        <Input type="search" autoFocus aria-label="搜索插入内容" placeholder="搜索插入内容" value={input}
          aria-controls={id} aria-activedescendant={current >= 0 ? id + current : undefined}
          onChange={event => { setInput(event.target.value); setIndex(0) }} />
      </div>}
      <div className="cn-insert-options" data-scrollbar="" id={id} ref={list} role={slash === undefined ? undefined : 'listbox'}
        aria-label={slash === undefined ? undefined : '快捷插入'}>
        {options.map(({ title, icon: Icon, action, aliases }, i) => (
          <button type="button" className="cn-menu-item" key={action} id={id + i} tabIndex={-1}
            role={slash === undefined ? undefined : 'option'} aria-label={title}
            aria-selected={slash === undefined ? undefined : i === current} data-active={i === current}
            onMouseMove={() => setIndex(i)} onMouseDown={event => event.preventDefault()} onClick={() => run(action)}>
            <Icon size={16} />{title}<span aria-hidden>/{aliases.split(' ')[0]}</span>
          </button>
        ))}
        {!options.length && <div className="cn-popover-title">没有匹配的内容</div>}
      </div>
    </>
  )
}

export type CaretMenu = { view: EditorView, query: string | null }

export function CaretPopover({ menu, run, close }: {
  menu: CaretMenu
  run: (action: Tool['action']) => void
  close: () => void
}) {
  const { view, query } = menu
  const panel = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const popup = panel.current
    if (!popup || view.isDestroyed) return
    const place = () => {
      if (view.isDestroyed) return
      const caret = view.coordsAtPos(view.state.selection.from)
      const above = caret.top > innerHeight - caret.bottom
      const space = above ? caret.top : innerHeight - caret.bottom
      popup.style.maxHeight = Math.max(100, space - 18) + 'px'
      popup.style.left = Math.max(8, Math.min(caret.left, innerWidth - popup.offsetWidth - 8)) + 'px'
      popup.style.top = (above ? caret.top - popup.offsetHeight - 6 : caret.bottom + 6) + 'px'
    }
    const outside = (e: Event) => { if (!popup.contains(e.target as Node)) close() }
    const focus = (e: FocusEvent) => {
      if (query === null || !view.dom.contains(e.target as Node)) outside(e)
    }
    const escape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || isComposing(e)) return
      e.preventDefault()
      e.stopPropagation()
      close()
      view.focus()
    }
    place()
    window.addEventListener('resize', place)
    window.addEventListener('blur', close)
    document.addEventListener('focusin', focus)
    document.addEventListener('scroll', place, true)
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('keydown', escape, true)
    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('blur', close)
      document.removeEventListener('focusin', focus)
      document.removeEventListener('scroll', place, true)
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('keydown', escape, true)
    }
  }, [close, view, query])

  return createPortal(
    <div className="cn-popover cn-caret-menu" data-scrollbar="" ref={panel} onClick={event => event.stopPropagation()}>
      {query !== null ? <InsertMenu key={query} slash={query} run={run} /> : (
        <form onSubmit={event => {
          event.preventDefault()
          const values = new FormData(event.currentTarget)
          const href = String(values.get('url')).trim()
          const label = String(values.get('label') ?? '').trim()
          const { schema, tr, selection } = view.state
          const mark = schema.marks.link.create({ href })
          if (!selection.empty) tr.addMark(selection.from, selection.to, mark)
          else tr.replaceSelectionWith(schema.text(label || href, [mark]), false)
          view.dispatch(tr.scrollIntoView())
          close()
          view.focus()
        }}>
          <Input type="url" name="url" autoFocus required placeholder="https://" aria-label="链接地址"
            pattern="https?://.+" title="输入 http 或 https 链接" />
          {view.state.selection.empty && <Input name="label" aria-label="链接文字" placeholder="链接文字（可选）" />}
          <Button size="sm" type="submit">插入</Button>
        </form>
      )}
    </div>, document.body,
  )
}
