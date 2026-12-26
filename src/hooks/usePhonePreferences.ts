import { useState } from 'react'
import { APP_SLUG } from '../lib/brand'
import type { ThemeMode } from '../types/note'

export type PhoneLibrary = 'demo' | 'device'
export type Appearance = ThemeMode | 'system'
const simulator = import.meta.env.VITE_CROW_PLATFORM === 'iphonesimulator'
const libraryKey = `${APP_SLUG}:ios-library`
const appearanceKey = `${APP_SLUG}:ios-appearance`

export function usePhonePreferences() {
  const [library, setLibrary] = useState<PhoneLibrary>(() =>
    simulator && localStorage.getItem(libraryKey) !== 'device' ? 'demo' : 'device')
  const [appearance, setAppearance] = useState<Appearance>(() => {
    const saved = localStorage.getItem(appearanceKey)
    return saved === 'light' || saved === 'dark' ? saved : 'system'
  })

  return {
    simulator, library, appearance,
    chooseLibrary(next: PhoneLibrary) {
      if (!simulator || next === library) return
      localStorage.setItem(libraryKey, next)
      setLibrary(next)
    },
    chooseAppearance(next: Appearance) {
      localStorage.setItem(appearanceKey, next)
      setAppearance(next)
    },
  }
}

export type PhonePreferences = ReturnType<typeof usePhonePreferences>
