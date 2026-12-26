import { useLayoutEffect } from 'react'
import type { Appearance } from '../hooks/usePhonePreferences'
import type { useNoteVault } from '../hooks/useNoteVault'
import type { ThemeMode } from '../types/note'

export type OpenMode = 'edit' | 'color' | 'labels' | 'reminder'

export type Vault = ReturnType<typeof useNoteVault> & {
  setActiveNoteId: (id: string | null, mode?: OpenMode) => void
  selecting: boolean
  beginSelection: (id?: string) => void
  finishSelection: (keepFailed?: boolean) => void
}

type Feedback = 'tap' | 'impact' | 'success' | ThemeMode | 'system'

export function feedback(command: Feedback) {
  const phone = window as Window & {
    webkit?: { messageHandlers?: { crowUI?: { postMessage: (message: Feedback) => void } } }
  }
  phone.webkit?.messageHandlers?.crowUI?.postMessage(command)
}

export function usePhoneAppearance(appearance: Appearance, setTheme: (theme: ThemeMode) => void) {
  useLayoutEffect(() => {
    const system = window.matchMedia('(prefers-color-scheme: dark)')
    const update = () => {
      feedback(appearance)
      setTheme(appearance === 'system' ? (system.matches ? 'dark' : 'light') : appearance)
    }
    update()
    window.addEventListener('crow-ui-ready', update)
    system.addEventListener('change', update)
    return () => {
      window.removeEventListener('crow-ui-ready', update)
      system.removeEventListener('change', update)
    }
  }, [appearance, setTheme])
}
