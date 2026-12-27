import { useLayoutEffect } from 'react'
import type { Appearance, PhoneLibrary } from '../hooks/usePhonePreferences'
import type { useNoteVault } from '../hooks/useNoteVault'
import type { ThemeMode } from '../types/note'

export type OpenMode = 'edit' | 'color' | 'labels'

export type Vault = ReturnType<typeof useNoteVault> & {
  setActiveNoteId: (id: string | null, mode?: OpenMode) => void
  showDrafts: () => void
  selecting: boolean
  beginSelection: (id?: string) => void
  finishSelection: (keepFailed?: boolean) => void
}

type Feedback = 'tap' | 'impact' | 'success' | ThemeMode | 'system'

function send(command: Feedback | { webURL: string } | { attachment: string; library: PhoneLibrary }) {
  const phone = window as Window & {
    webkit?: { messageHandlers?: { crowUI?: { postMessage: (message: typeof command) => void } } }
  }
  const channel = phone.webkit?.messageHandlers?.crowUI
  channel?.postMessage(command)
  return Boolean(channel)
}

export function feedback(command: Feedback) {
  send(command)
}

export function openNoteLink(href: string, library: PhoneLibrary) {
  // attachFile prefixes ../ for notes stored in nested directories. Only
  // pass the basename across to the system viewer, never an arbitrary path.
  const asset = /^(?:\.{1,2}\/)*\.crow-note\/assets\/([^/?#]+)$/.exec(href)
  if (asset) {
    let name: string
    try { name = decodeURIComponent(asset[1]) } catch { return false }
    if (name === '.' || name === '..' || /[/\\\0]/.test(name)) return false
    return send({ attachment: name, library })
  }
  let url: URL
  try { url = new URL(href) } catch { return false }
  if (!['http:', 'https:'].includes(url.protocol) || !url.hostname || url.username || url.password) return false
  if (!send({ webURL: url.href })) window.open(url.href, '_blank', 'noopener,noreferrer')
  return true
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
