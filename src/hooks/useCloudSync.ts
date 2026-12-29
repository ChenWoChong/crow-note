import { useMemo, useSyncExternalStore } from 'react'
import type { CloudAction, CloudProfile, RelayAction } from '../lib/cloud'
import type { cloudApi, CloudVersion } from '../lib/tauri'

export type { CloudVersion }
export type CloudSync = ReturnType<typeof useCloudSync>
export type EditPhase = 'editing' | 'backedUp'

type Operation = 'sync' | 'connection' | 'remove' | 'relay' | 'history' | 'restore'
type Refresh = 'download' | 'check'
type Status = {
  profiles: CloudProfile[], busy: boolean, fallback: boolean, message: string, error: string,
  errorSource?: Operation
}
type Client = NonNullable<typeof cloudApi>

type Reload = (path: string, canPublish: () => boolean, paths?: string[]) => Promise<void>
type Request = 'pull' | 'local' | 'full'
type Changes = Set<string> | 'all'
function collect(changes: Changes | undefined, files?: string[]): Changes {
  if (!files?.length || changes === 'all') return 'all'
  const paths = changes ?? new Set<string>()
  for (const path of files) paths.add(path)
  return paths.size > 256 ? 'all' : paths
}
const backoff = (failures: number) => Math.min(30_000, 1000 * 2 ** failures)

// Each vault owns one queue. A change hint is only a reason to pull, never an
// acknowledgement. An audit or retry always supersedes a partial scan.
export function cloudSession(api: typeof cloudApi, path: string | null,
  reload: Reload, notify: (message: string) => void, mobile: boolean) {
  let state: Status = { profiles: [], busy: false, fallback: false, message: '', error: '' }
  let changed: (() => void) | undefined
  let pending: Request | undefined
  let dirty: Changes | undefined
  let local: Changes | undefined
  let checkTimer: number | undefined
  let checking = false
  let refreshPending: Refresh | undefined
  let holds = 0
  let recoverable = 0
  let offline = false
  let debounce: number | undefined
  let deadline: number | undefined
  let retry: number | undefined
  let failures = 0

  let generation = 0
  let waiting = false
  let legacy = false
  let wake: number | undefined
  let idle = 0
  let waitFailures = 0
  const current = () => state.profiles.find(p => p.active)
  const automatic = () => !!changed && current()?.manual === false

  function update(patch: Partial<Status>) {
    state = { ...state, ...patch }
    changed?.()
  }

  function clearLocal() {
    window.clearTimeout(debounce)
    window.clearTimeout(deadline)
    window.clearTimeout(retry)
    debounce = deadline = retry = undefined
    pending = undefined
    dirty = undefined
  }

  function stopListening() {
    generation++
    window.clearTimeout(wake)
    wake = undefined
    waiting = legacy = false
    waitFailures = idle = 0
  }

  function reset() {
    clearLocal()
    stopListening()
    // A failed pull may already have applied part of the page locally.
    if (failures) refreshPending ??= 'check'
    failures = 0
    if (state.fallback) update({ fallback: false })
  }

  async function perform(action: (client: Client, vault: string) => Promise<void>, source: Operation = 'sync') {
    if (!api || !path || !changed || state.busy) return false
    update({ busy: true })
    try {
      await action(api, path)
      // Looking at history or notification settings doesn't retry a failed transfer.
      const inspected = source === 'history' || source === 'relay' || source === 'restore'
      if (!failures && state.error && !(inspected && state.errorSource === 'sync')) {
        update({ error: '', errorSource: undefined })
      }
      return true
    } catch (e) {
      update({ error: String(e), errorSource: source })
      return false
    } finally {
      update({ busy: false })
      pump()
    }
  }

  // A download can have committed before the editor attempted its local
  // write. Only a confirmed recovery copy permits showing that revision.
  // Watcher hints and new transfers must still wait for the editor to finish.
  function blocked(reason: Refresh) {
    return holds > (reason === 'download' ? recoverable : 0)
  }

  async function refresh(vault: string, reason: Refresh = 'check') {
    const ready = () => {
      refreshPending = blocked(reason) ? reason : undefined
      return !!changed && !refreshPending
    }
    if (ready()) await reload(vault, ready)
  }

  function sync(request: Request = 'full') {
    if (!current() || state.busy || !changed) return
    const incremental = request === 'pull' && !dirty && !failures
    const paths = request !== 'full' && !failures && dirty instanceof Set ? [...dirty] : undefined
    const unknown = dirty === 'all'
    clearLocal()
    return perform(async (client, vault) => {
      try {
        const result = await client.sync(vault, incremental, paths)
        if (!changed) return
        if (result.pulled) await refresh(vault, 'download')
        else if (unknown || failures || current()?.manual) await refresh(vault)
        failures = 0
        if (!incremental || result.pulled || result.pushed) {
          const time = new Date().toLocaleTimeString('zh-CN', { hour12: false })
          update({ message: time + ' 已同步 · 上传 ' + result.pushed + '，下载 ' + result.pulled })
        }
        if (result.copies) notify('有 ' + result.copies + ' 篇笔记修改冲突，已保留副本')
      } catch (error) {
        if (automatic()) {
          pending = 'full'
          retry = window.setTimeout(() => { retry = undefined; pump() }, backoff(failures++))
        }
        throw error
      }
    })
  }

  function request(kind: Request) {
    if (!automatic()) return
    if (kind === 'full' || !pending || pending === 'pull') pending = kind
    pump()
  }

  // Waiting is independent of the write queue and never disables the UI.
  // An old A → B → A request must not wake the new A session.
  async function listen() {
    const profile = current()
    if (!api || !path || !profile || waiting || wake !== undefined) return
    const ticket = generation
    waiting = true
    let signal: Awaited<ReturnType<Client['wait']>> | 'failed'
    try {
      signal = legacy ? 'unsupported' : await api.wait(path, profile.target)
    } catch {
      // Check the real feed even when a proxy drops the notification request.
      signal = 'failed'
    }
    if (ticket !== generation) return
    waiting = false
    if (!automatic()) return
    if (signal !== 'failed') waitFailures = 0
    const fallback = signal === 'fallback'
    if (fallback !== state.fallback) update({ fallback })
    const polling = signal === 'idle' || fallback
    if (!polling) idle = 0
    legacy = signal === 'unsupported'
    let delay = 200 // Bound fast timeouts and duplicate notifications.
    if (legacy) delay = 30_000
    if (signal === 'failed') delay = backoff(waitFailures++)
    if (polling) delay = document.hidden ? 30_000 : idle++ < 6 ? 2000 : 5000
    wake = window.setTimeout(() => {
      wake = undefined
      if (legacy || signal === 'failed') request('pull')
      else pump()
    }, delay)
    if (signal === 'changed') request('pull')
  }

  function pump() {
    if (!changed) return
    const reason = refreshPending
    if (reason && !state.busy && !blocked(reason)) {
      void perform((_, vault) => refresh(vault, reason))
      return
    }
    if (holds) return
    if (local && checkTimer === undefined && !checking && path) {
      const scope = local
      local = undefined
      checking = true
      const ready = () => !!changed && !holds
      void reload(path, ready, scope === 'all' ? undefined : [...scope]).then(() => {
        if (!ready()) local = 'all'
      }, error => {
        if (changed) notify('笔记库刷新失败，' + String(error))
      }).finally(() => {
        checking = false
        pump()
      })
    }
    if (state.busy) return
    if (!automatic() || offline || (mobile && document.hidden) || retry !== undefined) return
    if (pending) void sync(pending)
    else void listen()
  }

  // Local indexing is independent of credentials, connectivity and transfer
  // mode. Coalesce editor receipts and duplicate file system notifications.
  function checkFiles(files?: string[]) {
    if (!changed || mobile) return
    local = collect(local, files)
    checkTimer ??= window.setTimeout(() => { checkTimer = undefined; pump() }, 200)
  }

  function enqueue(files?: string[]) {
    if (!automatic()) return
    dirty = collect(dirty, files)
    idle = 0
    window.clearTimeout(debounce)
    debounce = window.setTimeout(() => request('local'), 200)
    deadline ??= window.setTimeout(() => request('local'), 1500)
  }

  function localChange(...changes: string[]) {
    const files = changes.length ? changes : undefined
    if (files) checkFiles(files)
    enqueue(files)
  }

  function subscribe(listener: () => void) {
    if (!api || !path) return () => {}
    changed = listener
    offline = window.navigator?.onLine === false
    const start = () => {
      window.clearTimeout(retry)
      retry = undefined
      if (wake !== undefined) stopListening()
      idle = 0
      request('full')
    }
    const online = () => { offline = false; start() }
    const lost = () => { offline = true; stopListening() }
    const visible = () => {
      if (!document.hidden) start()
      else if (mobile) stopListening()
    }
    void api.profiles(path).then(profiles => {
      if (changed !== listener) return
      update({ profiles })
      start()
    }).catch(e => {
      if (changed === listener) update({ error: String(e) })
    })
    const watch = mobile ? null : api.watch((vault, files) => {
      if (changed !== listener || vault !== path) return
      checkFiles(files)
      enqueue(files)
    })
    const audit = window.setInterval(() => { checkFiles(); request('full') }, 300_000)
    window.addEventListener('online', online)
    window.addEventListener('offline', lost)
    document.addEventListener('visibilitychange', visible)
    return () => {
      changed = undefined
      window.clearTimeout(checkTimer)
      checkTimer = local = undefined
      reset()
      window.clearInterval(audit)
      window.removeEventListener('online', online)
      window.removeEventListener('offline', lost)
      document.removeEventListener('visibilitychange', visible)
      void watch?.then(stop => stop())
    }
  }

  function configure(action?: CloudAction) {
    return perform(async (client, vault) => {
      if (action) await client.configure(vault, action)
      else await client.disconnect(vault)
      if (!changed) return
      if (action?.kind !== 'forget') {
        reset()
        update({ message: '' })
      }
      try {
        update({ profiles: await client.profiles(vault) })
      } catch (error) {
        // A native switch may have succeeded. Never sync with a stale status.
        update({ profiles: [] })
        throw error
      }
      if (action?.kind !== 'forget') request('full')
    }, !action || action.kind === 'forget' ? 'remove' : 'connection')
  }

  return {
    subscribe, snapshot: () => state, sync: () => sync(), configure, localChange, checkFiles,
    disconnect: () => configure(),
    dismissError(source: Operation) {
      if (state.errorSource === source) update({ error: '', errorSource: undefined })
    },
    relay: (action: RelayAction, receive: (url: string | null) => void) => perform(async (client, vault) => {
      const profile = current()
      if (!profile) return
      const url = await client.relay(vault, profile.target, action)
      if (!changed) return
      receive(url)
      if (action.kind !== 'status') {
        reset()
        request('full')
      }
    }, 'relay'),
    hold: (phase: EditPhase = 'editing') => {
      holds++
      if (phase === 'backedUp') recoverable++
      return () => {
        holds--
        if (phase === 'backedUp') recoverable--
        pump()
      }
    },
    history: (receive: (versions: CloudVersion[]) => void, before?: number) => perform(async (client, vault) => {
      const versions = await client.history(vault, before)
      if (changed) receive(versions)
    }, 'history'),
    restore: (version: CloudVersion) => perform(async (client, vault) => {
      const name = await client.restore(vault, version)
      if (changed) {
        await refresh(vault)
        if (!changed) return
        notify('已恢复为 ' + name)
        localChange()
      }
    }, 'restore'),
  }
}

export function useCloudSync(api: typeof cloudApi, path: string | null,
  reload: Reload, notify: (message: string) => void, mobile: boolean) {
  const store = useMemo(() => cloudSession(api, path, reload, notify, mobile), [api, path, reload, notify, mobile])
  const status = useSyncExternalStore(store.subscribe, store.snapshot)
  const current = status.profiles.find(p => p.active)
  return { ...store, ...status, current, url: current?.target.url, available: !!api && !!path }
}
