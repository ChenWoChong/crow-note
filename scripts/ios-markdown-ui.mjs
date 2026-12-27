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

async function phone(t, { content = mixed, first = {}, extra = [], theme = 'light', width = 390, route = 'home' } = {}) {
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
  await page.addInitScript(({ content, first, extra, theme }) => {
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
    localStorage.setItem(key, JSON.stringify({ vaultPath, notes, labels: notes[0].labels }))
    localStorage.setItem('crow-note:view', 'grid')
    localStorage.setItem('crow-note:ios-appearance', theme)
  }, { content, first, extra, theme })
  await page.goto(origin + '/#' + route)
  await page.locator('#ios-note-0').waitFor()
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
  test('全文沿用桌面混排、代码工具和表格，窄屏可触控 · ' + theme, async t => {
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
    assert.equal(await body.locator('.cn-code-language span').evaluate(el => getComputedStyle(el).opacity), '1')
    for (const control of [body.getByRole('checkbox').first(), body.locator('.cn-code-language'),
      button(body, '关闭自动换行'), button(body, '复制代码'), button(body, '复制表格')]) {
      const box = await control.boundingBox()
      assert.ok(box.width >= 44 && box.height >= 44, '小于 44pt ' + JSON.stringify(box))
    }
    await button(body, '关闭自动换行').tap()
    await button(body, '自动换行').waitFor()
    assert.ok(await body.locator('.cm-scroller').evaluate(el => el.scrollWidth > el.clientWidth))
    await button(body, '复制代码').tap()
    assert.equal(await page.evaluate(() => window.copied), 'const value = "a fairly long line for a narrow screen"')
    await button(body, '复制表格').tap()
    await page.getByText('复制为 CSV', { exact: true }).tap()
    await page.waitForFunction(() => window.copied?.includes('示例,2'))
    assert.ok(await editor.locator('.cn-ios-writing').evaluate(el => el.scrollWidth <= el.clientWidth))
    assert.equal((await workspace(page)).notes[0].content, mixed)
  })
}

test('代码语言菜单可以搜索、取消及切换，编辑页保持打开', async t => {
  const page = await phone(t)
  const editor = await detail(page)
  const lang = editor.getByRole('combobox', { name: /代码语言/ })
  await lang.tap()
  const input = page.getByPlaceholder('搜索语言')
  await input.fill('rust')
  await page.keyboard.press('Escape')
  await input.waitFor({ state: 'hidden' })
  await lang.tap()
  await input.fill('rust')
  await page.getByRole('option', { name: 'Rust', exact: true }).tap()
  await editor.getByRole('combobox', { name: /Rust/ }).waitFor()
  await button(editor, '完成').tap()
  await editor.waitFor({ state: 'hidden' })
  assert.match((await workspace(page)).notes[0].content, /`{3}Rust|~{3}Rust/)
})

test('卡片与展开阅读共用全文结构，离开视口释放只读实例', async t => {
  const page = await phone(t, { extra: Array.from({ length: 45 }, () => ({ content: '简短记录' })) })
  const card = page.locator('#ios-note-0')
  await card.getByRole('heading', { name: '准备环境' }).waitFor()
  assert.equal(await card.locator('[contenteditable=true]').count(), 0)
  const open = button(card, '展开')
  await open.tap()
  await card.locator('.milkdown-code-block').scrollIntoViewIfNeeded()
  await card.locator('.cn-syntax-keyword').first().waitFor()
  await button(card, '关闭自动换行').tap()
  await button(card, '复制表格').tap()
  await page.getByText('复制为 Markdown', { exact: true }).tap()
  await page.waitForFunction(() => window.copied?.includes('| 示例'))
  assert.equal(await page.locator('.cn-ios-editor').count(), 0)
  assert.equal(await card.locator('.cn-link-preview').getAttribute('href'), 'https://example.org/setup')
  const shape = root => root.locator('.ProseMirror').evaluate(el =>
    Array.from(el.children, node => [node.tagName, getComputedStyle(node).fontSize, getComputedStyle(node).lineHeight]))
  const reading = await shape(card)
  const editor = await detail(page)
  assert.deepEqual((await shape(editor)).slice(0, reading.length), reading)
  await button(editor, '完成').tap()
  await button(card, '收起').tap()
  await page.locator('.cn-ios-scroll').evaluate(el => { el.scrollTop = el.scrollHeight })
  await card.locator('.ProseMirror').waitFor({ state: 'detached' })
  assert.ok(await page.locator('.cn-ios-feed .ProseMirror').count() < 25)
  await page.locator('.cn-ios-scroll').evaluate(el => { el.scrollTop = 0 })
  await card.getByRole('heading', { name: '准备环境' }).waitFor()
  assert.equal((await workspace(page)).notes[0].content, mixed)
})

test('卡片连续勾选混排任务，只改标记，旧清单标志不会吞掉标题和代码', async t => {
  const content = '## 出发\n\n* [ ] 收好 **相机**\n* [X] 下载地图\n\n~~~md\n- [ ] 只是示例\n~~~\n'
  const page = await phone(t, { content, first: { isChecklist: true } })
  const card = page.locator('#ios-note-0')
  await card.getByRole('heading', { name: '出发' }).waitFor()
  await button(card, '展开').tap()
  const boxes = card.getByRole('checkbox')
  assert.equal(await boxes.count(), 2)
  await boxes.evaluateAll(items => items.forEach(item => item.click()))
  await page.waitForFunction(() => {
    const items = document.querySelectorAll('#ios-note-0 [role=checkbox]')
    return items[0].ariaChecked === 'true' && items[1].ariaChecked === 'false'
  })
  assert.equal(await page.locator('.cn-ios-editor').count(), 0)
  assert.equal((await workspace(page)).notes[0].content, content.replace('[ ]', '[x]').replace('[X]', '[ ]'))
  await page.reload()
  await page.locator('#ios-note-0 [role=checkbox][aria-checked=true]').waitFor()
})

test('回收站禁用任务和改语言，复制不改变文件', async t => {
  const page = await phone(t, { first: { trashed: true }, route: 'trash' })
  const card = page.locator('#ios-note-0')
  await button(card, '展开').tap()
  assert.ok(await card.getByRole('checkbox').first().isDisabled())
  const editor = await detail(page)
  assert.ok(await editor.getByRole('checkbox').first().isDisabled())
  assert.equal(await editor.locator('[contenteditable=true]').count(), 0)
  assert.equal(await editor.getByRole('combobox').count(), 0)
  await button(editor, '复制代码').tap()
  assert.match(await page.evaluate(() => window.copied), /^const value/)
  assert.equal((await workspace(page)).notes[0].content, mixed)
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

test('搜索结果保留标题、行内样式和代码高亮，清除查询后移除装饰', async t => {
  const page = await phone(t)
  await button(page, '搜索').tap()
  const search = page.getByLabel('搜索笔记')
  await search.fill('关闭窗口')
  const card = page.locator('#ios-note-0')
  await card.getByRole('heading', { name: '准备环境' }).waitFor()
  await page.waitForFunction(() => Array.from(CSS.highlights.get('cn-search') ?? []).some(range => range.toString() === '关闭窗口'))
  await search.fill('value')
  await button(card, '展开').tap()
  await card.locator('.milkdown-code-block').scrollIntoViewIfNeeded()
  await page.waitForFunction(() => Array.from(CSS.highlights.get('cn-search') ?? []).some(range => range.toString() === 'value'))
  await button(page, '清除关键词').tap()
  await page.waitForFunction(() => !CSS.highlights.get('cn-search')?.size)
  assert.equal((await workspace(page)).notes[0].content, mixed)
})
