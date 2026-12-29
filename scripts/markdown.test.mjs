import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { ensureSyntaxTree, highlightingFor } from '@codemirror/language'
import { EditorState } from '@codemirror/state'
import { getStyleTags } from '@lezer/highlight'
import { Schema } from '@milkdown/kit/prose/model'
import { languageIcon, orderedListAttrs, tableCsv } from '../src/lib/markdown.ts'
import { markdownCodeConfig } from '../src/lib/markdownCode.ts'

test('numbered list gutters account for the starting ordinal and the longest marker', () => {
  const attrs = (order, childCount) => orderedListAttrs({ attrs: { order }, childCount })
  assert.deepEqual(attrs(1, 9), {})
  assert.equal(attrs(1, 10).style, '--cn-md-list-gutter: 4ch')
  assert.equal(attrs(98, 3).style, '--cn-md-list-gutter: 5ch')
})

test('CSV preserves empty cells and quoted text, without changing the document', () => {
  const schema = new Schema({
    nodes: {
      doc: { content: 'row+' },
      row: { content: 'cell+' },
      cell: { content: 'text*' },
      text: {},
    },
  })
  const row = (...values) => schema.node('row', null, values.map(value =>
    schema.node('cell', null, value ? schema.text(value) : null)))
  const table = schema.node('doc', null, [
    row('标题', '说明', '来源'),
    row('a, b', '换行\n间隔  "引号"', ''),
  ])
  const original = table.toJSON()
  assert.equal(tableCsv(table), '标题,说明,来源\n"a, b","换行 间隔 ""引号""",')
  assert.deepEqual(table.toJSON(), original)
})

test('code fence aliases select a bundled symbol and unknown languages keep the text label', () => {
  const symbols = readFileSync(new URL('../public/markdown/languages.svg', import.meta.url), 'utf8')
  for (const [alias, name] of [['Py', 'python'], ['TSX', 'react'], ['c++', 'cpp'], ['sh', 'bash']]) {
    assert.equal(languageIcon(alias), name)
    assert.ok(symbols.includes('id="' + name + '"'))
  }
  assert.equal(languageIcon('custom-lang'), undefined)
})

test('editable code uses the language grammar to distinguish calls, parameters and types', async () => {
  async function tokens(alias, doc) {
    const description = markdownCodeConfig.languages.find(language => language.alias.includes(alias))
    const state = EditorState.create({ doc, extensions: [await description.load(), markdownCodeConfig.theme] })
    const result = new Map()
    // CodeMirror can yield during its initial time slice under build load.
    const tree = ensureSyntaxTree(state, state.doc.length, 1000)
    assert.equal(tree?.length, state.doc.length, alias + ' grammar must cover the complete example')
    tree.iterate({
      enter(node) {
        const style = getStyleTags(node)
        if (style) result.set(doc.slice(node.from, node.to), highlightingFor(state, style.tags))
      },
    })
    return result
  }
  const python = await tokens('python', 'net = nn.Sequential() # test')
  assert.equal(python.get('nn'), 'cn-syntax-name')
  assert.equal(python.get('Sequential'), 'cn-syntax-function')
  assert.equal(python.get('# test'), 'cn-syntax-comment')
  const go = await tokens('go', 'package main\nfunc main() { fmt.Println("hello") }')
  assert.equal(go.get('Println'), 'cn-syntax-function')
  const ts = await tokens('ts', 'function add(x: number) { return 1 }')
  assert.equal(ts.get('x'), 'cn-syntax-parameter')
  assert.equal(ts.get('number'), 'cn-syntax-type')
  assert.equal(ts.get('1'), 'cn-syntax-number')
})
