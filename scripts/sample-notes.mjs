import { execFileSync } from 'node:child_process'
import {
  lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmdirSync, rmSync,
} from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const name = 'Crow-Note-10'
const archive = fileURLToPath(new URL(`./fixtures/${name}.zip`, import.meta.url))
const support = join(homedir(), 'Library', 'Application Support', 'com.wochong.crownote.clone')
const vault = join(support, 'crow-test-note')
const target = join(vault, name)
const meta = join(vault, '.crow-note')
const disabled = join(meta, `${name}.disabled`)

function hasDirectory(path) {
  const stat = lstatSync(path, { throwIfNoEntry: false })
  if (stat && !stat.isDirectory()) throw new Error(`拒绝使用符号链接或非目录路径 ${path}`)
  return Boolean(stat)
}

function matchesSample(original, path) {
  if (!lstatSync(original, { throwIfNoEntry: false })?.isFile()) return false
  if (!original.endsWith('.md')) return readFileSync(original).equals(readFileSync(path))
  // 允许在应用中编辑测试笔记，但不能按文件名移走同名的个人笔记。
  const header = readFileSync(original, 'utf8').match(/^---\nid: "crow-pick-\d+"\n/)?.[0]
  return header && readFileSync(path, 'utf8').startsWith(header)
}

function checkPackage(source, current) {
  for (const entry of readdirSync(current, { withFileTypes: true })) {
    const path = join(current, entry.name)
    const original = join(source, entry.name)
    if (entry.name === '.DS_Store' && entry.isFile()) continue
    if (entry.isDirectory() && hasDirectory(original)) {
      checkPackage(original, path)
      continue
    }
    if (entry.isFile() && matchesSample(original, path)) continue
    throw new Error(`发现非样本文件或被替换的资源，已保留整个目录。请先移出 ${path}`)
  }
}

function main(action) {
  if (!['auto', 'import', 'delete'].includes(action) || process.argv.length !== 3) {
    throw new Error('用法  npm run samples -- import | delete | auto')
  }
  hasDirectory(support)
  hasDirectory(vault)
  hasDirectory(meta)
  const optedOut = hasDirectory(disabled)
  if (action === 'auto' && optedOut) return console.log('已关闭自动导入，跳过排版精选 10。')

  const installed = hasDirectory(target)
  if (action === 'delete' && !installed) {
    mkdirSync(disabled, { recursive: true })
    return console.log('测试包已不存在，已关闭自动导入。')
  }
  if (installed && action !== 'delete') {
    if (optedOut) rmdirSync(disabled)
    return console.log(`目录已存在，保留原内容，不重复导入。\n${target}`)
  }

  // 隐藏临时目录不会被扫描。完整解压后一次移入，避免出现缺图的半包。
  mkdirSync(meta, { recursive: true })
  const temp = mkdtempSync(join(meta, 'samples-'))
  try {
    execFileSync('/usr/bin/unzip', ['-q', archive, '-d', temp])
    const source = join(temp, name)
    if (action === 'delete') {
      checkPackage(source, target)
      const trash = join(homedir(), '.Trash')
      if (!hasDirectory(trash)) throw new Error('找不到 macOS 废纸篓，保留原目录。')
      const destination = join(trash, `${name}-${Date.now()}`)
      renameSync(target, destination)
      mkdirSync(disabled, { recursive: true })
      console.log(`测试包已移到废纸篓，已关闭自动导入。\n${destination}`)
    } else {
      renameSync(source, target)
      if (optedOut) rmdirSync(disabled)
      console.log(`已导入排版精选 10 和 12 张本地配图。\n${target}`)
    }
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
}

try {
  main(process.argv[2])
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
