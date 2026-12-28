import { ChevronDown, ExternalLink } from 'lucide-react'
import { memo, useState } from 'react'
import { extractLinks } from '../lib/notes'

export const CardLinks = memo(function CardLinks({ title, content, expanded }: {
  title: string, content: string, expanded?: boolean
}) {
  const [open, setOpen] = useState(false)
  const links = extractLinks(`${title}\n${content}`, Infinity)
  if (!links.length) return null
  return (
    <div className="cn-card-links" onClick={(event) => event.stopPropagation()}>
      {!expanded && (
        <button type="button" className="cn-link-summary" aria-expanded={open} onClick={() => setOpen(!open)}
          title={links.length > 3 ? '显示前 3 个来源，其他网址见正文' : '查看链接来源'}>
          <span>{links.length} 个链接 · {links[0].host}</span>
          <ChevronDown size={13} />
        </button>
      )}
      {(open || expanded) && links.slice(0, 3).map((link) => (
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
