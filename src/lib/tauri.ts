import { listen } from '@tauri-apps/api/event'
import { invoke, isTauri } from '@tauri-apps/api/core'
import { appDataDir, documentDir } from '@tauri-apps/api/path'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { open } from '@tauri-apps/plugin-dialog'
import { APP_NAME, APP_SLUG } from './brand'
import type { Note, NoteWorkspace, SaveNotePayload } from '../types/note'

const BROWSER_STORAGE_KEY = `${APP_SLUG}:browser-workspace-v1`
const BROWSER_BASE = '/local'

export async function toggleFullscreen() {
  if (isTauri()) {
    const current = getCurrentWindow()
    await current.setFullscreen(!(await current.isFullscreen()))
  } else if (document.fullscreenElement) {
    await document.exitFullscreen()
  } else {
    await document.documentElement.requestFullscreen()
  }
}

function createEmptyBrowserWorkspace(): NoteWorkspace {
  return {
    vaultPath: `${BROWSER_BASE}/${APP_NAME}`,
    labels: [],
    notes: [],
  }
}

function readBrowserWorkspace(): NoteWorkspace {
  const raw = localStorage.getItem(BROWSER_STORAGE_KEY)
  if (raw) {
    try {
      return JSON.parse(raw) as NoteWorkspace
    } catch {
      // ignore invalid cache
    }
  }
  const empty = createEmptyBrowserWorkspace()
  localStorage.setItem(BROWSER_STORAGE_KEY, JSON.stringify(empty))
  return empty
}

function writeBrowserWorkspace(workspace: NoteWorkspace) {
  localStorage.setItem(BROWSER_STORAGE_KEY, JSON.stringify(workspace))
}

// Resolving a label must not create a default directory when opening a custom vault.
export async function getDefaultVaultPath(): Promise<string> {
  const base = isTauri() ? await documentDir().catch(() => appDataDir()) : BROWSER_BASE
  const root = base.replace(/[\\/]+$/, '')
  return `${root}/${APP_NAME}`
}

export async function getDefaultVault(): Promise<string> {
  if (!isTauri()) {
    return readBrowserWorkspace().vaultPath
  }
  return invoke<string>('get_default_vault')
}

// iOS may move the sandbox on an app update. Resolve roots each launch.
export async function getPhoneVault(library: 'demo' | 'device'): Promise<string> {
  if (library === 'device' || !isTauri()) return getDefaultVault()
  return `${(await appDataDir()).replace(/\/+$/, '')}/Demo`
}

export const canPickVaultFolder = isTauri()

export async function pickVaultFolder(): Promise<string | null> {
  if (!canPickVaultFolder) {
    return readBrowserWorkspace().vaultPath
  }
  const selected = await open({
    directory: true,
    multiple: false,
    title: '选择本地笔记库目录',
  })
  return typeof selected === 'string' ? selected : null
}

export async function loadWorkspace(vaultPath: string): Promise<NoteWorkspace> {
  if (!isTauri()) {
    return readBrowserWorkspace()
  }
  return invoke<NoteWorkspace>('load_workspace', { vaultPath })
}

export async function saveNote(vaultPath: string, payload: SaveNotePayload): Promise<Note> {
  if (!isTauri()) {
    const ws = readBrowserWorkspace()
    const now = Date.now()
    const id = payload.id ?? `note-${now}`
    const path = payload.path ?? `${ws.vaultPath}/${id}.md`
    const fileName = path.split('/').pop() ?? `${id}.md`
    const nextNote: Note = {
      id,
      path,
      fileName,
      title: payload.title,
      content: payload.content,
      color: payload.color || 'default',
      pinned: payload.pinned,
      archived: payload.archived,
      trashed: payload.trashed,
      isChecklist: payload.isChecklist,
      labels: payload.labels,
      reminder: payload.reminder,
      images: payload.images,
      order: payload.order ?? null,
      createdAt: payload.createdAt ?? now,
      updatedAt: now,
    }
    const idx = ws.notes.findIndex((n) => n.path === path || n.id === id)
    if (idx >= 0) {
      ws.notes[idx] = nextNote
    } else {
      ws.notes.unshift(nextNote)
    }
    writeBrowserWorkspace(ws)
    return nextNote
  }
  return invoke<Note>('save_note', { vaultPath, payload })
}

export async function deleteNoteForever(vaultPath: string, { path, revision }: Note): Promise<void> {
  if (!isTauri()) {
    const ws = readBrowserWorkspace()
    ws.notes = ws.notes.filter((n) => n.path !== path)
    writeBrowserWorkspace(ws)
    return
  }
  await invoke<void>('delete_note_forever', { vaultPath, path, revision })
}

export async function emptyTrash(vaultPath: string, notes: Note[]): Promise<void> {
  if (!isTauri()) {
    const ws = readBrowserWorkspace()
    ws.notes = ws.notes.filter(n => !n.trashed || !notes.some(t => t.path === n.path && t.updatedAt === n.updatedAt))
    writeBrowserWorkspace(ws)
    return
  }
  const targets = notes.map(({ path, revision }) => ({ path, revision }))
  await invoke<void>('empty_trash', { vaultPath, targets })
}

export async function saveLabels(vaultPath: string, labels: string[]): Promise<string[]> {
  if (!isTauri()) {
    const ws = readBrowserWorkspace()
    ws.labels = Array.from(new Set(labels.map((l) => l.trim()).filter(Boolean)))
    writeBrowserWorkspace(ws)
    return ws.labels
  }
  return invoke<string[]>('save_labels', { vaultPath, labels })
}

export async function renameLabel(
  vaultPath: string,
  oldName: string,
  newName: string,
): Promise<NoteWorkspace> {
  if (!isTauri()) {
    const ws = readBrowserWorkspace()
    const clean = newName.trim()
    ws.labels = Array.from(new Set(ws.labels.map((l) => (l === oldName ? clean : l))))
    ws.notes = ws.notes.map((n) => ({
      ...n,
      labels: Array.from(new Set(n.labels.map((l) => (l === oldName ? clean : l)))),
    }))
    writeBrowserWorkspace(ws)
    return ws
  }
  return invoke<NoteWorkspace>('rename_label', { vaultPath, oldName, newName })
}

export async function deleteLabel(vaultPath: string, name: string): Promise<NoteWorkspace> {
  if (!isTauri()) {
    const ws = readBrowserWorkspace()
    ws.labels = ws.labels.filter((l) => l !== name)
    ws.notes = ws.notes.map((n) => ({
      ...n,
      labels: n.labels.filter((l) => l !== name),
    }))
    writeBrowserWorkspace(ws)
    return ws
  }
  return invoke<NoteWorkspace>('delete_label', { vaultPath, name })
}

export async function saveNoteImage(
  vaultPath: string,
  fileName: string,
  bytes: Uint8Array,
): Promise<string> {
  if (!isTauri()) {
    const blob = new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer])
    return new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result))
      reader.onerror = () => reject(new Error('读取图片失败'))
      reader.readAsDataURL(blob)
    })
  }
  return invoke<string>('save_note_image', {
    vaultPath,
    fileName,
    bytes: Array.from(bytes),
  })
}

export type CloudVersion = { seq: number, at: number, hash: string, path: string }
type SyncReport = { pushed: number, pulled: number, copies: number }

// The preview workspace has no filesystem or system Keychain. Do not send its data.
export const cloudApi = isTauri() ? {
  status: (vaultPath: string) => invoke<string | null>('cloud_status', { vaultPath }),
  connect: (vaultPath: string, url: string, token: string) =>
    invoke<void>('cloud_connect', { vaultPath, url, token }),
  disconnect: (vaultPath: string) => invoke<void>('cloud_disconnect', { vaultPath }),
  sync: (vaultPath: string, poll: boolean) => invoke<SyncReport>('cloud_sync', { vaultPath, poll }),
  history: (vaultPath: string, before?: number) =>
    invoke<CloudVersion[]>('cloud_history', { vaultPath, before }),
  restore: (vaultPath: string, { seq, hash }: CloudVersion) =>
    invoke<string>('cloud_restore', { vaultPath, seq, hash }),
  watch: (notify: (path: string) => void) =>
    listen<string>('crow-vault-changed', event => notify(event.payload)),
} : null
