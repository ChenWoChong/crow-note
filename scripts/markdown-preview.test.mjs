import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ByteCache } from '../src/lib/byteCache.ts'
import {
  largeGroup, longDocumentCharacters, markdownPreview, previewCharacters, shouldPageDocument, toggleMarker, updatedPreview,
} from '../src/lib/markdownPreview.ts'

const preview = (content, fullBlock) => markdownPreview({ title: '', content }, fullBlock)

test('短文段落再多也保留全文，超过预览长度的密集段落和长文才分段显示', () => {
  assert.equal(shouldPageDocument(previewCharacters - 1, 150), false)
  assert.equal(shouldPageDocument(previewCharacters, largeGroup), false)
  assert.equal(shouldPageDocument(previewCharacters, largeGroup + 1), true)
  assert.equal(shouldPageDocument(longDocumentCharacters - 1, 8), false)
  assert.equal(shouldPageDocument(longDocumentCharacters, 8), true)
})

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

test('预览在最后一个可见行后整段停止，不留下空项目、空引用或不可见任务的按钮', () => {
  const items = Array.from({ length: 42 }, (_, i) => '- [ ] **任务 ' + i + '**')
  const content = ['第一段', items.join('\n'), '> 引用', '尾段'].join('\n\n')
  const { blocks, clipped } = preview(content)
  assert.equal(clipped, true)
  assert.equal(blocks.length, 2)
  assert.equal(blocks[1].children.length, 19)
  const last = blocks[1].children.at(-1)
  assert.equal(last.task, 18)
  assert.equal(last.children[0].children[0].children[0].value, '任务 18')
  const full = preview(content, 'document')
  assert.equal(full.blocks[1].children.length, 42)
  assert.equal(full.blocks[1].children.at(-1).task, 41)
  assert.equal(full.blocks.at(-1).children[0].value, '尾段')
  assert.equal(preview(items.slice(0, 20).join('\n')).clipped, false)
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

test('全文阅读解析远端定义并按段、表格单元格和代码顺序标记落点，摘要不进入正文', () => {
  const content = ['# 标题', '[远端][ref]', '长文'.repeat(4200), '- [ ] 第一项\n- [x] 第二项',
    '| 甲 | 乙 |\n| :---: | ---: |\n| 三 | 四 |', '~~~js\n1\n2\n~~~', '[ref]: https://example.org/doc'].join('\n\n')
  assert.ok(preview(content).clipped)
  const { blocks, clipped, links } = preview(content, 'document')
  assert.equal(clipped, false)
  assert.deepEqual(links, [])
  assert.equal(blocks[1].children[0].url, 'https://example.org/doc')
  assert.equal(blocks[2].children[0].value.length, 8400)
  assert.deepEqual(blocks[3].children.map(item => item.task), [0, 1])
  assert.deepEqual(blocks[4].align, ['center', 'right'])
  const positions = []
  function record(node) {
    if (node.block != null) positions.push([node.type, node.block])
    node.children?.forEach(record)
  }
  blocks.forEach(record)
  assert.deepEqual(positions, ['heading', 'paragraph', 'paragraph', 'paragraph', 'paragraph',
    'tableCell', 'tableCell', 'tableCell', 'tableCell', 'code'].map((type, index) => [type, index]))
})

test('空列表项、空引用和非段落开头的列表项计入 ProseMirror 补齐段落，后续块序号不错位', () => {
  const cases = [
    ['-\n\n目标段', [['paragraph', 1]]],
    ['>\n\n目标段', [['paragraph', 1]]],
    ['- ~~~js\n  a\n  ~~~\n\n目标段', [['code', 1], ['paragraph', 2]]],
    ['- # 标题\n\n目标段', [['heading', 1], ['paragraph', 2]]],
    ['- - 嵌套项\n\n目标段', [['paragraph', 1], ['paragraph', 2]]],
  ]
  for (const [content, expected] of cases) {
    const { blocks } = preview(content, 'document')
    const positions = []
    const record = node => {
      if (node.block != null) positions.push([node.type, node.block])
      node.children?.forEach(record)
    }
    blocks.forEach(record)
    assert.deepEqual(positions, expected, content)
  }
})

test('段落、链接和列表里的软换行按 Milkdown 折叠为单个空格，硬换行和代码块换行保留', () => {
  const content = [
    '第一行\n第二行 \r\n第三行 [proposal\ndocument](https://example.org)。',
    '硬换行一  \n硬换行二\\\n硬换行三',
    '1. 列表项\n   续行',
    '~~~go\nfunc main() {\n\treturn\n}\n~~~',
  ].join('\n\n')
  const { blocks } = preview(content, 'document')
  assert.equal(blocks[0].children[0].value, '第一行 第二行 第三行 ')
  assert.equal(blocks[0].children[1].children[0].value, 'proposal document')
  assert.equal(blocks[1].children[1].type, 'break')
  assert.equal(blocks[1].children[3].type, 'break')
  assert.equal(blocks[2].children[0].children[0].children[0].value, '列表项 续行')
  assert.equal(blocks[3].value, 'func main() {\n\treturn\n}')
})
