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

export interface SaveNotePayload {
  id?: string
  revision?: string
  path?: string
  title: string
  content: string
  color: string
  pinned: boolean
  archived: boolean
  trashed: boolean
  isChecklist: boolean
  labels: string[]
  reminder: string | null
  images: string[]
  order?: number | null
  createdAt?: number
}

export type AppRoute =
  | { kind: 'home' }
  | { kind: 'reminders' }
  | { kind: 'archive' }
  | { kind: 'trash' }
  | { kind: 'search' }
  | { kind: 'label'; label: string }

export type SearchTypeFilter = 'reminders' | 'lists' | 'images' | 'urls'

export type ViewMode = 'grid' | 'list'
export type ThemeMode = 'light' | 'dark'

export interface ChecklistItem {
  id: string
  text: string
  checked: boolean
}

export interface AppToast {
  id: number
  message: string
  undo?: () => void
}
