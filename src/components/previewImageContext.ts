import { createContext } from 'react'

export const PreviewImage = createContext<(source: string) => void>(() => {})
export const MarkdownVault = createContext<string | null>(null)
