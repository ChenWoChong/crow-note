import { lstatSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { bodies, lengths } from './markdown-samples.mjs'

const vault = resolve('test-vault.local')
const kinds = ['文字', '代码', '代码与文字']
const colors = ['default', 'coral', 'peach', 'sand', 'mint', 'sage', 'fog', 'storm', 'dusk', 'blossom', 'clay', 'chalk']
const imageName = 'crow-sample.png'

function samples() {
  const files = []
  const now = Date.now()
  for (const [index, size] of lengths.entries()) {
    for (const [kind, body] of bodies(index).entries()) {
      const id = `crow-sample-${String(size).padStart(4, '0')}-${kind + 1}`
      if ([...body].length !== size) throw new Error(`${id} 正文长度不符`)
      const type = kinds[kind]
      const time = now - files.length * 60_000
      const meta = {
        id,
        title: size === 8 ? '' : `${size} 字符 · ${type}`,
        color: colors[files.length % colors.length],
        pinned: false,
        archived: false,
        trashed: false,
        isChecklist: body.split('\n').every(line => /^- \[[x ]\] /.test(line)),
        labels: ['Markdown 测试', type],
        createdAt: time,
        updatedAt: time,
      }
      if (size === 2000 && kind === 0) {
        meta.title += ' · 沿河散步和海岛旅行的随身记录，从清晨渡口的第一班船到傍晚返程路上的最后一盏灯'
      }
      const header = Object.entries(meta).map(([key, value]) => `${key}: ${JSON.stringify(value)}`)
      const content = ['---', ...header, '---', body, ''].join('\n')
      files.push({ name: id + '.md', id, content })
    }
  }
  files.push({ name: imageName, content: readFileSync(new URL('../public/crow.png', import.meta.url)) })
  return files
}

function run() {
  const [action, flag, ...rest] = process.argv.slice(2)
  const create = action === 'create'
  const valid = create ? flag === undefined : action === 'delete' && (flag === undefined || flag === '--yes')
  if (!valid || rest.length) {
    throw new Error('用法：npm run test-notes -- create | delete [--yes]')
  }

  const files = samples()
  console.log(`测试库：${vault}`)
  const dir = lstatSync(vault, { throwIfNoEntry: false })
  if (dir && !dir.isDirectory()) throw new Error('测试库必须是普通目录，不能是文件或符号链接')
  if (create && !dir) mkdirSync(vault)

  let notes = 0
  let images = 0
  for (const { name, id, content } of files) {
    const path = join(vault, name)
    const existing = lstatSync(path, { throwIfNoEntry: false })
    if (create) {
      if (existing) continue
      writeFileSync(path, content, { flag: 'wx' })
    } else {
      // 仅处理固定文件名。应用保存时会重写文件头，但会保留笔记 ID。
      if (!existing?.isFile()) continue
      const data = readFileSync(path)
      if (id ? !data.toString().startsWith(`---\nid: "${id}"\n`) : !data.equals(content)) continue
      if (flag === '--yes') unlinkSync(path)
    }
    if (id) notes++
    else images++
  }

  if (create) {
    console.log(`已创建 ${notes} 篇笔记和 ${images} 张图片，跳过 ${files.length - 1 - notes} 篇同名文件。请在桌面端切换到测试库或刷新。`)
  } else if (flag === '--yes') {
    console.log(`已删除 ${notes} 篇测试笔记和 ${images} 张测试图片。`)
  } else {
    console.log(`将永久删除 ${notes} 篇测试笔记（含编辑过的样例）和 ${images} 张测试图片。确认请运行 npm run test-notes -- delete --yes`)
  }
}

try {
  run()
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
