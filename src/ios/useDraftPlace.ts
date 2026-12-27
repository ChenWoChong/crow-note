import { useCallback, useLayoutEffect, useState, type RefObject } from 'react'
import type { NoteEditorHandle } from '../components/NoteMilkdown'
import type { Vault } from './device'

export function useDraftPlace(
  drafts: Vault['drafts'] | undefined, editor: RefObject<NoteEditorHandle | null>,
  scroll: RefObject<HTMLDivElement | null>,
) {
  const places = drafts?.places
  const id = drafts?.current.draftPosition
  const [place] = useState(() => id == null ? undefined : places?.read(id))
  const remember = useCallback(() => {
    if (id == null || !scroll.current) return
    const selection = editor.current?.selection()
    if (selection) places?.save(id, { scroll: scroll.current.scrollTop, selection })
  }, [id, editor, places, scroll])

  useLayoutEffect(() => {
    if (id == null) return
    const hide = () => { if (document.hidden) remember() }
    window.addEventListener('pagehide', remember)
    document.addEventListener('visibilitychange', hide)
    return () => {
      remember()
      window.removeEventListener('pagehide', remember)
      document.removeEventListener('visibilitychange', hide)
    }
  }, [id, remember])

  return { place, remember }
}
