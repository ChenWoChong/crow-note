import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync,
  rmSync, symlinkSync, unlinkSync, writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

function sandbox(t) {
  const home = mkdtempSync(join(tmpdir(), 'Crow Note test-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const support = join(home, 'Library', 'Application Support', 'com.wochong.crownote.clone')
  const vault = join(support, 'crow-test-note')
  const target = join(vault, 'Crow-Note-10')
  const trash = join(home, '.Trash')
  mkdirSync(trash)
  mkdirSync(support, { recursive: true })
  const run = (action, status = 0) => {
    const result = spawnSync(process.execPath, [join(import.meta.dirname, 'sample-notes.mjs'), action], {
      env: { ...process.env, HOME: home }, encoding: 'utf8',
    })
    assert.equal(result.status, status, result.stderr || result.stdout)
  }
  return { home, vault, target, trash, run }
}

test('首次安装导入 10 篇和 12 张图片，重复安装保留编辑，移除后直到主动恢复才重新导入', (t) => {
  const { vault, target, trash, run } = sandbox(t)
  run('auto')
  const notes = readdirSync(target).filter(file => file.endsWith('.md'))
  assert.equal(notes.length, 10)
  const images = new Set()
  for (const file of notes) {
    const text = readFileSync(join(target, file), 'utf8')
    assert.match(text, /^labels: \["排版精选 10"\]$/m)
    for (const [, image] of text.matchAll(/!\[.*?\]\(\.\/images\/([^)]+)\)/g)) {
      assert.ok(existsSync(join(target, 'images', image)))
      images.add(image)
    }
  }
  assert.equal(images.size, 12)
  const file = join(target, notes[0])
  const original = readFileSync(file, 'utf8')
  appendFileSync(file, '测试编辑')
  writeFileSync(join(vault, '个人笔记.md'), '请保留')
  run('auto')
  run('import')
  assert.equal(readFileSync(file, 'utf8'), original + '测试编辑')
  run('delete')
  run('delete')
  run('auto')
  assert.ok(!existsSync(target))
  assert.equal(readFileSync(join(vault, '个人笔记.md'), 'utf8'), '请保留')
  assert.equal(readdirSync(trash).length, 1)
  assert.equal(readFileSync(join(trash, readdirSync(trash)[0], notes[0]), 'utf8'), original + '测试编辑')
  run('import')
  assert.equal(readFileSync(file, 'utf8'), original)
  rmSync(target, { recursive: true })
  run('auto')
  assert.ok(existsSync(file))
})

test('额外文件和被替换的同名笔记阻止清理', (t) => {
  const { target, run, trash } = sandbox(t)
  run('import')
  const extra = join(target, 'images', '个人图片.png')
  writeFileSync(extra, 'private')
  run('delete', 1)
  assert.equal(readFileSync(extra, 'utf8'), 'private')
  rmSync(extra)
  const file = join(target, '01-074-lenet.md')
  writeFileSync(file, '同名个人笔记')
  run('delete', 1)
  assert.equal(readFileSync(file, 'utf8'), '同名个人笔记')
  assert.deepEqual(readdirSync(trash), [])
})

test('不能通过符号链接写入或清理其他库', (t) => {
  const { home, vault, target, run } = sandbox(t)
  const external = join(home, '其他库')
  mkdirSync(external)
  mkdirSync(vault, { recursive: true })
  symlinkSync(external, target)
  run('auto', 1)
  run('delete', 1)
  unlinkSync(target)
  symlinkSync(external, join(vault, '.crow-note'))
  run('import', 1)
  assert.deepEqual(readdirSync(external), [])
})
