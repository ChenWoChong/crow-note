import { blankCard, type DraftPlace } from '../hooks/useCardDrafts'
import { hasCardContent } from '../lib/notes'
import type { Vault } from './device'
import type { Draft } from './useDraft'

export interface Creation {
  initial: Draft
  files?: File[]
  resume?: DraftPlace
}

export interface CaptureProps {
  vault: Vault
  open: (creation: Creation) => void
}

export function captureActions({ vault, open }: CaptureProps) {
  const { drafts, route } = vault
  const current = drafts.current
  // An empty draft can be above a previous draft after an interrupted launch.
  const index = drafts.cards.findIndex(hasCardContent)
  const resume = index >= 0
  const shown = resume ? drafts.cards[index] : current
  const create = (isChecklist = false, files?: File[]) => {
    // Keep the first responder stable through the first keystroke and IME composition.
    const initial = { ...blankCard(route), isChecklist, content: isChecklist ? '- [ ] ' : '' }
    drafts.activate(initial)
    open({ initial, files })
  }
  const edit = (position?: DraftPlace) => {
    if (resume && index !== 0) drafts.activate(shown)
    open({ initial: drafts.read(0), resume: position })
  }
  return { create, edit, resume, shown }
}
