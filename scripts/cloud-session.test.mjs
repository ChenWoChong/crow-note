import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cloudSession } from '../src/hooks/useCloudSync.ts'

const tick = () => new Promise(resolve => setImmediate(resolve))
const target = { provider: 'webdav', url: 'https://example.net/a', bucket: '', region: '' }

async function start(t, manual = true, mobile = false) {
  const events = new EventTarget()
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] })
  globalThis.window = Object.assign(events, { setInterval, setTimeout, clearInterval, clearTimeout })
  globalThis.document = new EventTarget()
  const calls = []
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
    watch: async notify => { changed = notify; return () => { changed = undefined } },
    sync: async (_, poll) => { calls.push([profiles[0].target.url, poll]); return { pulled: 0, pushed: 0, copies: 0 } },
  }, '/vault', async () => {}, () => {}, mobile)
  const stop = session.subscribe(() => {})
  t.after(() => { stop(); delete globalThis.window; delete globalThis.document })
  await tick()
  return { session, calls, change: () => changed?.('/vault') }
}

test('仅手动不受启动、文件变更、重联网、回前台及定时轮询影响', async t => {
  const { session, calls, change } = await start(t)
  change()
  window.dispatchEvent(new Event('online'))
  document.dispatchEvent(new Event('visibilitychange'))
  t.mock.timers.tick(310_000)
  await tick()
  assert.deepEqual(calls, [])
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

test('手机编辑期间暂缓拉取，多次保存只在退出编辑后发一次同步', async t => {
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
