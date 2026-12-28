// npm run build:ios && node --test scripts/ios-markdown-ui.mjs
// Exercise the production phone bundle against an isolated in-memory workspace.
// The test never contacts a network origin or writes to the system clipboard.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'

const { chromium } = await import(process.env.CROW_PLAYWRIGHT || 'playwright')
const dist = new URL('../src-tauri/target/ios-dist/', import.meta.url)
const origin = 'https://phone.crow.test'
const mixed = [
  '## 准备环境', '第一步 **关闭窗口**，参阅 [文档](https://example.org/setup)。', '运行 `python3`。',
  '11. 安装组件\n12. 选择环境\n    1. 配置路径', '> 提示\n>\n> 可离线使用。',
  '- [ ] 检查配置\n- [x] 备份\n- 常规条目',
  '~~~js\nconst value = "a fairly long line for a narrow screen"\n~~~',
  '| 名称 | 数量 |\n| --- | --- |\n| 示例 | 2 |',
].join('\n\n')
let browser
before(async () => { browser = await chromium.launch({ channel: 'chrome', headless: true }) })
after(async () => { await browser?.close() })

async function phone(t, { content = mixed, first = {}, extra = [], theme = 'light', width = 390, route = 'home', drafts = [], empty = false } = {}) {
  const page = await browser.newPage({
    viewport: { width, height: 844 }, locale: 'zh-CN', isMobile: true, hasTouch: true, reducedMotion: 'reduce',
  })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  t.after(async () => { await page.close(); assert.deepEqual(errors, []) })
  page.setDefaultTimeout(4200)
  await page.route('**/*', route => {
    const url = new URL(route.request().url())
    const path = new URL(url.pathname === '/' ? 'index.html' : url.pathname.slice(1), dist)
    if (url.origin !== origin || !path.href.startsWith(dist.href)) {
      errors.push('Unexpected network request for ' + url.href)
      return route.abort()
    }
    return route.fulfill({ path: fileURLToPath(path) })
  })
  await page.addInitScript(({ content, first, extra, theme, drafts, empty }) => {
    Object.defineProperty(navigator, 'clipboard', { value: {
      writeText: async text => { window.copied = text },
      write: async ([item]) => { window.copied = await (await item.getType('text/plain')).text() },
    } })
    const key = 'crow-note:browser-workspace-v1'
    if (localStorage.getItem(key)) return
    const vaultPath = '/local/Crow Note'
    const notes = [first, ...extra].map((overrides, i) => ({
      id: String(i), fileName: i + '.md', path: vaultPath + '/' + i + '.md',
      title: i ? '对照笔记 ' + i : '离线工作手册', content,
      pinned: false, archived: false, trashed: false, isChecklist: false, color: 'default',
      labels: [], reminder: null, images: [], order: i, createdAt: 10000 - i, updatedAt: 10000 - i,
      ...overrides,
    }))
    localStorage.setItem(key, JSON.stringify({ vaultPath, notes: empty ? [] : notes, labels: notes[0].labels }))
    localStorage.setItem('crow-note:view', 'split')
    if (drafts.length) localStorage.setItem('crow-note:drafts-v1:ios-device', JSON.stringify(
      drafts.map(content => ({ ...notes[0], id: undefined, path: undefined, title: '', content }))))
    localStorage.setItem('crow-note:ios-appearance', theme)
    localStorage.setItem('crow-note:ios-library', 'device')
  }, { content, first, extra, theme, drafts, empty })
  await page.goto(origin + '/#' + route)
  await page.locator(empty ? '.cn-ios-empty' : '#ios-note-0').waitFor()
  return page
}

const workspace = page => page.evaluate(() => JSON.parse(localStorage.getItem('crow-note:browser-workspace-v1')))
const button = (scope, name) => scope.getByRole('button', { name, exact: true })
async function detail(page) {
  await page.locator('#ios-note-0').getByText('离线工作手册', { exact: true }).first().tap()
  const editor = page.locator('.cn-ios-editor')
  await editor.locator('.ProseMirror').waitFor()
  return editor
}

for (const theme of ['light', 'dark']) {
  test('全文沿用桌面混排、代码着色和表格，窄屏可触控 · ' + theme, async t => {
    const page = await phone(t, { theme, width: 320 })
    const editor = await detail(page)
    const body = editor.locator('.ProseMirror')
    assert.ok(await body.evaluate(node => !!node.closest('.cn-markdown')), '缺少共用排版')
    assert.equal(await body.locator('h2').textContent(), '准备环境')
    assert.equal(await body.locator('ol').first().getAttribute('start'), '11')
    assert.equal(await body.locator('ol ol').evaluate(el => getComputedStyle(el).listStyleType), 'lower-alpha')
    assert.equal(await body.locator('a').getAttribute('href'), 'https://example.org/setup')
    assert.equal(await body.getByRole('checkbox').count(), 2)
    assert.match(await body.locator('blockquote').textContent(), /可离线使用/)
    assert.equal(await body.locator('strong').first().textContent(), '关闭窗口')
    await body.locator('.milkdown-code-block').scrollIntoViewIfNeeded()
    await body.locator('.cn-syntax-keyword').first().waitFor()
    const task = await body.getByRole('checkbox').first().boundingBox()
    assert.ok(task.width >= 44 && task.height >= 44)
    assert.equal(await body.locator('.cn-markdown-actions').count(), 0)
    await body.getByRole('table').scrollIntoViewIfNeeded()
    assert.equal(await body.locator('tbody td').last().textContent(), '2')
    assert.ok(await editor.locator('.cn-ios-writing').evaluate(el => el.scrollWidth <= el.clientWidth))
    assert.equal((await workspace(page)).notes[0].content, mixed)
  })
}

test('卡片与展开阅读共用全文结构，离开视口释放只读实例', async t => {
  const page = await phone(t, { extra: Array.from({ length: 45 }, () => ({ content: '简短记录' })) })
  const card = page.locator('#ios-note-0')
  await card.getByRole('heading', { name: '准备环境' }).waitFor()
  assert.equal(await card.locator('[contenteditable=true]').count(), 0)
  const open = button(card, '展开')
  await open.tap()
  await card.locator('.milkdown-code-block').scrollIntoViewIfNeeded()
  await card.locator('.cn-syntax-keyword').first().waitFor()
  assert.equal(await card.locator('.ProseMirror a').getAttribute('href'), 'https://example.org/setup')
  const shape = root => root.locator('.ProseMirror').evaluate(el =>
    Array.from(el.children, node => [node.tagName, getComputedStyle(node).fontSize, getComputedStyle(node).lineHeight]))
  const reading = await shape(card)
  const editor = await detail(page)
  assert.deepEqual((await shape(editor)).slice(0, reading.length), reading)
  assert.equal(await button(editor, '完成').count(), 0)
  await button(editor, '返回笔记').tap()
  await button(card, '收起').tap()
  await page.locator('.cn-ios-scroll').evaluate(el => { el.scrollTop = el.scrollHeight })
  await card.locator('.ProseMirror').waitFor({ state: 'detached' })
  assert.ok(await page.locator('.cn-ios-feed .ProseMirror').count() < 25)
  await page.locator('.cn-ios-scroll').evaluate(el => { el.scrollTop = 0 })
  await card.getByRole('heading', { name: '准备环境' }).waitFor()
  assert.equal((await workspace(page)).notes[0].content, mixed)
})

test('卡片只读展示混排任务，在正文修改后保留标题、格式和代码', async t => {
  const content = '## 出发\n\n* [ ] 收好 **相机**\n* [X] 下载地图\n\n~~~md\n- [ ] 只是示例\n~~~\n'
  const page = await phone(t, { content, first: { isChecklist: true } })
  const card = page.locator('#ios-note-0')
  await card.getByRole('heading', { name: '出发' }).waitFor()
  const boxes = card.getByRole('checkbox')
  assert.equal(await boxes.count(), 2)
  assert.equal(await boxes.first().isDisabled(), true)
  const radius = item => item.evaluate(el => getComputedStyle(el, '::before').borderRadius)
  assert.equal(await radius(boxes.first()), '50%')
  assert.equal((await workspace(page)).notes[0].content, content)
  const editor = await detail(page)
  const tasks = editor.getByRole('checkbox')
  assert.notEqual(await radius(tasks.first()), '50%')
  await tasks.first().tap()
  await tasks.nth(1).tap()
  await button(editor, '完成').tap()
  await editor.waitFor({ state: 'detached' })
  const saved = (await workspace(page)).notes[0]
  assert.equal(saved.isChecklist, false)
  assert.match(saved.content, /## 出发/)
  assert.match(saved.content, /\[x\] 收好 \*\*相机\*\*/)
  assert.match(saved.content, /\[ \] 下载地图/)
  assert.match(saved.content, /- \[ \] 只是示例/)
  await page.reload()
  await page.locator('#ios-note-0 [role=checkbox][aria-checked=true]').waitFor()
})

test('时间流不请求远程图片，支持本地图片预览与受限外链', async t => {
  const content = ['![示意图](https://example.org/image.png)', '正文 ![行内](//example.org/photo.png)',
    '![本地](crow.png)', '[前往文档](https://example.org/notes)', '[无效](file:///tmp/test)'].join('\n\n')
  const page = await phone(t, { content })
  const card = page.locator('#ios-note-0')
  await card.locator('.ProseMirror').waitFor()
  await button(card, '展开').tap()
  await card.locator('img[src$="crow.png"]').tap()
  const gallery = page.getByRole('dialog', { name: '图片预览' })
  assert.equal(await gallery.locator('img').getAttribute('src'), origin + '/crow.png')
  await button(gallery, '关闭').tap()
  await page.evaluate(() => {
    window.sent = []
    window.webkit = { messageHandlers: { crowUI: { postMessage: message => window.sent.push(message) } } }
  })
  await card.getByText('前往文档', { exact: true }).tap()
  await card.getByText('无效', { exact: true }).tap()
  assert.deepEqual(await page.evaluate(() => window.sent), [{ webURL: 'https://example.org/notes' }])
  assert.ok(page.url().startsWith(origin))
  assert.equal(await page.locator('.cn-ios-editor').count(), 0)
  assert.equal((await workspace(page)).notes[0].content, content)
})

test('无标题纯图笔记用图片命名，无替代文字和引用式图片也不会暴露地址', async t => {
  const page = await phone(t, {
    first: { title: '', content: '![](./crow.png)' },
    extra: [{ title: '', content: '![][原图]\n\n[原图]: ./crow.png' }],
  })
  assert.deepEqual(await page.locator('.cn-ios-open').evaluateAll(els => els.map(el => el.ariaLabel)),
    ['图片笔记', '图片笔记'])
})

test('手机粘贴的图片按正文顺序保存，携带较长数据时也能在卡片原位看图和切换', async t => {
  const page = await phone(t, { content: '第一段\n\n第二段' })
  const editor = await detail(page)
  await editor.getByText('第一段', { exact: true }).tap()
  await page.keyboard.press('Meta+ArrowRight')
  await editor.locator('.ProseMirror').evaluate(async node => {
    const data = new DataTransfer()
    const blob = await (await fetch('/crow.png')).blob()
    for (const name of ['一.png', '二.png']) data.items.add(new File([blob], name, { type: 'image/png' }))
    node.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  })
  await editor.locator('.cn-md-image img[alt="二"]').waitFor()
  await button(editor, '完成').tap()
  await editor.waitFor({ state: 'hidden' })
  const saved = (await workspace(page)).notes[0]
  assert.deepEqual(saved.images, [])
  assert.match(saved.content, /第一段\s+!\[一\]\(data:image\/png;base64,[^)]+\)\s+!\[二\]\(data:image\/png;base64,[^)]+\)\s+第二段/)
  const card = page.locator('#ios-note-0')
  await button(card, '预览图片 一').tap()
  const viewer = page.getByRole('dialog', { name: '图片预览' })
  await viewer.getByText('1 / 2').waitFor()
  await button(viewer, '下一张').tap()
  await viewer.getByText('2 / 2').waitFor()
  await button(viewer, '关闭').tap()
})

test('软键盘的段落事件续写未完成任务，空项退出并保留普通正文', async t => {
  const page = await phone(t, { content: '开场\n\n- [x] 第一件' })
  const editor = await detail(page)
  const body = editor.locator('.ProseMirror')
  await body.getByText('第一件').click()
  await page.keyboard.press('Meta+ArrowRight')
  const enter = () => body.evaluate(node => node.dispatchEvent(new InputEvent('beforeinput', {
    inputType: 'insertParagraph', bubbles: true, cancelable: true,
  })))
  assert.equal(await enter(), false)
  const boxes = body.getByRole('checkbox')
  assert.equal(await boxes.count(), 2)
  assert.equal(await boxes.nth(1).getAttribute('aria-checked'), 'false')
  await page.keyboard.insertText('第二件')
  await enter()
  await enter()
  await page.keyboard.insertText('总结')
  assert.equal(await boxes.count(), 2)
  assert.equal(await body.locator(':scope > p').filter({ hasText: '总结' }).count(), 1)
  await button(editor, '完成').tap()
  await editor.waitFor({ state: 'detached' })
  assert.match((await workspace(page)).notes[0].content, /\[x\] 第一件\n[-*] \[ \] 第二件\n\n总结\s*$/)
})

test('系统文件预览只接收受管附件文件名，无效链接不离开工作区', async t => {
  const content = '[计划](../.crow-note/assets/Plan%201.pdf) [越界](.crow-note/assets/..%2Fprivate.txt) [其他](notes/a.txt)'
  const page = await phone(t, { content })
  const card = page.locator('#ios-note-0')
  await page.evaluate(() => {
    window.sent = []
    window.webkit = { messageHandlers: { crowUI: { postMessage: message => window.sent.push(message) } } }
  })
  for (const name of ['计划', '越界', '其他']) await card.getByText(name, { exact: true }).tap()
  assert.deepEqual(await page.evaluate(() => window.sent), [{ attachment: 'Plan 1.pdf', library: 'device' }])
  assert.equal(await page.locator('.cn-ios-editor').count(), 0)
  assert.ok(page.url().startsWith(origin))
})


test('首页只展示可读卡片和一个书写入口，旧视图或旧路由不恢复管理界面', async t => {
  const page = await phone(t, { route: 'archive', content: '过桥以后向左转', first: { pinned: true, labels: ['旅行'] },
    extra: [{ archived: true }, { trashed: true }, { title: '第二张' }] })
  await button(page, '写笔记').waitFor()
  assert.equal(await page.locator('article').count(), 2)
  assert.equal(await page.locator('.cn-ios-header button, [role=search], .cn-ios-quick, .cn-ios-sheet, .cn-ios-capture button + button').count(), 0)
  assert.equal(await page.getByRole('button', { name: /导航|搜索|置顶|操作|列表视图|排序|键盘|多选|筛选|标签|设置/ }).count(), 0)
  await page.getByText('旅行', { exact: true }).waitFor()
  for (const key of ['j', 'f', 'e', 'Control+g', 'Control+,', 'Control+k', 'Shift+Slash', 'Delete']) {
    await page.keyboard.press(key)
  }
  assert.equal(await page.getByRole('dialog').count(), 0)
  assert.equal(await page.locator('article').count(), 2)
  assert.equal((await workspace(page)).notes[0].pinned, true)
})

test('空库可以一触开始写，保存后立即见到新卡，重启后内容仍在', async t => {
  const page = await phone(t, { width: 320, empty: true })
  await button(page, '写笔记').tap()
  const body = page.locator('.cn-ios-editor .ProseMirror:focus')
  await body.waitFor()
  assert.ok(await button(page, '保存').isDisabled())
  await page.keyboard.insertText('天刚亮，风是凉的。')
  await button(page, '保存').tap()
  await page.locator('article').getByText('天刚亮，风是凉的。').first().waitFor()
  await page.reload()
  await page.locator('article .ProseMirror').waitFor()
  const saved = (await workspace(page)).notes
  assert.equal(saved.length, 1)
  assert.equal(saved[0].content.trim(), '天刚亮，风是凉的。')
  await button(page, '写笔记').tap()
  await button(page, '返回笔记').tap()
  await button(page, '写笔记').waitFor()
  assert.equal((await workspace(page)).notes.length, 1)
})

test('从长卡片流底部写完一条，直接看到新卡，原有置顶顺序不变', async t => {
  const page = await phone(t, { width: 375, content: '早上在桥头等车。', first: { pinned: true },
    extra: Array.from({ length: 139 }, (_, i) => ({
      pinned: i < 8, content: i % 4 === 0 ? '书店里有人在安静地读诗。\n'.repeat(12) : '回家泡一壶桂花茶。',
    })) })
  const feed = page.locator('.cn-ios-scroll')
  await feed.evaluate(el => { el.scrollTop = el.scrollHeight })
  await page.locator('#ios-note-139 .ProseMirror').waitFor()
  const text = '楼下咖啡馆把桌子摆到路边去了。'
  await button(page, '写笔记').tap()
  await page.locator('.cn-ios-editor .ProseMirror:focus').waitFor()
  await page.keyboard.insertText(text)
  await button(page, '保存').tap()
  const cards = page.locator('article')
  const saved = cards.filter({ hasText: text })
  await saved.locator('.ProseMirror').waitFor()
  const bounds = await feed.boundingBox()
  const rect = await saved.boundingBox()
  assert.ok(rect.y >= bounds.y && rect.y + rect.height <= bounds.y + bounds.height)
  assert.deepEqual(await cards.evaluateAll(els => els.slice(0, 9).map(el => el.id)),
    Array.from({ length: 9 }, (_, i) => 'ios-note-' + i))
  assert.equal(await cards.nth(9).getByText(text, { exact: true }).count(), 1)
  assert.equal((await workspace(page)).notes.length, 141)
})

test('中文选词后直接重载，草稿保留已确认的文字且不残留拼音', async t => {
  const page = await phone(t, { width: 320, empty: true })
  const session = await page.context().newCDPSession(page)
  const body = page.locator('.cn-ios-editor .ProseMirror:focus')
  await button(page, '写笔记').tap()
  await body.waitFor()
  // Change the marked text several times before confirming the candidate.
  for (const text of ['y', 'yu', 'yu t', 'yu tian']) {
    await session.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length })
  }
  await session.send('Input.insertText', { text: '雨天' })
  await page.keyboard.insertText('去河边散步。🌿')
  await page.reload()
  assert.equal((await workspace(page)).notes.length, 0)
  await button(page, '继续写').tap()
  await body.waitFor()
  assert.equal(await body.innerText(), '雨天去河边散步。🌿')
  await page.keyboard.insertText('记得带伞。')
  await button(page, '保存').tap()
  await button(page, '写笔记').waitFor()
  assert.deepEqual((await workspace(page)).notes.map(n => n.content.trim()), ['雨天去河边散步。🌿记得带伞。'])
})

test('写到一半返回或重启，从同一个入口和原来的选区续写', async t => {
  const page = await phone(t, { width: 375 })
  await button(page, '写笔记').tap()
  const editor = page.locator('.cn-ios-editor')
  const body = editor.locator('.ProseMirror')
  await editor.locator('.ProseMirror:focus').waitFor()
  await page.keyboard.insertText('雨天回家')
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('Shift+ArrowLeft')
  await page.keyboard.press('Shift+ArrowLeft')
  assert.equal(await page.evaluate(() => document.getSelection().toString()), '雨天')
  await button(page, '返回笔记').tap()
  await button(page, '继续写').waitFor()
  assert.equal((await workspace(page)).notes.length, 1)
  await page.reload()
  await button(page, '继续写').tap()
  await editor.locator('.ProseMirror:focus').waitFor()
  await page.keyboard.insertText('傍晚')
  assert.equal(await body.innerText(), '傍晚回家')
  await button(page, '保存').tap()
  await button(page, '写笔记').waitFor()
  assert.equal((await workspace(page)).notes.length, 2)
  assert.equal((await workspace(page)).notes[0].content.trim(), '傍晚回家')
})

test('升级保留旧的多份草稿，先写完当前篇再继续上一份，选区各自独立', async t => {
  const page = await phone(t, { drafts: ['今天的记录', '昨天的记录'] })
  const write = button(page, '继续写')
  await write.tap()
  const body = page.locator('.cn-ios-editor .ProseMirror:focus')
  await body.waitFor()
  assert.equal(await body.innerText(), '今天的记录')
  await page.keyboard.press('ArrowLeft')
  await button(page, '保存').tap()
  await write.waitFor()
  await page.reload()
  await write.tap()
  await body.waitFor()
  assert.equal(await body.innerText(), '昨天的记录')
  await page.keyboard.insertText('。')
  assert.equal(await body.innerText(), '昨天的记录。')
  await button(page, '保存').tap()
  await button(page, '写笔记').waitFor()
  const notes = (await workspace(page)).notes.map(n => n.content.trim())
  assert.deepEqual(notes.slice(0, 2), ['昨天的记录。', '今天的记录'])
})

test('旧卡片先阅读再编辑。秒退和自动保存沿用同一路径，保留标题、颜色、标签、图片及顺序', async t => {
  const page = await phone(t, { content: '没有标题也能写', first: { pinned: true, color: 'sand', isChecklist: true,
    labels: ['旅途', '读书/随笔'], images: ['crow.png'], order: 7 } })
  const before = (await workspace(page)).notes[0]
  const editor = await detail(page)
  assert.equal(await editor.locator(':focus:is(input,textarea,.ProseMirror)').count(), 0)
  await button(editor, '返回笔记').tap()
  await editor.waitFor({ state: 'detached' })
  assert.deepEqual((await workspace(page)).notes[0], before)
  await detail(page)
  assert.equal(await button(editor, '完成').count(), 0)
  const title = editor.getByLabel('笔记标题')
  await title.fill('周末短途旅行')
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('crow-note:browser-workspace-v1')).notes[0].title === '周末短途旅行')
  const body = editor.locator('.ProseMirror')
  await body.tap()
  await page.keyboard.press('End')
  await page.keyboard.insertText('。')
  await button(editor, '完成').tap()
  await editor.waitFor({ state: 'detached' })
  await page.reload()
  const now = (await workspace(page)).notes[0]
  for (const key of ['id', 'path', 'fileName', 'color', 'createdAt', 'order', 'labels', 'images', 'pinned', 'archived', 'trashed', 'reminder']) {
    assert.deepEqual(now[key], before[key], key)
  }
  assert.equal(now.title, '周末短途旅行')
  assert.equal(now.content.trim(), '没有标题也能写。')
  assert.equal(now.isChecklist, false)
})

test('写入空间不足时保留原文和草稿，重试成功后恢复卡片且不残留错误', async t => {
  const page = await phone(t, { content: '黄昏的巷子' })
  await page.evaluate(() => {
    const set = Storage.prototype.setItem
    Storage.prototype.setItem = function(key, value) {
      if (key === 'crow-note:browser-workspace-v1') {
        Storage.prototype.setItem = set
        throw new DOMException('已满', 'QuotaExceededError')
      }
      return set.call(this, key, value)
    }
  })
  const editor = await detail(page)
  const body = editor.locator('.ProseMirror')
  await body.tap()
  await page.keyboard.press('End')
  await page.keyboard.insertText('。')
  await button(editor, '重试').waitFor()
  assert.equal((await workspace(page)).notes[0].content, '黄昏的巷子')
  assert.equal(await body.innerText(), '黄昏的巷子。')
  await button(editor, '重试').tap()
  await editor.waitFor({ state: 'detached' })
  const saved = (await workspace(page)).notes
  assert.equal(saved[0].content.trim(), '黄昏的巷子。')
  assert.equal(saved.length, 1)
  assert.equal(await page.getByRole('alert').count(), 0)
  await button(page, '写笔记').waitFor()
})

test('手机卡片仅标签超长也能展开，折叠时限定两行且标明剩余数量', async t => {
  const labels = Array.from({ length: 16 }, (_, i) => '旅行计划' + i)
  const page = await phone(t, { content: '在桥边见。', width: 320, first: { labels } })
  const card = page.locator('#ios-note-0')
  const tags = card.locator('.cn-ios-tags')
  const visible = tags.locator('span:visible')
  const count = await visible.count()
  assert.ok(count > 0 && count < labels.length)
  assert.equal(await tags.locator('small').innerText(), '另有 ' + (labels.length - count) + ' 个')
  assert.ok(await tags.evaluate(el => new Set(Array.from(el.children).filter(c => c.offsetWidth).map(c => c.offsetTop)).size <= 2))
  await button(card, '展开').tap()
  assert.deepEqual(await visible.allTextContents(), labels)
  await button(card, '收起').tap()
  assert.equal(await visible.count(), count)
  assert.equal(await page.locator('.cn-ios-editor').count(), 0)
})

test('手机暂存失败指向右上角保存，成功后清除提示', async t => {
  const page = await phone(t)
  await page.evaluate(() => {
    const set = Storage.prototype.setItem
    Storage.prototype.setItem = function(key, value) {
      if (key.startsWith('crow-note:drafts-v1:')) throw new DOMException('已满', 'QuotaExceededError')
      return set.call(this, key, value)
    }
  })
  await button(page, '写笔记').tap()
  await page.locator('.cn-ios-writing .ProseMirror').tap()
  await page.keyboard.insertText('明天出发')
  await page.getByText('草稿未暂存，请先点右上角保存', { exact: false }).waitFor()
  await button(page, '保存').tap()
  await button(page, '写笔记').waitFor()
  assert.equal(await page.locator('.cn-ios-warning').count(), 0)
  assert.ok((await workspace(page)).notes.some(note => note.content.trim() === '明天出发'))
})

test('320pt 长标题、长标签、代码与宽表格不撑宽卡片或正文，末条可见', async t => {
  const title = '当我们回望这次旅行'.repeat(20)
  const wide = ['## 北线', 'https://example.org/' + 'a'.repeat(190), '~~~js\nconst road = "' + 'b'.repeat(220) + '"\n~~~',
    '| 城市 | 日期 | 距离 | 气温 | 交通 | 落脚点 | 备注 |\n| --- | --- | --- | --- | --- | --- | --- |\n| 福州 | 明天 | 21 公里 | 21 ℃ | 高铁 | 三坊七巷 | 晚餐 |'].join('\n\n')
  const page = await phone(t, { width: 320, content: wide, first: { title, labels: ['一路向北'.repeat(24)] },
    extra: Array.from({ length: 12 }, () => ({ content: '漫游' })) })
  const card = page.locator('#ios-note-0')
  await button(card, '展开').tap()
  await card.getByRole('table').waitFor()
  const fits = el => el.scrollWidth <= el.clientWidth + 1
  assert.ok(await card.evaluate(fits))
  assert.ok(await page.locator('.cn-ios-scroll').evaluate(fits))
  const table = card.locator('.table-wrapper')
  assert.ok(await table.evaluate(el => { el.scrollLeft = 90; return el.scrollLeft > 0 }))
  await card.locator('.cn-ios-card-title').tap()
  const editor = page.locator('.cn-ios-editor')
  await editor.getByRole('table').waitFor()
  assert.ok(await editor.locator('.cn-ios-writing').evaluate(fits))
  assert.equal(await editor.getByLabel('笔记标题').inputValue(), title)
  await button(editor, '返回笔记').tap()
  await button(card, '收起').tap()
  const scroll = page.locator('.cn-ios-scroll')
  await scroll.evaluate(el => { el.scrollTop = el.scrollHeight })
  const last = page.locator('#ios-note-12')
  await last.locator('.ProseMirror').waitFor()
  await scroll.evaluate(el => { el.scrollTop = el.scrollHeight })
  const before = await last.boundingBox()
  assert.ok(before.y + before.height <= (await button(page, '写笔记').boundingBox()).y)
  await last.locator('.cn-ios-open').tap()
  await button(page, '返回笔记').tap()
  await editor.waitFor({ state: 'detached' })
  assert.ok(Math.abs((await last.boundingBox()).y - before.y) <= 3)
  assert.equal((await workspace(page)).notes[0].content, wide)
})

test('旧标签路由不会给新记录偷偷带上分类，停留在后台时写回刚输入的文字', async t => {
  const page = await phone(t, { route: '/label/' + encodeURIComponent('旅行'), content: '准备行李' })
  await button(page, '写笔记').tap()
  const editor = page.locator('.cn-ios-editor')
  await editor.locator('.ProseMirror:focus').waitFor()
  await page.keyboard.insertText('新的开始')
  await button(editor, '保存').tap()
  await editor.waitFor({ state: 'detached' })
  assert.deepEqual((await workspace(page)).notes[0].labels, [])
  await detail(page)
  await editor.locator('.ProseMirror').tap()
  await page.keyboard.press('End')
  await page.keyboard.insertText('。')
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')))
  assert.equal((await workspace(page)).notes.find(n => n.id === '0').content.trim(), '准备行李。')
})

test('首次定位手机库失败后重试会重新加载，仍然只读未归档的卡片', async t => {
  const page = await phone(t, { extra: [{ archived: true }] })
  await page.addInitScript(() => {
    window.isTauri = true
    let first = true
    window.__TAURI_INTERNALS__ = { async invoke(command) {
      if (command === 'get_default_vault' && first) {
        first = false
        throw new Error('暂不可用')
      }
      if (command === 'load_workspace') return JSON.parse(localStorage.getItem('crow-note:browser-workspace-v1'))
      if (command === 'cloud_profiles') return []
      return '/local/Crow Note'
    } }
  })
  await page.reload()
  await button(page, '重试').tap()
  await page.locator('#ios-note-0').waitFor()
  assert.equal(await page.locator('.cn-ios-card').count(), 1)
  assert.equal(await page.getByRole('alert').count(), 0)
})

test('切到后台立即写回旧笔记，新稿只留在本机草稿栈', async t => {
  const page = await phone(t)
  const editor = await detail(page)
  await editor.getByLabel('笔记标题').fill('后台保存')
  const hide = () => page.evaluate(() => window.dispatchEvent(new Event('pagehide')))
  await hide()
  assert.equal((await workspace(page)).notes[0].title, '后台保存')
  await button(editor, '返回笔记').tap()
  await button(page, '写笔记').tap()
  await editor.locator('.ProseMirror').tap()
  await page.keyboard.insertText('仅暂存')
  await hide()
  assert.equal((await workspace(page)).notes.length, 1)
  assert.equal(await page.evaluate(() =>
    JSON.parse(localStorage.getItem('crow-note:drafts-v1:ios-device'))[0].content.trim()), '仅暂存')
})
