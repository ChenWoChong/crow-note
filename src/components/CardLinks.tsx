import { ChevronDown, ExternalLink } from 'lucide-react'
import { memo, useState } from 'react'
import type { MarkdownPreview } from '../lib/markdownPreview'

export const CardLinks = memo(function CardLinks({ preview }: { preview?: MarkdownPreview }) {
  const [open, setOpen] = useState(false)
  if (!preview?.linkCount) return null
  const { links, linkCount } = preview
  return (
    <div className="cn-card-links" onClick={(event) => event.stopPropagation()}>
        <button type="button" className="cn-link-summary" aria-expanded={open} onClick={() => setOpen(!open)}
          title={linkCount > 3 ? '显示前 3 个来源，其他网址见正文' : '查看链接来源'}>
          <span>{linkCount} 个链接 · {links[0].host}</span>
          <ChevronDown size={13} />
        </button>
      {open && links.map((link) => (
        <a
          key={link.url}
          href={link.url}
          target="_blank"
          rel="noreferrer"
          className="cn-link-preview"
          title={link.url}
        >
          <div className="cn-link-preview-text">
            <div className="cn-link-preview-host">{link.host}</div>
            <div className="cn-link-preview-url">{link.display}</div>
          </div>
          <ExternalLink size={13} className="cn-link-preview-icon" />
        </a>
      ))}
    </div>
  )
})
