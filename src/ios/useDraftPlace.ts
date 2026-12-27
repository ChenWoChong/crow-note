import { useCallback, useLayoutEffect, useState, type RefObject } from 'react'
import type { NoteEditorHandle } from '../components/NoteMilkdown'
import type { DraftPlace } from '../hooks/useCardDrafts'
import type { Vault } from './device'

// The quick card stays mounted underneath the full editor. Only the visible
// surface owns the place, keyed by draft identity rather than its stack index.
export function useDraftPlace(
  drafts: Vault['drafts'] | undefined, editor: RefObject<NoteEditorHandle | null>,
  scroll: RefObject<HTMLDivElement | null>, { paused, resume }: { paused: boolean; resume?: DraftPlace },
) {
  const places = drafts?.places
  const slot = drafts?.current.draftPosition
  // A new card may mount underneath the still-open draft sheet. It should
  // read its own place immediately, but only start saving it once revealed.
  const [place] = useState(() => resume ?? (slot == null ? undefined : places?.read(slot)))
  const id = paused ? undefined : slot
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
