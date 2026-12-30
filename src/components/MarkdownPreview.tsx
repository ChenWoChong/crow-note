import { createElement, memo, useContext, useRef, type CSSProperties, type ReactNode } from 'react'
import { isLocalImage } from '../lib/markdownIndex'
import { csvCell, listGutter } from '../lib/markdown'
import { cachedImageDimensions, forgetImageDimensions, rememberImageDimensions } from '../lib/markdownLayout'
import { largeGroup, markdownPreview, shouldPageDocument, type MarkdownPreview as Preview, type PreviewNode } from '../lib/markdownPreview'
import { resolveMarkdownImage } from '../lib/notes'
import { BlockActions, MarkdownTools, StaticCode, type Format } from './MarkdownTools'
import { CodeBlockStates, MarkdownVault } from './previewImageContext'
import { ReadingBlocks, ReadingRows } from './ReadingBlocks'

function plain(node: PreviewNode): string {
  return node.value ?? node.alt ?? node.children?.map(plain).join('') ?? ''
}

interface Props {
  preview: Preview
  path: string
  content: string
  mobile?: boolean
  reading?: boolean
  onToggle?: (offset: number, button: HTMLButtonElement, task: number) => void
}

// Reuse the editor's typography and toolbar components. All text, including
// raw HTML other than recognized formatting, stays in React text nodes.
export const MarkdownPreview = memo(function MarkdownPreview({ preview, content, path, mobile, reading, onToggle }: Props) {
  const vault = useContext(MarkdownVault)
  const codeStates = useContext(CodeBlockStates)
  const host = useRef<HTMLDivElement>(null)

  const paged = reading && !preview.clipped
  function table(node: PreviewNode, windowed = false) {
    const rows = node.children ?? []
    const renderRows = (group: PreviewNode[], start: number) => group.map((row, i) => {
      const Cell = start + i ? 'td' : 'th'
      return <tr key={i}>{row.children?.map((cell, j) => (
        <Cell key={j} style={{ textAlign: node.align?.[j] ?? undefined }}>
          <p data-block={reading ? cell.block : undefined}>{cell.children?.map(render)}</p>
        </Cell>
      ))}</tr>
    })
    return <table>{windowed && rows.length > largeGroup
      ? <ReadingRows rows={rows} table>{renderRows}</ReadingRows>
      : <tbody>{renderRows(rows, 0)}</tbody>}</table>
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
    const block = reading ? node.block : undefined
    switch (node.type) {
      case 'paragraph': return <p data-block={block} key={key}>{children()}</p>
      case 'text': return node.value
      case 'html': return node.value === '<br />' ? <br key={key} /> : <span key={key} data-type="html">{node.value}</span>
      case 'heading': return createElement('h' + node.depth, { key, 'data-block': block }, children())
      case 'strong': return <strong key={key}>{children()}</strong>
      case 'emphasis': return <em key={key}>{children()}</em>
      case 'delete': return <del key={key}>{children()}</del>
      case 'underline': return <u key={key}>{children()}</u>
      case 'inlineCode': return <code key={key}>{node.value}</code>
      case 'blockquote': return <blockquote key={key}>{paged && node.children && node.children.length > largeGroup
        ? <ReadingBlocks blocks={node.children} render={render} /> : children()}</blockquote>
      case 'thematicBreak': return <hr key={key} />
      case 'break': return <br key={key} />
      case 'list': {
        const items = node.children ?? []
        const gutter = listGutter(node.start ?? 1, items.length)
        const list = (group: PreviewNode[], start: number) => node.start == null
          ? <ul key={key} data-spread={node.spread}>{group.map(render)}</ul>
          : <ol key={key} start={node.start + start} data-spread={node.spread}
              style={{ '--cn-md-list-gutter': gutter } as CSSProperties}>{group.map(render)}</ol>
        return paged && items.length > largeGroup ? <ReadingRows key={key} rows={items}>{list}</ReadingRows> : list(items, 0)
      }
      case 'listItem': {
        if (node.checked == null) return <li key={key}>{children()}</li>
        const action = node.checked ? '标记为未完成' : '标记为已完成'
        return (
          <li key={key} className="cn-md-task">
            <button type="button" role="checkbox" disabled={!onToggle} aria-checked={node.checked}
              aria-label={mobile ? plain(node) || action : action}
              onMouseDown={event => event.preventDefault()} onClick={event => onToggle?.(node.offset!, event.currentTarget, node.task!)} />
            <div>{children()}</div>
          </li>
        )
      }
      case 'link': return <a key={key} href={node.url} title={node.title ?? undefined}
        target="_blank" rel="noreferrer">{children()}</a>
      case 'image': {
        const src = node.url ?? ''
        if (mobile && !isLocalImage(src)) return '〔图片 · ' + (node.alt || '打开全文查看') + '〕'
        const resolved = resolveMarkdownImage(src, path, vault) || undefined
        const dimensions = cachedImageDimensions(resolved)
        return (
          <span key={key} className="cn-md-image">
            <img src={resolved} alt={node.alt} title={node.title ?? undefined}
              width={dimensions?.width} height={dimensions?.height}
              decoding="async" loading="lazy"
              onLoad={event => {
                const img = event.currentTarget
                rememberImageDimensions(resolved, img.naturalWidth, img.naturalHeight)
                if (img.naturalWidth > 0 && img.naturalHeight > 0 &&
                  (!img.hasAttribute('width') || !img.hasAttribute('height') ||
                    img.width !== img.naturalWidth || img.height !== img.naturalHeight)) {
                  img.width = img.naturalWidth
                  img.height = img.naturalHeight
                }
              }}
              onError={event => {
                forgetImageDimensions(resolved)
                event.currentTarget.removeAttribute('width')
                event.currentTarget.removeAttribute('height')
              }}
              {...(mobile && {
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
        const text = node.value ?? ''
        const saved = block != null ? codeStates?.get(block) : undefined
        const nowrap = saved && saved.text === text && !saved.wrap
        const gutter = { '--cn-code-digits': String(node.codeLines).length + 'ch' } as CSSProperties
        return (
          <div key={key} className={'milkdown-code-block cn-static-code' + (paged ? ' cn-code-dormant' : '')}
            data-language={paged ? language : undefined} data-block={block}
            data-nowrap={nowrap ? '' : undefined} style={gutter}>
            {paged ? <pre className="milkdown-code-block-placeholder">{text}</pre> :
              <StaticCode language={language} text={text} ordinal={block} mobile={mobile} read={() => read(node)} />}
          </div>
        )
      }
      case 'table': return (
        <div key={key} className="milkdown-table-block">
          {!mobile && !reading && <BlockActions code={false} read={format => read(node, format)} />}
          <div className="table-wrapper">{table(node, paged)}</div>
          {!mobile && reading && <BlockActions code={false} read={format => read(node, format)} />}
        </div>
      )
      default: return node.value ?? children()
    }
  }

  return (
    <div className="cn-milkdown-host cn-markdown" ref={host} data-image-click={mobile ? undefined : reading ? 'preview' : 'card'}>
      <div className="milkdown"><div className="ProseMirror" contentEditable={false}>
        {paged && shouldPageDocument(content.length, preview.blocks.length)
          ? <ReadingBlocks blocks={preview.blocks} render={render} />
          : preview.blocks.map(render)}
      </div></div>
      {paged && <MarkdownTools host={host} readOnly />}
    </div>
  )
})
