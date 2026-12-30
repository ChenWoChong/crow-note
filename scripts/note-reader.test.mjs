import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createNoteReader } from '../src/lib/noteReader.ts'

const row = (id, contentLength = 1000) => ({ id, path: '/' + id + '.md', revision: 'v' + id, contentLength })
const result = entry => ({ note: { ...entry, content: '原文 ' + entry.id } })

test('刷新只预读正在打开的正文，按版本验收，最后一个使用者离开才解除订阅', async () => {
  const reads = []
  const reader = createNoteReader(async entries => {
    reads.push(...entries)
    return entries.map(result)
  })
  const open = row('a')
  const leave = reader.watch(open.id)
  const second = reader.watch(open.id)
  leave()
  assert.equal(reader.readOpen(row('b')), undefined)
  assert.equal(reader.readOpen(result(open).note), undefined)
  assert.equal((await reader.readOpen(open)).revision, open.revision)
  const next = { ...open, revision: 'next' }
  assert.equal((await reader.readOpen(next)).revision, 'next')
  second()
  assert.equal(reader.readOpen({ ...next, revision: 'closed' }), undefined)
  assert.deepEqual(reads, [open, next])
})

test('按篇数和字符数分批，新版本不使用旧缓存，超大原件单独读且不挤掉其他篇', async () => {
  const groups = []
  const reader = createNoteReader(async entries => {
    groups.push(entries)
    return entries.map(result)
  })
  const rows = Array.from({ length: 18 }, (_, i) => row(i))
  const huge = row(25, 300000)
  await Promise.all([...rows, row(20, 240000), row(21, 30000), huge, row(26)].map(entry => reader.read(entry)))
  assert.deepEqual(groups.map(group => group.length), [16, 3, 1, 1, 1])
  const cached = await reader.read(rows[0])
  assert.equal(await reader.read(cached), cached)
  assert.equal(reader.peek(rows[0]), cached)
  assert.equal(groups.length, 5)
  const updated = { ...rows[0], revision: 'new' }
  assert.equal(reader.peek(updated), undefined)
  assert.equal((await reader.read(updated)).revision, 'new')
  assert.equal(groups.length, 6)
})

test('手动打开优先于预取，同版只读一次；取消其他订阅不影响已打开正文', async () => {
  const groups = []
  const reader = createNoteReader(async entries => {
    groups.push(entries)
    return entries.map(result)
  })
  const [a, b, c] = [row(1), row(2), row(3)]
  const controller = new AbortController()
  const first = reader.read(a)
  const offscreen = reader.read(b, controller)
  const preview = reader.read(c, controller)
  const open = reader.read(c, { urgent: true })
  controller.abort()
  await assert.rejects(offscreen, { name: 'AbortError' })
  await assert.rejects(preview, { name: 'AbortError' })
  assert.equal((await open).content, '原文 3')
  assert.equal((await first).content, '原文 1')
  assert.deepEqual(groups, [[c], [a]])
  assert.equal(reader.peek(b), undefined)
  assert.equal(reader.peek(c).id, 3)
  await assert.rejects(reader.read(c, controller), { name: 'AbortError' })
})

test('路径、身份或版本不符、读失败和缺少的回执不能冒充另一篇，失败后能重读', async () => {
  const rows = Array.from({ length: 6 }, (_, i) => row(i))
  let attempt = 0
  const reader = createNoteReader(async entries => {
    if (++attempt === 1) return [
      result({ ...rows[0], id: 1 }), result({ ...rows[1], path: '/new.md' }),
      result({ ...rows[2], revision: 'new' }), { error: '打不开' }, result(rows[4]),
    ]
    if (attempt === 2) throw new Error('暂时不可读')
    return entries.map(result)
  })
  const reads = await Promise.allSettled(rows.map(entry => reader.read(entry)))
  for (const i of [0, 1, 2]) assert.match(reads[i].reason.message, /笔记已变化/)
  assert.match(reads[3].reason.message, /打不开/)
  assert.equal(reads[4].value.id, 4)
  assert.match(reads[5].reason.message, /未能读取/)
  await assert.rejects(reader.read(rows[3]), /暂时不可读/)
  assert.equal((await reader.read(rows[3])).id, 3)
})

test('取消在途的最后一个订阅后不留下缓存，超过缓存容量仍能打开', async () => {
  const gate = Promise.withResolvers()
  const reader = createNoteReader(() => gate.promise)
  const a = row(1)
  const controller = new AbortController()
  const pending = reader.read(a, { signal: controller.signal, urgent: true })
  controller.abort()
  await assert.rejects(pending, { name: 'AbortError' })
  gate.resolve([result(a)])
  await gate.promise
  assert.equal(reader.peek(a), undefined)
  const heavy = createNoteReader(async () => [{ note: { ...a, content: '字'.repeat(13 * 1024 * 1024) } }])
  assert.equal((await heavy.read(a)).content.length, 13 * 1024 * 1024)
  assert.equal(heavy.peek(a), undefined)
})
