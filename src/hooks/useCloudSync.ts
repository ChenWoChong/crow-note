import { useMemo, useSyncExternalStore } from 'react'
import type { cloudApi, CloudVersion } from '../lib/tauri'

export type { CloudVersion }
export type CloudSync = ReturnType<typeof useCloudSync>

type Status = { url: string | null, busy: boolean, message: string, error: string }

// Each vault owns its timers and status. A late response can only update
// the session that started it, even when the user switches folders twice.
function session(api: typeof cloudApi, path: string | null,
  reload: (path: string) => Promise<void>, notify: (message: string) => void) {
  let state: Status = { url: null, busy: false, message: '', error: '' }
  let changed: (() => void) | undefined
  const active = () => changed !== undefined
  let pending = false
  let timer: number
  let polls = 0

  function update(patch: Partial<Status>) {
    state = { ...state, ...patch }
    changed?.()
  }

  async function perform(action: (client: NonNullable<typeof api>, vault: string) => Promise<void>) {
    if (!api || !path || !changed || state.busy) return
    update({ busy: true })
    try {
      await action(api, path)
      update({ error: '' })
    } catch (e) {
      update({ error: String(e) })
    } finally {
      update({ busy: false })
      if (pending && active() && state.url) schedule()
    }
  }

  function sync(poll = false) {
    if (!state.url || state.busy) return
    const dirty = pending
    pending = false
    void perform(async (client, vault) => {
      const result = await client.sync(vault, poll && !dirty && !state.error)
      if (!changed) return
      if (result.pulled || dirty || state.error) await reload(vault)
      const time = new Date().toLocaleTimeString('zh-CN', { hour12: false })
      update({ message: time + ' 已同步 · 上传 ' + result.pushed + '，下载 ' + result.pulled })
      if (active() && result.copies) notify('有 ' + result.copies + ' 篇笔记修改冲突，已保留副本')
    })
  }

  function schedule() {
    pending = true
    window.clearTimeout(timer)
    timer = window.setTimeout(() => sync(), 1500)
  }

  function subscribe(listener: () => void) {
    if (!api || !path) return () => {}
    changed = listener
    const start = () => sync()
    void api.status(path).then(url => {
      if (changed !== listener) return
      update({ url })
      start()
    }).catch(e => update({ error: String(e) }))
    const watch = api.watch(vault => {
      if (changed && vault === path && state.url) schedule()
    })
    const poll = window.setInterval(() => sync(++polls % 10 !== 0), 30_000)
    window.addEventListener('online', start)
    return () => {
      changed = undefined
      window.clearTimeout(timer)
      window.clearInterval(poll)
      window.removeEventListener('online', start)
      void watch.then(stop => stop())
    }
  }

  return {
    subscribe, snapshot: () => state, sync: () => sync(),
    connect: async (endpoint: string, token: string) => {
      await perform(async (client, vault) => {
        await client.connect(vault, endpoint.trim(), token.trim())
        if (changed) update({ url: await client.status(vault) })
      })
      sync()
    },
    disconnect: () => perform(async (client, vault) => {
      await client.disconnect(vault)
      update({ url: null, message: '' })
      if (changed) await client.status(vault)
    }),
    history: (receive: (versions: CloudVersion[]) => void, before?: number) => perform(async (client, vault) => {
      const versions = await client.history(vault, before)
      if (changed) receive(versions)
    }),
    restore: (version: CloudVersion) => perform(async (client, vault) => {
      const name = await client.restore(vault, version)
      if (changed) {
        await reload(vault)
        if (!active()) return
        notify('已恢复为 ' + name)
        schedule()
      }
    }),
  }
}

export function useCloudSync(api: typeof cloudApi, path: string | null,
  reload: (path: string) => Promise<void>, notify: (message: string) => void) {
  const store = useMemo(() => session(api, path, reload, notify), [api, path, reload, notify])
  const status = useSyncExternalStore(store.subscribe, store.snapshot)
  return { ...store, ...status, available: Boolean(api) }
}
