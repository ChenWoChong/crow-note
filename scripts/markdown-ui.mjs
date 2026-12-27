// Run after npm run build with node --test scripts/markdown-ui.mjs.
// Uses a local Playwright installation, optionally pointed to by CROW_PLAYWRIGHT.
// The test context serves the build from disk. No server, vault or OS clipboard.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'

const { chromium } = await import(process.env.CROW_PLAYWRIGHT || 'playwright')
const dist = new URL('../dist/', import.meta.url)
const origin = 'https://crow.test'
const sample = [
  '## Prerequisites', '准备环境 **第一步**，见 [文档](https://example.org)。',
  '使用 `python3`', '- 安装组件\n- 选择环境', '> 提示\n>\n> ~~~js\n> const x = 42\n> ~~~',
  '正文段落', '~~~python\nprint("ok")\n~~~', '| 名称 | 数量 |\n| --- | --- |\n| 示例 | 2 |',
].join('\n\n')

let browser
before(async () => {
  browser = await chromium.launch({ channel: 'chrome', headless: true })
})
after(async () => { await browser?.close() })

async function open(t, { content = sample, mode = 'split', theme = 'light', trash = false, extra = 0 } = {}) {
  const page = await browser.newPage({ viewport: { width: 1400, height: 940 }, locale: 'zh-CN' })
  t.after(() => page.close())
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  t.after(() => assert.deepEqual(errors, []))
  page.setDefaultTimeout(4000)
  await page.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.origin !== origin) return route.abort()
    const path = new URL(url.pathname === '/' ? 'index.html' : url.pathname.slice(1), dist)
    if (!path.href.startsWith(dist.href)) return route.abort()
    return route.fulfill({ path: fileURLToPath(path) })
  })
  await page.addInitScript(({ content, mode, theme, trash, extra }) => {
    const key = 'crow-note:browser-workspace-v1'
    if (localStorage.getItem(key)) return
    const vaultPath = '/local/Crow Note'
    const notes = [content, '切换后的另一篇', ...Array(extra).fill(content)].map((text, i) => ({
      id: String(i), fileName: i + '.md', path: vaultPath + '/' + i + '.md',
      title: i ? '对照笔记' : '数据科学环境准备', content: text,
      pinned: false, archived: false, trashed: trash, isChecklist: false, color: 'default',
      labels: [], reminder: null, images: [], order: i, createdAt: 1, updatedAt: 1,
    }))
    localStorage.setItem(key, JSON.stringify({ vaultPath, notes, labels: [] }))
    localStorage.setItem('crow-note:view', mode)
    localStorage.setItem('crow-note:theme', theme)
  }, { content, mode, theme, trash, extra })
  await page.goto(origin + (trash ? '/#trash' : '/#home'))
  await page.getByRole('heading', { name: 'Prerequisites' }).first().waitFor()
  return page
}

const language = scope => scope.getByRole('combobox', { name: /代码语言/ }).first()

async function openMenu(page) {
  await language(page).click()
  const search = page.getByPlaceholder('搜索语言')
  await search.waitFor()
  return search
}

for (const target of ['正文', '代码']) {
  test('点击' + target + '会关闭语言选择并接收首个字符', async t => {
    const page = await open(t)
    const search = await openMenu(page)
    const field = target === '代码' ? page.locator('.cm-line').first() : page.getByText('正文段落')
    await field.click({ position: { x: 305, y: 8 } })
    await page.keyboard.insertText('首字')
    await search.waitFor({ state: 'hidden' })
    assert.match(await field.innerText(), /首字/)
    await page.getByText('对照笔记', { exact: true }).click()
    await page.getByText('切换后的另一篇').waitFor()
    await page.locator('.cn-entry-content').first().click()
    await page.getByText('首字', { exact: false }).first().waitFor()
  })
}

test('键盘改变嵌套代码块的语言，可撤销重做且不影响下一块', async t => {
  const page = await open(t)
  const search = await openMenu(page)
  await search.fill('unmatched-lang')
  await page.keyboard.press('Enter')
  await page.getByText('没有匹配的语言').waitFor()
  await search.fill('rust')
  await page.getByRole('option', { name: 'Rust', exact: true }).waitFor()
  await page.keyboard.press('Enter')
  await search.waitFor({ state: 'hidden' })
  const names = () => page.getByRole('combobox', { name: /代码语言/ }).allTextContents()
  assert.deepEqual(await names(), ['Rust', 'python'])
  await page.getByRole('button', { name: /^撤销/ }).click()
  assert.deepEqual(await names(), ['js', 'python'])
  await page.getByRole('button', { name: /^重做/ }).click()
  assert.deepEqual(await names(), ['Rust', 'python'])
})

test('切换工具或滚出文档时关闭语言选择，不夺走新焦点', async t => {
  const page = await open(t, { content: sample + '\n\n' + '长文段落\n\n'.repeat(60) })
  const search = await openMenu(page)
  await page.getByRole('button', { name: '插入', exact: true }).click()
  await search.waitFor({ state: 'hidden' })
  await page.locator('.cn-format-popover').waitFor()
  await page.keyboard.press('Escape')
  await openMenu(page)
  await page.locator('.cn-modal-scroll').evaluate(el => { el.scrollTop = el.scrollHeight })
  await search.waitFor({ state: 'hidden' })
})

async function appearance(scope) {
  const root = scope.locator('.cn-markdown').first()
  await root.locator('.cm-line').first().waitFor({ state: 'attached' })
  return root.evaluate(el => {
    const selectors = ['.ProseMirror', 'h2', 'p', 'strong', 'a', 'code', 'ul', 'li', 'blockquote',
      '.milkdown-code-block', '.cm-scroller', '.cm-line', 'table', 'th', 'td']
    return Object.fromEntries(selectors.map(selector => {
      const s = getComputedStyle(el.querySelector(selector))
      return [selector, [s.fontFamily, s.fontWeight, s.fontSize, s.lineHeight, s.color, s.backgroundColor,
        s.margin, s.padding, s.borderLeft, s.borderRadius, s.letterSpacing]]
    }))
  })
}

for (const theme of ['light', 'dark']) {
  test(theme + ' 全文、折叠、展开及原地编辑使用同一套 Markdown 排版', async t => {
    const page = await open(t, { theme })
    const full = await appearance(page.locator('.cn-editor-page'))
    assert.equal(full.p[2], '14px')
    await page.getByRole('button', { name: '卡片视图' }).click()
    const card = page.locator('article[data-note-id="0"]')
    assert.deepEqual(await appearance(card), full)
    assert.equal(await language(card).count(), 0)
    await card.locator('.cn-card-title').click()
    assert.equal(await card.getAttribute('data-expanded'), 'true')
    assert.deepEqual(await appearance(card), full)
    await card.hover()
    await card.getByRole('button', { name: '编辑笔记' }).click()
    const editing = page.locator('.is-inline')
    assert.deepEqual(await appearance(editing), full)
    const search = await openMenu(page)
    await page.keyboard.press('Escape')
    await search.waitFor({ state: 'hidden' })
    await editing.getByRole('button', { name: '取消', exact: true }).click()
    await editing.waitFor({ state: 'hidden' })
  })
}

test('折叠卡片内表格菜单可用，Esc 只关闭菜单，焦点回到按钮', async t => {
  const content = '## Prerequisites\n\n| 名称 | 数量 |\n| --- | --- |\n| 示例 | 2 |\n\n' + sample
  const page = await open(t, { content, mode: 'grid' })
  const card = page.locator('article[data-note-id="0"]')
  const trigger = card.getByRole('button', { name: '复制表格' }).first()
  await trigger.click()
  const menu = page.getByRole('menu', { name: '复制表格' })
  await menu.waitFor()
  const items = menu.getByRole('menuitem')
  assert.equal(await items.count(), 3)
  for (const item of await items.all()) await item.click({ trial: true })
  await page.keyboard.press('Escape')
  await menu.waitFor({ state: 'hidden' })
  assert.equal(await card.getAttribute('data-expanded'), 'false')
  await page.waitForFunction(() => document.activeElement?.ariaLabel === '复制表格')
})

test('回收站代码块只读，换行、复制不改写笔记', async t => {
  const page = await open(t, { trash: true })
  const workspace = () => page.evaluate(() => localStorage.getItem('crow-note:browser-workspace-v1'))
  const before = await workspace()
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { value: {
      writeText: async text => { window.copiedCode = text },
    } })
  })
  assert.equal(await language(page).count(), 0)
  const code = page.locator('.cm-content').first()
  assert.equal(await code.evaluate(el => el.isContentEditable), false)
  await page.getByRole('button', { name: '关闭自动换行' }).first().click()
  await page.getByRole('button', { name: '复制代码' }).first().click()
  await page.waitForFunction(() => window.copiedCode === 'const x = 42')
  assert.equal(await workspace(), before)
})

test('在同一段代码里反复搜索语言，精确别名优先，可改回纯文本', async t => {
  const page = await open(t)
  for (const [query, name] of [['ts', 'TypeScript'], ['sh', 'Shell'], ['sql', 'SQL'], ['txt', 'Text']]) {
    const search = await openMenu(page)
    assert.equal(await search.inputValue(), '')
    const initial = await search.boundingBox()
    await search.fill(query)
    const first = page.getByRole('option').first()
    await first.waitFor()
    assert.equal(await first.innerText(), name === 'Text' ? '纯文本' : name)
    const filtered = await search.boundingBox()
    assert.ok(Math.abs(initial.y - filtered.y) < 2, '筛选时搜索框移动')
    await page.keyboard.press('Enter')
    await search.waitFor({ state: 'hidden' })
    await page.getByRole('combobox', { name: '代码语言，' + name, exact: true }).waitFor()
    await page.waitForFunction(() => document.activeElement?.classList.contains('cm-content'))
  }
})

test('选区工具条不遮挡段落菜单，命令作用于原选区', async t => {
  const page = await open(t, { content: '## Prerequisites\n\n正文段落' })
  await page.getByText('正文段落').click()
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowLeft' : 'Home')
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+Shift+ArrowRight' : 'Shift+End')
  await page.locator('.milkdown-toolbar[data-show="true"]').waitFor()
  await page.getByRole('button', { name: '段落样式' }).click()
  await page.getByRole('button', { name: '标题 3', exact: true }).click()
  await page.getByRole('heading', { name: '正文段落', level: 3 }).waitFor()
  await page.getByRole('button', { name: /^撤销/ }).click()
  await page.locator('.ProseMirror p').filter({ hasText: '正文段落' }).waitFor()
})

test('代码输入不被正文快捷键转换，中文选词回车不提交语言', async t => {
  const page = await open(t)
  const code = page.locator('.cm-line').first()
  await code.click({ position: { x: 270, y: 9 } })
  await page.keyboard.press('ControlOrMeta+Alt+2')
  await page.keyboard.press('ControlOrMeta+Backslash')
  await page.keyboard.insertText('继续输入')
  assert.match(await code.innerText(), /继续输入/)
  assert.ok(await page.getByRole('button', { name: /^清除格式/ }).isDisabled())
  const search = await openMenu(page)
  await search.fill('rust')
  await search.dispatchEvent('keydown', { key: 'Enter', code: 'Enter', isComposing: true, keyCode: 229 })
  assert.ok(await search.isVisible())
  await page.keyboard.press('Escape')
  await search.waitFor({ state: 'hidden' })
  assert.equal(await language(page).textContent(), 'js')
})

test('卡片取消保留语言草稿，重新编辑后保存到原文', async t => {
  const page = await open(t, { mode: 'grid' })
  const card = page.locator('article[data-note-id="0"]')
  const edit = async name => {
    await card.hover()
    await card.getByRole('button', { name }).click()
    await language(page.locator('.is-inline')).waitFor()
  }
  await edit('编辑笔记')
  const search = await openMenu(page)
  await search.fill('rust')
  await page.getByRole('option', { name: 'Rust', exact: true }).click()
  await search.waitFor({ state: 'hidden' })
  await page.locator('.is-inline').getByRole('button', { name: '取消', exact: true }).click()
  const label = card.locator('.cn-code-language').first()
  await label.waitFor()
  assert.equal(await label.textContent(), 'js')
  await edit('继续编辑')
  assert.equal(await language(page).textContent(), 'Rust')
  await page.locator('.is-inline').getByRole('button', { name: '保存', exact: true }).click()
  await label.waitFor()
  assert.equal(await label.textContent(), 'Rust')
  await page.reload()
  await label.waitFor()
  assert.equal(await label.textContent(), 'Rust')
})

test('长卡片按需加载，首次按 End 就能看到最后一张，Home 回顶', async t => {
  const content = '## Prerequisites\n\n' + '隔行排版\n\n'.repeat(18)
  const page = await open(t, { mode: 'grid', content, extra: 118 })
  const cards = page.locator('article[data-note-id]')
  await cards.first().focus()
  await page.keyboard.press('End')
  await page.waitForFunction(() => {
    const card = document.activeElement
    return card?.dataset.noteId === '119' && card.querySelector('.ProseMirror p:last-child') &&
      card.getBoundingClientRect().bottom <= innerHeight + 1
  })
  assert.ok(await cards.locator('.ProseMirror').count() < 60)
  await page.keyboard.press('Home')
  await page.waitForFunction(() => document.activeElement?.dataset.noteId === '0' &&
    document.activeElement.querySelector('.ProseMirror') && document.querySelector('.cn-main').scrollTop === 0)
})
