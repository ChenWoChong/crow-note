import { useState } from 'react'
import { APP_SLUG } from '../lib/brand'
import type { ThemeMode } from '../types/note'

export type PhoneLibrary = 'demo' | 'device'
export type Appearance = ThemeMode | 'system'
const simulator = import.meta.env.VITE_CROW_PLATFORM === 'iphonesimulator'
const libraryKey = `${APP_SLUG}:ios-library`
const appearanceKey = `${APP_SLUG}:ios-appearance`

export function usePhonePreferences() {
  const [library] = useState<PhoneLibrary>(() =>
    simulator && localStorage.getItem(libraryKey) !== 'device' ? 'demo' : 'device')
  const [appearance] = useState<Appearance>(() => {
    const saved = localStorage.getItem(appearanceKey)
    return saved === 'light' || saved === 'dark' ? saved : 'system'
  })

  return { library, appearance }
}
