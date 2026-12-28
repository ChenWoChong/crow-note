import { useMemo, useSyncExternalStore } from 'react'
import type { CloudAction, CloudProfile, RelayAction } from '../lib/cloud'
import type { cloudApi, CloudVersion } from '../lib/tauri'

export type { CloudVersion }
export type CloudSync = ReturnType<typeof useCloudSync>

type Operation = 'sync' | 'connection' | 'remove' | 'relay' | 'history' | 'restore'
type Status = {
  profiles: CloudProfile[], busy: boolean, fallback: boolean, message: string, error: string,
  errorSource?: Operation
}
type Client = NonNullable<typeof cloudApi>

type Reload = (path: string, canPublish: () => boolean) => Promise<void>
type Request = 'pull' | 'full'
const backoff = (failures: number) => Math.min(30_000, 1000 * 2 ** failures)

// Each vault owns one queue. A change hint is only a reason to pull, never an
// acknowledgement. A local change always upgrades a pending pull to a full run.
export function cloudSession(api: typeof cloudApi, path: string | null,
  reload: Reload, notify: (message: string) => void, mobile: boolean) {
  let state: Status = { profiles: [], busy: false, fallback: false, message: '', error: '' }
  let changed: (() => void) | undefined
  let pending: Request | undefined
  let refreshPending = false
  let holds = 0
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
    if (failures) refreshPending = true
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

  async function refresh(vault: string) {
    const ready = () => {
      refreshPending = holds > 0
      return !!changed && !refreshPending
    }
    if (ready()) await reload(vault, ready)
  }

  function sync(poll = false) {
    if (!current() || state.busy || !changed) return
    const dirty = deadline !== undefined
    const incremental = poll && !dirty && !failures
    clearLocal()
    return perform(async (client, vault) => {
      try {
        const result = await client.sync(vault, incremental)
        if (!changed) return
        if (result.pulled || dirty || failures || current()?.manual) await refresh(vault)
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
    if (pending !== 'full') pending = kind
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
    if (!changed || holds || state.busy) return
    if (refreshPending) {
      void perform((_, vault) => refresh(vault))
      return
    }
    if (!automatic() || offline || (mobile && document.hidden) || retry !== undefined) return
    if (pending) void sync(pending === 'pull')
    else void listen()
  }

  function localChange() {
    if (!automatic()) return
    idle = 0
    window.clearTimeout(debounce)
    debounce = window.setTimeout(() => request('full'), 200)
    deadline ??= window.setTimeout(() => request('full'), 1500)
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
    const watch = mobile ? null : api.watch(vault => {
      if (changed === listener && vault === path) localChange()
    })
    const audit = window.setInterval(() => request('full'), 300_000)
    window.addEventListener('online', online)
    window.addEventListener('offline', lost)
    document.addEventListener('visibilitychange', visible)
    return () => {
      changed = undefined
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
    subscribe, snapshot: () => state, sync: () => sync(), configure, localChange,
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
    hold: () => {
      holds++
      return () => { holds--; pump() }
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
