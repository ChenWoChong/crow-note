import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cloudSession } from '../src/hooks/useCloudSync.ts'

const tick = () => new Promise(resolve => setImmediate(resolve))
const target = { provider: 'webdav', url: 'https://example.net/a', bucket: '', region: '' }

async function start(t, manual = true, mobile = false, options = {}) {
  const events = new EventTarget()
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] })
  globalThis.window = Object.assign(events, { setInterval, setTimeout, clearInterval, clearTimeout })
  globalThis.document = new EventTarget()
  const calls = []
  const waits = []
  const refreshed = []
  let profiles = [{ target, active: true, manual }]
  let changed
  const session = cloudSession({
    profiles: async () => structuredClone(profiles),
    configure: async (_, action) => {
      if (action.kind === 'mode') profiles[0].manual = action.manual
      if (action.kind === 'connect') {
        if (action.target.url.endsWith('/bad')) throw new Error('测试连接失败')
        profiles = [{ target: action.target, manual: action.manual, active: true }]
      }
    },
    disconnect: async () => { profiles = [] },
    relay: async (_, destination, action) => {
      assert.equal(destination.url, profiles[0].target.url)
      if (action.token === 'bad') throw new Error('通知令牌无效')
      return action.url ?? null
    },
    watch: async notify => { changed = notify; return () => { changed = undefined } },
    wait: (_, destination) => {
      const pending = Promise.withResolvers()
      waits.push({ ...pending, url: destination.url })
      return pending.promise
    },
    sync: async (_, poll, paths) => {
      options.upload?.(paths)
      calls.push([profiles[0].target.url, poll])
      return options.sync?.(calls.length) ?? { pulled: 0, pushed: 0, copies: 0 }
    },
  }, '/vault', async (path, ready, paths) => {
    await options.loading?.(paths)
    if (!ready || ready()) refreshed.push(path)
  }, () => {}, mobile)
  const stop = session.subscribe(() => {})
  t.after(() => { stop(); delete globalThis.window; delete globalThis.document })
  await tick()
  return { session, calls, waits, refreshed, stop, change: files => changed?.('/vault', files) }
}

test('仅手动不受启动、文件变更、重联网、回前台及定时轮询影响', async t => {
  const { session, calls, change, waits } = await start(t)
  change()
  window.dispatchEvent(new Event('online'))
  document.dispatchEvent(new Event('visibilitychange'))
  t.mock.timers.tick(310_000)
  await tick()
  assert.deepEqual(calls, [])
  assert.deepEqual(waits, [])
  await session.sync()
  assert.deepEqual(calls, [[target.url, false]])
  await session.configure({ kind: 'mode', manual: false })
  await tick()
  assert.equal(calls.length, 2)
  change()
  await session.configure({ kind: 'mode', manual: true })
  t.mock.timers.tick(35_000)
  assert.equal(calls.length, 2)
})

test('验证失败不触发旧库同步，切到手动连接会取消前一个目标的防抖定时器', async t => {
  const { session, calls, change } = await start(t, false)
  const connect = (url, manual) => session.configure({ kind: 'connect', target: { ...target, url }, manual })
  assert.equal(await connect('https://example.net/bad', false), false)
  assert.match(session.snapshot().error, /测试连接失败/)
  assert.equal(session.snapshot().profiles[0].target.url, target.url)
  assert.equal(calls.length, 1)
  change()
  await connect('https://example.net/b', true)
  t.mock.timers.tick(60_000)
  await session.sync()
  assert.deepEqual(calls, [[target.url, false], ['https://example.net/b', false]])
  await session.disconnect()
  window.dispatchEvent(new Event('online'))
  assert.deepEqual(session.snapshot().profiles, [])
  assert.equal(calls.length, 2)
})

test('手机尚未落盘的编辑暂缓拉取，保存结束后合并为一次同步', async t => {
  const { session, calls } = await start(t, false, true)
  const resume = session.hold()
  session.localChange()
  session.localChange()
  t.mock.timers.tick(31_000)
  await tick()
  assert.equal(calls.length, 1)
  resume()
  t.mock.timers.tick(1500)
  await tick()
  assert.deepEqual(calls, [[target.url, false], [target.url, false]])
})

test('等待云端不会占用同步按钮，本机保存后迅速上传，收到通知立即补拉', async t => {
  const { session, calls, waits } = await start(t, false)
  assert.equal(waits.length, 1)
  assert.equal(session.snapshot().busy, false)
  session.localChange()
  t.mock.timers.tick(200)
  await tick()
  assert.equal(calls.length, 2)
  assert.equal(waits.length, 1)
  waits[0].resolve('changed')
  await tick()
  assert.deepEqual(calls[2], [target.url, true])
  t.mock.timers.tick(500)
  await tick()
  assert.equal(waits.length, 2)
  waits[1].resolve('timeout')
  await tick()
  t.mock.timers.tick(500)
  await tick()
  assert.equal(waits.length, 3)
  assert.equal(calls.length, 3)
})

test('直连存储空闲只探测提交，持续无变化时放慢，定期仍核对本机', async t => {
  const { waits, calls } = await start(t, false)
  for (let index = 0; index < 6; index++) {
    waits[index].resolve('idle')
    await tick()
    t.mock.timers.tick(2000)
    await tick()
  }
  assert.equal(waits.length, 7)
  assert.equal(calls.length, 1)
  waits[6].resolve('idle')
  await tick()
  t.mock.timers.tick(4999)
  await tick()
  assert.equal(waits.length, 7)
  t.mock.timers.tick(1)
  await tick()
  assert.equal(waits.length, 8)
  t.mock.timers.tick(300_000)
  await tick()
  assert.deepEqual(calls, [[target.url, false], [target.url, false]])
})

test('旧服务退回定时检查，连续保存不会一直推迟上传', async t => {
  const { session, waits, calls } = await start(t, false)
  waits[0].resolve('unsupported')
  await tick()
  t.mock.timers.tick(30_000)
  await tick()
  assert.deepEqual(calls[1], [target.url, true])
  assert.equal(waits.length, 1)
  for (let i = 0; i < 15; i++) {
    session.localChange()
    t.mock.timers.tick(100)
  }
  await tick()
  assert.deepEqual(calls[2], [target.url, false])
})

test('桌面回到前台立即恢复探测，无需等后台的 30 秒定时器', async t => {
  const { waits, calls } = await start(t, false)
  document.hidden = true
  document.dispatchEvent(new Event('visibilitychange'))
  waits[0].resolve('idle')
  await tick()
  t.mock.timers.tick(6000)
  assert.equal(waits.length, 1)
  document.hidden = false
  document.dispatchEvent(new Event('visibilitychange'))
  await tick()
  assert.deepEqual(calls[1], [target.url, false])
  assert.equal(waits.length, 2)
  waits[1].resolve('changed')
  await tick()
  assert.deepEqual(calls[2], [target.url, true])
})

test('手机后台或离线时废弃悬挂的等待，恢复后重新监听，忽略旧返回', async t => {
  const { waits, calls } = await start(t, false, true)
  document.hidden = true
  document.dispatchEvent(new Event('visibilitychange'))
  t.mock.timers.tick(1000)
  assert.equal(waits.length, 1)
  document.hidden = false
  document.dispatchEvent(new Event('visibilitychange'))
  await tick()
  assert.equal(waits.length, 2)
  window.dispatchEvent(new Event('offline'))
  window.dispatchEvent(new Event('online'))
  await tick()
  assert.equal(waits.length, 3)
  waits[0].resolve('changed')
  waits[1].reject(new Error('旧请求已断开'))
  await tick()
  t.mock.timers.tick(5000)
  await tick()
  assert.deepEqual(calls, Array(3).fill([target.url, false]))
  waits[2].resolve('changed')
  await tick()
  assert.deepEqual(calls[3], [target.url, true])
})

test('部分下载在写盘后失败，查看通知配置不清除错误，零下载重试也刷新笔记', async t => {
  const { session, waits, refreshed } = await start(t, false, true, {
    sync: n => n === 2 ? Promise.reject(new Error('已下载一篇后断开')) : undefined,
  })
  waits[0].resolve('changed')
  await tick()
  assert.equal(await session.relay({ kind: 'status' }, () => {}), true)
  assert.match(session.snapshot().error, /已下载一篇后断开/)
  t.mock.timers.tick(1000)
  await tick()
  assert.deepEqual(refreshed, ['/vault'])
  assert.equal(session.snapshot().error, '')
})

test('同步进行中收到另一次保存和通知，只追加一次完整检查', async t => {
  const busy = Promise.withResolvers()
  const { session, waits, calls } = await start(t, false, false, {
    sync: n => n === 2 ? busy.promise : undefined,
  })
  void session.sync()
  session.localChange()
  waits[0].resolve('changed')
  t.mock.timers.tick(2000)
  await tick()
  assert.equal(calls.length, 2)
  busy.resolve({ pulled: 1, pushed: 0, copies: 0 })
  await tick()
  assert.deepEqual(calls, Array(3).fill([target.url, false]))
})

test('部分下载失败和断线均重试完整同步，离线、手机后台不发起请求', async t => {
  const { session, waits, calls } = await start(t, false, true, {
    sync: n => n === 2 || n === 3 ? Promise.reject(new Error('暂时断开')) : undefined,
  })
  waits[0].resolve('changed')
  await tick()
  assert.match(session.snapshot().error, /暂时断开/)
  t.mock.timers.tick(999)
  assert.equal(calls.length, 2)
  t.mock.timers.tick(1)
  await tick()
  assert.deepEqual(calls[2], [target.url, false])
  t.mock.timers.tick(1999)
  assert.equal(calls.length, 3)
  window.dispatchEvent(new Event('offline'))
  session.localChange()
  t.mock.timers.tick(310_000)
  await tick()
  assert.equal(calls.length, 3)
  document.hidden = true
  document.dispatchEvent(new Event('visibilitychange'))
  window.dispatchEvent(new Event('online'))
  await tick()
  assert.equal(calls.length, 3)
  document.hidden = false
  document.dispatchEvent(new Event('visibilitychange'))
  await tick()
  assert.deepEqual(calls[3], [target.url, false])
  assert.equal(session.snapshot().error, '')
})

test('监听失败仍会补拉，手动模式、切换回原目标和离开库忽略迟到通知', async t => {
  const { session, waits, calls, stop } = await start(t, false)
  waits[0].reject(new Error('连接中断'))
  await tick()
  t.mock.timers.tick(1000)
  await tick()
  assert.deepEqual(calls[1], [target.url, true])
  assert.equal(waits.length, 2)
  const connect = url => session.configure({ kind: 'connect', target: { ...target, url }, manual: false })
  await connect('https://example.net/b')
  await tick()
  await connect(target.url)
  await tick()
  assert.equal(waits.length, 4)
  assert.equal(calls.length, 4)
  waits[1].resolve('changed')
  waits[2].resolve('changed')
  await tick()
  assert.equal(calls.length, 4)
  await session.configure({ kind: 'mode', manual: true })
  waits[3].resolve('changed')
  t.mock.timers.tick(310_000)
  await tick()
  assert.equal(calls.length, 4)
  await session.configure({ kind: 'mode', manual: false })
  await tick()
  stop()
  waits[4].resolve('changed')
  t.mock.timers.tick(310_000)
  await tick()
  assert.equal(calls.length, 5)
})

test('读取快照时才开始输入，等待全部编辑结束再刷新界面', async t => {
  const loading = Promise.withResolvers()
  const { session, waits, refreshed } = await start(t, false, true, {
    sync: n => n === 2 ? { pulled: 1, pushed: 0, copies: 0 } : undefined,
    loading: () => loading.promise,
  })
  waits[0].resolve('changed')
  await tick()
  const resume = session.hold()
  const composition = session.hold()
  loading.resolve()
  await tick()
  assert.deepEqual(refreshed, [])
  resume()
  await tick()
  assert.deepEqual(refreshed, [])
  composition()
  await tick()
  assert.deepEqual(refreshed, ['/vault'])
})

test('下载已落盘时只允许已备份的失败稿让出界面，继续输入又会拦住迟到的快照', async t => {
  const transfer = Promise.withResolvers()
  const reading = Promise.withResolvers()
  const checks = []
  const { session, waits, refreshed, change, calls } = await start(t, false, false, {
    sync: n => n === 2 ? transfer.promise : undefined,
    loading: paths => { checks.push(paths); return reading.promise },
  })
  waits[0].resolve('changed')
  await tick()
  const editing = session.hold()
  transfer.resolve({ pulled: 1, pushed: 0, copies: 0 })
  await tick()
  assert.deepEqual(checks, [])
  const backedUp = session.hold('backedUp')
  editing()
  await tick()
  assert.deepEqual(checks, [undefined])
  const resumed = session.hold()
  backedUp()
  reading.resolve()
  await tick()
  assert.deepEqual(refreshed, [])
  const nextBackup = session.hold('backedUp')
  resumed()
  await tick()
  assert.deepEqual(refreshed, ['/vault'])
  change(['/vault/a.md'])
  t.mock.timers.tick(300)
  await tick()
  assert.deepEqual(checks, [undefined, undefined])
  assert.equal(calls.length, 2)
  nextBackup()
  await tick()
  assert.deepEqual(checks, [undefined, undefined, ['/vault/a.md']])
  assert.equal(calls.length, 3)
})

test('启用通知后废弃旧探测，服务不可用时保留直连，恢复后自动续订', async t => {
  const { session, waits, calls } = await start(t, false)
  const url = 'https://signal.example.org'
  const enable = token => session.relay({ kind: 'enable', url, token }, next => assert.equal(next, url))
  assert.equal(await enable('bad'), false)
  assert.equal(calls.length, 1)
  assert.equal(await enable('ok'), true)
  await tick()
  waits[0].resolve('changed')
  waits[1].resolve('fallback')
  await tick()
  assert.equal(session.snapshot().fallback, true)
  assert.equal(calls.length, 2)
  t.mock.timers.tick(2000)
  await tick()
  waits[2].resolve('timeout')
  await tick()
  assert.equal(session.snapshot().fallback, false)
  assert.equal(await session.relay({ kind: 'disable' }, next => assert.equal(next, null)), true)
  await tick()
  assert.equal(calls.length, 3)
})

test('手动连接也会校准外部文件，编辑期间延后，重复事件合并且不联网', async t => {
  const checks = []
  const { change, calls, session } = await start(t, true, false, { loading: paths => checks.push(paths) })
  const resume = session.hold()
  change(['/vault/a.md', '/vault/b.md'])
  session.localChange('/vault/a.md')
  t.mock.timers.tick(300)
  await tick()
  assert.deepEqual(checks, [])
  resume()
  await tick()
  assert.deepEqual(checks, [['/vault/a.md', '/vault/b.md']])
  t.mock.timers.tick(300_000)
  t.mock.timers.tick(200) // the audit shares the file event coalescing window
  await tick()
  assert.deepEqual(checks, [['/vault/a.md', '/vault/b.md'], undefined])
  assert.deepEqual(calls, [])
})

test('普通保存按路径同步，未知变更、断线和失败后的重试恢复全库核对', async t => {
  const uploads = []
  const { change, session } = await start(t, false, false, {
    upload: paths => uploads.push(paths),
    sync: i => i === 2 ? Promise.reject(new Error('网络失败')) : undefined,
  })
  session.localChange('/vault/a.md')
  change(['/vault/a.md', '/vault/b.md'])
  t.mock.timers.tick(200)
  await tick()
  assert.deepEqual(uploads, [undefined, ['/vault/a.md', '/vault/b.md']])
  t.mock.timers.tick(1000)
  await tick()
  session.localChange('/vault/a.md')
  change()
  t.mock.timers.tick(200)
  await tick()
  window.dispatchEvent(new Event('offline'))
  session.localChange('/vault/a.md')
  t.mock.timers.tick(2500)
  await tick()
  assert.deepEqual(uploads.slice(2), [undefined, undefined])
  window.dispatchEvent(new Event('online'))
  await tick()
  assert.deepEqual(uploads.slice(2), [undefined, undefined, undefined])
})
