import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ByteCache } from '../src/lib/byteCache.ts'
import { markdownPreview, toggleMarker, updatedPreview } from '../src/lib/markdownPreview.ts'

const preview = (content, fullBlock) => markdownPreview({ title: '', content }, fullBlock)

test('预览保留开头的引用、下划线和图片，摘要还会统计截断范围外的有效链接', () => {
  const content = [
    '<u>重点</u> ![图][p] [文档][d]', '文本'.repeat(1600),
    'https://one.test https://two.test https://three.test https://four.test',
    '~~~\nhttps://code.test\n~~~', '[p]: https://img.test', '[d]: https://one.test',
  ].join('\n\n')
  const { blocks, clipped, links, linkCount } = preview(content)
  assert.equal(clipped, true)
  assert.equal(blocks.length, 2)
  const first = blocks[0].children
  assert.equal(first[0].type, 'underline')
  assert.equal(first[0].children[0].value, '重点')
  assert.equal(first[2].url, 'https://img.test')
  assert.equal(first[4].url, 'https://one.test')
  assert.equal(linkCount, 4)
  assert.deepEqual(links.map(link => link.url), ['https://one.test', 'https://two.test', 'https://three.test'])
})

test('长段落、行内节点、表格和代码块都有独立上限，复制的表格和代码不截断', () => {
  const text = preview('1' + '🐦'.repeat(4000))
  assert.ok(text.clipped)
  assert.equal(text.blocks[0].children[0].value, '1' + '🐦'.repeat(1023))
  const inline = preview('**粗体** '.repeat(800))
  assert.ok(inline.clipped)
  assert.ok(inline.blocks[0].children.length < 180)
  const table = '|甲|乙|\n|---|---|\n' + '|丙|丁|\n'.repeat(200)
  const code = 'const a = 123;\n'.repeat(300).trimEnd()
  const input = '## 标题\n\n' + table + '\n~~~js\n' + code + '\n~~~'
  const block = preview(input).blocks[1]
  assert.equal(block.type, 'table')
  assert.equal(block.children.length, 19)
  const full = preview(input, block.offset).blocks[0]
  assert.equal(full.children.length, 201)
  assert.equal(input.slice(full.offset, full.end), table.trimEnd())
  const fence = '~~~js\n' + code + '\n~~~'
  assert.equal(preview(fence).blocks[0].value.split('\n').length, 20)
  assert.equal(preview(fence, 0).blocks[0].value, code)
  assert.deepEqual(preview(fence, 1).blocks, [])
})

test('任务标记以原文字符位置为准，包含空行、嵌套、引文但跳过代码', () => {
  const content = '🐦\r\n\r\n> - [ ] 任务\r\n>   - [X]\r\n\r\n~~~\r\n- [ ] 示例\r\n~~~'
  const { blocks } = preview(content)
  const [item] = blocks[1].children[0].children
  const child = item.children[1].children[0]
  assert.equal(item.checked, false)
  assert.equal(child.checked, true)
  assert.equal(toggleMarker(content, child.offset), content.replace('[X]', '[ ]'))
  assert.equal(toggleMarker(content, item.offset), content.replace('[ ]', '[x]'))
  assert.equal(toggleMarker(content, item.offset + 1), content)
  assert.equal(blocks[2].type, 'code')
})

test('按字节淘汰最近最少访问项，覆盖和超大项不会误删其他缓存', () => {
  const cache = new ByteCache(10)
  cache.set('a', '甲', 4)
  cache.set('b', '乙', 5)
  assert.equal(cache.get('a'), '甲')
  cache.set('c', '丙', 4)
  assert.equal(cache.get('b'), undefined)
  cache.set('c', '丁', 6)
  cache.set('a', '大', 20)
  assert.equal(cache.get('a'), undefined)
  assert.equal(cache.get('c'), '丁')
  cache.delete('c')
  assert.equal(cache.get('c'), undefined)
})

test('只复用精确匹配的单次勾选，其他行与链接沿用原节点，正文变化必须重新解析', () => {
  const text = '- [ ] 任务\n  - [X] 第二项\n\nhttps://example.test'
  const before = preview(text)
  const changed = text.replace('[X]', '[ ]')
  const after = updatedPreview(before, text, changed)
  assert.deepEqual(after, preview(changed))
  assert.equal(after.blocks[1], before.blocks[1])
  assert.equal(after.links, before.links)
  assert.equal(updatedPreview(before, text, text), before)
  assert.equal(updatedPreview(before, text, changed.replace('任务', '变化')), undefined)
  assert.equal(updatedPreview(before, text, changed.replace('[ ]', '[x]')), undefined)
  assert.equal(updatedPreview(before, text, text + ' '), undefined)
  assert.deepEqual(before, preview(text))
})
