import { Check, FileText, ListChecks, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { documentLength } from '../lib/documentText'
import { getNoteSurface, hasCardContent, stripMarkdownSyntax } from '../lib/notes'
import { captureActions, type CaptureProps } from './captureActions'
import { IconButton, Sheet } from './Controls'
import type { Draft } from './useDraft'

function summary(card: Draft) {
  return (card.title.trim() || stripMarkdownSyntax(card.content.slice(0, 256)).replace(/\s+/g, ' ') ||
    (card.images.length ? '图片' : '无标题草稿')).slice(0, 80)
}

export function DraftShelf({ vault, open, close, reset }: CaptureProps & { close: () => void; reset: () => void }) {
  const { drafts } = vault
  const { create } = captureActions({ vault, open })
  const [pending, setPending] = useState<number | null>(null)
  const candidate = drafts.cards.find(card => card.draftPosition === pending)
  const cards = drafts.cards.filter(hasCardContent)
  return (
    <>
      <Sheet title="草稿" close={close} action={<IconButton label="新建笔记" icon={Plus} onClick={() => create()} />}>
        {cards.map(card => {
          const name = summary(card)
          const current = card === drafts.current
          const Icon = card.isChecklist ? ListChecks : FileText
          return (
            <div key={card.draftPosition} className="cn-ios-draft-row" data-current={current}>
              <button aria-label={'继续编辑 ' + name} aria-current={current ? 'true' : undefined} onClick={() => {
                if (!current) drafts.activate(card)
                open({ initial: drafts.read(0) })
              }}>
                <i style={{ backgroundColor: getNoteSurface(card.color) }}><Icon size={18} /></i>
                <span>
                  <strong>{name}</strong>
                  <small>{documentLength(card.content)} 字{card.images.length > 0 && ' · ' + card.images.length + ' 张图片'}
                    {card.labels.length > 0 && ' · ' + card.labels.join('、')}</small>
                </span>
                {current && <Check size={18} aria-hidden />}
              </button>
              <IconButton label={'放弃 ' + name} icon={Trash2} onClick={() => setPending(card.draftPosition ?? null)} />
            </div>
          )
        })}
      </Sheet>
      {candidate && <ConfirmDialog destructive title="放弃这份草稿？"
        message={'「' + summary(candidate) + '」将被移除，其他草稿和已保存的笔记不会改变。'}
        confirmLabel="放弃草稿" onCancel={() => setPending(null)} onConfirm={() => {
          const index = drafts.cards.indexOf(candidate)
          if (index >= 0) drafts.finish(index)
          if (index === 0) reset()
          if (cards.length <= 1) close()
          setPending(null)
        }} />}
    </>
  )
}
