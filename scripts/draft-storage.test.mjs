import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { draftStorage } from '../src/lib/draftStorage.ts'

const scope = '/isolated/笔记'
const key = 'crow-note:drafts-v1:' + scope
const edits = 'crow-note:draft-edits-v1:' + scope + ':mine'
const base = { title: '正文', content: '正文始🐦' + '中间一段。'.repeat(7200) + '结尾', labels: ['一'], images: [], recoveryId: 'mine' }
const load = () => draftStorage(scope).load()
let values
beforeEach(() => {
  values = new Map()
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: key => values.get(key) ?? null, removeItem: key => values.delete(key),
    setItem: (key, value) => values.set(key, String(value)),
  } })
})

test('长稿按替换序列恢复，每次确认输入都能独立重放，正文和标题无需重写基准', () => {
  const store = draftStorage(scope)
  store.persist([base])
  const raw = values.get(key)
  let before = base
  for (let i = 0; i < 100; i++) {
    const offset = (i * 1777) % (before.content.length - 10)
    const content = i ? before.content.slice(0, offset) + '次' + i + before.content.slice(offset + i % 6)
      : before.content.replace('🐦', '🐘')
    const next = { ...before, content, title: '改名' + i, images: [] }
    store.persist([next], before, next)
    assert.equal(values.get(key), raw)
    assert.deepEqual(load(), [next])
    before = next
  }
  assert.ok(values.get(edits).length < 3000)
  assert.deepEqual(draftStorage('/other').load(), [])
  store.persist([], before, null)
  assert.deepEqual(load(), [])
  assert.equal(values.size, 0)
})

test('短稿保持旧格式，整合多个恢复会话时旧版本的日志不得覆盖新基准', () => {
  const store = draftStorage(scope)
  const short = { ...base, content: '新卡', recoveryId: 'other' }
  store.persist([short, base])
  assert.deepEqual(JSON.parse(values.get(key))[0], short)
  const first = { ...base, content: base.content + '草稿一' }
  store.persist([short, first], base, first)
  const stale = values.get(edits)
  const next = { ...first, content: first.content + '草稿二', labels: ['新标签'] }
  store.persist([short, next], first, next)
  assert.equal(values.has(edits), false)
  values.set(edits, stale)
  assert.deepEqual(load(), [short, next])
  store.persist([next], short, null)
  assert.deepEqual(load(), [next])
  assert.equal(values.has(edits), false)
})

test('大粘贴与长时间编辑定期生成新基准，操作数量有上限', () => {
  const store = draftStorage(scope)
  store.persist([base])
  let before = base
  const token = JSON.parse(values.get(key))[0].baseVersion
  for (let i = 0; i < 129; i++) {
    const next = { ...before, content: before.content + '字' }
    store.persist([next], before, next)
    before = next
  }
  assert.notEqual(JSON.parse(values.get(key))[0].baseVersion, token)
  assert.deepEqual(load(), [before])
  const large = { ...before, content: '大量粘贴'.repeat(12000) }
  store.persist([large], before, large)
  assert.deepEqual(load(), [large])
  assert.equal(values.has(edits), false)
})

test('增量写入失败回退到完整快照，全满时旧记录仍可恢复，下一次写入补齐未存输入', t => {
  const store = draftStorage(scope)
  store.persist([base])
  const first = { ...base, content: base.content + '第一步' }
  const original = localStorage.setItem
  let full = false
  t.mock.method(localStorage, 'setItem', (name, value) => {
    if (full || name === edits) throw new Error('空间不足')
    original(name, value)
  })
  store.persist([first], base, first)
  assert.deepEqual(load(), [first])
  full = true
  const second = { ...first, content: first.content + '第二步' }
  assert.throws(() => store.persist([second], first, second), /空间不足/)
  assert.deepEqual(load(), [first])
  full = false
  const third = { ...second, content: second.content + '第三步' }
  store.persist([third], second, third)
  assert.deepEqual(load(), [third])
})

test('恢复操作无法匹配原文或格式损坏时拒绝写回，所有原始数据仍保留', () => {
  const store = draftStorage(scope)
  store.persist([base])
  const raw = values.get(key)
  const { baseVersion } = JSON.parse(raw)[0]
  for (const bad of [[0, '错误原文', '替换'], [1.2, '', ''], [-1, '', ''], [1e8, '', ''], ['错误'], null]) {
    const log = JSON.stringify({ baseVersion, edits: [bad], title: '' })
    values.set(edits, log)
    assert.throws(load)
    assert.equal(values.get(edits), log)
    assert.equal(values.get(key), raw)
  }
  values.set(edits, '{')
  assert.throws(load)
  assert.equal(values.get(edits), '{')
})
