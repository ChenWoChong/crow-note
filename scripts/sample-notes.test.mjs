import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  appendFileSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync,
  rmSync, symlinkSync, unlinkSync, writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

function sandbox(t) {
  const home = mkdtempSync(join(tmpdir(), 'Crow Note test-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const vault = join(home, 'Documents', 'Crow Note')
  const target = join(vault, 'Crow-Note-10')
  const trash = join(home, '.Trash')
  mkdirSync(trash)
  const run = (action, status = 0) => {
    const result = spawnSync(process.execPath, [join(import.meta.dirname, 'sample-notes.mjs'), action], {
      env: { ...process.env, HOME: home }, encoding: 'utf8',
    })
    assert.equal(result.status, status, result.stderr || result.stdout)
    return result.stdout
  }
  return { home, vault, target, trash, run }
}

test('install:local 仅在安装成功后导入，debug 覆盖 release 时也补齐样本', {
  skip: process.platform !== 'darwin',
}, (t) => {
  const { home, target } = sandbox(t)
  const apps = join(home, 'Applications')
  mkdirSync(apps)
  copyFileSync(join(import.meta.dirname, '../package.json'), join(home, 'package.json'))
  symlinkSync(import.meta.dirname, join(home, 'scripts'))
  const install = profile => spawnSync('npm', ['run', 'install:local'], {
    cwd: home, encoding: 'utf8',
    env: { ...process.env, HOME: home, CROW_NOTE_PROFILE: profile, CROW_NOTE_APPLICATIONS: apps },
  })
  assert.notEqual(install('release').status, 0)
  assert.ok(!existsSync(target))
  const file = join(target, '01-074-lenet.md')
  for (const profile of ['release', 'debug']) {
    const app = join(home, 'src-tauri', 'target', profile, 'bundle', 'macos', 'Crow Note.app')
    mkdirSync(app, { recursive: true })
    writeFileSync(join(app, 'profile'), profile)
    const result = install(profile)
    assert.equal(result.status, 0, result.stderr)
    assert.equal(readFileSync(join(apps, 'Crow Note.app', 'profile'), 'utf8'), profile)
    assert.ok(existsSync(file))
    if (profile === 'release') unlinkSync(file)
  }
})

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

test('每次安装都检查样本，空目录与缺失文件可以补齐，已编辑的内容原样保留', (t) => {
  const { target, run } = sandbox(t)
  mkdirSync(target, { recursive: true })
  run('auto')
  const edited = join(target, '01-074-lenet.md')
  const missing = join(target, '02-009-slices-intro.md')
  const photo = join(target, 'images', '0a74d34c36c0251df628.png')
  const note = readFileSync(missing)
  const picture = readFileSync(photo)
  appendFileSync(edited, '保留我的修改')
  const current = readFileSync(edited)
  for (const action of ['auto', 'import']) {
    unlinkSync(missing)
    unlinkSync(photo)
    assert.match(run(action), /10 篇.*12 张/)
    assert.deepEqual(readFileSync(edited), current)
    assert.deepEqual(readFileSync(missing), note)
    assert.deepEqual(readFileSync(photo), picture)
  }
})

test('混入个人文件或同名替换时，补齐和清理都在改动之前停止', (t) => {
  const { target, run, trash } = sandbox(t)
  run('import')
  const missing = join(target, '02-009-slices-intro.md')
  unlinkSync(missing)
  const extra = join(target, 'images', '个人图片.png')
  writeFileSync(extra, 'private')
  run('auto', 1)
  run('delete', 1)
  assert.ok(!existsSync(missing))
  assert.equal(readFileSync(extra, 'utf8'), 'private')
  rmSync(extra)
  const file = join(target, '01-074-lenet.md')
  writeFileSync(file, '同名个人笔记')
  run('import', 1)
  run('delete', 1)
  assert.ok(!existsSync(missing))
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
  const meta = join(vault, '.crow-note')
  symlinkSync(external, meta)
  run('import', 1)
  unlinkSync(meta)
  mkdirSync(target)
  symlinkSync(external, join(target, 'images'))
  run('auto', 1)
  run('import', 1)
  assert.deepEqual(readdirSync(target), ['images'])
  assert.deepEqual(readdirSync(external), [])
})
