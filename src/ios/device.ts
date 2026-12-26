import { useEffect } from 'react'
import type { useNoteVault } from '../hooks/useNoteVault'
import type { ThemeMode } from '../types/note'

export type Vault = ReturnType<typeof useNoteVault> & {
  setActiveNoteId: (id: string | null) => void
}

type Feedback = 'tap' | 'impact' | 'success' | ThemeMode | 'system'

export function feedback(command: Feedback) {
  const phone = window as Window & {
    webkit?: { messageHandlers?: { crowUI?: { postMessage: (message: Feedback) => void } } }
  }
  phone.webkit?.messageHandlers?.crowUI?.postMessage(command)
}

export function usePhoneAppearance(theme: ThemeMode | 'system') {
  useEffect(() => {
    const update = () => feedback(theme)
    update()
    window.addEventListener('crow-ui-ready', update)
    return () => window.removeEventListener('crow-ui-ready', update)
  }, [theme])
}
