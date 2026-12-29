import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Schema } from '@milkdown/kit/prose/model'
import { toMarkdown } from 'mdast-util-to-markdown'
import { documentMarkdown } from '../src/lib/documentMarkdown.ts'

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
