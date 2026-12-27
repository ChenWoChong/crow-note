import { SquarePen } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { useNoteVault } from '../hooks/useNoteVault'
import { usePhonePreferences } from '../hooks/usePhonePreferences'
import { hasCardContent, stripMarkdownSyntax } from '../lib/notes'
import type { Note } from '../types/note'
import { Notice } from './Controls'
import { feedback, openNoteLink, usePhoneAppearance } from './device'
import { Feed } from './Feed'
import { PhotoViewer } from './Photos'
import type { Draft } from './useDraft'
import { useViewport } from './useViewport'

type EditorModule = typeof import('./Editor')
type Writing = { note?: Note; initial: Draft }

export function MobileApp() {
  const { appearance, library } = usePhonePreferences()
  const vault = useNoteVault(library)
  const { drafts, route, setRoute } = vault
  const root = useViewport()
  const [writing, setWriting] = useState<Writing | null>(null)
  const [picture, setPicture] = useState('')
  const [module, setModule] = useState<EditorModule | null>()
  const Editor = module?.Editor
  usePhoneAppearance(appearance, vault.setTheme)

  // WKWebView needs the editor ready within the gesture that starts a note.
  useEffect(() => {
    void import('./Editor').then(setModule, () => setModule(null))
  }, [])

  // Ignore deep links left by the former category and search screens.
  // In particular, a hidden label must not be inherited by a new note.
  useEffect(() => {
    if (route.kind !== 'home') setRoute({ kind: 'home' })
  }, [route.kind, setRoute])

  const open = useCallback((note: Note) => setWriting({ note, initial: note }), [])
  const draft = drafts.cards.find(hasCardContent)
  const summary = draft && (draft.title.trim() || stripMarkdownSyntax(draft.content.slice(0, 150)).trim() || '图片笔记')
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

  return (
    <div className="cn-ios" ref={root} onClickCapture={event => {
      const target = event.target as Element
      if (target.closest('button:enabled')) feedback('tap')
      const link = target.closest<HTMLAnchorElement>('.cn-markdown a')
      if (link) {
        event.preventDefault()
        event.stopPropagation()
        if (!openNoteLink(link.getAttribute('href') ?? '', library)) vault.showToast('无法打开此链接')
      } else if (target instanceof HTMLImageElement && target.closest('.cn-markdown')) {
        event.preventDefault()
        event.stopPropagation()
        setPicture(target.src)
      }
    }}>
      <div className="cn-ios-stack" inert={!!writing}>
        <header className="cn-ios-header">
          <span className="cn-ios-crow" aria-hidden />
          <h1>笔记</h1>
        </header>
        <Feed vault={vault} covered={!!writing} open={open} />
        <div className="cn-ios-capture">
          <button aria-label={draft ? '继续写' : '写笔记'} disabled={!vault.vaultPath || !Editor} onClick={start}>
            {draft && <strong>草稿</strong>}
            <span>{summary || '记下此刻的想法…'}</span>
            <i><SquarePen size={21} aria-hidden /></i>
          </button>
        </div>
      </div>
      {module === null && <div className="cn-ios-notice" role="alert">
        <span>编辑器载入失败</span><button onClick={() => window.location.reload()}>重新加载</button>
      </div>}
      {Editor && writing && <Editor {...writing} vault={vault} close={close} />}
      {picture && <PhotoViewer images={[picture]} index={0} resolved close={() => setPicture('')} />}
      <Notice vault={vault} />
    </div>
  )
}
