import assert from 'node:assert/strict'
import { test } from 'node:test'
import { EMPTY_QUERY, filterNames, moveOrders, queryNotes, rememberCardPosition, sortNotes } from '../src/lib/noteQuery.ts'
import { markdownPreview } from '../src/lib/markdownPreview.ts'
import { indexTitle, indexTitles, parseHashRoute, toHashRoute } from '../src/lib/notes.ts'
import { asRootDraft, markdownBody } from '../src/lib/markdownIndex.ts'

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
  assert.deepEqual(ids(find('home', { type: 'images' }).visibleNotes), ['top', 'link'])
  assert.deepEqual(ids(find('home', { type: 'urls', text: ' EXAMPLE ' }).visibleNotes), ['link'])
  assert.deepEqual(ids(find('home', { text: '计划' }).visibleNotes), ['active', 'old'])
  const combined = { text: '[x]', type: 'lists', label: '计划', color: 'sage' }
  assert.deepEqual(ids(find('home', combined).visibleNotes), ['active'])
  assert.deepEqual(filterNames(combined), ['清单', '计划', '鼠尾草绿'])
  assert.deepEqual(filterNames(EMPTY_QUERY), [])
  assert.deepEqual(ids(find('home', { ...combined, color: 'sand' }).visibleNotes), [])
})

test('图片筛选按 Markdown 语义识别插图，兼容旧附件，忽略代码、转义和文件链接', () => {
  const input = [
    make('task', { content: '> - [ ] 前 ![图](../.crow-note/assets/a.png "说明") 后' }),
    make('ref', { content: '![图][湖面]\n\n[湖面]: images/lake.png' }),
    make('code', { content: '`![图](image.png)`\n\n~~~md\n![图](a.png)\n~~~' }),
    make('link', { content: '[文件](.crow-note/assets/a.png) 和 \\![图](image.png)' }),
    make('old', { images: ['old.png'] }),
  ]
  assert.deepEqual(ids(queryNotes(input, { kind: 'home' }, { ...EMPTY_QUERY, type: 'images' }).visibleNotes),
    ['task', 'ref', 'old'])
})

test('卡片不把图片和代码示例重复列为网址，无说明纯图片的目录有可读名称', () => {
  const text = ['![湖面](https://img.example/1.png)', '`https://code.example`',
    '[照片集](https://example.org/index)', '![图][图源]', '[图源]: https://cdn.example/image.png',
    'https://example.com/docs', 'https://example.com/docs'].join('\n\n')
  assert.deepEqual(markdownPreview({ title: '', content: text }).links.map(link => link.url), ['https://example.org/index', 'https://example.com/docs'])
  assert.equal(indexTitle(make('1', { title: '', content: '![](image.png)' })).caption, '图片')
  assert.equal(indexTitle(make('2', { title: '', content: '![][原图]\n\n[原图]: ./image.png' })).caption, '图片')
  const escaped = '![风景\\]图](data:image/png;base64,AAAA "外景 (上海)")'
  assert.equal(indexTitle(make('3', { title: '', content: escaped + '\n\n正文' })).description, '风景]图 正文')
  const sample = '![河面](./原图(2).png "傍晚")与![][山]\n\n[山]: ../hill.png'
  assert.equal(indexTitle(make('4', { title: '', content: sample })).description, '河面与')
})

test('目录只延长重名的五字摘要，保留标题、重复项、短句和完整字符', () => {
  const untitled = content => make('0', { title: '', content })
  const same = untitled('🌇落日把远处的桥')
  const rows = [same, untitled('🌇落日把远处的灯'), same, untitled('**山顶**的风把雾吹开'), make('🌇落日把远')]
  assert.deepEqual(indexTitles(rows).map(row => row.caption),
    ['🌇落日把远处的桥', '🌇落日把远处的灯', '🌇落日把远处的桥', '山顶的风把...', '🌇落日把远'])
  assert.equal(indexTitles([same])[0].caption, '🌇落日把远...')
  assert.equal(indexTitles([same, same])[1].caption, '🌇落日把远...')
})

test('当前网格编辑后保留排序位置，重新查询和主动置顶仍用最新排序', () => {
  const before = make('Z', { updatedAt: 10 })
  const after = { ...before, updatedAt: 30, title: 'A' }
  const other = make('B', { updatedAt: 20 })
  const layout = rememberCardPosition(new Map(), [other, before], before.id, 180)
  for (const sort of ['default', 'updated', 'title']) {
    const grid = (note, anchors) => queryNotes([note, other], { kind: 'home' }, EMPTY_QUERY, sort, anchors)
    assert.deepEqual(ids(grid(after, layout).visibleNotes), ['B', 'Z'])
    assert.deepEqual(ids(grid(after).visibleNotes), ['Z', 'B'])
    assert.deepEqual(ids(grid({ ...after, pinned: true }, layout).pinnedNotes), ['Z'])
  }
})

test('同一批导入的同名同时间笔记，编辑后仍沿用原网格顺序', () => {
  const original = ['B', 'C', 'A'].map(id => make(id, { title: '归档记录' }))
  const edited = { ...original[2], content: '补充细节', updatedAt: 2 }
  const layout = rememberCardPosition(new Map(), original, original[2].id, 180)
  const latest = sortNotes([original[0], original[1], edited])
  assert.deepEqual(ids(latest), ['A', 'B', 'C'])
  for (const sort of ['default', 'updated', 'created', 'title']) {
    const result = queryNotes(latest, { kind: 'home' }, EMPTY_QUERY, sort, layout)
    assert.deepEqual(ids(result.visibleNotes), ['B', 'C', 'A'])
    assert.equal(result.visibleNotes[2].content, '补充细节')
  }
})

test('重复模板末尾的差异仍能区分，目录提示保持简短', () => {
  const template = '每周读书笔记'.repeat(70)
  const notes = ['🌄', '🌅'].map(mark => make('', { title: '', content: template + mark }))
  const titles = indexTitles(notes)
  assert.deepEqual(titles.map(item => item.caption), ['每周读书…🌄', '每周读书…🌅'])
  assert.ok(titles.every(item => item.description.length === 100))
})

test('旧图无法完整转换时保留原值，恢复稿只改写正文中原件使用的受管链接', () => {
  const root = '/local/Crow Note'
  const path = root + '/a/b/file.md'
  const images = [root + '/.crow-note/assets/1.png']
  assert.deepEqual(markdownBody('~~~', images, root, path), { content: '~~~', images })
  const external = [...images, '/outside/other.png']
  assert.deepEqual(markdownBody('正文', external, root, path), { content: '正文', images: external })
  const src = '../../.crow-note/assets/1.png'
  const sample = '`![例子](' + src + ')`\n\n![其他](../other.png)'
  const original = make('0', { content: sample + '\n\n![湖面](' + src + ' "月色")' })
  assert.equal(asRootDraft(original, root, path).content, sample + '\n\n![湖面](.crow-note/assets/1.png "月色")')
  assert.equal(asRootDraft(original, root, root + '/file.md'), original)
  const wrapped = make('1', { content: `[![图](${src})](${src} "查看")\n\n[原图]: <${src}>` })
  assert.equal(asRootDraft(wrapped, root, path).content, wrapped.content.replaceAll('../../', ''))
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

test('万篇移动只改相邻项，同序号、无显式顺序和编辑后暂留原位也能得到准确顺序', () => {
  const move = (items, i, direction) => {
    const changes = moveOrders(items, i, direction)
    const desired = items.slice()
    desired.splice(i + direction, 0, ...desired.splice(i, 1))
    const saved = items.map(note => changes.has(note)
      ? { ...note, updatedAt: 100000 + note.id, order: changes.get(note) } : note)
    assert.deepEqual(ids(sortNotes(saved)), ids(desired))
    for (const order of changes.values()) assert.ok(Number.isSafeInteger(order))
    return changes
  }
  const normal = Array.from({ length: 10000 }, (_, i) => make(i, { order: i }))
  for (const i of [0, 4000, 9998]) assert.equal(move(normal, i, 1).size, 2)
  assert.equal(moveOrders(normal, 0, -1).size, 0)
  assert.equal(moveOrders(normal, -1, 1).size, 0)
  for (const keys of [[1, 1], [0, 0, 0, 0, 0], [0, 1, 1, 2, 3], [0, -5000, 2, 3], [null, -1, null, 0],
    [Number.MIN_SAFE_INTEGER, 0, Number.MAX_SAFE_INTEGER]]) {
    const items = keys.map((order, i) => make(i, { order }))
    for (let i = 1; i < items.length; i++) {
      move(items, i, -1)
      move(items, i - 1, 1)
    }
  }
})

test('标题排序仅在相同摘要组内使用全文名次，不混合中文和表情组成的不同模板', () => {
  const prefix = '🐦'.repeat(90)
  const records = ['Bz', 'Aa', 'Ba', 'Az'].map(id => make(id, { title: '', content: prefix + id.slice(0, 1) }))
  const order = new Map(records.map(item => [item, {
    group: item.id.startsWith('A') ? 1 : 2, rank: item.id.endsWith('z') ? 1 : 0,
  }]))
  const result = queryNotes(records, { kind: 'home' }, EMPTY_QUERY, 'title', undefined, undefined, order)
  assert.deepEqual(ids(result.visibleNotes), ['Aa', 'Az', 'Ba', 'Bz'])
})
