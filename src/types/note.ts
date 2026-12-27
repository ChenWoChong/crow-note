export type NoteColorId =
  | 'default'
  | 'coral'
  | 'peach'
  | 'sand'
  | 'mint'
  | 'sage'
  | 'fog'
  | 'storm'
  | 'dusk'
  | 'blossom'
  | 'clay'
  | 'chalk'

export interface Note {
  id: string
  revision?: string
  path: string
  fileName: string
  title: string
  content: string
  color: NoteColorId | string
  pinned: boolean
  archived: boolean
  trashed: boolean
  isChecklist: boolean
  labels: string[]
  reminder: string | null
  images: string[]
  order?: number | null
  createdAt: number
  updatedAt: number
}

export interface NoteWorkspace {
  vaultPath: string
  labels: string[]
  notes: Note[]
}

type NoteIdentity = 'id' | 'path' | 'revision' | 'order' | 'createdAt'
export type NoteFields = Omit<Note, NoteIdentity | 'fileName' | 'updatedAt'>
export type SaveNotePayload = NoteFields & Partial<Pick<Note, NoteIdentity>>

export type AppRoute =
  | { kind: 'home' }
  | { kind: 'archive' }
  | { kind: 'trash' }
  | { kind: 'search' }
  | { kind: 'label'; label: string }

export type SearchTypeFilter = 'lists' | 'images' | 'urls'

export type ThemeMode = 'light' | 'dark'

export interface AppToast {
  id: number
  message: string
  action: string
  undo?: () => void
}
