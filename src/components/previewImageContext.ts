import { createContext } from 'react'
import type { CodeBlockState } from '../lib/readingPosition'

export const PreviewImage = createContext<(source: string) => void>(() => {})
export const MarkdownVault = createContext<string | null>(null)
export const CodeBlockStates = createContext<Map<number, CodeBlockState> | null>(null)
