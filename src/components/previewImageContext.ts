import { createContext } from 'react'

export const PreviewImage = createContext<(source: string) => void>(() => {})
