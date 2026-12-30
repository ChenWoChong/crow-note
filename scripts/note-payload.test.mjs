import assert from 'node:assert/strict'
import test from 'node:test'
import { noteFields, sameNoteFields, savePayload } from '../src/lib/notePayload.ts'

const fields = {
  title: '旧标题', content: '- [ ] 保留', labels: ['甲'], images: ['图.png'],
  color: 'mint', pinned: true, archived: false, trashed: false,
  isChecklist: true, reminder: '2025-06-01',
}
const identity = { id: 'n', path: '/库/原件.md', revision: 'v1', order: 0, createdAt: 1 }
const draft = { ...fields, ...identity, updatedAt: 2, fileName: '原件.md', draftPosition: 4 }

test('更新原件只提交可写字段，保留身份、旧提醒和显式清空值', () => {
  const edit = { title: '', content: '', labels: [], images: [], pinned: false, isChecklist: false }
  assert.deepEqual(savePayload(draft, { ...edit, path: 'other', revision: 'v2', reminder: null }),
    { ...fields, ...identity, ...edit })
  assert.equal(savePayload(draft, { order: null }).order, null)
  assert.equal(savePayload(draft).order, 0)
})

test('恢复副本不继承原件身份或草稿位置，只有新建且未指定顺序才分配默认权重', t => {
  t.mock.method(Date, 'now', () => 123)
  const copy = noteFields(draft)
  assert.deepEqual(copy, fields)
  assert.equal(savePayload(copy).order, -123)
  assert.equal(savePayload({ ...copy, order: null }).order, null)
  assert.equal(savePayload({ ...draft, order: undefined }).order, null)
})

test('按实际值比较全部笔记字段，数组副本相同，图片及标签顺序变化不同', () => {
  const note = { ...fields, labels: ['甲', '乙'], images: ['一', '二'] }
  assert.ok(sameNoteFields(note, structuredClone(note)))
  for (const [key, value] of Object.entries(note)) {
    const different = Array.isArray(value) ? value.toReversed() : typeof value === 'string' ? value + ' ' : !value
    assert.equal(sameNoteFields(note, { ...note, [key]: different }), false, key)
  }
})
