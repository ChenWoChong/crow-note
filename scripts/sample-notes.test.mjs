import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

function setup(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'crow-samples-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  const script = join(import.meta.dirname, 'sample-notes.mjs')
  const run = (...args) => execFileSync(process.execPath, [script, ...args], { cwd, stdio: 'pipe' })
  return { cwd, vault: join(cwd, 'test-vault.local'), run }
}

test('40 档长度，每档各一篇文字、代码、混排，重复创建不覆盖', t => {
  const { vault, run } = setup(t)
  run('create')
  const names = readdirSync(vault).filter(name => name.endsWith('.md'))
  assert.equal(names.length, 120)
  const sizes = new Map()
  for (const name of names) {
    const raw = readFileSync(join(vault, name), 'utf8')
    assert.ok(raw.startsWith(`---\nid: "${name.slice(0, -3)}"\n`))
    const body = raw.slice(raw.indexOf('\n---\n') + 5, -1)
    const size = [...body].length
    assert.equal(Number(name.split('-')[2]), size)
    const kind = name.at(-4)
    assert.equal(body.includes('`'), kind !== '1')
    if (kind === '3') assert.match(body.split('`')[0], /\p{Script=Han}/u)
    if (!sizes.has(size)) sizes.set(size, [])
    sizes.get(size).push(kind)
  }
  assert.equal(sizes.size, 40)
  assert.equal(Math.min(...sizes.keys()), 8)
  assert.equal(Math.max(...sizes.keys()), 2000)
  for (const kinds of sizes.values()) assert.deepEqual(kinds.sort(), ['1', '2', '3'])

  const edited = join(vault, names[0])
  writeFileSync(edited, '编辑后的正文', { flag: 'a' })
  unlinkSync(join(vault, names[1]))
  run('create')
  assert.ok(readFileSync(edited, 'utf8').endsWith('编辑后的正文'))
  assert.equal(readdirSync(vault).length, 121)
  run('delete')
  assert.equal(readdirSync(vault).length, 121)
  run('delete', '--yes')
  run('delete', '--yes')
  assert.deepEqual(readdirSync(vault), [])
})

test('保留其他笔记、同名文件、替换后的配图和符号链接', t => {
  const { vault, run } = setup(t)
  run('create')
  const keep = ['个人.md', 'crow-sample-0008-1.md', 'crow-sample.png']
  for (const name of keep) writeFileSync(join(vault, name), '保留')
  const link = 'crow-sample-0008-2.md'
  unlinkSync(join(vault, link))
  symlinkSync('个人.md', join(vault, link))
  run('create')
  run('delete', '--yes')
  assert.deepEqual(readdirSync(vault).sort(), [...keep, link].sort())
  for (const name of keep) assert.equal(readFileSync(join(vault, name), 'utf8'), '保留')
})

test('拒绝把符号链接当作测试库', t => {
  const { cwd, vault, run } = setup(t)
  symlinkSync(cwd, vault)
  assert.throws(() => run('create'), /符号链接/)
  assert.throws(() => run('delete', '--yes'), /符号链接/)
})
