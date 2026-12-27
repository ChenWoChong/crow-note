import { listen } from '@tauri-apps/api/event'
import { invoke, isTauri } from '@tauri-apps/api/core'
import { appDataDir, documentDir } from '@tauri-apps/api/path'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { open } from '@tauri-apps/plugin-dialog'
import { APP_NAME, APP_SLUG } from './brand.ts'
import { includeLabels, replaceNote } from './workspace.ts'
import { noteFields } from './notePayload.ts'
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

function readBrowserWorkspace(): NoteWorkspace {
  const raw = localStorage.getItem(BROWSER_STORAGE_KEY)
  if (raw) {
    try {
      return JSON.parse(raw) as NoteWorkspace
    } catch {
      // An unreadable preview cache starts with an empty workspace.
    }
  }
  const empty = { vaultPath: `${BROWSER_BASE}/${APP_NAME}`, labels: [], notes: [] }
  writeBrowserWorkspace(empty)
  return empty
}

function writeBrowserWorkspace(workspace: NoteWorkspace) {
  localStorage.setItem(BROWSER_STORAGE_KEY, JSON.stringify(workspace))
}

// Every change works on a freshly decoded copy. Publish only after storage succeeds.
function editBrowserWorkspace<T>(change: (workspace: NoteWorkspace) => T): T {
  const workspace = readBrowserWorkspace()
  const result = change(workspace)
  writeBrowserWorkspace(workspace)
  return result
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
  if (isTauri()) return invoke<Note>('save_note', { vaultPath, payload })
  return editBrowserWorkspace(ws => {
    const now = Date.now()
    let serial = now
    if (!payload.id) {
      while (ws.notes.some(note => note.id === `note-${serial}`)) serial++
    }
    const id = payload.id ?? `note-${serial}`
    const path = payload.path ?? `${ws.vaultPath}/${id}.md`
    const saved: Note = {
      ...noteFields(payload),
      id, path, fileName: path.split('/').pop() ?? `${id}.md`,
      color: payload.color || 'default',
      order: payload.order ?? null,
      createdAt: payload.createdAt ?? now,
      updatedAt: now,
    }
    ws.notes = replaceNote(ws.notes, saved)
    ws.labels = includeLabels(ws.labels, saved.labels)
    return saved
  })
}

function deleteBrowserNotes(notes: Note[]) {
  editBrowserWorkspace(ws => {
    const confirmed = new Map(notes.map(note => [note.path, note]))
    ws.notes = ws.notes.filter(note => {
      const target = confirmed.get(note.path)
      if (!target) return true
      // A browser timestamp alone cannot distinguish two saves in one millisecond.
      if (!note.trashed || note.id !== target.id || note.revision !== target.revision ||
        note.updatedAt !== target.updatedAt || note.createdAt !== target.createdAt || note.order !== target.order ||
        JSON.stringify(noteFields(note)) !== JSON.stringify(noteFields(target))) {
        throw new Error('回收站内容已变化，请刷新后再确认')
      }
      return false
    })
  })
}

export async function deleteNoteForever(vaultPath: string, note: Note): Promise<void> {
  if (!isTauri()) return deleteBrowserNotes([note])
  const { path, revision } = note
  await invoke<void>('delete_note_forever', { vaultPath, path, revision })
}

export async function emptyTrash(vaultPath: string, notes: Note[]): Promise<void> {
  if (!isTauri()) return deleteBrowserNotes(notes)
  const targets = notes.map(({ path, revision }) => ({ path, revision }))
  await invoke<void>('empty_trash', { vaultPath, targets })
}

export async function saveLabels(vaultPath: string, labels: string[]): Promise<string[]> {
  if (isTauri()) return invoke<string[]>('save_labels', { vaultPath, labels })
  return editBrowserWorkspace(ws => {
    ws.labels = [...new Set(labels.map(label => label.trim()).filter(Boolean))]
    return ws.labels
  })
}

export async function renameLabel(vaultPath: string, oldName: string, newName: string): Promise<NoteWorkspace> {
  if (isTauri()) return invoke<NoteWorkspace>('rename_label', { vaultPath, oldName, newName })
  return editBrowserWorkspace(ws => {
    const clean = newName.trim()
    const rename = (labels: string[]) => [...new Set(labels.map(label => label === oldName ? clean : label))]
    ws.labels = rename(ws.labels)
    ws.notes = ws.notes.map(note => ({ ...note, labels: rename(note.labels) }))
    return ws
  })
}

export async function deleteLabel(vaultPath: string, name: string): Promise<NoteWorkspace> {
  if (isTauri()) return invoke<NoteWorkspace>('delete_label', { vaultPath, name })
  return editBrowserWorkspace(ws => {
    ws.labels = ws.labels.filter(label => label !== name)
    ws.notes = ws.notes.map(note => ({ ...note, labels: note.labels.filter(label => label !== name) }))
    return ws
  })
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
