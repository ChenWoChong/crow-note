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
