import assert from 'node:assert/strict'
import { test } from 'node:test'
import { EMPTY_QUERY, queryNotes, sortNotes } from '../src/lib/noteQuery.ts'
import { parseHashRoute, toHashRoute } from '../src/lib/notes.ts'

test('旧地址和不完整标签回到首页，现有路由和带特殊字符的标签可往返', () => {
  for (const hash of ['', '#', '#/notes', '#reminders', '#unknown', '#label/', '#label/%E4%B8']) {
    assert.deepEqual(parseHashRoute(hash), { kind: 'home' })
  }
  for (const kind of ['home', 'archive', 'trash', 'search']) {
    assert.deepEqual(parseHashRoute('#/' + kind), { kind })
    assert.equal(toHashRoute({ kind }), '#' + kind)
  }
  const route = { kind: 'label', label: '收件箱 / #2 50%' }
  assert.deepEqual(parseHashRoute(toHashRoute(route)), route)
})

const make = (id, patch = {}) => ({
  id, title: id, content: '', color: 'default', pinned: false, trashed: false, archived: false,
  isChecklist: false, labels: [], images: [], createdAt: 1, updatedAt: 1, order: null, ...patch,
})
const ids = notes => notes.map(note => note.id)
const notes = sortNotes([
  make('active', { content: '> - [X] 明天', color: 'sage', labels: ['计划'] }),
  make('old', { isChecklist: true, pinned: true, archived: true, color: 'sage', labels: ['计划'] }),
  make('top', { pinned: true, content: '~~~md\n- [ ] 举例\n~~~\n\n![图片](img.png)' }),
  make('link', { title: 'https://example.org', archived: true, color: 'sand', images: ['img.png'] }),
  make('gone', { trashed: true, pinned: true, archived: true, labels: ['计划'], color: 'fog' }),
])
const find = (kind, filters = {}) => queryNotes(notes, { kind, label: '计划' }, { ...EMPTY_QUERY, ...filters })

test('首页和旧搜索仅在有条件时搜索归档，标签、归档和回收站各自限定范围', () => {
  for (const kind of ['home', 'search']) {
    const all = find(kind, { text: '  ' })
    assert.equal(all.hasSearchCriteria, false)
    assert.deepEqual(ids(all.visibleNotes), ['top', 'active'])
    assert.deepEqual(ids(all.pinnedNotes), ['top'])
    assert.deepEqual(ids(all.otherNotes), ['active'])
    const result = find(kind, { label: '计划' })
    assert.deepEqual(ids(result.visibleNotes), ['active', 'old'])
    assert.deepEqual(ids(result.pinnedNotes), [])
    assert.deepEqual(ids(result.archivedSearchNotes), ['old'])
    assert.deepEqual(ids(result.otherNotes), ['active'])
  }
  assert.deepEqual(ids(find('label').visibleNotes), ['old', 'active'])
  assert.deepEqual(ids(find('archive').visibleNotes), ['old', 'link'])
  assert.deepEqual(ids(find('trash').otherNotes), ['gone'])
  assert.deepEqual(find('trash').availableSearchColors, ['fog'])
  assert.deepEqual(find('label', { color: 'sage' }).availableSearchColors, ['sage', 'default', 'sand'])
})

test('关键词匹配标题、原文和标签，类型筛选区分混排任务、代码、附件和链接', () => {
  assert.deepEqual(ids(find('home', { type: 'lists' }).visibleNotes), ['active', 'old'])
  assert.deepEqual(ids(find('home', { type: 'images' }).visibleNotes), ['link'])
  assert.deepEqual(ids(find('home', { type: 'urls', text: ' EXAMPLE ' }).visibleNotes), ['link'])
  assert.deepEqual(ids(find('home', { text: '计划' }).visibleNotes), ['active', 'old'])
  const combined = { text: '[x]', type: 'lists', label: '计划', color: 'sage' }
  assert.deepEqual(ids(find('home', combined).visibleNotes), ['active'])
  assert.deepEqual(ids(find('home', { ...combined, color: 'sand' }).visibleNotes), [])
})

test('默认顺序兼容零值、负权重和同权重，显示排序保留置顶和原数组', () => {
  const source = [
    make('a', { order: 0, createdAt: 4, updatedAt: 1 }),
    make('b', { order: -5, createdAt: 2, updatedAt: 2 }),
    make('c', { order: -5, createdAt: 3, updatedAt: 8 }),
    make('d', { title: '', content: 'D', updatedAt: 5 }),
    make('p', { pinned: true, order: 999 }),
  ]
  const sorted = sortNotes(source)
  const order = sort => ids(queryNotes(sorted, { kind: 'home' }, EMPTY_QUERY, sort).visibleNotes)
  assert.deepEqual(order('default'), ['p', 'c', 'd', 'b', 'a'])
  assert.deepEqual(order('created'), ['p', 'a', 'c', 'b', 'd'])
  assert.deepEqual(order('updated'), ['p', 'c', 'd', 'b', 'a'])
  assert.deepEqual(order('title'), ['p', 'a', 'b', 'c', 'd'])
  assert.deepEqual(ids(sorted), ['p', 'c', 'd', 'b', 'a'])
  assert.deepEqual(ids(source), ['a', 'b', 'c', 'd', 'p'])
})
