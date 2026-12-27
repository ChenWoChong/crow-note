import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { undoChange } from '../src/lib/workspace.ts'
import {
  deleteLabel, deleteNoteForever, emptyTrash, getDefaultVault, loadWorkspace, renameLabel, saveLabels, saveNote,
} from '../src/lib/tauri.ts'

const vault = '/local/crow-test-note'
const input = {
  title: '原件', content: '白鹭', labels: ['观鸟'], images: [], color: 'mint',
  pinned: false, archived: false, trashed: false, isChecklist: false, reminder: null,
}

beforeEach(() => {
  const cache = new Map()
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: key => cache.get(key) ?? null,
    setItem: (key, value) => cache.set(key, value),
  } })
})

test('浏览器重载保留笔记路径、创建时间和新标签，配额失败不覆盖已有内容', async t => {
  localStorage.setItem('crow-test-note:browser-workspace-v1', '{')
  assert.equal(await getDefaultVault(), vault)
  assert.deepEqual(JSON.parse(localStorage.getItem('crow-test-note:browser-workspace-v1')),
    { vaultPath: vault, notes: [], labels: [] })
  await saveLabels(vault, [' 甲 ', '甲', ''])
  const first = await saveNote(vault, input)
  const saved = await saveNote(vault, { ...first, title: '改名' })
  assert.equal(saved.path, first.path)
  assert.equal(saved.createdAt, first.createdAt)
  t.mock.method(localStorage, 'setItem', () => { throw new DOMException('full', 'QuotaExceededError') })
  await assert.rejects(saveNote(vault, { ...saved, content: '未保存' }), { name: 'QuotaExceededError' })
  assert.deepEqual(await loadWorkspace(vault), { vaultPath: vault, notes: [saved], labels: ['甲', '观鸟'] })
})

test('永久删除拒绝确认后改动或还原的记录，清空只作用于确认快照', async () => {
  const first = await saveNote(vault, { ...input, id: 'a', trashed: true })
  const changed = await saveNote(vault, { ...first, content: '后来修改' })
  await assert.rejects(deleteNoteForever(vault, first), /回收站内容已变化/)
  const restored = await saveNote(vault, { ...changed, trashed: false })
  await assert.rejects(emptyTrash(vault, [changed]), /回收站内容已变化/)
  const target = await saveNote(vault, { ...input, id: 'b', trashed: true })
  const fresh = await saveNote(vault, { ...input, id: 'c', trashed: true })
  await emptyTrash(vault, [target])
  assert.deepEqual((await loadWorkspace(vault)).notes, [fresh, restored])
  await deleteNoteForever(vault, fresh)
  assert.deepEqual((await loadWorkspace(vault)).notes, [restored])
})

test('原生删除只传确认过的路径和版本', async t => {
  const calls = []
  globalThis.isTauri = true
  globalThis.window = { __TAURI_INTERNALS__: { invoke: (cmd, args) => calls.push([cmd, args]) } }
  t.after(() => { delete globalThis.isTauri; delete globalThis.window })
  const target = { path: '/库/a.md', revision: 'r1' }
  const note = { ...input, ...target, trashed: true }
  await deleteNoteForever('/库', note)
  await emptyTrash('/库', [note])
  assert.deepEqual(calls, [
    ['delete_note_forever', { vaultPath: '/库', ...target }],
    ['empty_trash', { vaultPath: '/库', targets: [target] }],
  ])
})

test('浏览器同一毫秒创建的两篇笔记都能重新读到', async t => {
  t.mock.method(Date, 'now', () => 1000)
  const a = await saveNote(vault, input)
  const b = await saveNote(vault, { ...input, content: '另一篇' })
  assert.notEqual(a.path, b.path)
  assert.deepEqual((await loadWorkspace(vault)).notes, [b, a])
})

test('全库改名按首次出现位置合并，删除保留原件，空名不得写入', async () => {
  await saveLabels(vault, ['旧', '中', '新'])
  const active = await saveNote(vault, { ...input, id: 'a', labels: ['新', '中', '旧'] })
  const trash = await saveNote(vault, { ...input, id: 'b', labels: ['旧', '中', '新'], trashed: true })
  const other = await saveNote(vault, { ...input, id: 'c' })
  const before = await loadWorkspace(vault)
  await assert.rejects(renameLabel(vault, '旧', '   '), /不能为空/)
  assert.deepEqual(await loadWorkspace(vault), before)
  const merged = await renameLabel(vault, '旧', ' 新 ')
  assert.deepEqual(merged.labels, ['新', '中', '观鸟'])
  assert.deepEqual(merged.notes, [other, { ...trash, labels: ['新', '中'] }, { ...active, labels: ['新', '中'] }])
  const deleted = await deleteLabel(vault, '新')
  assert.deepEqual(deleted.labels, ['中', '观鸟'])
  assert.deepEqual(deleted.notes, [other, { ...trash, labels: ['中'] }, { ...active, labels: ['中'] }])
  assert.deepEqual(await loadWorkspace(vault), deleted)
})

test('撤销仅恢复仍属于该操作的字段，保护后续编辑、替换的原件和回收站', async () => {
  const before = await saveNote(vault, { ...input, pinned: true })
  const trashed = { ...before, pinned: false, trashed: true }
  assert.deepEqual(undoChange(before, trashed, trashed), { pinned: true, trashed: false })
  const saved = { ...before, color: 'sage', labels: ['观鸟', '摄影'] }
  const later = { ...saved, color: 'peach', content: '后来写的', labels: [...saved.labels] }
  assert.deepEqual(undoChange(before, saved, later), { labels: ['观鸟'] })
  for (const patch of [{ path: '另一个文件' }, { id: 'b' }, { trashed: true }, { labels: ['新标签'] }]) {
    assert.equal(undoChange(before, saved, { ...later, ...patch }), null)
  }
})
