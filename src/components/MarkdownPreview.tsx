import { createElement, memo, useContext, type CSSProperties, type ReactNode } from 'react'
import { isLocalImage } from '../lib/markdownIndex'
import { csvCell, listGutter } from '../lib/markdown'
import { markdownPreview, type MarkdownPreview as Preview, type PreviewNode } from '../lib/markdownPreview'
import { resolveMarkdownImage } from '../lib/notes'
import { BlockActions, StaticCode, type Format } from './MarkdownTools'
import { MarkdownVault } from './previewImageContext'

function plain(node: PreviewNode): string {
  return node.value ?? node.alt ?? node.children?.map(plain).join('') ?? ''
}

interface Props {
  preview: Preview
  path: string
  content: string
  mobile?: boolean
  onToggle?: (offset: number) => void
}

// Reuse the editor's typography and toolbar components. All text, including
// raw HTML other than recognized formatting, stays in React text nodes.
export const MarkdownPreview = memo(function MarkdownPreview({ preview, content, path, mobile, onToggle }: Props) {
  const vault = useContext(MarkdownVault)

  function table(node: PreviewNode) {
    return (
      <table><tbody>{node.children?.map((row, i) => {
        const Cell = i ? 'td' : 'th'
        return <tr key={i}>{row.children?.map((cell, j) => (
          <Cell key={j}><p>{cell.children?.map(render)}</p></Cell>
        ))}</tr>
      })}</tbody></table>
    )
  }

  function read(node: PreviewNode, format?: Format) {
    const full = preview.clipped ? markdownPreview({ title: '', content }, node.offset).blocks[0] : node
    if (!full) return
    if (!format) return full.value
    if (format === 'Markdown') return content.slice(full.offset, full.end)
    if (format === 'CSV') return full.children?.map(row =>
      row.children?.map(cell => csvCell(plain(cell))).join(',')).join('\n')
    return import('react-dom/server').then(({ renderToStaticMarkup }) => renderToStaticMarkup(table(full)))
  }

  function render(node: PreviewNode, key: number): ReactNode {
    const children = () => node.children?.map(render)
    switch (node.type) {
      case 'paragraph': return <p key={key}>{children()}</p>
      case 'text': return node.value
      case 'html': return node.value === '<br />' ? <br key={key} /> : node.value
      case 'heading': return createElement('h' + node.depth, { key }, children())
      case 'strong': return <strong key={key}>{children()}</strong>
      case 'emphasis': return <em key={key}>{children()}</em>
      case 'delete': return <del key={key}>{children()}</del>
      case 'underline': return <u key={key}>{children()}</u>
      case 'inlineCode': return <code key={key}>{node.value}</code>
      case 'blockquote': return <blockquote key={key}>{children()}</blockquote>
      case 'thematicBreak': return <hr key={key} />
      case 'break': return <br key={key} />
      case 'list': {
        const gutter = listGutter(node.start ?? 1, node.children?.length ?? 0)
        return node.start == null
          ? <ul key={key} data-spread={node.spread}>{children()}</ul>
          : <ol key={key} start={node.start} data-spread={node.spread} style={{ '--cn-md-list-gutter': gutter } as CSSProperties}>{children()}</ol>
      }
      case 'listItem': {
        if (node.checked == null) return <li key={key}>{children()}</li>
        const action = node.checked ? '标记为未完成' : '标记为已完成'
        return (
          <li key={key} className="cn-md-task">
            <button type="button" role="checkbox" disabled={!onToggle} aria-checked={node.checked}
              aria-label={mobile ? plain(node) || action : action}
              onMouseDown={event => event.preventDefault()} onClick={() => onToggle?.(node.offset!)} />
            <div>{children()}</div>
          </li>
        )
      }
      case 'link': return <a key={key} href={node.url} title={node.title ?? undefined}
        target="_blank" rel="noreferrer">{children()}</a>
      case 'image': {
        const src = node.url ?? ''
        if (mobile && !isLocalImage(src)) return '〔图片 · ' + (node.alt || '打开全文查看') + '〕'
        return (
          <span key={key} className="cn-md-image">
            <img src={resolveMarkdownImage(src, path, vault) || undefined} alt={node.alt} title={node.title ?? undefined}
              decoding="async" loading="lazy" {...(mobile && {
                tabIndex: 0, role: 'button', 'aria-label': node.alt ? '预览图片 ' + node.alt : '预览图片',
                onKeyDown: event => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    event.currentTarget.click()
                  }
                },
              })} />
          </span>
        )
      }
      case 'code': {
        const language = node.lang || 'Text'
        return (
          <div key={key} className="milkdown-code-block cn-static-code">
            <StaticCode language={language} text={node.value ?? ''} mobile={mobile} read={() => read(node)} />
          </div>
        )
      }
      case 'table': return (
        <div key={key} className="milkdown-table-block">
          {!mobile && <BlockActions code={false} read={format => read(node, format)} />}
          <div className="table-wrapper">{table(node)}</div>
        </div>
      )
      default: return node.value ?? children()
    }
  }

  return (
    <div className="cn-milkdown-host cn-markdown" data-image-click={mobile ? undefined : 'card'}>
      <div className="milkdown"><div className="ProseMirror" contentEditable={false}>
        {preview.blocks.map(render)}
      </div></div>
    </div>
  )
})
