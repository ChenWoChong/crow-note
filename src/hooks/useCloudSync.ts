import { useMemo, useSyncExternalStore } from 'react'
import type { CloudAction, CloudProfile } from '../lib/cloud'
import type { cloudApi, CloudVersion } from '../lib/tauri'

export type { CloudVersion }
export type CloudSync = ReturnType<typeof useCloudSync>

type Status = { profiles: CloudProfile[], busy: boolean, message: string, error: string }
type Client = NonNullable<typeof cloudApi>

// Each vault owns its timers and status. A late response can only update the
// session that started it, even when the user switches folders twice.
export function cloudSession(api: typeof cloudApi, path: string | null,
  reload: (path: string) => Promise<void>, notify: (message: string) => void, mobile: boolean) {
  let state: Status = { profiles: [], busy: false, message: '', error: '' }
  let changed: (() => void) | undefined
  let pending = false
  let held = false
  let timer: number
  let polls = 0
  const current = () => state.profiles.find(p => p.active)
  const automatic = () => !!changed && current()?.manual === false

  function update(patch: Partial<Status>) {
    state = { ...state, ...patch }
    changed?.()
  }

  async function perform(action: (client: Client, vault: string) => Promise<void>) {
    if (!api || !path || !changed || state.busy) return false
    update({ busy: true })
    try {
      await action(api, path)
      update({ error: '' })
      return true
    } catch (e) {
      update({ error: String(e) })
      return false
    } finally {
      update({ busy: false })
      if (pending) localChange()
    }
  }

  function sync(poll = false) {
    if (!current() || state.busy) return
    window.clearTimeout(timer)
    const dirty = pending
    pending = false
    return perform(async (client, vault) => {
      const result = await client.sync(vault, poll && !dirty && !state.error)
      if (!changed) return
      if (result.pulled || dirty || state.error || current()?.manual) await reload(vault)
      const time = new Date().toLocaleTimeString('zh-CN', { hour12: false })
      update({ message: time + ' 已同步 · 上传 ' + result.pushed + '，下载 ' + result.pulled })
      if (result.copies) notify('有 ' + result.copies + ' 篇笔记修改冲突，已保留副本')
    })
  }

  function autoSync(poll = false) {
    if (!automatic()) return
    if (held || (mobile && document.hidden) || state.busy) {
      if (!poll) pending = true
      return
    }
    void sync(poll)
  }

  function localChange() {
    if (!automatic()) return
    pending = true
    window.clearTimeout(timer)
    if (!held) timer = window.setTimeout(() => autoSync(), 1500)
  }

  function subscribe(listener: () => void) {
    if (!api || !path) return () => {}
    changed = listener
    const start = () => autoSync()
    const visible = () => { if (!document.hidden) start() }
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
    const poll = window.setInterval(() => autoSync(++polls % 10 !== 0), 30_000)
    window.addEventListener('online', start)
    document.addEventListener('visibilitychange', visible)
    return () => {
      changed = undefined
      window.clearTimeout(timer)
      window.clearInterval(poll)
      window.removeEventListener('online', start)
      document.removeEventListener('visibilitychange', visible)
      void watch?.then(stop => stop())
    }
  }

  async function configure(action?: CloudAction) {
    const ok = await perform(async (client, vault) => {
      if (action) await client.configure(vault, action)
      else await client.disconnect(vault)
      if (!changed) return
      if (action?.kind !== 'forget') {
        window.clearTimeout(timer)
        pending = false
        polls = 0
        update({ message: '' })
      }
      try {
        update({ profiles: await client.profiles(vault) })
      } catch (error) {
        // A native switch may have succeeded. Never sync with a stale status.
        update({ profiles: [] })
        throw error
      }
    })
    if (ok && action && action.kind !== 'forget') autoSync()
    return ok
  }

  return {
    subscribe, snapshot: () => state, sync: () => sync(), configure, localChange,
    disconnect: () => configure(),
    hold: () => {
      held = true
      return () => {
        held = false
        if (pending) localChange()
      }
    },
    history: (receive: (versions: CloudVersion[]) => void, before?: number) => perform(async (client, vault) => {
      const versions = await client.history(vault, before)
      if (changed) receive(versions)
    }),
    restore: (version: CloudVersion) => perform(async (client, vault) => {
      const name = await client.restore(vault, version)
      if (changed) {
        await reload(vault)
        if (!changed) return
        notify('已恢复为 ' + name)
        localChange()
      }
    }),
  }
}

export function useCloudSync(api: typeof cloudApi, path: string | null,
  reload: (path: string) => Promise<void>, notify: (message: string) => void, mobile: boolean) {
  const store = useMemo(() => cloudSession(api, path, reload, notify, mobile), [api, path, reload, notify, mobile])
  const status = useSyncExternalStore(store.subscribe, store.snapshot)
  const current = status.profiles.find(p => p.active)
  return { ...store, ...status, current, url: current?.target.url, available: !!api && !!path }
}
