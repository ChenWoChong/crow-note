import { remarkCtx } from '@milkdown/kit/core'
import { Fragment, memo, useMemo, type ReactNode } from 'react'
import { highlight } from './highlight'

// Reuse Milkdown's CommonMark parser without mounting another editor per card.
// Render only known nodes. HTML and URLs never become executable markup.
const parser = remarkCtx.create(new Map()).get()()
type Block = ReturnType<typeof parser.parse>['children'][number]

function render(nodes: Block[], query: string): ReactNode {
  let underline = false
  return nodes.map((node, i) => {
    if (node.type === 'html' && /^<\/?u>$/i.test(node.value)) {
      underline = node.value.length === 3
      return null
    }
    const children = 'children' in node ? render(node.children, query) : null
    const value = 'value' in node ? highlight(node.value, query) : null
    const inline = () => {
      switch (node.type) {
        case 'text': case 'html': return value
        case 'break': return <br />
        case 'strong': return <strong>{children}</strong>
        case 'emphasis': return <em>{children}</em>
        case 'inlineCode': return <code>{value}</code>
        case 'code': return <pre><code>{value}</code></pre>
        case 'list': return node.ordered ? <ol start={node.start ?? 1}>{children}</ol> : <ul>{children}</ul>
        case 'listItem': return <li>{children}</li>
        case 'blockquote': return <blockquote>{children}</blockquote>
        case 'heading': return <p><strong>{children}</strong></p>
        case 'paragraph': return <p>{children}</p>
        case 'thematicBreak': return <hr />
        case 'link': case 'linkReference': return <span className="cn-ios-link">{children}</span>
        case 'image': case 'imageReference': return <span>〔{node.alt || '图片'}〕</span>
        default: return children ?? value
      }
    }
    return <Fragment key={i}>{underline ? <u>{inline()}</u> : inline()}</Fragment>
  })
}

export default memo(function RichBody({ markdown, query }: { markdown: string; query: string }) {
  const nodes = useMemo(() => parser.parse(markdown).children, [markdown])
  return render(nodes, query)
})
