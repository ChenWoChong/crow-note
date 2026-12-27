import { ExternalLink } from 'lucide-react'
import { memo } from 'react'
import { extractLinks } from '../lib/notes'

export const CardLinks = memo(function CardLinks({ title, content }: { title: string, content: string }) {
  const links = extractLinks(`${title}\n${content}`)
  if (!links.length) return null
  return (
    <div className="cn-card-links" onClick={(event) => event.stopPropagation()}>
      {links.map((link) => (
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
