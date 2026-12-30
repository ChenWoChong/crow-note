import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Schema } from '@milkdown/kit/prose/model'
import { toMarkdown } from 'mdast-util-to-markdown'
import { documentMarkdown } from '../src/lib/documentMarkdown.ts'
import { markdownParser } from '../src/lib/markdownIndex.ts'

const schema = new Schema({ nodes: {
  doc: { content: 'block+' }, text: { group: 'inline' },
  paragraph: { group: 'block', content: 'text*' },
  code_block: { group: 'block', content: 'text*' },
  heading: { group: 'block', content: 'text*' },
  blockquote: { group: 'block', content: 'paragraph+' },
} })
const block = (value, name = 'paragraph') => schema.node(name, null, value ? schema.text(value) : [])
const quote = value => schema.node('blockquote', null, [block(value)])
const doc = (...nodes) => schema.node('doc', null, nodes)
function toTree(node) {
  const children = node.content.content.map(toTree)
  switch (node.type.name) {
    case 'doc':
      if (node.lastChild?.type.name === 'paragraph' && !node.lastChild.content.size) children.pop()
      return { type: 'root', children }
    case 'text': return { type: 'text', value: node.text }
    case 'heading': return { type: 'heading', depth: 2, children }
    case 'code_block': return { type: 'code', lang: 'go', value: node.textContent }
    case 'blockquote': return { type: 'blockquote', children }
    case 'paragraph': return { type: 'paragraph', children: children.length ? children : [{ type: 'html', value: '<br />' }] }
  }
}
function check(options = {}) {
  const writer = documentMarkdown()
  const serialize = value => toMarkdown(toTree(value), options)
  return (value, expected) => {
    const calls = []
    const actual = writer.write(value, input => {
      calls.push(input.childCount)
      return toMarkdown(toTree(input), { ...options, handlers: { root: writer.root } })
    })
    assert.equal(actual, serialize(value))
    assert.deepEqual(calls, [expected])
  }
}

test('多段长文连续输入只转换一个块，与每次全量转换的输出逐字一致', () => {
  const verify = check()
  const nodes = [block('标题', 'heading'), block('重复段落'), block('字符串\n', 'code_block'),
    block('重复段落'), block('正文'.repeat(3000)), block('')]
  verify(doc(...nodes), nodes.length)
  for (const i of [0, 1, 2, 3, 4]) {
    for (const suffix of ['*转义*', '  ', '🐦', '\n下一行', '[链接](#)', '\\', ' #', '1. ', '~~', '<u>']) {
      nodes[i] = block(nodes[i].textContent + suffix, nodes[i].type.name)
      verify(doc(...nodes), 1)
    }
  }
})

test('空段、引文、跨块、结构变化、短文和非标准分隔符都走原转换器', () => {
  const verify = check()
  const text = block('长文'.repeat(2500))
  const first = quote('引文')
  verify(doc(first, text, block('')), 3)
  verify(doc(first, text, block('末行')), 3)
  verify(doc(first, text, block('末行2')), 1)
  verify(doc(quote('修改'), text, block('末行3')), 3)
  verify(doc(first, text), 2)
  verify(doc(quote('替换'), text), 2)
  verify(doc(text, block('')), 2)
  verify(doc(block('短文'), block('')), 2)
  const uncommon = check({ join: [() => false] })
  uncommon(doc(text, block('甲')), 2)
  uncommon(doc(text, block('乙')), 2)
})

test('撤销到载入版本使用原文，快照可跨编辑器恢复，切换磁盘版本清空旧来源', () => {
  const writer = documentMarkdown()
  const source = '[外链][d]\n\n[d]: https://example.org'
  const initial = doc(block('外链'))
  writer.reset(initial, source)
  const never = () => assert.fail('原文不应重新序列化')
  assert.equal(writer.write(doc(block('外链')), never), source)
  assert.equal(writer.snapshot(source), undefined)
  const prior = writer.snapshot('外链！')
  const restored = schema.nodeFromJSON(prior.json)
  assert.ok(restored.eq(initial))
  writer.reset(doc(block('外链！')), '外链！', { doc: restored, content: prior.content })
  assert.equal(writer.write(initial, never), source)
  assert.equal(writer.write(doc(block('外链！')), never), '外链！')
  writer.reset(doc(block('外部')), '外部')
  assert.equal(writer.write(initial, () => '外链\n'), '外链\n')
})

test('长文首字只转换改动块，原有缩进、代码围栏、引用定义和结尾逐字保留', () => {
  const writer = documentMarkdown()
  const prefix = '头部'.repeat(2400)
  const suffix = '~~~js\n42\n~~~\n\n[d]: https://example.org'
  const raw = prefix + '\n\n正文\n\n' + suffix
  writer.sourceBlocks(raw, markdownParser.parse(raw))
  const nodes = [block(prefix), block('正文'), block('42', 'code_block'), block('')]
  writer.reset(doc(...nodes), raw)
  const calls = []
  const serialize = value => {
    calls.push(value.childCount)
    return toMarkdown(toTree(value), { handlers: { root: writer.root } })
  }
  for (const word of ['修改', '修改后🐦']) {
    nodes[1] = block(word)
    assert.equal(writer.write(doc(...nodes), serialize), prefix + '\n\n' + word + '\n\n' + suffix)
  }
  nodes[1] = block('正文')
  assert.equal(writer.write(doc(...nodes), serialize), raw)
  assert.deepEqual(calls, [1, 1])
  nodes[0] = block('变化' + prefix)
  nodes[1] = block('变化')
  const changed = doc(...nodes)
  assert.equal(writer.write(changed, serialize), toMarkdown(toTree(changed)))
  assert.equal(calls.at(-1), changed.childCount)
  // A second edit was undone. The restored first paragraph has a new
  // identity, but the earlier edit must still reproduce its exact bytes.
  nodes[0] = block(prefix)
  nodes[1] = block('修改后🐦')
  assert.equal(writer.write(doc(...nodes), serialize), prefix + '\n\n修改后🐦\n\n' + suffix)
  assert.equal(calls.at(-1), 1)
})

test('只改首段或尾段时保留原始换行和文件末尾，单换行相邻的块须整篇转换', () => {
  const long = '长文'.repeat(2300)
  for (const newline of ['\n', '\r\n']) {
    const source = [long, '', '结尾', ''].join(newline)
    const writer = documentMarkdown()
    writer.sourceBlocks(source, markdownParser.parse(source))
    writer.reset(doc(block(long), block('结尾')), source)
    const serialize = value => {
      assert.equal(value.childCount, 1)
      return toMarkdown(toTree(value), { handlers: { root: writer.root } })
    }
    assert.equal(writer.write(doc(block(long), block('修改')), serialize), source.replace('结尾', '修改'))
    assert.equal(writer.write(doc(block('开头' + long), block('结尾')), serialize), '开头' + source)
    const adjacent = long + newline + '## 标题' + newline
    const other = documentMarkdown()
    other.sourceBlocks(adjacent, markdownParser.parse(adjacent))
    other.reset(doc(block(long), block('标题', 'heading')), adjacent)
    const next = doc(block(long), block('标题改', 'heading'))
    assert.equal(other.write(next, value => {
      assert.equal(value.childCount, 2)
      return toMarkdown(toTree(value), { handlers: { root: other.root } })
    }), toMarkdown(toTree(next)))
  }
})

test('后台解析与编辑器首次就绪之间文件换版，即使块数相同也不用旧偏移', () => {
  const prefix = '长文字'.repeat(1800)
  const previous = prefix + '\n\n旧段\n'
  const loaded = prefix + '\n\n新版\n'
  const writer = documentMarkdown()
  writer.sourceBlocks(previous, markdownParser.parse(previous))
  writer.reset(doc(block(prefix), block('新版')), loaded)
  const current = doc(block(prefix), block('写入新版本'))
  assert.equal(writer.write(current, value => {
    assert.equal(value.childCount, 2)
    return toMarkdown(toTree(value), { handlers: { root: writer.root } })
  }), toMarkdown(toTree(current)))
})

test('超长引文按结构定位同名段落，只转换改动行。多行、换行或原文写法不一致时走整篇', () => {
  const text = '这是完全相同的引文段落，包含中文和 English'
  const rows = Array(240).fill(text)
  const raw = rows.map(line => '> ' + line).join('\n>\n')
  const make = lines => doc(schema.node('blockquote', null, lines.map(line => block(line))), block(''))
  const writer = documentMarkdown()
  const calls = []
  const serialize = value => {
    calls.push(value.childCount)
    return toMarkdown(toTree(value), { handlers: { root: writer.root } })
  }
  writer.sourceBlocks(raw, markdownParser.parse(raw))
  writer.reset(make(rows), raw)
  const revised = rows.with(200, '已改' + text)
  assert.equal(writer.write(make(revised), serialize), revised.map(line => '> ' + line).join('\n>\n'))
  assert.equal(writer.write(make(rows), serialize), raw)
  assert.deepEqual(calls, [2])
  for (const change of [revised.with(201, '跨段'), rows.with(200, '另起\n一行'), rows.with(100, '')]) {
    const input = make(change)
    assert.equal(writer.write(input, serialize), toMarkdown(toTree(input)))
  }
  const mismatch = documentMarkdown()
  const alternate = raw.replaceAll('中文', '原文')
  mismatch.sourceBlocks(alternate, markdownParser.parse(alternate))
  mismatch.reset(make(rows), alternate)
  const input = make(revised)
  assert.equal(mismatch.write(input, value => toMarkdown(toTree(value), { handlers: { root: mismatch.root } })), toMarkdown(toTree(input)))
})
