import { ImagePlus, ListChecks, Plus, SquarePen } from 'lucide-react'
import { useRef } from 'react'
import { blankCard } from '../hooks/useCardDrafts'
import { hasCardContent, stripMarkdownSyntax } from '../lib/notes'
import { IconButton } from './Controls'
import type { Vault } from './device'
import type { Draft } from './useDraft'

export interface Creation {
  initial: Draft
  files?: File[]
}

export function Capture({ vault, open }: { vault: Vault; open: (creation: Creation) => void }) {
  const file = useRef<HTMLInputElement>(null)
  const { drafts, route } = vault
  const current = drafts.current
  // An empty draft can be above a previous draft after an interrupted launch.
  const index = drafts.cards.findIndex(hasCardContent)
  const resume = index >= 0
  const shown = resume ? drafts.cards[index] : current
  const summary = shown.title || stripMarkdownSyntax(shown.content).trim() || '图片'
  const create = (isChecklist = false, files?: File[]) => {
    // Keep the first responder stable through the first keystroke and IME composition.
    const initial = { ...blankCard(route), isChecklist, content: isChecklist ? '- [ ] ' : '' }
    drafts.activate(initial)
    open({ initial, files })
  }

  return (
    <div className="cn-ios-capture" role="group" aria-label="快速记录">
      <button className="cn-ios-compose" aria-label={resume ? '继续草稿' : '新建记事'}
        onClick={() => {
          if (!resume) return create()
          if (index !== 0) drafts.activate(shown)
          open({ initial: drafts.read(0) })
        }}>
        <SquarePen size={21} aria-hidden />
        <span>{resume ? `草稿 · ${summary}` : '记录此刻的想法…'}</span>
      </button>
      {resume && <IconButton label="新建记事" icon={Plus} onClick={() => create()} />}
      <IconButton label="新建清单" icon={ListChecks} onClick={() => create(true)} />
      <IconButton label="从图片新建" icon={ImagePlus} onClick={() => file.current?.click()} />
      <input ref={file} type="file" hidden multiple accept="image/*" onChange={(event) => {
        const files = Array.from(event.target.files ?? [])
        event.target.value = ''
        if (files.length) create(false, files)
      }} />
    </div>
  )
}
