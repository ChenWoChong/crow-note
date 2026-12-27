import { ArrowDown, ArrowUp, Check, ChevronDown, Ellipsis, Redo2, Undo2 } from 'lucide-react'
import { useRef, useState, type RefObject } from 'react'
import { flushSync } from 'react-dom'
import { blocks, clear, codeBlock, divider, files, link, listTools, quote, table, task, textTools, type Tool } from '../components/formatTools'
import type { EditorFormat, NoteEditorHandle } from '../components/NoteMilkdown'
import { IconButton, Sheet } from './Controls'

interface Options {
  editor: RefObject<NoteEditorHandle | null>
  selection?: EditorFormat
  photo: RefObject<HTMLInputElement | null>
  attach: (file: File) => Promise<void>
  busy: boolean
}

const groups = [
  { title: '插入', tools: [...files, link, table, divider, codeBlock] },
  { title: '段落', tools: [task, quote, ...listTools] },
  { title: '文字', tools: [...textTools, clear] },
]

type Panel = '段落样式' | '更多格式' | '插入链接'

// The bar stays on the keyboard. Render its sheets beside the editor so
// neither the viewport scroller nor its selection-preserving mousedown clips them.
export function usePhoneFormat({ editor, selection, photo, attach, busy }: Options) {
  const [panel, setPanel] = useState<Panel | null>(null)
  const file = useRef<HTMLInputElement>(null)
  const close = () => setPanel(null)
  const block = selection?.block ?? '正文'
  const code = Boolean(selection?.inCode)
  const active = (mark?: string) => mark ? !!selection?.marks.includes(mark) : undefined

  const perform = (action: Tool['action']) => {
    if (action === 'link') return setPanel('插入链接')
    // WKWebView needs focus restored within the original tap.
    if (panel) flushSync(close)
    if (action === 'file') return file.current?.click()
    if (action === 'image') return photo.current?.click()
    if (action === 'undo' || action === 'redo') editor.current?.[action]()
    else editor.current?.exec(action)
    editor.current?.focus()
  }

  function tool({ action, icon: Icon, title, mark }: Tool, tile = false) {
    const label = title.split(' (')[0]
    const props = {
      disabled: busy || (code && action !== 'image'),
      'aria-pressed': active(mark),
      onClick: () => perform(action),
    }
    return tile ? (
      <button key={action} {...props}><Icon size={20} aria-hidden />{label}</button>
    ) : <IconButton key={action} label={label} icon={Icon} {...props} />
  }

  const bar = (
    <div className="cn-ios-format" role="group" aria-label="文字格式">
      <div className="cn-ios-format-strip">
        <IconButton label="撤销输入" icon={Undo2} disabled={!selection?.canUndo} onClick={() => perform('undo')} />
        <IconButton label="重做" icon={Redo2} disabled={!selection?.canRedo} onClick={() => perform('redo')} />
        {active('task') && <>
          <IconButton label="上移任务" icon={ArrowUp} disabled={!selection?.canMoveTaskUp} onClick={() => perform('taskUp')} />
          <IconButton label="下移任务" icon={ArrowDown} disabled={!selection?.canMoveTaskDown} onClick={() => perform('taskDown')} />
        </>}
        <button className="cn-ios-block-type" aria-label="段落样式" aria-expanded={panel === '段落样式'}
          onClick={() => setPanel('段落样式')}>
          {block}<ChevronDown size={14} />
        </button>
        {[...textTools, task, link, quote, ...listTools, codeBlock, table, divider, clear].map(item => tool(item))}
      </div>
      <IconButton label="更多格式" icon={Ellipsis} aria-expanded={panel === '更多格式'} onClick={() => setPanel('更多格式')} />
    </div>
  )
  const panels = (
    <>
      <input hidden type="file" ref={file} aria-label="选择附件" disabled={busy} onChange={event => {
        const picked = event.target.files?.[0]
        event.target.value = ''
        if (picked) void attach(picked)
      }} />
      {panel && <Sheet title={panel} close={close}>
        {panel === '段落样式' && blocks.map((action, level) => {
          const name = level ? '标题 ' + level : '正文'
          return (
            <button className="cn-ios-heading-row" key={action} data-level={level} aria-pressed={name === block}
              onClick={() => perform(action)}>
              <span aria-hidden>{level ? 'H' + level : '¶'}</span>{name}{name === block && <Check size={18} />}
            </button>
          )
        })}
        {panel === '更多格式' && groups.map(({ title, tools }) => (
          <section key={title}>
            <h3 className="cn-ios-section">{title}</h3>
            <div className="cn-ios-format-grid">{tools.map(item => tool(item, true))}</div>
          </section>
        ))}
        {panel === '插入链接' && <form className="cn-ios-link-form" onSubmit={event => {
          event.preventDefault()
          const href = String(new FormData(event.currentTarget).get('url')).trim()
          flushSync(close)
          editor.current?.insertLink('', href)
          editor.current?.focus()
        }}>
          <input type="url" name="url" data-initial-focus required pattern="https?://.+" autoCapitalize="none"
            autoCorrect="off" inputMode="url" enterKeyHint="done" placeholder="https://" aria-label="链接地址" />
          <button type="submit" className="cn-ios-primary">插入</button>
        </form>}
      </Sheet>}
    </>
  )
  return { bar, panels, showing: Boolean(panel), pickFile: () => perform('file') }
}
