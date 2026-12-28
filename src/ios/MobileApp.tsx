import { MarkdownVault } from '../components/previewImageContext'
import { ChevronLeft, Cloud, CloudAlert, CloudCheck, SquarePen } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { CloudSettings } from '../components/CloudSettings'
import { useModalFocus } from '../hooks/useModalFocus'
import { useNoteVault } from '../hooks/useNoteVault'
import { usePhonePreferences } from '../hooks/usePhonePreferences'
import { hasCardContent, stripMarkdownSyntax } from '../lib/notes'
import type { Note, NoteFields } from '../types/note'
import { IconButton, Notice } from './Controls'
import { feedback, openNoteLink, usePhoneAppearance, type Vault } from './device'
import { Editor } from './Editor'
import { Feed } from './Feed'
import { PhotoViewer } from './Photos'
import { useViewport } from './useViewport'

type Writing = { id: string } | { initial: NoteFields }

function SyncPanel({ vault, close }: { vault: Vault, close: () => void }) {
  const dialog = useModalFocus(close)
  return (
    <div ref={dialog} role="dialog" aria-modal="true" aria-label="云同步" tabIndex={-1}
      className="cn-ios-editor cn-ios-sync">
      <header className="cn-ios-header">
        <IconButton icon={ChevronLeft} label="返回笔记" onClick={close} />
        <h1>云同步</h1>
      </header>
      <div className="cn-ios-scroll">
        {vault.vaultPath && <CloudSettings vault={vault.vaultPath} cloud={vault.cloud} />}
      </div>
    </div>
  )
}

export function MobileApp() {
  const { appearance, library } = usePhonePreferences()
  const vault = useNoteVault(library)
  const { cloud, drafts, route, setRoute } = vault
  const root = useViewport()
  const [writing, setWriting] = useState<Writing | null>(null)
  const [picture, setPicture] = useState<{ images: string[], index: number } | null>(null)
  const [syncing, setSyncing] = useState(false)
  const covered = !!writing || syncing
  usePhoneAppearance(appearance, vault.setTheme)
  const opened = writing && 'id' in writing ? vault.visibleNotes.find(n => n.id === writing.id) : undefined
  const initial = writing && ('initial' in writing ? writing.initial : opened)
  if (writing && !initial) setWriting(null)

  // Ignore deep links left by the former category and search screens.
  // In particular, a hidden label must not be inherited by a new note.
  useEffect(() => {
    if (route.kind !== 'home') setRoute({ kind: 'home' })
  }, [route.kind, setRoute])

  const open = useCallback((note: Note) => setWriting({ id: note.id }), [])
  const draft = drafts.cards.find(hasCardContent)
  const summary = draft && (draft.title.trim() || stripMarkdownSyntax(draft.content).slice(0, 150) || '图片笔记')
  const start = () => {
    if (draft && draft !== drafts.current) drafts.activate(draft)
    setWriting({ initial: drafts.read(0) })
  }
  const close = (saved?: Note) => {
    setWriting(null)
    if (!saved) return
    requestAnimationFrame(() => {
      const card = document.getElementById('ios-note-' + saved.id)
      if (card) card.scrollIntoView({ block: 'start' })
    })
  }

  const page = (
    <div className="cn-ios" ref={root} onClickCapture={event => {
      const target = event.target as Element
      if (target.closest('button:enabled')) feedback('tap')
      const link = target.closest<HTMLAnchorElement>('.cn-markdown a')
      if (link) {
        event.preventDefault()
        event.stopPropagation()
        if (!openNoteLink(link.getAttribute('href') ?? '', library)) vault.showToast('无法打开此链接')
      } else if (target instanceof HTMLImageElement && target.closest('.cn-md-image') && target.src) {
        event.preventDefault()
        event.stopPropagation()
        const pictures = Array.from(target.closest('.cn-markdown')!.querySelectorAll<HTMLImageElement>('.cn-md-image img[src]'))
        setPicture({ images: pictures.map(img => img.src), index: pictures.indexOf(target) })
      }
    }}>
      <div className="cn-ios-stack" inert={covered}>
        <header className="cn-ios-header">
          <span className="cn-ios-crow" aria-hidden />
          <h1>笔记</h1>
          {cloud.available && <IconButton label="云同步" className="cn-ios-cloud" data-error={!!cloud.error}
            icon={cloud.error ? CloudAlert : cloud.current ? CloudCheck : Cloud}
            onClick={() => setSyncing(true)} />}
        </header>
        <Feed vault={vault} covered={covered} open={open} />
        {vault.vaultPath && <div className="cn-ios-capture">
          <button aria-label={draft ? '继续写' : '写笔记'} onClick={start}>
            {draft && <strong>草稿</strong>}
            <span>{summary || '记下此刻的想法…'}</span>
            <i><SquarePen size={21} aria-hidden /></i>
          </button>
        </div>}
      </div>
      {initial && <Editor note={opened} initial={initial} vault={vault} close={close} />}
      {syncing && <SyncPanel vault={vault} close={() => setSyncing(false)} />}
      {picture && <PhotoViewer {...picture} resolved close={() => setPicture(null)} />}
      <Notice vault={vault} />
    </div>
  )
  return <MarkdownVault value={vault.vaultPath}>{page}</MarkdownVault>
}
