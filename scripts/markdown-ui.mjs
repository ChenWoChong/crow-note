// Run after npm run build with node --test scripts/markdown-ui.mjs.
// Uses a local Playwright installation, optionally pointed to by CROW_PLAYWRIGHT.
// The test context serves the build from disk. No server, vault or OS clipboard.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { installCatalog, measureInteractions } from './catalog-fixture.mjs'

const { chromium, webkit } = await import(process.env.CROW_PLAYWRIGHT || 'playwright')
const dist = new URL('../dist/', import.meta.url)
const origin = 'https://crow.test'
const lineEnd = process.platform === 'darwin' ? 'Meta+ArrowRight' : 'End'
// On Mac, WebKit uses Option-Tab to visit every control, including buttons.
const nextControl = process.env.CROW_UI_ENGINE === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab'
const sample = [
  '## Prerequisites', '准备环境 **第一步**，见 [文档](https://example.org)。',
  '使用 `python3`', '- 安装组件\n- 选择环境', '> 提示\n>\n> ~~~js\n> const x = 42\n> ~~~',
  '正文段落', '~~~python\nprint("ok")\n~~~', '| 名称 | 数量 |\n| --- | --- |\n| 示例 | 2 |',
].join('\n\n')

let browser
before(async () => {
  // Playwright otherwise removes the draggable scrollbar from headless Chrome.
  browser = process.env.CROW_UI_ENGINE === 'webkit' ? await webkit.launch() :
    await chromium.launch({ channel: 'chrome', headless: true, ignoreDefaultArgs: ['--hide-scrollbars'] })
})
after(async () => { await browser?.close() })

async function open(t, { content = sample, mode = 'split', theme = 'light', trash = false, extra = 0, first = {}, second = {} } = {}) {
  const page = await browser.newPage({ viewport: { width: 1400, height: 940 }, locale: 'zh-CN' })
  t.after(() => page.close())
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  t.after(() => assert.deepEqual(errors, []))
  page.setDefaultTimeout(4000)
  await page.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.origin !== origin) return route.abort()
    if (url.pathname.includes('/.crow-note/assets/')) {
      return route.fulfill({ path: fileURLToPath(new URL('crow.png', dist)) })
    }
    const path = new URL(url.pathname === '/' ? 'index.html' : url.pathname.slice(1), dist)
    if (!path.href.startsWith(dist.href)) return route.abort()
    return route.fulfill({ path: fileURLToPath(path) })
  })
  await page.addInitScript(({ content, mode, theme, trash, extra, first, second }) => {
    const key = 'crow-note:browser-workspace-v1'
    if (localStorage.getItem(key)) return
    const vaultPath = '/local/Crow Note'
    const notes = [content, '切换后的另一篇', ...Array(extra).fill(content)].map((text, i) => ({
      id: String(i), fileName: i + '.md', path: vaultPath + '/' + i + '.md',
      title: i ? '对照笔记' : '数据科学环境准备', content: text,
      pinned: false, archived: false, trashed: trash, isChecklist: false, color: 'default',
      labels: [], reminder: null, images: [], order: i, createdAt: 1, updatedAt: 1,
      ...(!i && first),
      ...(i === 1 && second),
    }))
    localStorage.setItem(key, JSON.stringify({ vaultPath, notes, labels: notes[0].labels }))
    localStorage.setItem('crow-note:view', mode)
    localStorage.setItem('crow-note:theme', theme)
  }, { content, mode, theme, trash, extra, first, second })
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

async function readingSheet(page) {
  const sheet = page.locator('.cn-card-sheet')
  await sheet.locator('.cn-reading .ProseMirror[contenteditable="false"]').waitFor()
  assert.equal(await sheet.locator('[contenteditable="true"], .cm-editor').count(), 0)
  await sheet.locator('.cn-opening-input').waitFor({ state: 'attached' })
  assert.ok(await sheet.evaluate(el => el.contains(document.activeElement)))
  return sheet
}

async function editSheet(page) {
  const sheet = await readingSheet(page)
  await page.keyboard.press('F2')
  await sheet.locator('.ProseMirror[contenteditable="true"]:focus').waitFor()
  assert.equal(await sheet.locator('.cn-reading').count(), 0)
}

// Chrome supplies a native IME driver. WebKit has no CDP session, so
// reproduce the composition events around actual keyboard insertions.
async function startComposition(page, text) {
  if (browser.browserType() === chromium) {
    const session = await page.context().newCDPSession(page)
    await session.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length })
    return value => session.send('Input.insertText', { text: value })
  }
  const target = await page.evaluateHandle(() => document.activeElement)
  await target.evaluate((el, text) => {
    const end = () => el.dispatchEvent(new CompositionEvent('compositionend', { data: text, bubbles: true }))
    el.addEventListener('blur', end, { once: true })
    el.addEventListener('compositionend', () => el.removeEventListener('blur', end), { once: true })
    el.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
    el.dispatchEvent(new CompositionEvent('compositionupdate', { data: text, bubbles: true }))
  }, text)
  await page.keyboard.insertText(text)
  return async value => {
    await target.evaluate((el, count) => {
      if (el !== document.activeElement) throw new Error('组词期间焦点离开了输入区')
      if (el instanceof HTMLTextAreaElement) el.setSelectionRange(el.selectionEnd - count, el.selectionEnd)
      else {
        const selection = window.getSelection()
        selection.extend(selection.focusNode, selection.focusOffset - count)
      }
    }, text.length)
    await page.keyboard.insertText(value)
    await target.evaluate((el, data) => el.dispatchEvent(new CompositionEvent('compositionend', { data, bubbles: true })), value)
  }
}

for (const theme of ['light', 'dark']) {
  test(theme + ' 列表、卡片及浮层编辑使用同一套 Markdown 排版', async t => {
    const page = await open(t, { theme })
    const full = await appearance(page.locator('.cn-editor-page'))
    assert.equal(full.p[2], '15px')
    assert.equal(full.p[3], '26.1px')
    assert.equal(full.h2[2], '24px')
    assert.ok(await page.locator('.cm-lineNumbers').first().isVisible())
    await page.getByRole('button', { name: '卡片视图' }).click()
    const card = page.locator('article[data-note-id="0"]')
    assert.deepEqual(await appearance(card), full)
    assert.equal(await language(card).count(), 0)
    await card.locator('.cn-card-title').click()
    const editing = page.locator('.cn-card-sheet')
    await readingSheet(page)
    assert.deepEqual(await appearance(editing), full)
    await editing.locator('.cn-reading h2').first().click()
    await editing.locator('.ProseMirror:focus').waitFor()
    assert.deepEqual(await appearance(editing), full)
    const search = await openMenu(page)
    await page.keyboard.press('Escape')
    await search.waitFor({ state: 'hidden' })
    await editing.getByRole('button', { name: '关闭', exact: true }).click()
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

test('阅读时多位行号不换行，编辑时原位折叠 Go 结构体和函数，复制保留全文', async t => {
  const code = ['type Account struct {', '    balance int', '}', '',
    'func (a *Account) Deposit(amount int) {', '    a.balance += amount', '}', '', '',
    '// ' + 'long '.repeat(40), ...Array(90).fill('// end')].join('\n')
  const page = await open(t, { mode: 'grid', content: '## Prerequisites\n\n~~~go\n' + code + '\n~~~' })
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', {
    value: { writeText: async text => { window.copiedCode = text } },
  }))
  const before = await storedNote(page)
  await page.locator('article[data-note-id="0"] .cn-card-title').click()
  const sheet = await readingSheet(page)
  const rows = sheet.locator('.cm-line')
  await rows.nth(99).waitFor({ state: 'attached' })
  assert.equal(await sheet.locator('.cm-editor').count(), 0)
  for (const i of [8, 9, 99]) {
    const height = await rows.nth(i).evaluate(el => getComputedStyle(el, '::before').height)
    assert.equal(height, '21px')
  }
  assert.ok(await rows.nth(9).evaluate(el => el.offsetHeight > 21))
  // Layout widths exclude the opening animation's scale.
  const inset = () => rows.first().evaluate(el => el.closest('.cm-scroller').clientWidth - el.offsetWidth)
  const readingInset = await inset()
  await rows.first().click({ position: { x: 30, y: 8 } })
  const fold = sheet.locator('.cm-foldGutter [title="折叠代码"]:visible')
  await fold.first().waitFor()
  assert.equal(await inset(), readingInset)
  assert.equal(await fold.count(), 2)
  await fold.first().click()
  await fold.first().click()
  assert.equal(await sheet.locator('.cm-foldPlaceholder').count(), 2)
  await sheet.getByRole('button', { name: '复制代码' }).click()
  await page.waitForFunction(code => window.copiedCode === code, code)
  await sheet.locator('.cm-foldGutter [title="展开代码"]:visible').first().click()
  await rows.filter({ hasText: 'balance int' }).waitFor()
  await sheet.getByRole('button', { name: '关闭', exact: true }).click()
  await sheet.waitFor({ state: 'detached' })
  assert.deepEqual(await storedNote(page), before)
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
  assert.equal(await page.locator('.cm-foldGutter:visible').count(), 0)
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
  await page.keyboard.press('ControlOrMeta+Shift+8')
  await page.keyboard.press('ControlOrMeta+Shift+9')
  assert.equal(await page.locator('.cm-content:focus').count(), 1)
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

test('浮层修改代码语言，Esc 自动保存，重开与刷新保持一致', async t => {
  const page = await open(t, { mode: 'grid' })
  const card = page.locator('article[data-note-id="0"]')
  const edit = async () => {
    await card.locator('.cn-card-title').click()
    await editSheet(page)
    await language(page.locator('.cn-card-sheet')).waitFor()
  }
  await edit()
  const search = await openMenu(page)
  await search.fill('rust')
  await page.getByRole('option', { name: 'Rust', exact: true }).click()
  await search.waitFor({ state: 'hidden' })
  await page.keyboard.press('Escape')
  const sheet = page.locator('.cn-card-sheet')
  await sheet.waitFor({ state: 'detached' })
  const label = card.locator('.cn-code-language').first()
  assert.equal(await label.textContent(), 'Rust')
  await edit()
  assert.equal(await language(page).textContent(), 'Rust')
  await page.mouse.click(20, 300)
  await sheet.waitFor({ state: 'detached' })
  await page.reload()
  await label.waitFor()
  assert.equal(await label.textContent(), 'Rust')
})

async function emptyGrid(t) {
  const page = await open(t, { mode: 'grid' })
  await page.evaluate(() => {
    const key = 'crow-note:browser-workspace-v1'
    localStorage.setItem(key, JSON.stringify({ ...JSON.parse(localStorage.getItem(key)), notes: [] }))
  })
  await page.reload()
  await page.getByText('在上方写下第一篇笔记').waitFor()
  return page
}

test('写第一篇时空库插图和提示一起消失，清空恢复，保存后搜索空结果仍有引导', async t => {
  const page = await emptyGrid(t)
  const body = page.locator('.cn-composer-frame .ProseMirror')
  const intro = page.getByText('在上方写下第一篇笔记')
  await body.click()
  await page.keyboard.insertText('第一句话')
  await page.locator('.cn-main .cn-empty-state').waitFor({ state: 'detached' })
  await page.keyboard.press('Meta+a')
  await page.keyboard.press('Backspace')
  await intro.waitFor()
  assert.ok(await page.locator('.cn-empty-crow').isVisible())
  await page.keyboard.insertText('第一篇随记')
  await page.keyboard.press('Meta+s')
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('crow-note:browser-workspace-v1')).notes.length === 1)
  assert.equal(await page.locator('.cn-main .cn-empty-icon, article').count(), 0)
  await page.keyboard.press('Meta+Enter')
  await page.locator('article').getByText('第一篇随记').waitFor()
  await page.keyboard.press('Meta+k')
  await page.locator('#cn-global-search-input').fill('未命中')
  await page.getByText('没有匹配的笔记').waitFor()
  await page.getByRole('button', { name: '清除搜索条件' }).click()
  await page.locator('article').getByText('第一篇随记').waitFor()
})

test('空库和短历史下滚保留输入焦点，缩窗后有溢出才收起，回顶可展开', async t => {
  const empty = await emptyGrid(t)
  const compact = await open(t, { mode: 'grid', content: '## Prerequisites', extra: 4 })
  for (const page of [empty, compact]) {
    const writing = page.locator('.cn-composer-frame .ProseMirror')
    await writing.click()
    await page.locator('.cn-main').dispatchEvent('wheel', { deltaY: 40 })
    await page.keyboard.insertText('仍能输入')
    await writing.getByText('仍能输入').waitFor()
    await page.keyboard.press('Meta+z')
    await writing.getByText('仍能输入').waitFor({ state: 'hidden' })
  }
  await compact.setViewportSize({ width: 820, height: 560 })
  const main = compact.locator('.cn-main')
  await compact.waitForFunction(() => {
    const el = document.querySelector('.cn-main')
    return el.scrollHeight > el.clientHeight
  })
  // Wait for the browser to consume the real downward scroll. WebKit
  // otherwise applies the first synthetic wheel after the reverse event.
  await main.hover()
  await compact.mouse.wheel(0, 40)
  await compact.locator('.cn-composer-collapsed').waitFor()
  await compact.waitForFunction(() => document.querySelector('.cn-main').scrollTop >= 39)
  await main.hover()
  await compact.mouse.wheel(0, -240)
  await compact.locator('.cn-composer-frame .ProseMirror').waitFor()
  assert.equal(await main.evaluate(el => el.scrollTop), 0)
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

test('标签按钮占满整个胶囊，悬停、按下和键盘聚焦不改变宽高，点边缘可筛选', async t => {
  const labels = ['你好', '标签名字有点长'.repeat(8)]
  const page = await open(t, { mode: 'grid', second: { labels } })
  const card = page.locator('article[data-note-id="1"]')
  const tag = card.getByRole('button', { name: '你好' })
  const badge = card.locator('.cn-chip').first()
  const bounds = await badge.boundingBox()
  const background = () => tag.evaluate(el => getComputedStyle(el).backgroundColor)
  const idle = await background()
  await tag.focus()
  await page.keyboard.press('Shift+' + nextControl)
  await page.keyboard.press(nextControl)
  assert.ok(await tag.evaluate(el => el.matches(':focus-visible') && getComputedStyle(el).outlineStyle !== 'none'))
  assert.deepEqual(await tag.boundingBox(), bounds)
  await tag.hover({ position: { x: 3, y: 10 } })
  const hover = await background()
  assert.notEqual(hover, idle)
  await page.mouse.down()
  assert.notEqual(await background(), hover)
  assert.deepEqual(await tag.boundingBox(), bounds)
  await page.mouse.up()
  await page.waitForURL(/#label\//)
})

test('卡片标签排在链接下方，与无文字的收展箭头对齐', async t => {
  const page = await open(t, { mode: 'grid', first: { labels: ['排版精选 10'] } })
  const card = page.locator('article[data-note-id="0"]')
  const label = card.getByRole('button', { name: '排版精选 10' })
  const links = card.locator('.cn-card-links')
  const sources = links.locator('a')
  const summary = links.getByRole('button', { name: '1 个链接 · example.org' })
  assert.equal(await sources.count(), 0)
  await summary.click()
  assert.equal(await sources.count(), 1)
  await summary.click()
  const toggle = card.getByRole('button', { name: '打开全文' })
  await toggle.scrollIntoViewIfNeeded()
  const [preview, chip, arrow] = await Promise.all([links, label, toggle].map(el => el.boundingBox()))
  assert.ok(chip.y >= preview.y + preview.height)
  assert.ok(Math.abs(chip.y + chip.height / 2 - arrow.y - arrow.height / 2) <= 1)
  assert.equal(await toggle.innerText(), '')
  await toggle.click()
  await readingSheet(page)
  await page.keyboard.press('Escape')
  await page.locator('.cn-card-sheet').waitFor({ state: 'detached' })
  await label.click()
  assert.match(page.url(), /#label\//)
})

test('搜索框上下键进入末条或首条，保留组词、组合键与空结果输入', async t => {
  for (const mode of ['grid', 'split']) {
    const page = await open(t, { mode, second: { title: '数据手记' } })
    const search = page.locator('#cn-global-search-input')
    const focused = id => page.waitForFunction(value => document.activeElement.closest('[data-note-id]')?.dataset.noteId === value, id)
    await page.keyboard.press('Meta+k')
    await search.fill('无此结果')
    await search.press('ArrowDown')
    assert.ok(await search.evaluate(el => document.activeElement === el))
    await search.fill('数据')
    await search.press('Shift+ArrowUp')
    await search.dispatchEvent('keydown', { key: 'ArrowDown', isComposing: true })
    assert.ok(await search.evaluate(el => document.activeElement === el))
    await search.press('ArrowUp')
    await focused('1')
    await page.keyboard.press('Meta+k')
    await page.locator('#cn-global-search-input:focus').waitFor()
    await search.press('ArrowDown')
    await focused('0')
    await page.keyboard.press('ArrowDown')
    await focused('1')
    await page.keyboard.press('Enter')
    const editor = page.locator(mode === 'grid' ? '.cn-card-sheet' : '.cn-reader')
    await editor.getByText('切换后的另一篇').waitFor()
    assert.equal(await search.inputValue(), '数据')
  }
})

test('卡片与筛选菜单打开时快捷键不切换背景，Esc 后恢复全局命令', async t => {
  const page = await open(t, { mode: 'grid' })
  const card = page.locator('article[data-note-id="0"]')
  const filter = page.getByRole('button', { name: '筛选', exact: true })
  for (const trigger of [card.locator('.cn-card-title'), filter]) {
    await trigger.click({ button: trigger === filter ? 'left' : 'right' })
    await page.locator('.cn-popover').waitFor()
    for (const key of ['Meta+g', 'Meta+n', 'Meta+Comma', 'Meta+Slash', 'Meta+k', 'Control+g']) {
      await page.keyboard.press(key)
      assert.equal(await page.locator('.cn-app').getAttribute('data-split'), 'false')
      assert.equal(await page.locator('.cn-popover:focus-within').count(), 1)
      assert.equal(await page.locator('[aria-modal="true"]').count(), 0)
    }
    await page.keyboard.press('Escape')
    await page.locator('.cn-popover').waitFor({ state: 'hidden' })
  }
  await page.keyboard.press('Meta+g')
  await page.locator('.cn-reader').waitFor()
})

test('二级菜单返回后聚焦原项，再按回车重进原面板，Esc 回到更多按钮', async t => {
  const page = await open(t, { mode: 'grid' })
  const card = page.locator('article[data-note-id="0"]')
  const top = page.locator('.cn-composer-frame')
  const sheet = page.locator('.cn-card-sheet')
  for (const scope of [top, card, sheet]) {
    if (scope === sheet) await card.locator('.cn-card-title').click()
    if (scope === card) await card.hover()
    const trigger = scope.getByRole('button', { name: '更多', exact: true })
    for (const name of scope === top ? ['背景色'] : ['标签', '背景色']) {
      await trigger.click()
      const item = scope.locator('.cn-menu-item').filter({ hasText: name })
      await item.click()
      const back = scope.getByRole('button', { name: '返回', exact: true })
      await back.press('Enter')
      assert.ok(await item.evaluate(el => el === document.activeElement))
      await page.keyboard.press('Enter')
      await back.waitFor()
      await page.keyboard.press('Escape')
      await back.waitFor({ state: 'detached' })
      assert.ok(await trigger.evaluate(el => el === document.activeElement))
    }
  }
})

test('窄窗卡片的选择圆点不会盖住标签和背景色面板的返回键', async t => {
  const labels = Array.from({ length: 12 }, (_, i) => '标签 ' + i)
  const page = await open(t, { mode: 'grid', first: { labels } })
  await page.setViewportSize({ width: 820, height: 560 })
  const card = page.locator('article[data-note-id="0"]')
  await card.locator('.cn-card-title').click({ button: 'right' })
  for (const name of ['标签', '背景色']) {
    await card.getByRole('menuitem', { name }).click()
    const panel = card.getByRole('dialog')
    const [box, circle] = await Promise.all([panel, card.locator('.cn-card-select')].map(el => el.boundingBox()))
    const point = { x: circle.x + 12, y: circle.y + 10 }
    if (name === '标签') assert.ok(point.x > box.x && point.y > box.y)
    if (point.x > box.x && point.y > box.y) {
      assert.ok(await panel.evaluate((el, { x, y }) => el.contains(document.elementFromPoint(x, y)), point))
    }
    await panel.getByRole('button', { name: '返回' }).click()
    await card.getByRole('menuitem', { name }).waitFor()
    assert.equal(await page.locator('.cn-card.is-selected').count(), 0)
  }
})

test('卡片菜单包含置顶，旧提醒不再触发，修改标签保留原字段', async t => {
  const reminder = '2000-01-01 08:00'
  const page = await open(t, { mode: 'grid', first: { reminder, labels: ['排版'] } })
  assert.equal(await page.getByText(/提醒/).count(), 0)
  const card = page.locator('article[data-note-id="0"]')
  await card.hover()
  await card.getByRole('button', { name: '更多' }).click()
  assert.deepEqual(await card.getByRole('menuitem').allTextContents(), ['置顶', '标签', '背景色', '复制', '归档', '移至回收站'])
  await card.getByRole('menuitem', { name: '标签' }).click()
  const picker = page.getByRole('dialog', { name: '为这篇笔记选标签' })
  await picker.getByRole('checkbox', { name: '排版' }).click()
  await page.keyboard.press('Escape')
  await picker.waitFor({ state: 'hidden' })
  await page.waitForFunction(() =>
    JSON.parse(localStorage.getItem('crow-note:browser-workspace-v1')).notes.find(n => n.id === '0').labels.length === 0)
  assert.equal(await page.evaluate(() =>
    JSON.parse(localStorage.getItem('crow-note:browser-workspace-v1')).notes.find(n => n.id === '0').reminder), reminder)
})

test('正文选中一行切换任务，回车续写，空任务退出后可继续写段落和代码', async t => {
  const page = await open(t)
  const doc = page.locator('.cn-reader')
  const task = doc.getByRole('button', { name: '任务列表' })
  await doc.getByText('正文段落').click()
  await page.keyboard.press(lineEnd)
  await task.click()
  const boxes = doc.locator('.ProseMirror [role="checkbox"]')
  assert.equal(await boxes.count(), 1)
  assert.equal(await task.getAttribute('aria-pressed'), 'true')
  assert.equal(await doc.locator('.cm-editor').count(), 2)
  await page.keyboard.press('Enter')
  await page.keyboard.insertText('交水电费')
  assert.equal(await boxes.count(), 2)
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await page.keyboard.insertText('下面是普通段落')
  await doc.locator('.ProseMirror > p').filter({ hasText: '下面是普通段落' }).waitFor()
  assert.equal(await boxes.count(), 2)
  await boxes.first().click()
  assert.equal(await boxes.first().getAttribute('aria-checked'), 'true')
  await page.getByText('对照笔记', { exact: true }).click()
  await page.getByText('切换后的另一篇').waitFor()
  const saved = await storedNote(page)
  assert.equal(saved.isChecklist, false)
  assert.match(saved.content, /[*+-] \[x\] 正文段落/)
  assert.match(saved.content, /[*+-] \[ \] 交水电费/)
  assert.match(saved.content, /\n\n下面是普通段落/)
  await page.locator('.cn-entry-content').first().click()
  await boxes.nth(1).waitFor()
  await doc.locator('.cm-editor').nth(1).waitFor({ state: 'attached' })
  assert.equal(await boxes.first().getAttribute('aria-checked'), 'true')
  assert.equal(await doc.locator('.cm-editor').count(), 2)
})

async function storedNote(page, id = '0') {
  return page.evaluate(id => JSON.parse(localStorage.getItem('crow-note:browser-workspace-v1')).notes.find(n => n.id === id), id)
}

test('旧列表偏好与提醒地址回到卡片首页，勾选旧清单保留混排原文和提醒值', async t => {
  const content = '## Prerequisites\r\n\r\n前言\r\n\r\n- [X] 第一项\r\n- [ ] 第二项\r\n\r\n后记'
  const reminder = '2020-01-01 09:00'
  const page = await open(t, { content, first: { reminder, isChecklist: true } })
  await page.evaluate(() => {
    localStorage.setItem('crow-note:view', 'list')
    history.replaceState(null, '', '#reminders')
  })
  await page.reload()
  const card = page.locator('article[data-note-id="0"]')
  await card.getByRole('checkbox').first().waitFor()
  assert.equal(await page.evaluate(() => localStorage.getItem('crow-note:view')), 'grid')
  assert.equal((await storedNote(page)).updatedAt, 1)
  await card.getByRole('checkbox').first().click()
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('crow-note:browser-workspace-v1')).notes
    .find(n => n.id === '0').updatedAt > 1)
  const note = await storedNote(page)
  assert.equal(note.content, content.replace('[X]', '[ ]'))
  assert.equal(note.reminder, reminder)
  assert.equal(note.isChecklist, true)
})

test('在卡片中勾选任务只改变对应标记，跳过代码示例，保留嵌套、空格和换行', async t => {
  const content = '## Prerequisites\r\n\r\n~~~md\r\n- [ ] 示例\r\n~~~\r\n\r\n- [x] 已完成\r\n  - [ ] **水电费**\r\n\r\n> 1. [ ] 收据\r\n\r\n普通段落'
  const page = await open(t, { mode: 'grid', content })
  const card = page.locator('article[data-note-id="0"]')
  const boxes = card.getByRole('checkbox')
  assert.equal(await boxes.count(), 3)
  await boxes.nth(1).click()
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('crow-note:browser-workspace-v1')).notes
    .find(n => n.id === '0').content.includes('[x] **水电费**'))
  assert.equal((await storedNote(page)).content, content.replace('[ ] **', '[x] **'))
  assert.equal(await card.getAttribute('data-expanded'), 'false')
  await card.locator('.cn-md-task > [aria-checked="true"]').nth(1).waitFor()
  await boxes.nth(2).click()
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('crow-note:browser-workspace-v1')).notes
    .find(n => n.id === '0').content.includes('[x] 收据'))
  assert.equal((await storedNote(page)).content, content.replace('[ ] **', '[x] **').replace('[ ] 收据', '[x] 收据'))
})

test('旧清单浮层编辑与卡片共用任务项，保留已完成项原序，允许退出接着写', async t => {
  const content = '## Prerequisites\n\n- [x] 水电费\n- [ ] 第三方'
  const page = await open(t, { mode: 'grid', content, first: { isChecklist: true } })
  const card = page.locator('article[data-note-id="0"]')
  assert.deepEqual(await card.locator('.cn-md-task p').allTextContents(), ['水电费', '第三方'])
  await card.hover()
  await card.locator('.cn-card-title').click()
  const draft = page.locator('.cn-card-sheet')
  await draft.getByText('水电费').click()
  await page.keyboard.press(lineEnd)
  await page.keyboard.press('Enter')
  await page.keyboard.insertText('待缴')
  assert.equal(await draft.getByRole('checkbox').nth(1).getAttribute('aria-checked'), 'false')
  await draft.getByText('第三方').click()
  await page.keyboard.press(lineEnd)
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await page.keyboard.insertText('保留普通段落')
  const enlarged = page.locator('.cn-composer-wrap.is-page')
  await enlarged.getByText('保留普通段落').waitFor()
  assert.equal(await enlarged.getByRole('checkbox').count(), 3)
  await enlarged.getByRole('button', { name: '关闭', exact: true }).click()
  await card.getByText('保留普通段落').waitFor()
  const saved = await storedNote(page)
  assert.equal(saved.isChecklist, false)
  assert.match(saved.content, /\n\n保留普通段落/)
})

test('快捷键 L 新建空任务，输入后勾选、撤销、回车退出并继续写', async t => {
  const page = await open(t, { mode: 'grid' })
  await page.locator('article[data-note-id="0"]').focus()
  await page.keyboard.press('l')
  const draft = page.locator('.cn-composer-wrap').first()
  const checkbox = draft.getByRole('checkbox')
  await checkbox.waitFor()
  await page.keyboard.press('Meta+s')
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('crow-note:browser-workspace-v1')).notes.length), 2)
  await page.keyboard.insertText('第一项')
  await draft.locator('li').getByText('第一项').waitFor()
  await checkbox.click()
  assert.equal(await checkbox.getAttribute('aria-checked'), 'true')
  await page.keyboard.press('Meta+z')
  await draft.locator('[role="checkbox"][aria-checked=false]').waitFor()
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await page.keyboard.insertText('后续内容')
  await draft.locator('.ProseMirror > p').filter({ hasText: '后续内容' }).waitFor()
  assert.equal(await draft.getByRole('checkbox').count(), 1)
})

test('任务支持多行粘贴、键盘换行与排序、拖动和撤销', async t => {
  const page = await open(t, { content: '## Prerequisites\n\n上文\n\n- [ ] 甲\n- [ ] 乙\n\n下文' })
  const doc = page.locator('.cn-reader .ProseMirror')
  const tasks = doc.locator('.cn-md-task')
  const names = () => tasks.locator('p').allTextContents()
  await doc.getByText('甲').click()
  await page.keyboard.press('Meta+o')
  await page.keyboard.press(lineEnd)
  await page.keyboard.insertText('二')
  assert.deepEqual(await names(), ['甲', '乙二'])
  await page.keyboard.press('Meta+Shift+p')
  assert.deepEqual(await names(), ['乙二', '甲'])
  await tasks.first().getByRole('checkbox').dragTo(tasks.last())
  assert.deepEqual(await names(), ['甲', '乙二'])
  await page.keyboard.press('Meta+z')
  assert.deepEqual(await names(), ['乙二', '甲'])
  await doc.getByText('甲').click()
  await page.keyboard.press(lineEnd)
  await page.keyboard.press('Enter')
  await doc.evaluate(el => {
    const clipboardData = new DataTransfer()
    clipboardData.setData('text/plain', '买菜\n- [x] 写作\n读书')
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }))
  })
  assert.deepEqual(await names(), ['乙二', '甲', '买菜', '写作', '读书'])
  assert.equal(await tasks.nth(3).getByRole('checkbox').getAttribute('aria-checked'), 'true')
  assert.deepEqual(await doc.locator(':scope > p').allTextContents(), ['上文', '下文'])
})

test('选区转换为多行任务后仍能切回普通段落，保留行内格式', async t => {
  const page = await open(t, { content: '## Prerequisites\n\n第一行 **粗体**\n\n第二行\n\n第三行' })
  const root = page.locator('.cn-reader .ProseMirror')
  await root.evaluate(el => {
    const [start, end] = el.querySelectorAll('p')
    el.focus()
    window.getSelection().setBaseAndExtent(start.firstChild, 0, end.firstChild, end.firstChild.length)
  })
  await page.getByRole('button', { name: '任务列表' }).click()
  assert.deepEqual(await root.locator('li p').allTextContents(), ['第一行 粗体', '第二行'])
  await page.keyboard.press('Meta+Shift+8')
  assert.equal(await root.getByRole('checkbox').count(), 0)
  assert.deepEqual(await root.locator(':scope > p').allTextContents(), ['第一行 粗体', '第二行', '第三行'])
  assert.equal(await root.locator('strong').innerText(), '粗体')
})

test('筛选色块支持左右循环，上下键仍可离开色块，焦点与选中勾号分别保留', async t => {
  const page = await open(t, { mode: 'grid', second: { color: 'mint' } })
  await page.getByRole('button', { name: '筛选', exact: true }).click()
  const colors = page.locator('.cn-search-colors-wrap button')
  await colors.first().focus()
  await page.keyboard.press('ArrowLeft')
  assert.equal(await page.locator('.cn-search-color-circle:focus').getAttribute('aria-label'), '薄荷绿')
  await page.keyboard.press('Enter')
  await colors.last().locator('.cn-color-check').waitFor()
  await page.keyboard.press('ArrowRight')
  assert.equal(await page.locator('.cn-search-color-circle:focus').getAttribute('aria-label'), '默认')
  assert.equal(await colors.last().getAttribute('aria-pressed'), 'true')
  await page.keyboard.press('ArrowUp')
  assert.equal(await page.locator('.cn-search-tile:focus').count(), 1)
  await page.keyboard.press('Escape')
  assert.equal(await page.locator('article[data-note-id]').count(), 1)
})

test('清单筛选包含混排任务，不把代码示例当成待办', async t => {
  const page = await open(t, { mode: 'grid', content: '## Prerequisites\n\n一段话\n\n> - [x] 归档' })
  await page.getByRole('button', { name: '筛选', exact: true }).click()
  await page.getByRole('button', { name: '清单', exact: true }).click()
  await page.locator('article[data-note-id="1"]').waitFor({ state: 'detached' })
  assert.equal(await page.locator('article[data-note-id="0"]').count(), 1)
  const code = await open(t, { mode: 'grid', content: '## Prerequisites\n\n~~~md\n- [ ] 仅示例\n~~~' })
  await code.getByRole('button', { name: '筛选', exact: true }).click()
  await code.getByRole('button', { name: '清单', exact: true }).click()
  await code.locator('article[data-note-id]').first().waitFor({ state: 'detached' })
})

test('回收站的任务在卡片和列表中都不能改动', async t => {
  const content = '## Prerequisites\n\n- [x] 已确认'
  const page = await open(t, { mode: 'grid', content, trash: true })
  const checkbox = page.locator('.cn-md-task > button')
  assert.equal(await checkbox.isDisabled(), true)
  await page.getByRole('button', { name: '列表视图' }).click()
  await page.locator('.cn-reader .cn-md-task').waitFor()
  assert.equal(await page.locator('.cn-reader .cn-md-task > button').isDisabled(), true)
  assert.equal((await storedNote(page)).content, content)
})

const chapterNote = [
  '## Prerequisites', '第一章文字\n\n'.repeat(18),
  '## 4. 给多少资源', '配置说明\n\n'.repeat(10),
  '### 4.1 本机实测', '实测记录\n\n'.repeat(18),
  '### 4.2 当前模板', '模板细节\n\n'.repeat(18),
  '## 5. 怎么测', '测试步骤\n\n'.repeat(28),
].join('\n\n')

test('带标签的短文没有多余滚动，仍能点文末空白继续写', async t => {
  const page = await open(t, { content: '## Prerequisites\n\n短文', first: { labels: ['标签'] } })
  const pane = page.locator('.cn-modal-scroll')
  for (const [width, height] of [[1340, 860], [820, 560]]) {
    await page.setViewportSize({ width, height })
    assert.ok(await pane.evaluate(el => el.scrollHeight === el.clientHeight))
    assert.equal(await page.locator('.cn-outline').count(), 0)
  }
  const body = page.locator('.cn-modal-body')
  await body.click({ position: { x: 25, y: (await body.boundingBox()).height - 5 } })
  await page.keyboard.insertText('续写')
  assert.equal(await body.locator('p').last().innerText(), '短文续写')
})

async function dragScrollbar(page, pane, inset, endFromTop) {
  // The native thumb is painted asynchronously. Let both the reset and the drag
  // reach the screen before the next mouse action or scrollTop assertion.
  const painted = () => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))))
  await pane.evaluate(el => { el.scrollTop = 0 })
  await painted()
  const box = await pane.boundingBox()
  const x = box.x + box.width - inset
  await page.mouse.move(x, box.y + 14)
  await page.mouse.down()
  await page.mouse.move(x, box.y + endFromTop, { steps: 8 })
  await page.mouse.up()
  await painted()
  assert.ok(await pane.evaluate(el => el.scrollTop > 0), `${pane} at ${inset}px from the right`)
}

test('标签和笔记目录的滚动条两侧及中心都能拖动，不触发调宽或收起', async t => {
  const labels = Array.from({ length: 30 }, (_, i) => '专题 ' + i)
  const page = await open(t, { extra: 30, first: { labels } })
  for (const [selector, id] of [['.cn-nav-labels', 'cn-navigation'], ['.cn-index', 'cn-index']]) {
    const pane = page.locator(selector)
    const edge = page.locator(`.cn-sidebar-edge[aria-controls="${id}"]`)
    const box = await pane.boundingBox()
    const right = box.x + box.width
    assert.ok(right <= (await edge.boundingBox()).x)
    for (const offset of [1, 6, 11]) {
      await dragScrollbar(page, pane, offset, 104)
      assert.equal(await edge.getAttribute('aria-expanded'), 'true')
      assert.deepEqual(await pane.boundingBox(), box)
    }
  }
})

test('从卡片移向标签不亮两根滚动条，键盘前往末个标签会提示位置', async t => {
  const labels = Array.from({ length: 30 }, (_, i) => '专题 ' + i)
  const page = await open(t, { mode: 'grid', extra: 16, first: { labels } })
  const grid = page.locator('.cn-main')
  const list = page.locator('.cn-nav-labels')
  await grid.hover()
  await page.mouse.wheel(0, 240)
  await page.locator('.cn-main[data-scrolling]').waitFor()
  const top = await grid.evaluate(el => el.scrollTop)
  await list.hover()
  assert.equal(await page.locator('[data-scrolling], [data-scroll-edge]').count(), 0)
  const manage = page.getByRole('button', { name: '管理全库标签', exact: true })
  const position = await manage.boundingBox()
  await manage.focus()
  await page.keyboard.press('ArrowUp')
  await page.locator('.cn-nav-labels[data-scrolling]').waitFor()
  assert.ok(await list.locator('button').last().evaluate(el => el.matches(':focus')))
  assert.deepEqual(await manage.boundingBox(), position)
  assert.equal(await grid.evaluate(el => el.scrollTop), top)
})

test('三栏首屏直接采用目录宽度，仅在主动收展时改变正文宽度', async t => {
  const page = await open(t, { content: chapterNote })
  await page.addInitScript(() => {
    window.widthTransitions = 0
    document.addEventListener('transitionrun', event => {
      if (event.propertyName === 'flex-basis' && event.target.matches('.cn-workspace')) window.widthTransitions++
    })
  })
  await page.reload()
  const body = page.locator('.cn-modal-scroll')
  await body.locator('h2').first().waitFor()
  const width = () => body.evaluate(el => el.getBoundingClientRect().width)
  const first = await width()
  const settled = () => page.locator('.cn-workspace').evaluate(async el => {
    await Promise.all(el.getAnimations().map(animation => animation.finished))
    return window.widthTransitions
  })
  assert.equal(await settled(), 0)
  assert.equal(await width(), first)
  await page.getByRole('button', { name: '收起笔记目录' }).press('Enter')
  assert.equal(await settled(), 1)
  assert.ok(await width() > first)
  await page.getByRole('button', { name: '展开笔记目录' }).press('Enter')
  assert.equal(await settled(), 2)
  assert.equal(await width(), first)
})

test('正文悬停不亮滚动条，滚动和靠边显示，可拖动且不改变排版或笔记', async t => {
  const page = await open(t, { content: chapterNote })
  const pane = page.locator('.cn-modal-scroll')
  const before = await storedNote(page)
  const bounds = await pane.boundingBox()
  const right = bounds.x + bounds.width
  // Exclude the toolbar's shadow, which also appears after scrolling.
  const gutter = () => page.screenshot({ clip: { x: right - 12, y: bounds.y + 16, width: 12, height: bounds.height - 16 } })
  const width = () => pane.evaluate(el => el.clientWidth)
  const initial = await width()
  assert.equal(bounds.width - initial, 12)
  await pane.hover()
  const idle = await gutter()
  await page.mouse.wheel(0, 180)
  await page.locator('.cn-modal-scroll[data-scrolling]').waitFor()
  assert.ok(!(await gutter()).equals(idle))
  await page.locator('.cn-modal-scroll[data-scrolling]').waitFor({ state: 'detached' })
  await pane.evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)))
  assert.ok((await gutter()).equals(idle))
  await page.mouse.move(right - 16, bounds.y + 10)
  assert.ok(!(await gutter()).equals(idle))
  await dragScrollbar(page, pane, 2, 140)
  assert.equal(await width(), initial)
  assert.deepEqual(await storedNote(page), before)
})

test('列表编辑只保留必要的文档操作，左侧刻度悬停展开，折叠、跳转与滚动高亮同步', async t => {
  const page = await open(t, { content: chapterNote })
  const reader = page.locator('.cn-reader')
  assert.deepEqual(await reader.locator('.cn-document-header button').evaluateAll(nodes =>
    nodes.map(el => el.getAttribute('aria-label'))), ['复制'])
  assert.equal(await reader.locator('.cn-document-status button').count(), 0)
  const rail = reader.getByRole('navigation', { name: '文内导航' })
  const trigger = rail.getByRole('button', { name: '章节目录' })
  await reader.locator('h2').first().hover()
  const marks = await trigger.boundingBox()
  const body = await reader.locator('.cn-modal-scroll').boundingBox()
  assert.ok(marks.x > body.x && marks.x + marks.width <= body.x + 38)
  assert.ok(Math.abs(marks.y + marks.height / 2 - body.y - body.height / 2) < 3)
  assert.equal(await trigger.getAttribute('aria-expanded'), 'false')
  const left = await reader.locator('h2').first().boundingBox()
  await trigger.hover()
  const chapter = rail.getByRole('button', { name: '4. 给多少资源', exact: true })
  const section = rail.getByRole('button', { name: '4.1 本机实测', exact: true })
  await section.waitFor()
  assert.ok((await section.boundingBox()).x > (await chapter.boundingBox()).x)
  assert.deepEqual(await reader.locator('h2').first().boundingBox(), left)
  await rail.getByRole('button', { name: '收起 4. 给多少资源' }).click()
  assert.equal(await section.isVisible(), false)
  await rail.getByRole('button', { name: '展开 4. 给多少资源' }).click()
  await section.click()
  await page.waitForFunction(() => Math.abs(document.querySelector('h3').getBoundingClientRect().top -
    document.querySelector('.cn-modal-scroll').getBoundingClientRect().top - 16) < 2)
  assert.equal(await section.getAttribute('aria-current'), 'location')
  await page.mouse.move(1200, 330)
  await section.waitFor({ state: 'hidden' })
  await trigger.focus()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => document.querySelector('.cn-outline [aria-current="location"]')?.innerText.includes('怎么测'))
  await page.keyboard.press('Escape')
  assert.equal(await trigger.getAttribute('aria-expanded'), 'false')
  await reader.locator('.cn-modal-scroll').evaluate(el => { el.scrollTop = 0 })
  await trigger.hover()
  await rail.getByRole('button', { name: '数据科学环境准备', exact: true }).waitFor()
  assert.equal(await rail.locator('[aria-current="location"]').innerText(), '数据科学环境准备')
})

test('窄窗目录展开后刻度仍可见，宽度随可见章节调整，长标题截断', async t => {
  const title = '很长的子章节标题'.repeat(6)
  const page = await open(t, { theme: 'dark', content: '## Prerequisites\n\n### ' + title + '\n\n' + '正文\n\n'.repeat(40) })
  await page.setViewportSize({ width: 820, height: 560 })
  const trigger = page.getByRole('button', { name: '章节目录' })
  const ticksVisible = () => page.locator('.cn-outline i').evaluateAll(ticks =>
    ticks.length > 0 && ticks.every(tick => tick.checkVisibility({ opacityProperty: true })))
  await trigger.hover()
  const panel = page.locator('.cn-outline-panel')
  await panel.waitFor()
  assert.ok(await ticksVisible())
  const long = panel.getByRole('button', { name: title, exact: true })
  await long.hover()
  assert.ok(await ticksVisible())
  assert.ok(await long.evaluate(el => el.scrollWidth > el.clientWidth && getComputedStyle(el).textOverflow === 'ellipsis'))
  const sheet = page.locator('.cn-outline-sheet')
  const wide = await sheet.boundingBox()
  assert.ok(wide.width <= 274 && wide.x + wide.width <= 820)
  await panel.getByRole('button', { name: '收起 Prerequisites' }).click()
  assert.ok((await sheet.boundingBox()).width < wide.width)
  await page.keyboard.press('Escape')
  await panel.waitFor({ state: 'hidden' })
  assert.ok(await ticksVisible())
})

test('目录展开保持紧凑刻度，双向悬停不跳转，点击能区分同名章节', async t => {
  const content = chapterNote.replace('4.2 当前模板', '同名小节') + '\n\n### 同名小节\n\n结尾'
  const page = await open(t, { content })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const nav = page.locator('.cn-outline')
  const rows = nav.locator('.cn-outline-link')
  const marks = nav.locator('.cn-outline-trigger i')
  const body = page.locator('.cn-modal-scroll')
  const top = () => body.evaluate(el => el.scrollTop)
  const positions = () => marks.evaluateAll(items => items.map(el => el.getBoundingClientRect().y))
  const before = await positions()
  const box = await marks.nth(4).boundingBox()
  const x = box.x + 4
  const y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await rows.nth(4).waitFor()
  assert.equal(await marks.count(), 7)
  assert.deepEqual(await positions(), before)
  assert.equal(before[6] - before[0], 48)
  assert.equal(await nav.locator('.cn-outline-row[data-hover="true"]').innerText(), '同名小节')
  assert.ok(await rows.nth(4).evaluate(el => getComputedStyle(el).color !== getComputedStyle(el.closest('.cn-outline-panel')).color))
  assert.equal(await top(), 0)
  await page.mouse.click(x, y)
  await page.waitForFunction(() => document.querySelector('.cn-modal-scroll').scrollTop > 0)
  const first = await top()
  assert.equal(await rows.nth(4).getAttribute('aria-current'), 'location')
  assert.equal(await marks.nth(4).getAttribute('data-active'), 'true')
  await rows.last().hover()
  assert.deepEqual(await positions(), before)
  await page.waitForFunction(() =>
    getComputedStyle(document.querySelector('.cn-outline-trigger i:last-child'), '::before').width === '24px')
  assert.equal(await top(), first)
  await rows.last().click()
  await page.waitForFunction(y => document.querySelector('.cn-modal-scroll').scrollTop > y, first)
  const last = await top()
  await rows.nth(4).click()
  assert.equal(await top(), first)
  await nav.locator('.cn-outline-fold').first().click()
  assert.equal(await marks.count(), 5)
  assert.equal(await rows.nth(2).getAttribute('aria-current'), 'location')
  assert.equal(await top(), first)
  await nav.locator('.cn-outline-fold').first().click()
  assert.equal(await rows.nth(4).getAttribute('aria-current'), 'location')
  await marks.last().click()
  assert.equal(await top(), last)
  await marks.first().click()
  assert.equal(await top(), 0)
  assert.equal(await nav.locator('button:not([tabindex="-1"])').count(), 1)
})

test('窄窗长目录展开后刻度区不变高，分组不误跳，末项可定位', async t => {
  const content = ['## Prerequisites', ...Array.from({ length: 38 }, (_, i) => '## 章节 ' + i + '\n\n正文')].join('\n\n')
  const page = await open(t, { content, theme: 'dark' })
  await page.setViewportSize({ width: 820, height: 560 })
  const nav = page.locator('.cn-outline')
  const compact = nav.locator('.cn-outline-trigger i')
  await compact.first().waitFor()
  await page.evaluate(() => Promise.all(document.getAnimations().filter(a => a instanceof CSSTransition).map(a => a.finished)))
  assert.equal(await compact.count(), 32)
  const bounds = await nav.locator('.cn-outline-trigger').boundingBox()
  const box = await compact.nth(12).boundingBox()
  await page.mouse.move(box.x + 3, box.y + 4)
  const rows = nav.locator('.cn-outline-link')
  await rows.last().waitFor()
  await page.mouse.click(box.x + 3, box.y + 4)
  assert.equal(await compact.count(), 40)
  assert.deepEqual(await nav.locator('.cn-outline-trigger').boundingBox(), bounds)
  assert.equal(await rows.first().getAttribute('aria-current'), 'location')
  const panel = nav.locator('.cn-outline-panel')
  await panel.evaluate(el => { el.scrollTop = el.scrollHeight })
  assert.equal(await page.locator('.cn-modal-scroll').evaluate(el => el.scrollTop), 0)
  await rows.last().hover()
  const mark = compact.last()
  assert.equal(await mark.getAttribute('data-hover'), 'true')
  const last = await mark.boundingBox()
  assert.ok(last.y >= bounds.y && last.y + last.height <= bounds.y + bounds.height)
  await panel.evaluate(el => {
    window.outlineSelections = []
    new MutationObserver(() => window.outlineSelections.push(el.querySelector('[aria-current]')?.textContent))
      .observe(el, { subtree: true, attributeFilter: ['aria-current'] })
  })
  await mark.click()
  await page.waitForFunction(() => {
    const el = document.querySelector('.cn-modal-scroll')
    return el.scrollTop + el.clientHeight >= el.scrollHeight - 2
  })
  assert.equal(await rows.last().getAttribute('aria-current'), 'location')
  assert.deepEqual(await page.evaluate(() => window.outlineSelections), ['章节 37'])
  await page.keyboard.press('Escape')
  await panel.waitFor({ state: 'hidden' })
  assert.equal(await compact.count(), 32)
  assert.equal(await compact.last().getAttribute('data-active'), 'true')
})

test('卡片全文和放大输入卡的刻度都能定位，键盘折叠不改正文', async t => {
  const page = await open(t, { mode: 'grid', content: chapterNote })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const check = async root => {
    const body = root.locator('.cn-composer-body')
    const rail = root.locator('.cn-outline')
    const trigger = rail.locator('.cn-outline-trigger')
    const text = await body.innerText()
    await trigger.focus()
    const chapter = rail.getByRole('button', { name: '4. 给多少资源', exact: true })
    await chapter.focus()
    await page.keyboard.press('ArrowLeft')
    await rail.getByRole('button', { name: '展开 4. 给多少资源' }).waitFor()
    await page.keyboard.press('ArrowRight')
    await rail.getByRole('button', { name: '收起 4. 给多少资源' }).waitFor()
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Enter')
    await rail.locator('[aria-current]').filter({ hasText: '4.1 本机实测' }).waitFor()
    assert.ok(await body.evaluate(el => el.scrollTop > 0))
    await rail.locator('.cn-outline-trigger i').first().click()
    assert.equal(await rail.locator('[aria-current]').innerText(), 'Prerequisites')
    const offset = await body.evaluate(el => el.querySelector('h2').getBoundingClientRect().top - el.getBoundingClientRect().top)
    assert.ok(offset >= 0 && offset <= 17)
    await page.keyboard.press('Escape')
    await rail.locator('.cn-outline-panel').waitFor({ state: 'hidden' })
    assert.equal(await body.innerText(), text)
  }
  await page.locator('article[data-note-id="0"]').getByRole('button', { name: '打开全文' }).click()
  const sheet = page.locator('.cn-card-sheet')
  await readingSheet(page)
  await sheet.evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)))
  await check(sheet)
  await editSheet(page)
  await check(sheet)
  await sheet.getByLabel('关闭', { exact: true }).click()
  await sheet.waitFor({ state: 'detached' })
  const top = page.locator('.cn-composer-frame')
  await top.getByLabel('放大', { exact: true }).click()
  await top.locator('.ProseMirror').evaluate((el, text) => {
    const clipboardData = new DataTransfer()
    clipboardData.setData('text/plain', text)
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }))
  }, chapterNote)
  await top.locator('.cn-outline-trigger').waitFor()
  await check(top)
})

test('六级文内导航共用两条文字左边线，刻度左对齐，圆角目录保留真实折叠范围', async t => {
  const page = await open(t, { content: ['# 先说结论', '## Prerequisites', '### 环境',
    '#### 系统', '##### 版本', '###### 参数', '## 验证', '操作步骤\n\n'.repeat(55)].join('\n\n') })
  const rail = page.locator('.cn-outline')
  const trigger = rail.locator('.cn-outline-trigger')
  await trigger.waitFor()
  const marks = await trigger.locator('i').evaluateAll(items => items.map(el => el.getBoundingClientRect().x))
  assert.ok(marks.length >= 7)
  assert.equal(new Set(marks).size, 1)
  await trigger.hover()
  const panel = rail.locator('.cn-outline-panel')
  await panel.waitFor()
  const style = await rail.locator('.cn-outline-sheet').evaluate(el => {
    const s = getComputedStyle(el)
    const row = getComputedStyle(el.querySelector('.cn-outline-row'))
    return [s.borderWidth, s.borderRadius, s.boxShadow !== 'none', s.backgroundColor, row.borderLeftWidth, row.fontSize]
  })
  assert.deepEqual(style, ['0px', '8px', true, 'rgb(255, 255, 255)', '0px', '14px'])
  const rows = await rail.locator('.cn-outline-link').evaluateAll(nodes => nodes.map(el => {
    const { x, height } = el.getBoundingClientRect()
    return [x, height]
  }))
  const start = rows[0][0]
  assert.deepEqual(rows.map(([x]) => x - start), [0, 0, 0, 17, 17, 17, 17, 0])
  assert.ok(rows.every(([, height]) => height === 28))
  await rail.getByRole('button', { name: '收起 系统' }).click()
  assert.equal(await rail.getByText('版本', { exact: true }).count(), 0)
  assert.equal(await rail.getByText('参数', { exact: true }).count(), 0)
  assert.equal(await rail.getByText('验证', { exact: true }).count(), 1)
  await rail.getByRole('button', { name: '展开 系统' }).click()
  await rail.getByText('参数', { exact: true }).waitFor()
})

test('长文只有一个正文标题也展示真实章节，修改标题立即更新，没有标题时不生成进度', async t => {
  const page = await open(t, { content: '## Prerequisites\n\n' + '继续阅读\n\n'.repeat(90) })
  const rail = page.locator('.cn-outline')
  const trigger = rail.getByRole('button', { name: '章节目录' })
  await trigger.hover()
  assert.doesNotMatch(await rail.innerText(), /\d+%/)
  await rail.getByRole('button', { name: 'Prerequisites', exact: true }).waitFor()
  await page.getByRole('heading', { name: 'Prerequisites' }).click()
  await page.keyboard.press(lineEnd)
  await page.keyboard.insertText(' 修改')
  await trigger.hover()
  await rail.getByRole('button', { name: 'Prerequisites 修改', exact: true }).waitFor()
  await page.getByRole('heading', { name: 'Prerequisites 修改' }).click()
  await page.keyboard.press('Meta+Alt+0')
  await rail.waitFor({ state: 'detached' })
})

test('左下角只有一个设置入口，搜索切换分类、修改外观并恢复，Esc 返回原按钮', async t => {
  const page = await open(t, { mode: 'grid' })
  const footer = page.locator('.cn-sidebar-footer')
  assert.equal(await page.locator('.cn-header').getByRole('button', { name: /刷新|设置/ }).count(), 0)
  assert.equal(await page.getByRole('button', { name: '设置', exact: true }).count(), 1)
  assert.equal(await footer.innerText(), '设置')
  await footer.click()
  const dialog = page.getByRole('dialog', { name: '设置', exact: true })
  await dialog.getByText('/local/Crow Note', { exact: true }).waitFor()
  const general = dialog.getByRole('region', { name: '常规' })
  assert.ok(await general.evaluate(el => el.scrollHeight === el.clientHeight))
  await dialog.getByRole('button', { name: '刷新笔记库' }).click()
  await dialog.getByText('已刷新', { exact: true }).waitFor()
  const search = dialog.getByRole('searchbox', { name: '搜索设置' })
  await search.fill('深色')
  const toggle = dialog.getByRole('switch', { name: '深色模式' })
  await toggle.click()
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark')
  await page.keyboard.press('Escape')
  assert.equal(await search.inputValue(), '')
  await dialog.getByRole('heading', { name: '外观', exact: true }).waitFor()
  assert.equal(await toggle.getAttribute('aria-checked'), 'true')
  await dialog.getByRole('switch', { name: '显示侧栏' }).click()
  assert.equal(await page.locator('.cn-app').getAttribute('data-sidebar-collapsed'), 'true')
  const reset = dialog.getByRole('button', { name: '重置外观与布局' })
  assert.match(await reset.getAttribute('aria-description'), /浅色.*侧栏.*笔记目录.*默认宽度/)
  await reset.click()
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'light')
  assert.equal(await page.locator('.cn-app').getAttribute('data-sidebar-collapsed'), 'false')
  await dialog.getByRole('button', { name: '云同步', exact: true }).click()
  await dialog.getByText(/浏览器预览/).waitFor()
  await page.keyboard.press('/')
  await page.keyboard.insertText('不存在的选项')
  await dialog.getByText('没有匹配的设置').waitFor()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  assert.ok(await footer.evaluate(el => el === document.activeElement))
})

test('设置滚动条随键盘焦点显示，支持翻页和拖至末项，背景位置不变', async t => {
  const page = await open(t, { mode: 'grid', theme: 'dark', extra: 12 })
  await page.setViewportSize({ width: 820, height: 560 })
  await page.keyboard.press('Meta+Slash')
  const pane = page.getByRole('region', { name: '快捷键' })
  const color = () => pane.evaluate(el => getComputedStyle(el).getPropertyValue('--cn-scroll-thumb'))
  const width = () => pane.locator('.cn-settings-card').first().evaluate(el => el.clientWidth)
  const initial = await width()
  const idle = await color()
  await page.keyboard.press('Shift+Tab')
  assert.ok(await pane.evaluate(el => el.matches(':focus-visible')))
  assert.notEqual(await color(), idle)
  await page.keyboard.press('PageDown')
  await page.locator('.cn-settings-scroll[data-scrolling]').waitFor()
  await page.locator('.cn-settings-scroll[data-scrolling]').waitFor({ state: 'detached' })
  assert.ok(await pane.evaluate(el => el.scrollTop > 0))
  assert.notEqual(await color(), idle)
  await page.keyboard.press('Tab')
  await pane.evaluate(el => Promise.all(el.getAnimations().map(animation => animation.finished)))
  assert.equal(await color(), idle)
  await dragScrollbar(page, pane, 6, (await pane.boundingBox()).height - 5)
  await page.waitForFunction(() => {
    const el = document.querySelector('.cn-settings-scroll')
    return el.scrollHeight - el.scrollTop - el.clientHeight <= 1
  })
  assert.equal(await width(), initial)
  assert.equal(await page.locator('.cn-main').evaluate(el => el.scrollTop), 0)
})

test('设置更换关键词时回到首组，保留输入焦点，忽略大小写和首尾空格', async t => {
  const page = await open(t)
  await page.setViewportSize({ width: 820, height: 560 })
  await page.keyboard.press('Meta+Comma')
  const input = page.getByRole('searchbox', { name: '搜索设置' })
  const pane = page.getByRole('region', { name: '搜索结果' })
  await input.fill('⌘')
  assert.ok(await pane.evaluate(el => { el.scrollTop = el.scrollHeight; return el.scrollTop > 0 }))
  await input.fill('Shift')
  assert.equal(await pane.evaluate(el => el.scrollTop), 0)
  assert.ok(await input.evaluate(el => el === document.activeElement))
  const top = await pane.evaluate(el => { el.scrollTop = el.scrollHeight; return el.scrollTop })
  assert.ok(top > 0)
  await input.fill(' shift ')
  assert.equal(await pane.evaluate(el => el.scrollTop), top)
  await input.press('Escape')
  assert.equal(await input.inputValue(), '')
  await input.press('Escape')
  await page.getByRole('dialog', { name: '设置' }).waitFor({ state: 'hidden' })
})

test('设置与快捷键使用同一个窗口，打开时不触发全局操作，关闭恢复编辑点', async t => {
  const page = await open(t)
  await page.getByText('正文段落').click()
  await page.keyboard.press(lineEnd)
  await page.keyboard.press('Meta+Comma')
  const dialog = page.getByRole('dialog', { name: '设置', exact: true })
  await dialog.waitFor()
  await page.keyboard.press('Meta+Slash')
  await dialog.getByText('切换任务列表').waitFor()
  assert.equal(await page.getByRole('dialog').count(), 1)
  await page.keyboard.press('Meta+g')
  assert.equal(await page.locator('.cn-app').getAttribute('data-split'), 'true')
  await page.keyboard.press('Meta+Slash')
  await dialog.waitFor({ state: 'hidden' })
  await page.keyboard.insertText('继续写')
  await page.getByText('正文段落继续写').waitFor()
})

test('设置关闭时保留反向文本选择和代码光标', async t => {
  const page = await open(t)
  await page.getByText('正文段落').click()
  await page.keyboard.press(lineEnd)
  await page.keyboard.press('Shift+ArrowLeft')
  await page.keyboard.press('Shift+ArrowLeft')
  await page.keyboard.press('Meta+Comma')
  await page.keyboard.press('Escape')
  assert.deepEqual(await page.evaluate(() => {
    const selection = getSelection()
    return [selection.toString(), selection.anchorOffset > selection.focusOffset]
  }), ['段落', true])
  const code = page.locator('.cm-line').first()
  await code.click()
  await page.keyboard.press(lineEnd)
  await page.keyboard.press('Meta+Comma')
  await page.getByRole('searchbox', { name: '搜索设置' }).fill('主题')
  await page.keyboard.press('Meta+Slash')
  await page.getByText('切换任务列表', { exact: true }).waitFor()
  await page.keyboard.press('Escape')
  await page.keyboard.insertText(' // done')
  assert.equal(await code.textContent(), 'const x = 42 // done')
})

test('目录可从短刻度斜移到标题，移出或 Esc 收起，末屏跳转能区分相邻章节', async t => {
  const page = await open(t, { content: chapterNote + '\n\n### 附录甲\n\n一行\n\n### 附录乙\n\n另一行' })
  const rail = page.locator('.cn-outline')
  const trigger = rail.locator('.cn-outline-trigger')
  await page.getByRole('heading', { name: 'Prerequisites' }).click()
  await trigger.hover()
  const panel = rail.locator('.cn-outline-panel')
  await panel.waitFor()
  await page.keyboard.press('Escape')
  await panel.waitFor({ state: 'hidden' })
  assert.equal(await page.locator('.ProseMirror:focus').count(), 1)
  await page.mouse.move(1200, 330)
  await trigger.hover()
  const appendix = rail.getByRole('button', { name: '附录甲', exact: true })
  const before = await rail.locator('.cn-outline-trigger i').first().boundingBox()
  const after = await appendix.boundingBox()
  await page.mouse.move(before.x + before.width - 2, after.y + 8)
  await page.mouse.move(after.x + 10, after.y + 8)
  await appendix.click()
  await page.waitForFunction(() => {
    const el = document.querySelector('.cn-modal-scroll')
    return Math.abs(el.scrollTop + el.clientHeight - el.scrollHeight) < 2
  })
  assert.equal(await appendix.getAttribute('aria-current'), 'location')
  await rail.getByRole('button', { name: '附录乙', exact: true }).click()
  await page.waitForFunction(() => document.querySelector('.cn-outline [aria-current]')?.innerText === '附录乙')
  await page.mouse.move(1200, 330)
  await panel.waitFor({ state: 'hidden' })
})

test('卡片末尾的任务列表和短段落到标签间距一致，不留编辑用空行', async t => {
  const page = await open(t, { mode: 'grid', content: '## Prerequisites\n\n- [ ] 交水电费', first: { labels: ['生活'] } })
  const card = page.locator('article[data-note-id="0"]')
  const gap = root => root.evaluate(el => {
    const content = el.querySelector('.cn-md-task') || el.querySelector('.ProseMirror p')
    return el.querySelector('.cn-card-toolbar').getBoundingClientRect().top + 4 - content.getBoundingClientRect().bottom
  })
  const other = page.locator('article[data-note-id="1"]')
  await other.locator('.ProseMirror p').waitFor()
  await card.hover()
  const distance = await gap(card)
  assert.ok(distance >= 6 && distance <= 16, '任务与底栏的间距 ' + distance)
  assert.ok(Math.abs(distance - await gap(other)) <= 1)
})

test('输入时自动写入但卡片流不重复，连续新建、Esc 和外部点击结束记录', async t => {
  const page = await open(t, { mode: 'grid' })
  const top = page.locator('.cn-composer-frame')
  const body = top.locator('.ProseMirror')
  const notes = () => page.evaluate(() => JSON.parse(localStorage.getItem('crow-note:browser-workspace-v1')).notes)
  await body.click()
  await page.keyboard.insertText('第一篇')
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('crow-note:browser-workspace-v1')).notes.length === 3)
  assert.equal(await page.locator('article').count(), 2)
  await page.keyboard.press('Meta+s')
  await page.keyboard.insertText('。')
  await page.keyboard.press('Meta+Enter')
  await page.locator('article').getByText('第一篇。').waitFor()
  await top.locator('.ProseMirror:focus').waitFor()
  await page.keyboard.insertText('第二篇')
  await page.keyboard.press('Escape')
  await page.locator('article').getByText('第二篇').waitFor()
  await body.click()
  await page.keyboard.insertText('第三篇')
  await page.locator('.cn-composer-frame').click({ position: { x: 24, y: 5 } })
  await page.locator('article').getByText('第三篇').waitFor()
  assert.equal((await notes()).length, 5)
  assert.equal(await top.getByText(/草稿|保存/).count(), 0)
})

test('仅顶部有内容的新卡显示保存，自动写入后点击仍只生成一篇并继续记录', async t => {
  const page = await open(t, { mode: 'grid' })
  const top = page.locator('.cn-composer-frame')
  const save = page.getByRole('button', { name: '保存', exact: true })
  await top.locator('.ProseMirror').click()
  await page.keyboard.insertText('   ')
  assert.equal(await save.count(), 0)
  await page.keyboard.insertText('随手记')
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('crow-note:browser-workspace-v1')).notes.length === 3)
  assert.equal(await save.count(), 1)
  assert.equal(await top.locator('.cn-composer-footer').getByRole('button', { name: '保存' }).count(), 1)
  await top.getByLabel('放大', { exact: true }).click()
  assert.equal(await save.count(), 0)
  await top.getByLabel('缩小', { exact: true }).click()
  await save.click()
  await top.locator('.ProseMirror:focus').waitFor()
  assert.equal(await save.count(), 0)
  assert.equal(await page.locator('article').count(), 3)
  await page.locator('article').getByText('随手记').click()
  await readingSheet(page)
  assert.equal(await save.count(), 0)
})

test('顶部连续点保存只提交一次，写入失败保留原文，重试后才清空', async t => {
  const page = await open(t, { mode: 'grid' })
  await nativeWorkspace(page)
  await page.evaluate(() => {
    window.writes = []
    window.save = async payload => {
      window.writes.push(payload)
      if (window.writes.length === 1) {
        await new Promise(resolve => { window.release = resolve })
        throw new Error('磁盘已满')
      }
      return { ...payload, path: '/local/Crow Note/new.md', fileName: 'new.md', createdAt: 1, updatedAt: 2 }
    }
  })
  const top = page.locator('.cn-composer-frame')
  const save = top.getByRole('button', { name: '保存', exact: true })
  await top.locator('.ProseMirror').click()
  await page.keyboard.insertText('交稿前检查配图')
  await save.dblclick()
  await page.waitForFunction(() => !!window.release)
  assert.equal(await page.evaluate(() => window.writes.length), 1)
  await page.evaluate(() => window.release())
  await top.getByText('重试').waitFor()
  assert.equal(await top.locator('.ProseMirror').textContent(), '交稿前检查配图')
  await save.click()
  await top.locator('.ProseMirror:focus').waitFor()
  await page.locator('article').getByText('交稿前检查配图').waitFor()
  assert.equal(await page.evaluate(() => window.writes.length), 2)
  assert.equal(await save.count(), 0)
})

test('清空本次新建后移到回收站，撤销恢复清空前的文字', async t => {
  const page = await open(t, { mode: 'grid' })
  const body = page.locator('.cn-composer-frame .ProseMirror')
  await body.click()
  await page.keyboard.insertText('清空前')
  await page.keyboard.press('Meta+s')
  await page.keyboard.press('Meta+a')
  await page.keyboard.press('Backspace')
  await page.keyboard.press('Escape')
  await page.locator('.cn-snackbar-undo').click()
  await page.locator('article').getByText('清空前').waitFor()
})

test('拖选卡片文字后退格和整理键不会操作原件，Esc 清除选区后恢复快捷键', async t => {
  const page = await open(t, { mode: 'grid' })
  const card = page.locator('article[data-note-id="1"]')
  await card.locator('.ProseMirror p').waitFor()
  await card.focus()
  await card.locator('.ProseMirror p').selectText()
  for (const key of ['Backspace', 'Delete', 'f', 'e', 'x', 'Enter']) await page.keyboard.press(key)
  assert.equal(await page.evaluate(() => window.getSelection().toString()), '切换后的另一篇')
  assert.equal(await page.locator('.cn-card-sheet, .cn-header--selection').count(), 0)
  assert.equal(await card.locator('.cn-pin-mark').count(), 0)
  await page.keyboard.press('Escape')
  assert.ok(await page.evaluate(() => window.getSelection().isCollapsed))
  await page.keyboard.press('Backspace')
  await card.waitFor({ state: 'detached' })
  await page.locator('.cn-snackbar-undo').click()
  await card.getByText('切换后的另一篇').waitFor()
})

test('右键与更多菜单一致，标签只在悬停或聚焦时显示移除，宽度稳定', async t => {
  const page = await open(t, { mode: 'grid', first: { labels: ['排版精选 10', 'NOTES'] } })
  const card = page.locator('article[data-note-id="0"]')
  await card.locator('.cn-card-title').click({ button: 'right' })
  await card.getByRole('menuitem', { name: '置顶' }).waitFor()
  await page.keyboard.press('Escape')
  await card.locator('.cn-card-title').click()
  const sheet = page.locator('.cn-card-sheet')
  const chip = sheet.locator('.cn-chip').first()
  const remove = chip.getByRole('button')
  await readingSheet(page)
  await sheet.evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)))
  const width = (await chip.boundingBox()).width
  assert.equal(await remove.evaluate(el => getComputedStyle(el).opacity), '0')
  await chip.hover()
  assert.equal((await chip.boundingBox()).width, width)
  assert.equal(await remove.evaluate(el => getComputedStyle(el).opacity), '1')
  await page.mouse.move(0, 0)
  await remove.focus()
  await page.keyboard.press('Enter')
  await readingSheet(page)
  await page.mouse.click(25, 240)
  await sheet.waitFor({ state: 'detached' })
  assert.deepEqual((await storedNote(page)).labels, ['NOTES'])
})

test('浮层的底部标签不跟随正文滚走，窄窗可展开、移除并收起长标签列表', async t => {
  const labels = Array.from({ length: 32 }, (_, i) => '阅读计划 ' + i)
  const page = await open(t, { mode: 'grid', first: { labels }, content: '## Prerequisites\n\n' + '读书笔记\n\n'.repeat(90) })
  await page.setViewportSize({ width: 820, height: 560 })
  await page.locator('article[data-note-id="0"] .cn-card-title').click()
  const sheet = page.locator('.cn-card-sheet')
  const footer = sheet.locator('.cn-fit-labels')
  const scroll = sheet.locator('.cn-composer-body')
  await readingSheet(page)
  await sheet.evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)))
  const before = await footer.boundingBox()
  const body = await scroll.boundingBox()
  assert.ok(before.y >= body.y + body.height && before.y + before.height <= 560)
  assert.ok(await scroll.evaluate(el => { el.scrollTop = el.scrollHeight; return el.scrollTop > 0 }))
  assert.deepEqual(await footer.boundingBox(), before)
  await footer.getByRole('button', { name: /另有/ }).click()
  assert.ok(await footer.evaluate(el => el.scrollHeight > el.clientHeight))
  await footer.getByRole('button', { name: '移除标签 阅读计划 31' }).press('Enter')
  await sheet.locator('.cn-opening-input:focus').waitFor({ state: 'attached' })
  await readingSheet(page)
  assert.ok(await scroll.evaluate(el => el.scrollTop > 0))
  await footer.getByRole('button', { name: '收起标签' }).click()
  await page.keyboard.press('Escape')
  await sheet.waitFor({ state: 'detached' })
  assert.deepEqual((await storedNote(page)).labels, labels.slice(0, -1))
})

test('浮层标题与操作同排且与正文对齐，窄窗长标题可滚动并保留输入空间', async t => {
  const page = await open(t, { mode: 'grid', second: { title: '' } })
  await page.setViewportSize({ width: 820, height: 560 })
  await page.locator('article[data-note-id="1"] p').click()
  const sheet = page.locator('.cn-card-sheet')
  const title = sheet.getByLabel('标题', { exact: true })
  const body = sheet.locator('.ProseMirror')
  await readingSheet(page)
  await sheet.evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)))
  const [field, menu, paragraph] = await Promise.all(
    [title, sheet.getByRole('button', { name: '更多' }), body].map(el => el.boundingBox()))
  assert.ok(Math.abs(field.y - menu.y) < 2 && field.x + field.width <= menu.x)
  assert.ok(Math.abs(field.x - paragraph.x) < 1 && paragraph.y > field.y + field.height)
  await title.fill('很长的中文标题'.repeat(60))
  await title.press('End')
  assert.ok(await title.evaluate(el => el.scrollHeight > el.clientHeight && el.clientHeight <= 3 * parseFloat(getComputedStyle(el).lineHeight)))
  await title.press('Enter')
  await sheet.locator('.ProseMirror:focus').waitFor()
  const text = await body.boundingBox()
  assert.ok(text.y + text.height < 560)
  await page.keyboard.insertText('首段')
  assert.equal(await body.innerText(), '首段切换后的另一篇')
})

test('仅有标签和空白的旧卡显示原文件名，打开不写回提示，续写后恢复真实预览', async t => {
  const fileName = '旧笔记'.repeat(20) + '.md'
  const second = { fileName, path: '/local/Crow Note/' + fileName, title: '', content: '  \n ', labels: ['你好'] }
  const page = await open(t, { mode: 'grid', second })
  const card = page.locator('article[data-note-id="1"]')
  const name = card.getByText(fileName, { exact: true })
  const sheet = page.locator('.cn-card-sheet')
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('crow-note:browser-workspace-v1')).notes.find(n => n.id === '1'))
  const original = await saved()
  assert.ok(await name.evaluate(el => el.scrollWidth > el.clientWidth))
  await name.click()
  await readingSheet(page)
  assert.equal(await sheet.getByLabel('标题', { exact: true }).inputValue(), '')
  await page.keyboard.press('Escape')
  await sheet.waitFor({ state: 'detached' })
  assert.deepEqual(await saved(), original)
  await name.click()
  await editSheet(page)
  await page.keyboard.insertText('接着写')
  await page.keyboard.press('Escape')
  await card.getByText('接着写').waitFor()
  assert.equal(await card.locator('.cn-card-empty').count(), 0)
  assert.equal((await saved()).fileName, fileName)
  assert.equal((await saved()).path, original.path)
})

test('短卡补标题和标签后首行仍完整可见，标题变长也不挤掉正文或移动相邻卡', async t => {
  const labels = ['你好', '排版精选 10']
  const page = await open(t, { mode: 'grid', first: { labels }, second: { title: '', content: '史蒂芬森' } })
  const card = page.locator('article[data-note-id="1"]')
  const sheet = page.locator('.cn-card-sheet')
  await card.getByText('史蒂芬森').waitFor()
  const before = await card.boundingBox()
  for (const title of ['我冲', '很长的标题'.repeat(20)]) {
    await card.getByText('史蒂芬森').click()
    await sheet.getByLabel('标题', { exact: true }).fill(title)
    if (title === '我冲') {
      await sheet.getByRole('button', { name: '更多' }).click()
      await sheet.getByRole('menuitem', { name: '标签' }).click()
      for (const name of labels) await sheet.getByRole('checkbox', { name, exact: true }).click()
      await page.keyboard.press('Escape')
    }
    await page.keyboard.press('Escape')
    await sheet.waitFor({ state: 'detached' })
    await card.getByText('史蒂芬森').waitFor()
    const [heading, text, footer, menu] = await Promise.all(
      ['h3', '.ProseMirror p', '.cn-card-toolbar', '.cn-card-pin'].map(s => card.locator(s).boundingBox()))
    assert.ok(heading.y + heading.height <= text.y)
    assert.ok(text.y + text.height <= footer.y && menu.y + menu.height <= footer.y)
    assert.deepEqual(await card.boundingBox(), before)
    assert.equal(await card.getByRole('button', { name: '打开全文' }).count(), Number(title !== '我冲'))
    assert.deepEqual(await card.locator('.cn-card-chip-action').allTextContents(), labels)
  }
})

test('编辑正文前后保留卡片的多行标签和已展开的网址', async t => {
  const labels = Array.from({ length: 9 }, (_, i) => '阅读笔记' + i)
  const page = await open(t, { mode: 'grid', first: { labels } })
  const card = page.locator('article[data-note-id="0"]')
  await card.locator('.cn-link-summary').click()
  await card.locator('.cn-link-preview').first().waitFor()
  const sizes = () => card.evaluate(el => ['.cn-chip-row', '.cn-card-links'].map(selector =>
    el.querySelector(selector).clientHeight))
  const before = await sizes()
  assert.ok(before[0] > 30 && before[1] > 40)
  await card.locator('.cn-card-title').click()
  const sheet = page.locator('.cn-card-sheet')
  await readingSheet(page)
  assert.deepEqual(await sizes(), before)
  await page.keyboard.insertText('新增')
  await page.keyboard.press('Escape')
  await sheet.waitFor({ state: 'detached' })
  assert.deepEqual(await sizes(), before)
})

test('浮层内开着语言和格式菜单时点遮罩一次就能保存，不会点穿到下面的卡片', async t => {
  const page = await open(t, { mode: 'grid' })
  const card = page.locator('article[data-note-id="0"]')
  const sheet = page.locator('.cn-card-sheet')
  for (const menu of ['语言', '段落']) {
    await card.locator('.cn-card-title').click()
    await sheet.getByLabel('标题', { exact: true }).fill(menu + '测试')
    if (menu === '语言') {
      await editSheet(page)
      await language(sheet).click()
      await page.getByPlaceholder('搜索语言').waitFor()
    } else {
      await sheet.getByLabel('更多', { exact: true }).click()
      await sheet.getByText('显示格式栏').click()
      await sheet.getByLabel('段落样式', { exact: true }).click()
      await sheet.locator('.cn-format-popover').waitFor()
    }
    await page.mouse.click(250, 460)
    await sheet.waitFor({ state: 'detached' })
    assert.equal((await storedNote(page)).title, menu + '测试')
    assert.equal(await page.locator('.cn-popover').count(), 0)
  }
})

test('浮层点击遮罩让输入法结束组词，写入末次输入后关闭', async t => {
  const page = await open(t, { mode: 'grid' })
  const sheet = page.locator('.cn-card-sheet')
  await page.locator('article[data-note-id="1"] .cn-card-title').click()
  await editSheet(page)
  await startComposition(page, '春雨')
  await page.mouse.click(35, 300)
  await sheet.waitFor({ state: 'detached' })
  await page.locator('article[data-note-id="1"]').getByText(/春雨/).waitFor()
})

test('Mac 中文输入法接管按下事件时，松开鼠标仍能保存新卡、点遮罩或关闭浮层', async t => {
  const page = await open(t, { mode: 'grid' })
  // WKWebView can deliver compositionend and a mouseup with no mousedown or click.
  const commit = async (editor, target) => {
    await editor.focus()
    await editor.dispatchEvent('compositionstart')
    await page.keyboard.insertText('雨后')
    await editor.dispatchEvent('compositionend')
    await target.dispatchEvent('mouseup', { button: 0, detail: 0 })
  }
  const top = page.locator('.cn-composer-frame')
  await commit(top.locator('.ProseMirror'), top.getByRole('button', { name: '保存', exact: true }))
  const card = page.locator('article').getByText('雨后', { exact: true })
  await card.click()
  const sheet = page.locator('.cn-card-sheet')
  const backdrop = page.locator('.cn-card-backdrop')
  await editSheet(page)
  await backdrop.dispatchEvent('mouseup', { button: 0, detail: 0 })
  assert.ok(await sheet.isVisible())
  await commit(sheet.locator('.ProseMirror'), backdrop)
  await sheet.waitFor({ state: 'detached' })
  await page.locator('article').getByText('雨后雨后', { exact: true }).click()
  await editSheet(page)
  await commit(sheet.locator('.ProseMirror'), sheet.getByLabel('关闭', { exact: true }))
  await sheet.waitFor({ state: 'detached' })
  await page.locator('article').getByText('雨后雨后雨后', { exact: true }).waitFor()
})

test('在正文和遮罩间拖选，两种方向松手都不应收起浮层', async t => {
  const page = await open(t, { mode: 'grid' })
  await page.locator('article[data-note-id="1"] .cn-card-title').click()
  const sheet = page.locator('.cn-card-sheet')
  const text = sheet.getByText('切换后的另一篇')
  await text.hover()
  const rect = await text.boundingBox()
  const inside = [rect.x + 20, rect.y + 10]
  const outside = [35, 300]
  for (const [start, end] of [[inside, outside], [outside, inside]]) {
    await page.mouse.move(...start)
    await page.mouse.down()
    await page.mouse.move(...end, { steps: 8 })
    await page.mouse.up()
    await page.waitForTimeout(220)
    assert.ok(await sheet.isVisible())
  }
  await page.mouse.click(...outside)
  await sheet.waitFor({ state: 'detached' })
})

test('同一毫秒导入的卡片依次编辑后，所有原位置都不变', async t => {
  const page = await open(t, { mode: 'grid', extra: 3, content: '## Prerequisites' })
  await page.evaluate(() => {
    const key = 'crow-note:browser-workspace-v1'
    const vault = JSON.parse(localStorage.getItem(key))
    for (const note of vault.notes) note.order = null
    localStorage.setItem(key, JSON.stringify(vault))
  })
  await page.reload()
  await page.locator('article .ProseMirror').last().waitFor()
  const coordinates = () => page.locator('article').evaluateAll(cards => cards.map(card => {
    const { x, y, height } = card.getBoundingClientRect()
    return [card.dataset.noteId, x, y, height]
  }))
  const before = await coordinates()
  for (const id of ['2', '1', '2']) {
    await page.locator(`article[data-note-id="${id}"] .cn-card-title`).click()
    const sheet = page.locator('.cn-card-sheet')
    await editSheet(page)
    await page.keyboard.insertText('内容')
    await page.mouse.click(40, 330)
    await sheet.waitFor({ state: 'detached' })
    assert.deepEqual(await coordinates(), before)
  }
})

test('小窗长文浮层内滚动，编辑后保持所有卡片坐标、焦点和网格滚动位置', async t => {
  const page = await open(t, { mode: 'grid', extra: 12 })
  await page.setViewportSize({ width: 820, height: 560 })
  const target = page.locator('article[data-note-id="1"]')
  await target.focus()
  const grid = () => page.evaluate(() => [document.querySelector('.cn-main').scrollTop,
    ...Array.from(document.querySelectorAll('article'), el => [el.dataset.noteId, el.offsetLeft, el.offsetTop, el.offsetHeight])])
  await page.waitForTimeout(350)
  const before = await grid()
  assert.equal(await page.locator('.cn-masonry').evaluate(el => getComputedStyle(el).columnGap), '20px')
  await page.keyboard.press('F2')
  const sheet = page.locator('.cn-card-sheet')
  await sheet.locator('.ProseMirror:focus').waitFor()
  assert.equal(await target.isVisible(), false)
  assert.equal(await page.locator('article:visible').count(), before.length - 2)
  await page.keyboard.insertText('增加篇幅'.repeat(500))
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('crow-note:browser-workspace-v1')).notes.find(n => n.id === '1').content.length > 1000)
  assert.deepEqual(await grid(), before)
  assert.ok(await sheet.locator('.cn-composer-body').evaluate(el => el.scrollHeight > el.clientHeight))
  await page.keyboard.press('Escape')
  await sheet.waitFor({ state: 'detached' })
  await page.waitForFunction(() => document.activeElement.dataset.noteId === '1')
  assert.ok(await target.isVisible())
  assert.deepEqual(await grid(), before)
})

test('手输任务语法可用，空项退格回到正文，后续任务的完成状态独立', async t => {
  const page = await open(t, { mode: 'grid' })
  const root = page.locator('.cn-composer-frame .ProseMirror')
  await root.click()
  await page.keyboard.type('- [ ] ')
  await page.keyboard.insertText('交水电费')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Backspace')
  await page.keyboard.insertText('这是正文')
  assert.equal(await root.locator(':scope > p').first().innerText(), '这是正文')
  await page.keyboard.press('Enter')
  await page.keyboard.type('- [x] ')
  await page.keyboard.insertText('确认')
  const boxes = root.getByRole('checkbox')
  assert.deepEqual(await boxes.evaluateAll(nodes => nodes.map(el => el.ariaChecked)), ['false', 'true'])
  await page.keyboard.press('Enter')
  await page.keyboard.insertText('下一项')
  assert.equal(await boxes.last().getAttribute('aria-checked'), 'false')
})

test('嵌套任务切换为普通列表时保留层级和行内样式', async t => {
  const page = await open(t, { content: '## Prerequisites\n\n- [x] 父项\n  - [ ] **子项**\n  - [ ] 另一项' })
  const editor = page.locator('.cn-reader .ProseMirror')
  await editor.getByText('子项', { exact: true }).click()
  const task = page.getByRole('button', { name: '任务列表', exact: true })
  await task.click()
  assert.equal(await editor.locator('ul ul > li:not(.cn-md-task) strong').count(), 1)
  assert.equal(await editor.getByRole('checkbox').count(), 2)
  await task.click()
  assert.equal(await editor.locator('ul ul > li.cn-md-task').count(), 2)
  assert.equal(await editor.getByRole('checkbox').first().getAttribute('aria-checked'), 'true')
})

test('连续勾选同一张卡片的多个任务，重新打开后保留每一次切换', async t => {
  const content = '## Prerequisites\n\n- [ ] 开门\n- [x] 拿快递\n- [ ] 关门'
  const page = await open(t, { mode: 'grid', content })
  const boxes = page.locator('article[data-note-id="0"] .cn-md-task > button')
  await boxes.nth(2).waitFor()
  // Issue the clicks before the first write resolves, as with a busy native vault.
  await boxes.evaluateAll(nodes => {
    for (const index of [0, 1, 2, 1]) nodes[index].click()
  })
  await page.waitForFunction(() => {
    const workspace = JSON.parse(localStorage.getItem('crow-note:browser-workspace-v1'))
    const body = workspace.notes.find(n => n.id === '0').content
    return (body.match(/\[x\]/g) || []).length === 3
  })
  await page.reload()
  await boxes.nth(2).waitFor()
  assert.deepEqual(await boxes.evaluateAll(nodes => nodes.map(el => el.ariaChecked)), ['true', 'true', 'true'])
  assert.equal((await storedNote(page)).content, content.replaceAll('[ ]', '[x]'))
})

test('卡片空格勾选原位更新，保留当前焦点、后续 Tab 顺序和代码块', async t => {
  const content = '## Prerequisites\n\n- [ ] 一\n- [ ] 二\n\n~~~js\nconst done = true\n~~~'
  const page = await open(t, { mode: 'grid', content })
  const card = page.locator('article[data-note-id="0"]')
  const boxes = card.getByRole('checkbox')
  assert.equal(await card.locator('.cm-editor').count(), 0)
  const code = await card.locator('.milkdown-code-block .cm-line').elementHandle()
  await boxes.first().focus()
  await page.keyboard.press('Space')
  await card.locator('.cn-md-task > [aria-checked="true"]').waitFor()
  assert.ok(await boxes.first().evaluate(el => el === document.activeElement))
  await page.keyboard.press(nextControl)
  assert.ok(await boxes.nth(1).evaluate(el => el === document.activeElement))
  await page.keyboard.press('Space')
  await card.locator('.cn-md-task > [aria-checked="true"]').nth(1).waitFor()
  assert.ok(await code.evaluate(el => el.isConnected))
  assert.equal(await code.textContent(), 'const done = true')
  assert.equal(await card.getByRole('button', { name: '复制代码' }).count(), 1)
  assert.equal(await card.getAttribute('data-expanded'), 'false')
  assert.equal((await storedNote(page)).content, content.replaceAll('[ ]', '[x]'))
})

// Exercise the production IPC branch without opening real note directories.
async function nativeWorkspace(page) {
  await page.addInitScript(() => {
    const original = JSON.parse(localStorage.getItem('crow-note:browser-workspace-v1'))
    window.isTauri = true
    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} }
    window.__TAURI_INTERNALS__ = {
      transformCallback: () => 1,
      convertFileSrc: path => 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="100" height="60"/%3E#' + encodeURIComponent(path),
      async invoke(command, { vaultPath, payload, oldName, newName, fileName, bytes }) {
        switch (command) {
          case 'plugin:path|resolve_directory': return '/local'
          case 'get_default_vault': return original.vaultPath
          case 'plugin:dialog|open': return '/other'
          case 'load_catalog':
            if (vaultPath === '/missing') throw new Error('已移走')
            if (vaultPath === original.vaultPath) return structuredClone(original)
            return { vaultPath, labels: [], notes: [{ ...original.notes[0], path: '/other/0.md', title: '新库' }] }
          case 'save_note_image': return window.upload(fileName, bytes)
          case 'save_note': return window.save(payload)
          case 'rename_label': return window.rename(original, oldName, newName)
          case 'cloud_profiles': return []
          case 'plugin:event|listen':
          case 'plugin:event|unlisten': return null
          default: throw new Error(command)
        }
      },
    }
  })
  await page.reload()
  await page.getByRole('heading', { name: 'Prerequisites' }).first().waitFor()
}

test('记忆库失效后回到默认库，切库隔离同 ID 笔记和迟到的保存错误', async t => {
  const page = await open(t, { mode: 'grid' })
  await page.evaluate(() => localStorage.setItem('crow-note:last-vault', '/missing'))
  await nativeWorkspace(page)
  assert.equal(await page.evaluate(() => localStorage.getItem('crow-note:last-vault')), '/local/Crow Note')
  await page.evaluate(() => {
    window.save = () => new Promise((_, reject) => { window.failOld = () => reject(new Error('旧库写入失败')) })
  })
  const card = page.locator('article[data-note-id="0"]')
  await card.hover()
  await card.getByRole('button', { name: '更多' }).click()
  await card.getByRole('menuitem', { name: '置顶' }).click()
  await page.getByRole('button', { name: '设置', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '设置', exact: true })
  await dialog.getByRole('button', { name: '切换', exact: true }).click()
  await dialog.getByText('/other', { exact: true }).waitFor()
  await page.locator('.cn-composer-frame .ProseMirror').waitFor()
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  await page.evaluate(async () => {
    window.failOld()
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  })
  await card.getByText('新库', { exact: true }).waitFor()
  assert.equal(await page.getByRole('alert').count(), 0)
})

test('两篇笔记的并行保存逆序完成时，工作区保留两次写入', async t => {
  const page = await open(t, { mode: 'grid' })
  await nativeWorkspace(page)
  await page.evaluate(() => {
    const pending = []
    window.save = payload => new Promise(resolve => {
      pending.push(() => resolve({ ...payload, updatedAt: 2, fileName: payload.id + '.md' }))
      if (pending.length === 2) pending.reverse().forEach(finish => finish())
    })
  })
  for (const id of ['0', '1']) {
    const card = page.locator('article[data-note-id="' + id + '"]')
    await card.hover()
    await card.getByRole('button', { name: '更多' }).click()
    await card.getByRole('menuitem', { name: '置顶' }).click()
  }
  await page.locator('.cn-pin-mark').nth(1).waitFor()
  assert.equal(await page.locator('.cn-pin-mark').count(), 2)
})

for (const create of [false, true]) {
  test((create ? '新建' : '已有') + '文档慢写期间切走，后一次保存接续路径与版本且不重复提交', async t => {
    const page = await open(t, { first: { revision: 'v1', isChecklist: true } })
    await nativeWorkspace(page)
    await page.evaluate(() => {
      window.writes = []
      window.save = async payload => {
        window.writes.push(payload)
        const index = window.writes.length
        if (index === 1) await new Promise(resolve => { window.release = resolve })
        return { ...payload, path: payload.path ?? '/local/Crow Note/new.md', fileName: 'saved.md',
          createdAt: 1, updatedAt: index + 1, revision: 'v' + (index + 1) }
      }
    })
    const title = page.locator('.cn-note-title-input')
    if (create) {
      await page.keyboard.press('Meta+n')
      await page.locator('.cn-note-title-input:placeholder-shown').waitFor()
    }
    await page.evaluate(() => window.dispatchEvent(new Event('pagehide')))
    assert.equal(await page.evaluate(() => window.writes.length), 0)
    await title.fill('第一版')
    await page.keyboard.press('Meta+s')
    await page.waitForFunction(() => !!window.release)
    await title.fill('第二版')
    await page.evaluate(() => window.dispatchEvent(new Event('pagehide')))
    await page.getByText('对照笔记', { exact: true }).click()
    await page.getByText('切换后的另一篇').waitFor()
    assert.equal(await page.evaluate(() => window.writes.length), 1)
    await page.evaluate(() => window.release())
    await page.waitForFunction(() => window.writes.length === 2)
    const [first, second] = await page.evaluate(() => window.writes)
    assert.equal(first.revision, create ? undefined : 'v1')
    assert.equal(second.revision, 'v2')
    assert.equal(second.path, create ? '/local/Crow Note/new.md' : first.path)
    assert.equal(second.id, first.id)
    assert.equal(second.isChecklist, !create)
    assert.deepEqual([first.title, second.title], ['第一版', '第二版'])
    assert.equal(await title.inputValue(), '对照笔记')
  })
}

test('列表写入失败就地显示原因，按重试写回原件并移除未另改的恢复稿', async t => {
  const page = await open(t, { first: { revision: 'v1' } })
  await nativeWorkspace(page)
  await page.setViewportSize({ width: 820, height: 560 })
  await page.evaluate(() => {
    window.save = async () => { throw new Error('磁盘已满') }
  })
  await page.locator('.cn-note-title-input').fill('很长的文档标题'.repeat(8))
  await page.keyboard.press('Meta+s')
  const status = page.getByRole('button', { name: '未写入 · 本机已备份' })
  await status.click()
  assert.equal(await page.getByRole('alert').count(), 1)
  await page.locator('.cn-write-failure').getByText(/磁盘已满/).waitFor()
  await page.keyboard.press('Escape')
  assert.equal(await status.getAttribute('aria-expanded'), 'false')
  await page.evaluate(() => {
    window.save = async payload => ({ ...payload, fileName: '0.md', updatedAt: 2, revision: 'v2' })
  })
  await page.getByRole('button', { name: '重试' }).click()
  await status.waitFor({ state: 'detached' })
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('crow-note:drafts-v1:/local/Crow Note') || '[]').length), 0)
  assert.equal(await page.getByRole('alert').count(), 0)
})

test('连续写入失败仅留一份恢复稿，迟到的成功不会删掉另改的副本', async t => {
  const page = await open(t, { first: { revision: 'v1' } })
  await nativeWorkspace(page)
  await page.evaluate(() => {
    window.drafts = () => JSON.parse(localStorage.getItem('crow-note:drafts-v1:/local/Crow Note') || '[]')
    window.save = async () => { throw new Error('无法写入') }
  })
  let id
  for (const value of ['未写入', '最后一次']) {
    await page.locator('.cn-note-title-input').fill(value)
    await page.keyboard.press('Meta+s')
    await page.waitForFunction(value => window.drafts()[0]?.title === value, value)
    const drafts = await page.evaluate(() => window.drafts())
    assert.equal(drafts.length, 1)
    id ??= drafts[0].recoveryId
    assert.notEqual(id, '0')
    assert.equal(drafts[0].recoveryId, id)
    for (const key of ['path', 'revision', 'createdAt', 'order']) assert.equal(key in drafts[0], false)
  }
  await page.evaluate(() => {
    window.save = payload => new Promise(resolve => {
      window.retry = () => resolve({ ...payload, fileName: '0.md', updatedAt: 2, revision: 'v2' })
    })
  })
  await page.getByRole('button', { name: '卡片视图' }).click()
  const body = page.locator('.cn-composer-frame .ProseMirror')
  await body.click()
  await page.keyboard.insertText('单独编辑')
  await page.waitForFunction(() => window.drafts().some(item => item.content.includes('单独编辑')))
  await page.evaluate(() => window.retry())
  await page.getByRole('alert').waitFor({ state: 'hidden' })
  assert.match(await page.evaluate(() => window.drafts()[0]?.content), /单独编辑/)
})

test('迁移旧修改稿和新稿，原件不被覆盖，重启不重复', async t => {
  const page = await open(t, { mode: 'grid' })
  const original = await storedNote(page)
  await page.evaluate(note => {
    localStorage.setItem('crow-note:drafts-v1:/local/Crow Note', JSON.stringify([
      { ...note, content: '原件的修改稿' },
      { ...note, id: undefined, path: undefined, content: '尚未提交的新稿' },
    ]))
  }, original)
  await page.reload()
  await page.waitForFunction(() => !localStorage.getItem('crow-note:drafts-v1:/local/Crow Note'))
  await page.reload()
  await page.locator('article').nth(3).waitFor()
  const notes = await page.evaluate(() => JSON.parse(localStorage.getItem('crow-note:browser-workspace-v1')).notes)
  assert.equal(notes.length, 4)
  assert.deepEqual(notes.find(n => n.id === original.id), original)
  assert.ok(notes.some(n => n.content === '原件的修改稿' && n.path !== original.path))
  assert.ok(notes.some(n => n.content === '尚未提交的新稿'))
})

test('浮层写入失败时保留输入并允许重试，未修改的阅读不写盘', async t => {
  const page = await open(t, { mode: 'grid' })
  await nativeWorkspace(page)
  await page.evaluate(() => {
    window.writes = []
    window.save = async payload => {
      window.writes.push(payload)
      if (!window.retry) throw new Error('写入失败')
      return { ...payload, updatedAt: 2, fileName: '0.md' }
    }
  })
  const card = page.locator('article[data-note-id="0"]')
  const sheet = page.locator('.cn-card-sheet')
  await card.locator('.cn-card-title').click()
  await readingSheet(page)
  await page.keyboard.press('Escape')
  await sheet.waitFor({ state: 'detached' })
  assert.equal(await page.evaluate(() => window.writes.length), 0)
  await page.keyboard.press('Enter')
  await sheet.getByLabel('标题', { exact: true }).fill('最新输入')
  await page.keyboard.press('Escape')
  await sheet.getByText('重试').waitFor()
  assert.equal(await sheet.getAttribute('aria-modal'), 'true')
  assert.equal(await sheet.evaluate(el => el.closest('[inert]') === null), true)
  assert.equal(await sheet.getByLabel('标题', { exact: true }).inputValue(), '最新输入')
  await page.evaluate(() => { window.retry = true })
  await sheet.getByText('重试').click()
  await page.mouse.click(10, 10)
  await sheet.waitFor({ state: 'detached' })
  await card.getByText('最新输入').waitFor()
})

test('旧搜索地址、归档分区、目录和键盘导航使用相同结果顺序', async t => {
  const page = await open(t, { mode: 'grid', extra: 2 })
  await page.evaluate(() => {
    const key = 'crow-note:browser-workspace-v1'
    const ws = JSON.parse(localStorage.getItem(key))
    ws.notes.forEach((note, i) => {
      note.title = '匹配' + i
      note.pinned = i < 2
      note.archived = i === 1
      note.trashed = i === 3
    })
    localStorage.setItem(key, JSON.stringify(ws))
    location.hash = '#search'
  })
  await page.reload()
  const order = selector => page.locator(selector).evaluateAll(rows => rows.map(row => row.dataset.noteId))
  const card = id => page.locator('article[data-note-id="' + id + '"]')
  const positions = () => page.locator('article[data-note-id]').evaluateAll(rows => rows.map(row => {
    const { top, bottom } = row.getBoundingClientRect()
    return { top, bottom }
  }))
  await card('2').waitFor()
  assert.deepEqual(await order('article[data-note-id]'), ['0', '2'])
  // A full pinned section is taller than the scroll buffer. Search removes
  // that section without a scroll event and must reflow both result groups.
  await card('0').getByRole('heading', { name: 'Prerequisites' }).waitFor()
  await card('2').getByRole('heading', { name: 'Prerequisites' }).waitFor()
  const [pin, other] = await positions()
  assert.ok(other.top > pin.bottom)
  const search = page.getByRole('textbox', { name: '搜索全部笔记' })
  await search.fill('匹配')
  await card('1').waitFor()
  assert.deepEqual(await page.locator('.cn-section-heading').allTextContents(), ['笔记', '归档'])
  assert.deepEqual(await order('article[data-note-id]'), ['0', '2', '1'])
  await card('1').getByText('切换后的另一篇', { exact: true }).waitFor()
  const [first, second, archive] = await positions()
  assert.equal(first.top, second.top)
  assert.ok(archive.top > Math.max(first.bottom, second.bottom))
  await card('2').focus()
  await page.keyboard.press('j')
  assert.equal(await page.evaluate(() => document.activeElement.dataset.noteId), '1')
  await page.getByRole('button', { name: '列表视图' }).click()
  await page.locator('.cn-entry').first().waitFor()
  assert.deepEqual(await order('.cn-entry'), ['0', '2', '1'])
  assert.equal(await page.locator('.cn-index-section + .cn-entry').getAttribute('data-note-id'), '1')
  await search.press('Escape')
  await page.waitForFunction(() => location.hash === '#home')
  assert.deepEqual(await order('.cn-entry'), ['0', '2'])
  assert.equal(await page.locator('.cn-index-section').count(), 0)
})

test('标签页归档项交错时只标记对应行，保持原排序', async t => {
  const page = await open(t, { extra: 1 })
  await page.evaluate(() => {
    const key = 'crow-note:browser-workspace-v1'
    const ws = JSON.parse(localStorage.getItem(key))
    ws.labels = ['排版']
    ws.notes.forEach((note, i) => {
      note.labels = ws.labels
      note.archived = i === 1
    })
    localStorage.setItem(key, JSON.stringify(ws))
  })
  await page.reload()
  await page.locator('.cn-nav-labels').getByRole('button', { name: '排版' }).click()
  const entries = page.locator('.cn-entry')
  assert.deepEqual(await entries.evaluateAll(rows => rows.map(row => row.dataset.noteId)), ['0', '1', '2'])
  assert.equal(await page.locator('.cn-index-section').count(), 0)
  assert.equal(await entries.nth(1).getByLabel('已归档').count(), 1)
  assert.equal(await entries.getByLabel('已归档').count(), 1)
})

test('单篇永久删除先显示不可逆说明，长标题可键盘滚动且默认聚焦取消', async t => {
  const title = '旅行见闻'.repeat(100)
  const page = await open(t, { mode: 'grid', trash: true, first: { title } })
  await page.setViewportSize({ width: 820, height: 560 })
  const card = page.locator('article[data-note-id="0"]')
  await card.hover()
  await card.getByRole('button', { name: '永久删除' }).click()
  const dialog = page.getByRole('alertdialog')
  const subject = dialog.locator('.cn-confirm-subject')
  assert.equal(await dialog.locator('button:focus').innerText(), '取消')
  assert.equal(await subject.innerText(), title)
  assert.ok(await dialog.locator('.cn-confirm-message').evaluate(el =>
    el.firstChild.textContent.includes('无法撤销') && el.scrollHeight <= el.clientHeight + 1))
  await page.keyboard.press('Shift+Tab')
  assert.ok(await subject.evaluate(el => document.activeElement === el && el.scrollHeight > el.clientHeight))
  await page.keyboard.press('End')
  await page.waitForFunction(() => document.querySelector('.cn-confirm-subject').scrollTop > 0)
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'detached' })
  assert.equal((await storedNote(page)).title, title)
  assert.equal(await card.locator('button:focus').getAttribute('aria-label'), '永久删除')
})

test('回收站按关键词筛选后，清空仍明示全部数量和隐藏数量，取消不改变任何笔记', async t => {
  const page = await open(t, { mode: 'grid', trash: true, extra: 1 })
  const search = page.locator('#cn-global-search-input')
  await search.fill('数据科学')
  await page.getByRole('button', { name: '清空全部 3 篇' }).click()
  const dialog = page.getByRole('alertdialog')
  assert.match(await dialog.innerText(), /含未显示的 2 篇/)
  assert.equal(await page.evaluate(() => document.activeElement.innerText), '取消')
  await page.keyboard.press('Escape')
  await search.clear()
  assert.equal(await page.locator('article[data-note-id]').count(), 3)
})

test('多选与仅此篇保留正文换行、标签和网格坐标，按键选回原卡后仍有焦点', async t => {
  const second = { title: '', content: '记得出门，也记得回家。带上相机和钥匙。', labels: ['今日行程', '随手记', '工作安排'] }
  const page = await open(t, { mode: 'grid', content: '## Prerequisites', second, extra: 4 })
  await page.setViewportSize({ width: 900, height: 980 })
  const cards = page.locator('article[data-note-id]')
  const target = page.locator('article[data-note-id="1"]')
  await target.getByText(second.content).waitFor()
  await cards.first().hover()
  const positions = () => cards.evaluateAll(nodes => nodes.map(el => [
    el.offsetLeft, el.offsetTop, el.offsetHeight, el.querySelector('.cn-card-inner').offsetHeight,
    el.querySelector('.cn-card-toolbar').offsetHeight,
  ]))
  const before = await positions()
  await cards.first().getByRole('button', { name: '选择笔记' }).click()
  await target.hover()
  await target.getByRole('button', { name: '选择笔记' }).click()
  const only = target.getByRole('button', { name: '仅此篇' })
  const action = await only.boundingBox()
  assert.ok(action.y + action.height <= (await target.locator('p').boundingBox()).y)
  assert.deepEqual(await positions(), before)
  await only.press('Enter')
  await target.locator('.cn-card-pin').waitFor()
  assert.equal(await cards.evaluateAll(nodes => nodes.filter(n => n.matches('.is-selected:focus')).length), 1)
  assert.deepEqual(await positions(), before)
})

test('批量打标签只补齐缺失项，可接着移除，完成保留选中集，撤销只回退最后一步', async t => {
  const page = await open(t, { mode: 'grid', first: { labels: ['计划'] } })
  await nativeWorkspace(page)
  await page.evaluate(() => {
    window.changes = []
    window.save = async payload => {
      window.changes.push([payload.id, payload.labels])
      return { ...payload, fileName: payload.id + '.md', updatedAt: 2 }
    }
  })
  await page.locator('article[data-note-id="0"]').focus()
  await page.keyboard.press('Meta+a')
  await page.getByText('已选择 2 项').waitFor()
  assert.equal(await page.locator('.cn-card-action-rail').count(), 0)
  await page.locator('.cn-header').getByTitle('标签').click()
  const picker = page.getByRole('dialog', { name: '为 2 篇笔记选标签' })
  const box = picker.getByRole('checkbox', { name: '计划' })
  assert.equal(await box.getAttribute('aria-checked'), 'mixed')
  await box.click()
  await picker.locator('[aria-checked="true"]').waitFor()
  assert.deepEqual(await page.evaluate(() => window.changes), [['1', ['计划']]])
  await box.click()
  await picker.locator('[aria-checked="false"]').waitFor()
  await picker.getByRole('button', { name: '完成' }).click()
  assert.equal(await page.locator('article.is-selected').count(), 2)
  await page.locator('.cn-snackbar-undo').click()
  await page.waitForFunction(() => window.changes.length === 5)
  assert.deepEqual(await page.evaluate(() => window.changes.slice(-2).map(([, labels]) => labels)), [['计划'], ['计划']])
})

test('批量归档仅撤销成功项，保留失败项选中，全部失败不显示撤销', async t => {
  const page = await open(t, { mode: 'grid', extra: 1 })
  await nativeWorkspace(page)
  await page.evaluate(() => {
    window.changes = []
    window.save = async payload => {
      window.changes.push([payload.id, payload.archived, payload.revision])
      if (payload.id === '1') throw new Error('只读文件')
      return { ...payload, fileName: payload.id + '.md', updatedAt: 2, revision: 'r2' }
    }
  })
  await page.locator('article[data-note-id="0"]').focus()
  await page.keyboard.press('Meta+a')
  await page.getByText('已选择 3 项').waitFor()
  await page.locator('.cn-header').getByTitle('归档').click()
  await page.getByText('已更新 2 条，1 条失败并保留选中').waitFor()
  const remaining = page.locator('article.is-selected')
  assert.equal(await remaining.getAttribute('data-note-id'), '1')
  await page.locator('.cn-snackbar-undo').click()
  await page.locator('article[data-note-id="0"]').waitFor()
  assert.deepEqual(await page.evaluate(() => window.changes.slice(3)), [['0', false, 'r2'], ['2', false, 'r2']])
  await remaining.focus()
  await page.keyboard.press('e')
  await page.getByText('已更新 0 条，1 条失败并保留选中').waitFor()
  assert.equal(await remaining.getAttribute('data-note-id'), '1')
  assert.equal(await page.locator('.cn-snackbar-undo').count(), 0)
})

test('归档后另行置顶，撤销归档不覆盖后来的置顶', async t => {
  const page = await open(t, { mode: 'grid' })
  const card = page.locator('article[data-note-id="0"]')
  await card.focus()
  await page.keyboard.press('e')
  await card.waitFor({ state: 'detached' })
  await page.locator('.cn-nav-item[title="归档"]').click()
  await card.hover()
  await card.getByRole('button', { name: '更多' }).click()
  await card.getByRole('menuitem', { name: '置顶' }).click()
  await card.waitFor({ state: 'detached' })
  await page.locator('.cn-snackbar-undo').click()
  const note = await storedNote(page)
  assert.equal(note.archived, false)
  assert.equal(note.pinned, true)
})

test('编辑结束后原件可以全选和重排，回收站禁止快捷修改且还原不重新置顶', async t => {
  const page = await open(t, { mode: 'grid', extra: 1, first: { pinned: true } })
  const card = id => page.locator('article[data-note-id="' + id + '"]')
  await card('1').focus()
  await page.keyboard.press('F2')
  const editing = page.locator('.cn-card-sheet')
  await editing.locator('.ProseMirror').click()
  await page.keyboard.insertText('暂存')
  await page.keyboard.press('Escape')
  await editing.waitFor({ state: 'detached' })
  await card('2').focus()
  await page.keyboard.press('Shift+k')
  await page.waitForFunction(() => document.querySelectorAll('article')[1]?.dataset.noteId === '2')
  await page.keyboard.press('Meta+a')
  await page.getByText('已选择 3 项').waitFor()
  await page.keyboard.press('Delete')
  await page.getByText('已移至回收站').waitFor()
  await page.locator('.cn-nav-item[title="回收站"]').click()
  await card('0').focus()
  const before = await storedNote(page)
  assert.equal(before.trashed, true)
  assert.equal(before.pinned, false)
  for (const key of ['Meta+a', 'x', 'f', 'e', 'Shift+j', 'Delete']) await page.keyboard.press(key)
  assert.deepEqual(await storedNote(page), before)
  assert.equal(await page.locator('.cn-header--selection').count(), 0)
  await card('0').getByTitle('还原').click()
  await card('0').waitFor({ state: 'detached' })
  const restored = await storedNote(page)
  assert.equal(restored.pinned || restored.trashed, false)
})

test('默认排序只在聚焦笔记所在分区移动，其他排序禁止重排', async t => {
  const page = await open(t, { mode: 'grid', extra: 1, first: { pinned: true } })
  const orders = () => page.evaluate(() => JSON.parse(localStorage.getItem('crow-note:browser-workspace-v1'))
    .notes.map(note => [note.id, note.order]).sort())
  const card = page.locator('article[data-note-id="2"]')
  await card.focus()
  await page.keyboard.press('Shift+k')
  await page.waitForFunction(() => document.querySelector('.cn-section:last-child article')?.dataset.noteId === '2')
  assert.deepEqual(await orders(), [['0', 0], ['1', 200], ['2', 100]])
  await page.getByRole('button', { name: '排序', exact: true }).click()
  await page.getByRole('button', { name: '最近修改' }).click()
  await card.focus()
  await page.keyboard.press('Shift+j')
  assert.deepEqual(await orders(), [['0', 0], ['1', 200], ['2', 100]])
})

test('同一张卡内单击普通图打开整卡，链接、任务、选择、更多和标签独立响应', async t => {
  const content = [
    '## Prerequisites', '正文 ![插图](./favicon-light-32.png)',
    '[参考资料](https://example.test/text) [![链接图](./favicon-light-32.png)](https://example.test/image)',
    '- [ ] 读完',
  ].join('\n\n')
  const page = await open(t, { mode: 'grid', content, first: { labels: ['阅读'] } })
  const card = page.locator('article[data-note-id="0"]')
  const sheet = page.locator('.cn-card-sheet')
  const preview = page.getByRole('dialog', { name: '图片预览' })
  // Links open a new tab, so intercept them on the context before the first request.
  await page.context().route('https://example.test/**', route => route.fulfill({ body: '本地链接测试' }))
  for (const [target, path] of [
    [card.getByText('参考资料', { exact: true }), 'text'],
    [card.getByAltText('链接图'), 'image'],
  ]) {
    const [tab] = await Promise.all([page.waitForEvent('popup'), target.click()])
    await tab.waitForURL('https://example.test/' + path)
    await tab.close()
    assert.equal(await sheet.count(), 0)
    assert.equal(await preview.count(), 0)
  }
  await card.getByRole('checkbox').click()
  await card.getByRole('checkbox', { checked: true }).waitFor()
  await card.hover()
  await card.getByRole('button', { name: '选择笔记' }).click()
  await card.getByRole('button', { name: '取消选择' }).click()
  await card.getByRole('button', { name: '更多' }).click()
  await card.getByRole('menuitem', { name: '置顶' }).waitFor()
  await page.keyboard.press('Escape')
  assert.equal(await sheet.count(), 0)
  await card.getByAltText('插图').click()
  await readingSheet(page)
  assert.equal(await preview.count(), 0)
  await page.mouse.click(30, 320)
  await sheet.waitFor({ state: 'detached' })
  await card.getByRole('button', { name: '阅读', exact: true }).click()
  await page.waitForURL('**/#label/**')
  assert.equal(await sheet.count(), 0)
})

test('引用式、带链接、任务和引用段中的插图在列表与卡片里按同一顺序呈现', async t => {
  const wrapped = '[![有链接的图](./crow.png "小图")](https://example.org/view)'
  const task = '图前 ![侧面](./crow.png) 图后'
  const quote = '> 引用 ![侧面二](./crow.png)'
  const content = ['## Prerequisites', '![引用图片][来源]', '中段', wrapped, '- [ ] ' + task, quote,
    '普通段', '[来源]: ./crow.png "引用式标题"'].join('\n\n')
  const page = await open(t, { content })
  const check = async scope => {
    const images = scope.locator('.cn-md-image img')
    await images.nth(3).waitFor({ state: 'attached' })
    assert.deepEqual(await images.evaluateAll(els => els.map(img =>
      [img.alt, img.title, img.closest('a')?.getAttribute('href') ?? ''])), [
      ['引用图片', '引用式标题', ''], ['有链接的图', '小图', 'https://example.org/view'],
      ['侧面', '', ''], ['侧面二', '', ''],
    ])
  }
  await check(page.locator('.cn-reader'))
  await page.getByText('普通段', { exact: true }).click()
  await page.keyboard.press(lineEnd)
  await page.keyboard.insertText('末段')
  await page.getByRole('button', { name: '卡片视图' }).click()
  await check(page.locator('article[data-note-id="0"]'))
  const saved = await storedNote(page)
  for (const part of ['![引用图片](./crow.png "引用式标题")', wrapped, task, quote, '普通段末段']) {
    assert.ok(saved.content.includes(part))
  }
})

test('段落中间选图按光标插入，后续输入、撤销重做和卡片重开保持 Markdown 顺序', async t => {
  const page = await open(t, { content: '## Prerequisites\n\n上文下文' })
  const text = page.getByText('上文下文')
  await text.click()
  await page.keyboard.press(lineEnd)
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('ArrowLeft')
  const picker = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: '插入', exact: true }).click()
  await page.getByRole('button', { name: '图片', exact: true }).click()
  await (await picker).setFiles(fileURLToPath(new URL('../public/crow.png', import.meta.url)))
  const image = page.locator('.cn-reader .ProseMirror img[alt="crow"]')
  await image.waitFor()
  await page.keyboard.press('Meta+z')
  await image.waitFor({ state: 'detached' })
  await page.keyboard.press('Meta+Shift+z')
  await image.waitFor()
  await page.keyboard.insertText('接着写')
  await page.keyboard.press('Meta+s')
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('crow-note:browser-workspace-v1'))
    .notes.find(n => n.id === '0').content.includes('接着写'))
  const saved = await storedNote(page)
  assert.deepEqual(saved.images, [])
  assert.match(saved.content, /上文!\[crow\]\(data:image\/png;base64,[^)]+\)接着写下文/)
  await page.getByRole('button', { name: '卡片视图' }).click()
  const card = page.locator('article[data-note-id="0"]')
  await card.locator('.ProseMirror p img[alt="crow"]').waitFor()
  assert.equal(await card.locator('p').last().textContent(), '上文接着写下文')
  const thumbnail = card.locator('img[alt="crow"]')
  await thumbnail.hover()
  assert.equal(await thumbnail.evaluate(el => getComputedStyle(el).cursor), 'pointer')
  assert.equal(await thumbnail.getAttribute('role'), null)
  await thumbnail.click()
  const sheet = page.locator('.cn-card-sheet')
  const preview = page.getByRole('dialog', { name: '图片预览' })
  await readingSheet(page)
  assert.equal(await preview.count(), 0)
  await sheet.locator('img[alt="crow"]').click()
  await preview.waitFor()
  await page.evaluate(() => window.addEventListener('keydown', event => { window.previewKey = event }, { capture: true, once: true }))
  await page.keyboard.press('Escape')
  await preview.waitFor({ state: 'detached' })
  assert.ok(await page.evaluate(() => window.previewKey.defaultPrevented))
  assert.ok(await sheet.isVisible())
  assert.ok(await sheet.locator('img[alt="crow"]').isVisible())
  await page.keyboard.press('Escape')
  await sheet.waitFor({ state: 'detached' })
  assert.equal((await storedNote(page)).content, saved.content)
  assert.equal(await card.getAttribute('data-expanded'), 'false')
})

test('透明 PNG 放大后使用图纸底色，缩放不透出正文，关闭后保留行内透明度', async t => {
  const diagram = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="64" height="32"/>')
  const content = `## Prerequisites\n\n![透明插图](./crow.png)\n\n![参考图](${diagram})`
  const background = image => image.evaluate(el => getComputedStyle(el).backgroundColor)
  for (const theme of ['light', 'dark']) {
    const page = await open(t, { theme, content })
    const original = await storedNote(page)
    const inline = page.getByAltText('透明插图')
    const paper = await background(page.getByAltText('参考图'))
    const clear = await background(inline)
    assert.notEqual(clear, paper)
    await inline.dblclick()
    const preview = page.getByRole('dialog', { name: '图片预览' })
    const image = preview.getByRole('img')
    assert.equal(await background(image), paper)
    const width = (await image.boundingBox()).width
    await preview.getByRole('button', { name: '放大图片' }).click()
    assert.ok((await image.boundingBox()).width > width)
    assert.equal(await background(image), paper)
    await preview.getByRole('button', { name: '适应窗口' }).click()
    assert.equal((await image.boundingBox()).width, width)
    await page.keyboard.press('Escape')
    await preview.waitFor({ state: 'detached' })
    assert.equal(await background(inline), clear)
    assert.deepEqual(await storedNote(page), original)
  }
})

test('旧附件在网格里点击打开卡片，在浮层里单击看图，退出预览仍可编辑', async t => {
  const page = await open(t, {
    mode: 'grid', content: '## Prerequisites\n\n旧图', first: { images: ['/crow.png'] },
  })
  const before = await storedNote(page)
  const card = page.locator('article[data-note-id="0"]')
  await card.locator('.cn-note-image').click()
  const sheet = page.locator('.cn-card-sheet')
  await sheet.locator('.cn-note-image').click()
  await page.getByRole('button', { name: '关闭预览' }).click()
  await page.getByRole('dialog', { name: '图片预览' }).waitFor({ state: 'detached' })
  await sheet.getByLabel('关闭', { exact: true }).click()
  await sheet.waitFor({ state: 'detached' })
  assert.deepEqual(await storedNote(page), before)
})

for (const mode of ['grid', 'split']) {
  test((mode === 'grid' ? '卡片' : '文档') + '粘贴多图保持顺序，部分失败与迟到回执不串稿', async t => {
    const page = await open(t, { mode })
    await nativeWorkspace(page)
    const editor = page.locator(mode === 'grid' ? '.cn-composer-frame .ProseMirror' : '.cn-modal-body .ProseMirror')
    await editor.evaluate(node => {
      window.imports = []
      window.writes = []
      window.upload = async (name, bytes) => {
        window.imports.push([name, bytes[0]])
        if (name === 'a.png') await new Promise(resolve => { window.release = resolve })
        if (name === 'bad.png') throw new Error('受控失败')
        return '/local/Crow Note/.crow-note/assets/' + name
      }
      window.save = async payload => {
        window.writes.push(payload)
        return { ...payload, id: payload.id ?? 'new', path: payload.path ?? '/local/Crow Note/new.md',
          fileName: 'saved.md', createdAt: 1, updatedAt: 2 }
      }
      const data = new DataTransfer()
      for (const name of ['a.png', 'skip.txt', 'bad.png', 'b.png']) {
        data.items.add(new File([name], name, { type: name.endsWith('png') ? 'image/png' : 'text/plain' }))
      }
      node.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
    })
    await page.waitForFunction(() => !!window.release)
    if (mode === 'grid') {
      await page.getByText('添加中…', { exact: true }).waitFor()
      await page.keyboard.press('Meta+s')
      await page.getByRole('button', { name: '列表视图' }).click()
      assert.equal(await page.locator('.cn-composer-wrap[aria-busy="true"]').count(), 1)
      assert.equal(await page.evaluate(() => window.writes.length), 0)
    } else {
      await page.locator('.cn-note-title-input').fill('导入时改名')
      await page.getByText('对照笔记', { exact: true }).click()
    }
    await page.evaluate(() => window.release())
    await page.getByText('添加附件失败，请检查笔记库和可用空间').waitFor()
    if (mode === 'grid') {
      await page.locator('.cn-composer-frame .ProseMirror img[alt="b"]').waitFor()
      const src = await page.locator('.cn-composer-frame img[alt="a"]').getAttribute('src')
      assert.match(decodeURIComponent(src), /#\/local\/Crow Note\/\.crow-note\/assets\/a.png$/)
      await page.locator('.cn-composer-frame .ProseMirror').press('Meta+s')
    }
    await page.waitForFunction(() => window.writes.at(-1)?.content.includes('b.png'))
    assert.deepEqual(await page.evaluate(() => window.imports), [['a.png', 97], ['bad.png', 98], ['b.png', 98]])
    const saved = await page.evaluate(() => window.writes.at(-1))
    assert.deepEqual(saved.images, [])
    assert.match(saved.content, /!\[a\]\(\.crow-note\/assets\/a.png\)\s+!\[b\]\(\.crow-note\/assets\/b.png\)/)
    assert.doesNotMatch(saved.content, /bad.png|data:|blob:|file:|asset:|\/local\//)
    if (mode === 'split') {
      assert.deepEqual([saved.id, saved.title], ['0', '导入时改名'])
      assert.equal(await page.locator('.cn-note-title-input').inputValue(), '对照笔记')
      assert.equal(await page.locator('.cn-reader .ProseMirror img[alt]').count(), 0)
    }
  })
}

test('目录中的文件链接相对原件，选图失败保留恢复稿，重试后能移除图片', async t => {
  const page = await open(t, { first: { path: '/local/Crow Note/a/b/0.md' } })
  await nativeWorkspace(page)
  await page.evaluate(() => {
    window.upload = async name => '/local/Crow Note/.crow-note/assets/' + name
    window.save = async payload => {
      if (payload.content.includes('example.png') && !window.retry) throw new Error('写入失败')
      window.latest = payload
      return { ...payload, fileName: '0.md', updatedAt: 2 }
    }
    window.drafts = () => JSON.parse(localStorage.getItem('crow-note:drafts-v1:/local/Crow Note') || '[]')
  })
  await page.getByText('正文段落').click()
  await page.locator('.cn-reader input[type="file"]:not([accept])').setInputFiles({
    name: '记录 1.pdf', mimeType: 'application/pdf', buffer: Buffer.from('data'),
  })
  await page.waitForFunction(() => window.latest?.content.includes('1.pdf'))
  assert.ok((await page.evaluate(() => window.latest.content)).includes('../../.crow-note/assets/%E8%AE%B0%E5%BD%95%201.pdf'))
  const picker = page.locator('.cn-reader input[accept="image/*"]')
  await picker.setInputFiles({ name: 'example.png', mimeType: 'image/png', buffer: Buffer.from('img') })
  await page.waitForFunction(() => window.drafts()[0]?.content.includes('example.png'))
  const backup = await page.evaluate(() => window.drafts()[0])
  assert.match(backup.content, /!\[example\]\(\.crow-note\/assets\/example.png\)/)
  assert.doesNotMatch(backup.content, /\.\.\/\.crow-note\/assets\//)
  assert.equal(await picker.inputValue(), '')
  await page.evaluate(() => { window.retry = true; window.dispatchEvent(new Event('pagehide')) })
  await page.waitForFunction(() => !window.drafts().length && window.latest.content.includes('example.png'))
  assert.match(await page.evaluate(() => window.latest.content), /!\[example\]\(\.\.\/\.\.\/\.crow-note\/assets\/example.png\)/)
  const image = page.locator('.cn-reader .ProseMirror img[alt="example"]')
  assert.match(decodeURIComponent(await image.getAttribute('src')), /#\/local\/Crow Note\/\.crow-note\/assets\/example.png$/)
  await image.hover()
  await page.getByRole('button', { name: '图片说明' }).click()
  await page.getByLabel('替代文字').fill('南岸')
  await page.getByLabel('图片标题').fill('湖面 月色')
  await page.getByRole('button', { name: '完成', exact: true }).click()
  await page.waitForFunction(() => window.latest.content.includes('![南岸](../../.crow-note/assets/example.png "湖面 月色")'))
  await page.locator('img[alt="南岸"]').hover()
  await page.getByTitle('移除图片').click()
  await page.waitForFunction(() => !window.latest.content.includes('example.png'))
  assert.equal(await page.locator('.cn-reader .ProseMirror img[alt]').count(), 0)
})

test('移除无法转换的旧图后仍保留其余图片，直至下一次编辑器确实加载它们', async t => {
  const images = ['/crow.png', '.crow-note/assets/safe.png']
  const page = await open(t, { content: '## Prerequisites\n\n正文', first: { images } })
  await page.locator('.cn-note-image-wrap').first().hover()
  await page.getByRole('button', { name: '移除图片', exact: true }).first().click()
  await page.getByText('正文', { exact: true }).last().click()
  await page.keyboard.press(lineEnd)
  await page.keyboard.insertText('！')
  await page.keyboard.press('Meta+s')
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('crow-note:browser-workspace-v1'))
    .notes.find(n => n.id === '0').content.includes('！'))
  const edited = await storedNote(page)
  assert.deepEqual(edited.images, images.slice(1))
  await page.reload()
  await page.locator('.ProseMirror p .cn-md-image img').waitFor({ state: 'attached' })
})

test('旧图片在正文末尾显示，阅读和改标题不迁移，编辑正文后原位保存为 Markdown', async t => {
  const content = '## Prerequisites\n\n正文末段'
  const images = ['/local/Crow Note/.crow-note/assets/湖 (1).png', '.crow-note/assets/second.png']
  const page = await open(t, { mode: 'grid', content, first: { images, path: '/local/Crow Note/sub/0.md' } })
  const card = page.locator('article[data-note-id="0"]')
  const preview = card.locator('.ProseMirror p .cn-md-image img')
  await preview.last().waitFor({ state: 'attached' })
  assert.equal(await preview.count(), 2)
  assert.deepEqual(await card.locator('.ProseMirror > *').evaluateAll(nodes =>
    nodes.map(el => el.querySelector('img') ? '图片' : el.textContent)), ['Prerequisites', '正文末段', '图片', '图片'])
  assert.deepEqual((await storedNote(page)).images, images)
  await page.getByRole('button', { name: '列表视图' }).click()
  await page.locator('.cn-note-title-input').fill('改标题')
  await page.keyboard.press('Meta+s')
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('crow-note:browser-workspace-v1'))
    .notes.find(n => n.id === '0').title === '改标题')
  const metadata = await storedNote(page)
  assert.deepEqual([metadata.images, metadata.content], [images, content])
  await page.getByText('正文末段', { exact: true }).click()
  await page.keyboard.press(lineEnd)
  await page.keyboard.insertText('！')
  await page.keyboard.press('Meta+s')
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('crow-note:browser-workspace-v1'))
    .notes.find(n => n.id === '0').content.includes('！'))
  const edited = await storedNote(page)
  assert.deepEqual(edited.images, [])
  assert.ok(edited.content.includes('正文末段！\n\n![](../.crow-note/assets/%E6%B9%96%20%281%29.png)\n\n![](../.crow-note/assets/second.png)'))
  await page.reload()
  await page.locator('.ProseMirror p .cn-md-image img').last().waitFor({ state: 'attached' })
  assert.equal(await page.locator('.ProseMirror p .cn-md-image img').count(), 2)
})

for (const mode of ['split', 'grid']) {
  test((mode === 'split' ? '全文' : '输入卡') + '空段斜杠插入图片和任务，不吞普通路径，Esc 留在当前编辑器', async t => {
    const page = await open(t, { mode, content: '## Prerequisites\n\n正文' })
    const root = page.locator(mode === 'grid' ? '.cn-composer-frame' : '.cn-reader')
    const body = root.locator('.ProseMirror')
    if (mode === 'split') {
      await body.getByText('正文', { exact: true }).click()
      await page.keyboard.press(lineEnd)
      await page.keyboard.press('Enter')
    } else await body.click()
    await page.keyboard.type('/tmp/path')
    await body.getByText('/tmp/path').waitFor()
    const options = page.getByRole('listbox', { name: '快捷插入' })
    assert.equal(await options.count(), 0)
    await page.keyboard.press('Enter')
    await page.keyboard.type('/')
    await options.waitFor()
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Escape')
    await options.waitFor({ state: 'hidden' })
    assert.equal(await body.evaluate(el => document.activeElement === el), true)
    assert.equal(await body.locator('p').last().textContent(), '/')
    await page.keyboard.press('Backspace')
    // The unfiltered / menu already contains both items. Wait for the actual
    // query to leave a single selected command before sending Enter.
    const match = options.locator('[role="option"][aria-selected="true"]:only-child')
    await page.keyboard.type('/tp')
    const [picker] = await Promise.all([
      page.waitForEvent('filechooser'),
      (async () => {
        assert.equal(await match.getAttribute('aria-label'), '图片')
        await page.keyboard.press('Enter')
      })(),
    ])
    await picker.setFiles(fileURLToPath(new URL('../public/crow.png', import.meta.url)))
    await body.locator('img[alt="crow"]').waitFor()
    await page.keyboard.press('Enter')
    await page.keyboard.type('/task')
    assert.equal(await match.getAttribute('aria-label'), '任务列表')
    await page.keyboard.press('Enter')
    await body.getByRole('checkbox').waitFor()
    await page.keyboard.insertText('接着做')
    await page.keyboard.press('Meta+s')
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('crow-note:browser-workspace-v1'))
      .notes.some(n => n.content.includes('接着做')))
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('crow-note:browser-workspace-v1'))
      .notes.find(n => n.content.includes('接着做')))
    assert.match(saved.content, /\/tmp\/path\s+!\[crow\]\(data:image\/png;base64,[^)]+\)\s+[-*] \[ \] 接着做/)
    assert.doesNotMatch(saved.content, /\/task|\/tp\s/)
  })
}

test('卡片快捷链接作用于原选区，展开格式栏后可直接插入和查找表格', async t => {
  const page = await open(t, { mode: 'grid' })
  const input = page.locator('.cn-composer-frame')
  const body = input.locator('.ProseMirror')
  await body.click()
  await page.keyboard.insertText('参考资料')
  await page.keyboard.press('Meta+Shift+ArrowLeft')
  await input.getByRole('button', { name: '插入链接' }).click()
  await page.getByLabel('链接地址').fill('https://example.org/docs')
  await page.keyboard.press('Enter')
  assert.equal(await body.locator('a').textContent(), '参考资料')
  await page.keyboard.press(lineEnd)
  await page.keyboard.press('Enter')
  await input.getByRole('button', { name: '更多', exact: true }).click()
  await input.getByText('显示格式栏').click()
  const toolbar = input.getByRole('toolbar', { name: '格式设置' })
  assert.equal(await input.locator('.cn-composer-tools').getByRole('button', { name: '添加图片' }).count(), 0)
  await input.getByRole('button', { name: '更多', exact: true }).click()
  assert.equal(await input.getByRole('button', { name: '撤销', exact: true }).count(), 1)
  await page.keyboard.press('Escape')
  await toolbar.getByRole('button', { name: '插入', exact: true }).click()
  await page.getByRole('searchbox', { name: '搜索插入内容' }).fill('table')
  await page.keyboard.press('Enter')
  await body.locator('table.children').waitFor()
  assert.equal(await body.locator('table.children tr').count(), 3)
})

async function dropPicture(t) {
  const page = await open(t, { content: '## Prerequisites\n\n上文下文\n\n另一段' })
  await nativeWorkspace(page)
  await page.getByRole('button', { name: '列表视图', exact: true }).focus()
  await page.getByText('上文下文', { exact: true }).evaluate(node => {
    window.save = async payload => {
      window.latest = payload
      return { ...payload, fileName: '0.md', updatedAt: 2 }
    }
    window.upload = () => new Promise(resolve => {
      window.finishPicture = () => resolve('/local/Crow Note/.crow-note/assets/湖 (2).png')
    })
    const range = new Range()
    range.setStart(node.firstChild, 2)
    range.collapse(true)
    const { x, y } = range.getBoundingClientRect()
    const data = new DataTransfer()
    data.items.add(new File(['example'], '湖 (2).png', { type: 'image/png' }))
    for (const type of ['dragover', 'drop']) {
      const event = new DragEvent(type, { dataTransfer: data, clientX: x, clientY: y + 4, bubbles: true, cancelable: true })
      node.dispatchEvent(event)
      if (!event.defaultPrevented) throw Error(type)
    }
  })
  await page.waitForFunction(() => !!window.finishPicture)
  return page
}

test('从视图按钮直接拖图到正文，能立即在落点继续打字', async t => {
  const page = await dropPicture(t)
  const body = page.locator('.cn-reader .ProseMirror')
  assert.equal(await body.evaluate(el => document.activeElement === el), true)
  await page.evaluate(() => window.finishPicture())
  await body.locator('.cn-md-image img').waitFor()
  await page.keyboard.insertText('补充')
  await page.keyboard.press('Meta+s')
  await page.waitForFunction(() => window.latest?.content.includes('补充'))
  assert.match(await page.evaluate(() => window.latest.content), /上文!\[湖 \(2\)\]\([^)]+\)补充下文/)
})

test('拖放按落点插入，慢速写图期间继续在其他段落输入时不抢光标', async t => {
  const page = await dropPicture(t)
  await page.getByText('另一段', { exact: true }).click()
  await page.keyboard.press(lineEnd)
  await page.keyboard.insertText('甲')
  await page.evaluate(() => window.finishPicture())
  await page.locator('.cn-md-image img[alt="湖 (2)"]').waitFor()
  await page.keyboard.insertText('乙')
  await page.keyboard.press('Meta+s')
  await page.waitForFunction(() => window.latest?.content.includes('乙'))
  const value = await page.evaluate(() => window.latest.content)
  assert.ok(value.includes('上文![湖 (2)](.crow-note/assets/%E6%B9%96%20%282%29.png)下文'))
  assert.ok(value.includes('另一段甲乙'))
})

test('格式栏快捷键优先聚焦插入按钮，方向键跳过禁用项，Esc 返回原选区', async t => {
  const page = await open(t, { content: '## Prerequisites\n\n正文示例' })
  const reader = page.locator('.cn-reader')
  const toolbar = reader.getByRole('toolbar', { name: '格式设置' })
  await reader.getByText('正文示例').click()
  await page.keyboard.press(lineEnd)
  await page.keyboard.press('Shift+ArrowLeft')
  await page.keyboard.press('Alt+F10')
  const focus = () => page.evaluate(() => document.activeElement.ariaLabel)
  assert.equal(await focus(), '插入')
  await page.keyboard.press('ArrowRight')
  assert.match(await focus(), /清除格式/)
  await page.keyboard.press('End')
  assert.equal(await focus(), await toolbar.locator('button:enabled').last().getAttribute('aria-label'))
  await page.keyboard.press('ArrowRight')
  assert.equal(await focus(), '插入')
  await page.keyboard.press('Enter')
  await page.getByRole('searchbox', { name: '搜索插入内容' }).waitFor()
  await page.keyboard.press('Escape')
  assert.equal(await focus(), '插入')
  await page.keyboard.press('Escape')
  await reader.locator('.ProseMirror:focus').waitFor()
  assert.equal(await page.evaluate(() => getSelection().toString()), '例')
})

test('单独复制或剪切图片保留 Markdown、替代文字和相对路径，撤销可恢复原段', async t => {
  const markdown = '![旧图](./crow.png "说明")'
  const page = await open(t, { content: ['## Prerequisites', '上文', markdown, '下文'].join('\n\n') })
  const body = page.locator('.cn-reader .ProseMirror')
  const image = body.locator('img[alt="旧图"]')
  await image.click()
  await body.locator('.ProseMirror-selectednode').waitFor()
  for (const type of ['copy', 'cut']) {
    const [text, html] = await body.evaluate((el, type) => {
      const clipboardData = new DataTransfer()
      el.dispatchEvent(new ClipboardEvent(type, { bubbles: true, cancelable: true, clipboardData }))
      return ['text/plain', 'text/html'].map(format => clipboardData.getData(format))
    }, type)
    assert.equal(text.trim(), markdown)
    assert.match(html, /<img src="\.\/crow\.png"/)
  }
  await image.waitFor({ state: 'detached' })
  assert.deepEqual(await body.locator(':scope > p').allTextContents(), ['上文', '下文'])
  await page.keyboard.press('Meta+z')
  await image.waitFor()
  assert.deepEqual(await body.locator(':scope > p').allTextContents(), ['上文', '', '下文'])
})

for (const mode of ['split', 'grid']) {
  test((mode === 'split' ? '全文' : '卡片') + '拖动已有图片保留原链接，不重复导入，也不遗留空段', async t => {
    const markdown = '![旧图](./crow.png "说明")'
    const content = ['## Prerequisites', '上文', markdown, '下文', '最后一行'].join('\n\n')
    const page = await open(t, { content, mode })
    if (mode === 'grid') {
      await page.locator('article[data-note-id="0"]').focus()
      await page.keyboard.press('F2')
    }
    const body = page.locator((mode === 'grid' ? '.cn-card-sheet' : '.cn-reader') + ' .ProseMirror')
    const image = body.locator('img[alt="旧图"]')
    await image.evaluate(img => img.decode())
    const last = body.getByText('最后一行', { exact: true })
    await image.dragTo(last, { sourcePosition: { x: 38, y: 66 }, targetPosition: { x: 30, y: 13 } })
    await last.locator('img').waitFor()
    assert.equal(await image.count(), 1)
    await page.keyboard.press('Meta+s')
    await page.waitForFunction(() => !JSON.parse(localStorage.getItem('crow-note:browser-workspace-v1'))
      .notes.find(n => n.id === '0').content.endsWith('最后一行'))
    const note = await storedNote(page)
    assert.deepEqual(note.images, [])
    assert.equal(note.content.trim(), ['## Prerequisites', '上文', '下文', '最后' + markdown + '一行'].join('\n\n'))
  })
}

test('空卡首张图片可直接键盘删除、撤销和重做，不生成空白笔记', async t => {
  const page = await open(t, { mode: 'grid' })
  const input = page.locator('.cn-composer-frame')
  const body = input.locator('.ProseMirror')
  await body.click()
  await input.locator('input[accept="image/*"]').setInputFiles(fileURLToPath(new URL('../public/crow.png', import.meta.url)))
  const picture = body.locator('.cn-md-image img')
  await picture.waitFor()
  assert.ok(await body.evaluate(el => document.activeElement === el))
  await page.keyboard.press('Backspace')
  await picture.waitFor({ state: 'detached' })
  await page.keyboard.press('Meta+z')
  await picture.waitFor()
  await page.keyboard.press('Meta+Shift+z')
  await picture.waitFor({ state: 'detached' })
  assert.equal(await input.getByRole('button', { name: '保存', exact: true }).count(), 0)
  await page.keyboard.press('Meta+s')
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('crow-note:browser-workspace-v1')).notes.length), 2)
})

test('无标题文档和目录共用区分同名前缀的摘要，收起目录仍能辨认并查看路径', async t => {
  const second = { title: '', content: '## Prerequisites\n\n明天出发' }
  const page = await open(t, { first: { title: '' }, content: '## Prerequisites\n\n今天出发', second })
  const captions = await page.locator('.cn-entry-content span').allTextContents()
  assert.notEqual(captions[0], captions[1])
  const name = page.locator('.cn-document-name')
  assert.equal(await name.innerText(), captions[0])
  await page.locator('.cn-entry-content').nth(1).click()
  await page.getByRole('button', { name: '收起笔记目录' }).click()
  assert.equal(await name.innerText(), captions[1])
  assert.equal(await name.getAttribute('title'), '/local/Crow Note/1.md')
  assert.equal(await page.locator('.cn-reader textarea').inputValue(), '')
  assert.equal((await storedNote(page)).title, '')
})

test('超出一屏的标题按回车，输入前就能看见正文光标', async t => {
  const page = await open(t, { content: '## Prerequisites\n\n正文末段' })
  await page.setViewportSize({ width: 820, height: 560 })
  const reader = page.locator('.cn-reader')
  const field = reader.getByLabel('标题', { exact: true })
  await field.fill('完全覆盖正文的超长标题'.repeat(40))
  await field.press('Enter')
  await reader.locator('.ProseMirror:focus').waitFor()
  await page.waitForFunction(() => {
    const pane = document.querySelector('.cn-modal-scroll').getBoundingClientRect()
    const caret = window.getSelection().getRangeAt(0).getBoundingClientRect()
    return caret.height > 0 && caret.top >= pane.top && caret.bottom <= pane.bottom - 24
  })
  await page.keyboard.insertText('开头')
  await reader.getByRole('heading', { name: '开头Prerequisites' }).waitFor()
})

test('标题回车回到正文起点，窄窗段落菜单支持键盘定位，中文选词不执行插入', async t => {
  const page = await open(t, { content: '## Prerequisites\n\n正文末段' })
  await page.setViewportSize({ width: 820, height: 560 })
  const reader = page.locator('.cn-reader')
  await reader.getByText('正文末段').click()
  await reader.getByLabel('标题', { exact: true }).click()
  await page.keyboard.press('Enter')
  await page.keyboard.insertText('开头')
  await reader.getByRole('heading', { name: '开头Prerequisites' }).waitFor()
  await reader.getByRole('button', { name: '段落样式' }).click()
  await page.keyboard.press('Home')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await reader.getByRole('heading', { name: '开头Prerequisites', level: 1 }).waitFor()
  const more = reader.getByRole('button', { name: '更多格式' })
  await more.click()
  const menu = reader.locator('.cn-format-popover')
  await menu.waitFor()
  const box = await menu.boundingBox()
  assert.ok(box.x >= 0 && box.x + box.width <= 820 && box.y + box.height <= 560)
  await page.keyboard.press('Escape')
  await reader.getByText('正文末段').click()
  await page.keyboard.press(lineEnd)
  await page.keyboard.press('Enter')
  await page.keyboard.type('/task')
  await page.getByRole('listbox', { name: '快捷插入' }).waitFor()
  await reader.locator('.ProseMirror').evaluate(el => {
    el.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Enter', code: 'Enter', isComposing: true }))
  })
  assert.equal(await reader.getByRole('checkbox').count(), 0)
  await page.keyboard.press('Meta+k')
  await page.getByRole('listbox', { name: '快捷插入' }).waitFor({ state: 'hidden' })
  await page.locator('.cn-header-search input:focus').waitFor()
})

test('宽图跟随正文宽度，数字替代文字和标题保持原值，选择图片可删除和撤销', async t => {
  const picture = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="800"/>')
  const page = await open(t, { content: '## Prerequisites\n\n之前\n\n![0.75](' + picture + ' "湖面")\n\n之后' })
  const body = page.locator('.cn-reader .ProseMirror')
  const image = body.locator('.cn-md-image img[alt="0.75"]')
  await image.waitFor()
  for (const width of [1400, 820, 1520]) {
    await page.setViewportSize({ width, height: 900 })
    // The navigation panes animate. Measure both widths in the same frame.
    const [frame, rect] = await image.evaluate(img =>
      [img.closest('.ProseMirror'), img].map(el => el.getBoundingClientRect().toJSON()))
    assert.ok(Math.abs(frame.x - rect.x) < 1 && Math.abs(rect.width - frame.width) < 1)
    assert.ok(Math.abs(rect.height * 2 - rect.width) < 1)
  }
  await image.click()
  await body.locator('.ProseMirror-selectednode').waitFor()
  await page.keyboard.press('Backspace')
  await image.waitFor({ state: 'detached' })
  await page.keyboard.press('Meta+z')
  await image.waitFor()
  await body.getByText('之后', { exact: true }).click()
  await page.keyboard.press(lineEnd)
  await page.keyboard.insertText('继续')
  await page.keyboard.press('Meta+s')
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('crow-note:browser-workspace-v1'))
    .notes.find(n => n.id === '0').content.includes('之后继续'))
  const saved = await storedNote(page)
  assert.ok(saved.content.includes('之前\n\n![0.75](' + picture + ' "湖面")\n\n之后继续'))
})

test('刚关闭的卡片重新打开能撤销上次正文修改，自动保存后仍可重做', async t => {
  const page = await open(t, { mode: 'grid' })
  const title = page.locator('article[data-note-id="1"] .cn-card-title')
  const sheet = page.locator('.cn-card-sheet')
  const body = sheet.locator('.ProseMirror:focus')
  await title.click()
  await readingSheet(page)
  await page.keyboard.insertText('补充文字')
  await page.keyboard.press('Escape')
  await sheet.waitFor({ state: 'detached' })
  await title.click()
  await editSheet(page)
  assert.equal(await body.innerText(), '补充文字切换后的另一篇')
  await page.keyboard.press('Meta+z')
  assert.equal(await body.innerText(), '切换后的另一篇')
  await page.keyboard.press('Meta+s')
  await page.keyboard.press('Meta+Shift+z')
  assert.equal(await body.innerText(), '补充文字切换后的另一篇')
})

test('原件拒绝写入后可另存副本，不携带原件路径和版本，不再次写原件', async t => {
  const page = await open(t, { mode: 'grid', first: { revision: 'v1' } })
  await nativeWorkspace(page)
  await page.evaluate(() => {
    window.writes = []
    window.save = async payload => {
      window.writes.push(payload)
      if (payload.path) throw new Error('原件已更新')
      return { ...payload, id: 'copy', path: '/local/Crow Note/copy.md', fileName: 'copy.md', updatedAt: 2 }
    }
  })
  await page.locator('article[data-note-id="0"] .cn-card-title').click()
  const sheet = page.locator('.cn-card-sheet')
  await sheet.getByLabel('标题', { exact: true }).fill('个人修改')
  await page.keyboard.press('Escape')
  await sheet.getByText('另存副本').click()
  await sheet.waitFor({ state: 'detached' })
  await page.locator('article[data-note-id="copy"]').getByText('个人修改').waitFor()
  const writes = await page.evaluate(() => window.writes)
  assert.equal(writes.length, 2)
  assert.equal(writes[0].revision, 'v1')
  assert.equal(writes[1].path, undefined)
  assert.equal(writes[1].revision, undefined)
  assert.equal(writes[1].id, undefined)
})

test('一万篇只挂载附近卡片和目录行，拖动滚动条及跳转首尾都能继续打开原文', async t => {
  const page = await open(t, { mode: 'grid' })
  await page.evaluate(() => {
    const key = 'crow-note:browser-workspace-v1'
    const base = JSON.parse(localStorage.getItem(key)).notes[0]
    const notes = Array.from({ length: 10000 }, (_, i) => ({
      ...base, title: 'N' + i, path: '/v/' + i, fileName: '' + i, id: '' + i,
      order: i, content: 'Note ' + i,
    }))
    localStorage.setItem(key, JSON.stringify({ notes, vaultPath: '/v', labels: [] }))
  })
  await page.reload()
  const cards = page.locator('article[data-note-id]')
  await page.locator('article[data-note-id="0"]').getByText('Note 0', { exact: true }).waitFor()
  assert.ok(await cards.count() < 100)
  await page.locator('.cn-main').evaluate(el => { el.scrollTop = el.scrollHeight * .6 })
  await page.waitForFunction(() => {
    const pane = document.querySelector('.cn-main').getBoundingClientRect()
    return Array.from(document.querySelectorAll('article[data-note-id]')).some(card => {
      const r = card.getBoundingClientRect()
      return Number(card.dataset.noteId) > 5000 && r.top > pane.top && r.bottom < pane.bottom && card.querySelector('p')
    })
  })
  assert.ok(await cards.count() < 100)
  await cards.first().focus()
  await page.keyboard.press('End')
  await page.waitForFunction(() => document.activeElement.dataset.noteId === '9999')
  await page.keyboard.press('Enter')
  await page.locator('.cn-card-sheet .ProseMirror:focus').getByText('Note 9999').waitFor()
  await page.keyboard.press('Escape')
  await page.locator('.cn-card-sheet').waitFor({ state: 'detached' })
  await page.getByRole('button', { name: '列表视图' }).click()
  const rows = page.locator('.cn-entry')
  await rows.locator('.cn-entry-content').first().focus()
  await page.keyboard.press('Home')
  await page.locator('.cn-entry[data-note-id="0"] .cn-entry-content:focus').waitFor()
  await page.keyboard.press('End')
  await page.locator('.cn-entry[data-note-id="9999"] .cn-entry-content:focus').waitFor()
  await page.waitForFunction(() => document.activeElement.getBoundingClientRect().bottom <= innerHeight)
  assert.ok(await rows.count() < 100)
})

test('长文卡片由后台解析，复制超长代码和表格时保留最后一行，未打开编辑器', async t => {
  const code = 'const n = 42;\n'.repeat(300) + 'end()'
  const table = '|名|值|\n|---|---|\n' + '|数据|1|\n'.repeat(300) + '|最后一行|2|'
  const page = await open(t, {
    mode: 'grid', content: '## Prerequisites\n\n~~~js\n' + code + '\n~~~',
    second: { content: table },
  })
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { value: {
      writeText: async text => { window.copied = text },
      write: async ([item]) => { window.copied = await (await item.getType('text/html')).text() },
    } })
  })
  const cards = page.locator('article[data-note-id]')
  const copy = cards.getByRole('button', { name: '复制表格' })
  await copy.waitFor()
  assert.equal(page.workers().length, 1)
  assert.equal(await cards.locator('.cm-editor, [contenteditable="true"]').count(), 0)
  assert.equal(await cards.locator('.cm-line').count(), 19)
  assert.equal(await cards.locator('tr').count(), 20)
  await cards.getByRole('button', { name: '关闭自动换行' }).click()
  assert.equal(await cards.locator('.milkdown-code-block[data-nowrap]').count(), 1)
  await cards.getByRole('button', { name: '复制代码' }).click()
  await page.waitForFunction(code => window.copied === code, code)
  async function checkTable(button) {
    for (const format of ['CSV', 'HTML', 'Markdown']) {
      await page.evaluate(() => { window.copied = null })
      // The button's name changes to 已复制 while the menu independently
      // restores focus. Check the actual trigger for every format and view.
      const trigger = await button.elementHandle()
      await button.click()
      await page.getByRole('menuitem', { name: '复制为 ' + format }).click()
      await page.waitForFunction(el => window.copied?.includes('最后一行') && document.activeElement === el, trigger)
      const text = await page.evaluate(() => window.copied)
      if (format === 'CSV') assert.equal(text, '名,值\n' + '数据,1\n'.repeat(300) + '最后一行,2')
      else if (format === 'HTML') assert.equal((text.match(/<tr>/g) ?? []).length, 302)
      else assert.equal(text, table)
    }
  }
  await checkTable(copy)
  assert.equal(await page.locator('.cn-card-sheet').count(), 0)
  await cards.locator('td').first().click()
  const reader = await readingSheet(page)
  await reader.locator('tbody.cn-reading-page').first().waitFor({ state: 'attached' })
  assert.ok(await reader.locator('tr:has(td)').count() < 100)
  await checkTable(reader.getByRole('button', { name: '复制表格' }))
  await readingSheet(page)
})

async function indexedPage(t, options) {
  const page = await open(t, { mode: 'grid' })
  await page.addInitScript(installCatalog, options)
  await page.reload()
  return page
}

async function openReader(page, id = 0) {
  await page.locator('article[data-note-id="' + id + '"] .cn-card-title').click()
  const sheet = await readingSheet(page)
  await sheet.evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)))
  return sheet
}

async function dismissReader(page) {
  await page.mouse.click(45, 180)
  await page.locator('.cn-card-sheet').waitFor({ state: 'detached' })
  assert.equal(await page.evaluate(() => localStorage.getItem('crow-note:drafts-v1:/test/notes')), null)
  return page.evaluate(() => window.catalogProbe.writes)
}

// Locate a real glyph in the read-only layout. No synthetic selection or
// editor commands, even for repeated paragraphs and highlighted source.
async function characterPoint(element, text, offset) {
  await element.scrollIntoViewIfNeeded()
  return element.evaluate((el, { text, offset }) => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    const start = el.textContent.indexOf(text)
    if (start < 0) throw new Error('找不到文字 ' + text)
    let pos = start + offset
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (pos < node.length) {
        const r = new Range()
        r.setStart(node, pos)
        r.setEnd(node, pos + 1)
        const { left, top, height } = r.getBoundingClientRect()
        return [left + 1, top + height / 2]
      }
      pos -= node.length
    }
    throw new Error('超出文字范围')
  }, { text, offset })
}

test('正文第一次获得焦点前，阅读层和接收首字的输入框已一起退出，长文可用宽度不变', async t => {
  const page = await indexedPage(t, { count: 4 })
  for (const keyboard of [false, true]) {
    const sheet = await openReader(page)
    const width = await sheet.locator('.cn-composer-body').evaluate(body => body.clientWidth)
    await sheet.evaluate(el => {
      el.addEventListener('focusin', event => {
        if (!event.target.matches('.ProseMirror[contenteditable="true"]')) return
        el.firstEdit ??= {
          width: el.querySelector('.cn-composer-body').clientWidth,
          readers: el.querySelectorAll('.cn-reading').length,
          inputs: el.querySelectorAll('.cn-opening-input').length,
          excerpts: el.querySelectorAll('.cn-opening-excerpt').length,
          editors: el.querySelectorAll('.ProseMirror[contenteditable="true"]').length,
        }
      }, true)
    })
    if (keyboard) await page.keyboard.press('F2')
    else await sheet.locator('.cn-reading p').first().click()
    await sheet.locator('.ProseMirror[contenteditable="true"]:focus').waitFor()
    assert.deepEqual(await sheet.evaluate(el => el.firstEdit), { width, readers: 0, inputs: 0, excerpts: 0, editors: 1 })
    assert.deepEqual(await dismissReader(page), [])
  }
})

test('只读放大、拖选、改回标题、只定位就点外侧，均不创建正文写入或残留草稿', async t => {
  const page = await indexedPage(t, { count: 8, documents: [{ content: '第一段文字\n\n第二段文字' }] })
  const sheet = await openReader(page)
  const line = sheet.locator('.cn-reading p').first()
  const from = await characterPoint(line, '第一段文字', 0)
  const to = await characterPoint(line, '第一段文字', 4)
  await page.mouse.move(...from)
  await page.mouse.down()
  await page.mouse.move(...to, { steps: 6 })
  await page.mouse.up()
  assert.equal(await page.evaluate(() => window.getSelection().toString()), '第一段文')
  await readingSheet(page)
  const title = sheet.locator('.cn-note-title-input')
  await title.fill('临时标题')
  await title.fill('笔记 0')
  assert.equal(await sheet.locator('[contenteditable="true"]').count(), 0)
  assert.deepEqual(await dismissReader(page), [])
  await openReader(page)
  await page.mouse.click(...await characterPoint(line, '第一段文字', 1))
  await sheet.locator('.ProseMirror[contenteditable="true"]:focus').waitFor()
  assert.deepEqual(await dismissReader(page), [])
})

async function pauseReturn(page, sheet) {
  // Observe the actual return animation even when the test runner is slow.
  await sheet.evaluate(el => {
    const observe = () => {
      if (!el.isConnected) return
      const animations = el.parentElement.getAnimations({ subtree: true })
        .filter(a => a.effect.target === el || a.effect.target === el.parentElement)
      if (!animations.length) return requestAnimationFrame(observe)
      for (const animation of animations) {
        animation.pause()
        animation.currentTime = animation.effect.getTiming().duration / 2
      }
      window.returning = animations
    }
    requestAnimationFrame(observe)
  })
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => window.returning?.length)
}

test('返回动画里原卡已经可见，已结束的编辑不能再次收到输入，减少动态效果时直接返回', async t => {
  const page = await indexedPage(t, { count: 4, documents: [{ content: '点这里开始写' }] })
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  const sheet = await openReader(page)
  const card = page.locator('article[data-note-id="0"]')
  assert.equal(await card.isVisible(), false)
  assert.equal(await sheet.getAttribute('aria-modal'), 'true')
  await sheet.locator('.cn-reading p').click()
  await sheet.locator('.ProseMirror[contenteditable="true"]:focus').waitFor()
  await pauseReturn(page, sheet)
  assert.equal(await card.isVisible(), true)
  assert.equal(await sheet.evaluate(el => el.parentElement.inert), true)
  assert.equal(await page.locator('[inert] [aria-modal="true"]').count(), 0)
  const opacity = await sheet.evaluate(el => Number(getComputedStyle(el.parentElement).opacity))
  assert.ok(opacity > 0 && opacity < 1)
  await page.keyboard.insertText('已关闭')
  await page.evaluate(() => window.returning.forEach(animation => animation.finish()))
  await sheet.waitFor({ state: 'detached' })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await openReader(page)
  assert.equal(await sheet.evaluate(el => el.getAnimations().length), 0)
  assert.deepEqual(await dismissReader(page), [])
})

test('返回中切到后台，动画暂停时仍能结束编辑且不重复写入', async t => {
  const page = await indexedPage(t, { count: 4, documents: [{ content: '原文' }] })
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  const sheet = await openReader(page)
  await editSheet(page)
  await page.keyboard.insertText('保存')
  await pauseReturn(page, sheet)
  assert.equal(await page.evaluate(() => window.catalogProbe.writes.length), 1)
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: true })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await sheet.waitFor({ state: 'detached' })
  await page.evaluate(() => {
    delete document.hidden
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await page.locator('article[data-note-id="0"]:focus').waitFor()
  await openReader(page)
  assert.equal(await sheet.locator('.cn-reading p').textContent(), '保存原文')
  const writes = await dismissReader(page)
  assert.equal(writes.length, 1)
  assert.equal(writes[0].content.trim(), '保存原文')
})

test('阅读页左右留白命中当前行的两端，只有文末下方留白才续写到最后', async t => {
  const content = '第一行\n\n第二段内容\n\n第三段'
  const page = await indexedPage(t, { count: 4, documents: Array(3).fill({ content }) })
  for (const [id, expected] of [
    '第一行\n\n【写】第二段内容\n\n第三段',
    '第一行\n\n第二段内容【写】\n\n第三段',
    content + '【写】',
  ].entries()) {
    const sheet = await openReader(page, id)
    const line = await sheet.locator('.cn-reading p').nth(1).boundingBox()
    const pane = await sheet.locator('.cn-composer-body').boundingBox()
    const x = id === 0 ? line.x - 6 : line.x + line.width + 6
    const y = id === 2 ? pane.y + pane.height - 5 : line.y + line.height / 2
    await page.mouse.click(x, y)
    await page.keyboard.insertText('【写】')
    const writes = await dismissReader(page)
    assert.equal(writes.length, id + 1)
    assert.equal(writes[id].id, String(id))
    assert.equal(writes[id].content.trimEnd(), expected)
  }
})

const readingChapters = Array.from({ length: 80 }, (_, i) =>
  ['## 章节 ' + i, ('内容' + i + ' 重新测试长文章' + '长标题示例字。'.repeat(7) + '\n\n').repeat(4) + '- [ ] 事项第' + i + '篇'].join('\n\n')
).join('\n\n')

test('点中放大正文的具体字再立即输入，重复段、粗体、表格、长文代码的落点和首字均准确', async t => {
  const examples = [
    ['重复🐤文字\n\n重复🐤文字', 'p', '重复🐤文字', 4, '重复🐤文字\n\n重复🐤【写】文字'],
    ['左边 **醒目文字** 右边', 'strong', '醒目文字', 2, '**醒目【写】文字**'],
    ['| 甲 | 乙 |\n|---|---|\n| 单元格甲 | 单元格乙 |', 'td p', '单元格乙', 2, '单元【写】格乙'],
    ['<div>原样</div>\n\n按 <kbd>K</kbd> 后继续写', 'p', '继续写', 2, '继续【写】写'],
    ['之前 ![图](./crow.png) 图后  \n换行继续写', 'p', '继续写', 2, '继续【写】写'],
    ['-\n\n>\n\n- ~~~js\n  a\n  ~~~\n\n- - 嵌套\n\n目标段落', 'p', '目标段落', 2, '目标【写】段落'],
    [readingChapters + '\n\n~~~js\nconst a = 1\nconst b = 2\n~~~\n\n尾注', '.cm-line', 'const b', 6, 'const 【写】b = 2'],
  ]
  const page = await indexedPage(t, { count: 8, documents: examples.map(([content]) => ({ content })) })
  for (const [i, [content, selector, text, offset, expected]] of examples.entries()) {
    const sheet = await openReader(page, i)
    if (content.startsWith(readingChapters)) {
      await sheet.locator('.cn-reading-page').first().waitFor({ state: 'attached' })
      await sheet.locator('.cn-composer-body').evaluate(el => { el.scrollTop = el.scrollHeight })
    }
    const el = sheet.locator('.cn-reading ' + selector).filter({ hasText: text }).last()
    await page.mouse.click(...await characterPoint(el, text, offset))
    await page.keyboard.insertText('【写】')
    const writes = await dismissReader(page)
    assert.equal(writes.length, i + 1)
    const saved = writes.at(-1)
    assert.equal(saved.path, '/test/notes/' + i + '.md')
    assert.ok(saved.content.includes(expected), '写入位置 ' + expected)
    assert.equal(saved.content.split('【写】').length, 2)
    if (content.startsWith(readingChapters)) {
      assert.ok(saved.content.startsWith(readingChapters) && saved.content.trimEnd().endsWith('尾注'))
    }
  }
})

async function selectReadingText(page, sheet) {
  const line = sheet.locator('.cn-reading p').filter({ hasText: '第一段文字' })
  const from = await characterPoint(line, '第一段文字', 0)
  const to = await characterPoint(line, '第一段文字', 3)
  await page.mouse.move(...from)
  await page.mouse.down()
  await page.mouse.move(...to, { steps: 4 })
  await page.mouse.up()
  assert.equal(await page.evaluate(() => window.getSelection().toString()), '第一段')
  await readingSheet(page)
}

for (const action of ['粘贴', '拖入']) {
  test('阅读态直接' + action + '图片，保存后重开并拖选文字仍可撤销', async t => {
    const content = '第一段文字\n\n第二段文字'
    const page = await open(t, { mode: 'grid', second: { content } })
    const sheet = await openReader(page, 1)
    const target = sheet.locator('.cn-reading p').filter({ hasText: '第二段文字' })
    const point = action === '拖入' ? await characterPoint(target, '第二段文字', 2) : null
    await target.evaluate(async (el, point) => {
      const png = await (await fetch('/crow.png')).blob()
      const data = new DataTransfer()
      data.items.add(new File([png], 'lake.png', { type: 'image/png' }))
      if (!point) {
        document.activeElement.dispatchEvent(new ClipboardEvent('paste', {
          clipboardData: data, bubbles: true, cancelable: true,
        }))
        return
      }
      const [clientX, clientY] = point
      for (const type of ['dragover', 'drop']) {
        el.dispatchEvent(new DragEvent(type, { dataTransfer: data, clientX, clientY, bubbles: true, cancelable: true }))
      }
    }, point)
    const editor = sheet.locator('.ProseMirror[contenteditable="true"]')
    const image = editor.locator('.cn-md-image img[alt="lake"]')
    await image.waitFor()
    await image.evaluate(img => img.decode())
    const src = await image.getAttribute('src')
    assert.match(src, /^data:image\/png;base64,/)
    await page.keyboard.press('Escape')
    await sheet.waitFor({ state: 'detached' })
    const link = '![lake](' + src + ')'
    const expected = point ? '第一段文字\n\n第二' + link + '段文字' : link + '\n\n' + content
    assert.equal((await storedNote(page, '1')).content.trimEnd(), expected)

    await openReader(page, 1)
    await sheet.locator('.cn-reading img[alt="lake"]').waitFor()
    await selectReadingText(page, sheet)
    await page.keyboard.press('ControlOrMeta+z')
    await editor.waitFor()
    assert.equal(await editor.locator('.cn-md-image img').count(), 0)
    await page.keyboard.press('Escape')
    await sheet.waitFor({ state: 'detached' })
    assert.equal((await storedNote(page, '1')).content, content)
  })
}

for (const action of ['打字', '粘贴文字']) {
  test('阅读态拖选后直接' + action + '，只在正文开头插入一次', async t => {
    const content = '第一段文字\n\n第二段文字'
    const page = await open(t, { mode: 'grid', second: { content } })
    const sheet = await openReader(page, 1)
    await selectReadingText(page, sheet)
    if (action === '打字') await page.keyboard.press('KeyA')
    else await sheet.locator('.cn-reading').evaluate(el => {
      const clipboardData = new DataTransfer()
      clipboardData.setData('text/plain', '粘贴内容')
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }))
    })
    await sheet.locator('.ProseMirror[contenteditable="true"]:focus').waitFor()
    await page.keyboard.press('Escape')
    await sheet.waitFor({ state: 'detached' })
    assert.equal((await storedNote(page, '1')).content.trimEnd(), (action === '打字' ? 'a' : '粘贴内容') + content)
  })
}

test('长文同名标题保留唯一锚点，改名后撤销还原锚点和标题且零写入', async t => {
  const content = '## Check In\n\n## Check In\n\n' + readingChapters
  const page = await indexedPage(t, { count: 4, documents: [{ content }] })
  const sheet = await openReader(page)
  const last = sheet.locator('.cn-reading h2').last()
  await last.filter({ hasText: '章节 79' }).waitFor({ state: 'attached' })
  const line = sheet.locator('.cn-reading h2').nth(1)
  await page.mouse.click(...await characterPoint(line, 'Check In', 5))
  const editor = sheet.locator('.ProseMirror[contenteditable="true"]')
  await editor.waitFor()
  const headings = editor.locator('h2')
  const ids = () => headings.evaluateAll(els => els.map(el => el.id))
  const original = await ids()
  assert.equal(original.length, 82)
  assert.equal(new Set(original).size, original.length)
  assert.deepEqual(original.slice(0, 2), ['check-in', 'check-in-#2'])
  await page.keyboard.insertText('X')
  assert.equal(await headings.nth(1).innerText(), 'CheckX In')
  assert.equal(await headings.nth(1).getAttribute('id'), 'checkx-in')
  await page.keyboard.press('Meta+z')
  assert.deepEqual(await ids(), original)
  assert.equal(await headings.nth(1).innerText(), 'Check In')
  assert.deepEqual(await dismissReader(page), [])
})

async function assertCaretLine(pane, y) {
  // The first layout can be correct even though the next observer dispatch
  // replaces the block at the top of the viewport and moves the caret.
  const offsets = await pane.evaluate(async body => {
    const offsets = []
    for (let i = 0; i < 8; i++) {
      await new Promise(requestAnimationFrame)
      const selection = getSelection()
      const caret = selection.getRangeAt(0).getBoundingClientRect()
      const frame = body.getBoundingClientRect()
      if (caret.top < frame.top || caret.bottom > frame.bottom) throw new Error('光标滚出了正文区')
      offsets.push(caret.top + caret.height / 2)
    }
    return offsets
  })
  assert.ok(offsets.every(top => Math.abs(top - y) < 4), '点击 ' + y + ' 后光标位置 ' + offsets)
}

test('点击混排长文最后一行，上方的占位块换成正文后光标仍在原位', async t => {
  const paragraph = '普通的一段文字，浏览的时候跳到文末。'
  const section = ['## 段落标题', '- [ ] 第一项\n- [x] 第二项', paragraph, '> 有一小段文字。',
    '~~~js\nconst a = 1\nconst b = 2\n~~~', '| 位置 | 内容 |\n| --- | --- |\n| 行 | 文字 |', paragraph, paragraph]
  const last = '编辑这一行，继续下去。'
  const content = [...Array(24).fill(section.join('\n\n')), last].join('\n\n')
  const page = await indexedPage(t, { count: 4, documents: [{ content }] })
  const sheet = await openReader(page)
  const pane = sheet.locator('.cn-composer-body')
  const line = sheet.locator('.cn-reading p').filter({ hasText: last })
  await line.waitFor()
  await pane.evaluate(el => { el.scrollTop = el.scrollHeight })
  const [x, y] = await characterPoint(line, last, 4)
  await page.mouse.click(x, y)
  await sheet.locator('.ProseMirror[contenteditable="true"]:focus').waitFor()
  await assertCaretLine(pane, y)
  await page.keyboard.insertText('【写】')
  const writes = await dismissReader(page)
  assert.equal(writes.length, 1)
  assert.ok(writes[0].content.trimEnd().endsWith('编辑这一【写】行，继续下去。'))
})

test('长文上方图片加载或失效时保留点击行，主动滚动后不拉回光标', async t => {
  const text = '点击这行正文，继续编辑。'
  const filler = '正文中包含一些文字，继续往下。'.repeat(6)
  const chapter = Array(90).fill(filler).join('\n\n')
  const cases = ['loaded', 'broken', 'scrolled']
  const documents = cases.map(name => ({
    content: [chapter, '![配图](' + origin + '/' + name + '.svg)', text, chapter].join('\n\n'),
  }))
  const page = await indexedPage(t, { count: 6, documents })
  for (const [i, name] of cases.entries()) {
    const loading = Promise.withResolvers()
    await page.route(origin + '/' + name + '.svg', async route => {
      await loading.promise
      if (name === 'broken') return route.abort()
      return route.fulfill({ contentType: 'image/svg+xml',
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="360" height="120"/>' })
    })
    const sheet = await openReader(page, i)
    const pane = sheet.locator('.cn-composer-body')
    await sheet.locator('.cn-reading:not([aria-busy]) .cn-reading-page').first().waitFor({ state: 'attached' })
    await pane.evaluate(el => { el.scrollTop = (el.scrollHeight - el.clientHeight) / 2 })
    const line = sheet.locator('.cn-reading p').filter({ hasText: text })
    await line.evaluate(el => el.scrollIntoView({ block: 'center' }))
    const [x, y] = await characterPoint(line, text, 4)
    await page.mouse.click(x, y)
    const editor = sheet.locator('.ProseMirror[contenteditable="true"]:focus')
    await editor.waitFor()
    const image = editor.locator('.cn-md-image img')
    assert.equal(await image.evaluate(img => img.complete), false)
    await assertCaretLine(pane, y)
    if (name === 'scrolled') {
      await page.mouse.wheel(0, 280)
      await page.waitForFunction(y => getSelection().getRangeAt(0).getBoundingClientRect().top < y - 200, y)
    }
    loading.resolve()
    await page.waitForFunction(() => document.querySelector('.cn-card-sheet .cn-md-image img').complete)
    if (name === 'broken') assert.equal(await image.evaluate(img => img.naturalWidth), 0)
    else assert.equal(await image.evaluate(img => img.height), 120)
    await page.waitForFunction(broken => {
      const block = document.querySelector('.cn-card-sheet .cn-md-image')
      const rect = block.querySelector('img').getBoundingClientRect()
      const tools = block.querySelector('.cn-image-tools')?.getBoundingClientRect()
      return tools && (broken ? tools.bottom <= rect.top : tools.top > rect.top && tools.bottom < rect.bottom)
    }, name === 'broken')
    if (name === 'scrolled') {
      assert.ok(await page.evaluate(() => getSelection().getRangeAt(0).getBoundingClientRect().top) < y - 100)
    } else {
      await assertCaretLine(pane, y)
    }
    assert.deepEqual(await page.evaluate(() => [getSelection().anchorNode.textContent, getSelection().anchorOffset]), [text, 4])
    assert.deepEqual(await dismissReader(page), [])
  }
})

function longGroup(kind) {
  return Array.from({ length: 520 }, (_, i) => {
    const text = '条目 ' + i + ' 和相邻项目重复的正文。保留原来的编号和结构。'
    if (kind === '表格') return '| ' + i + ' | ' + text + ' |'
    if (kind === '引文') return '> ' + text
    return (kind === '清单' ? '- [ ] ' : (i + 31) + '. ') + text
  })
}

for (const [kind, tag] of Object.entries({ 清单: 'ul', 编号列表: 'ol', 表格: 'table', 引文: 'blockquote' })) {
  test('单个超长' + kind + '按行显示，跳到底部仍能点中末行文字，保存包含完整首尾', async t => {
    const rows = longGroup(kind)
    if (kind === '表格') rows.unshift('| 编号 | 位置 |', '| --- | --- |')
    const content = rows.join(kind === '引文' ? '\n>\n' : '\n')
    const page = await indexedPage(t, { count: 2, documents: [{ content }] })
    const sheet = await openReader(page)
    const pane = sheet.locator('.cn-composer-body')
    await page.waitForFunction(() => document.querySelector('.cn-card-sheet .cn-composer-body').scrollHeight > 12000)
    assert.ok(await sheet.locator('.cn-reading p').count() < 240)
    await pane.evaluate(el => { el.scrollTop = el.scrollHeight })
    const line = sheet.locator('.cn-reading p').filter({ hasText: '条目 519' })
    await line.waitFor()
    if (kind === '编号列表') {
      assert.equal(await line.evaluate(el => {
        const list = el.closest('ol')
        return list.start + Array.from(list.children).indexOf(el.closest('li'))
      }), 550)
    }
    await page.mouse.click(...await characterPoint(line, '条目 519', 2))
    await page.keyboard.insertText('【改】')
    const editor = sheet.locator('.ProseMirror[contenteditable="true"]')
    await editor.getByText('条目【改】 519', { exact: false }).waitFor()
    assert.ok(await editor.locator('p').count() < 240)
    const container = await editor.locator(tag).first().elementHandle()
    if (kind === '编号列表') {
      const { count, last } = await container.evaluate(list => {
        const items = [...list.querySelectorAll('li')]
        const increments = items.map(el => el.classList.contains('cn-deferred-block')
          ? Number(getComputedStyle(el).counterIncrement.split(' ').at(-1)) : 1)
        return { count: items.length, last: list.start + increments.reduce((a, b) => a + b, 0) - 1 }
      })
      assert.ok(count < 240)
      assert.equal(last, 550)
    }
    await pane.evaluate(el => { el.scrollTop = el.scrollHeight / 2 })
    await page.waitForFunction(() => {
      const pane = document.querySelector('.cn-card-sheet .cn-composer-body')
      const { left, width, top, height } = pane.getBoundingClientRect()
      const middle = document.elementFromPoint(left + width / 2, top + height / 2)
      return middle.closest('li,tr,blockquote p')?.textContent.includes('条目')
    })
    assert.ok(await container.evaluate(el => el.isConnected), '补行时应保留原来的容器')
    const fraction = await pane.evaluate(el => el.scrollTop / el.scrollHeight)
    assert.ok(fraction > .45 && fraction < .55, '补行后滚动位置仍在中段')
    const writes = await dismissReader(page)
    assert.equal(writes.length, 1)
    const saved = writes[0].content
    assert.equal(saved.match(/条目/g)?.length, 520)
    assert.ok(saved.includes('条目 0 和相邻') && saved.includes('条目【改】 519 和相邻'))
    assert.equal(saved, content.replace('条目 519', '条目【改】 519'))
    if (kind === '清单') assert.equal(saved.match(/\[ \]/g)?.length, 520)
    if (kind === '编号列表') assert.ok(saved.startsWith('31. '))
  })
}

test('表格列对齐同步到远处行，跨单元格点击保留原文，竖线转义后能再次打开', async t => {
  const rows = longGroup('表格')
  rows.unshift('| 编号 | 内容 |', '| :---: | ---: |')
  const page = await indexedPage(t, { count: 2, documents: [{ content: rows.join('\n') }] })
  const sheet = await openReader(page)
  const pane = sheet.locator('.cn-composer-body')
  const heading = sheet.locator('.cn-reading th').last()
  await heading.waitFor()
  assert.equal(await heading.evaluate(el => el.style.textAlign), 'right')
  await heading.click()
  const editor = sheet.locator('.ProseMirror[contenteditable="true"]')
  await editor.locator('th').last().hover()
  const column = editor.locator('[data-role="col-drag-handle"]')
  await column.click()
  const bounds = await pane.boundingBox()
  const menu = await column.locator('.button-group').boundingBox()
  assert.ok(menu.y >= bounds.y && menu.y + menu.height <= bounds.y + bounds.height, '开篇表格的列菜单不能被标题遮住')
  await column.locator('button').nth(1).click()
  assert.equal(await editor.locator('td').nth(1).evaluate(el => el.style.textAlign), 'center')
  assert.ok(await editor.locator('tr.cn-deferred-block').count() > 0)
  assert.ok(await editor.locator('tr[hidden]').count() > 240)
  assert.equal(await editor.locator('tr').count(), 521)
  assert.ok(await editor.locator('tr:not([hidden])').count() < 180)
  await pane.evaluate(el => { el.scrollTop = el.scrollHeight })
  const tail = editor.locator('td p').filter({ hasText: '条目 519' })
  await page.mouse.click(...await characterPoint(tail, '条目 519', 2))
  assert.equal(await tail.evaluate(el => el.closest('td').style.textAlign), 'center')
  await page.keyboard.insertText('|')
  const writes = await dismissReader(page)
  const saved = writes.at(-1).content
  assert.equal(saved.match(/条目/g)?.length, 520)
  assert.ok(saved.includes('条目\\| 519 和相邻项目重复的正文。保留原来的编号和结构。'))
  await openReader(page)
  assert.equal(await heading.evaluate(el => el.style.textAlign), 'center')
  await page.waitForFunction(() => document.querySelector('.cn-card-sheet .cn-composer-body').scrollHeight > 12000)
  await pane.evaluate(el => { el.scrollTop = el.scrollHeight })
  await sheet.locator('.cn-reading td').filter({ hasText: '条目| 519 和相邻项目重复的正文' }).waitFor()
  assert.equal((await dismissReader(page)).length, writes.length)
})

test('点击长文末尾复选框只改该项，尚未挂载的其他章节不影响定位', async t => {
  const page = await indexedPage(t, { count: 4, documents: [{ content: readingChapters }] })
  const sheet = await openReader(page)
  await sheet.locator('.cn-reading-page').first().waitFor({ state: 'attached' })
  await sheet.locator('.cn-composer-body').evaluate(el => { el.scrollTop = el.scrollHeight })
  const last = sheet.locator('.cn-md-task').filter({ hasText: '事项第79篇' })
  assert.ok(await sheet.locator('.cn-md-task').count() < 80)
  await last.getByRole('checkbox').click()
  const writes = await dismissReader(page)
  assert.equal(writes.length, 1)
  assert.match(writes[0].content, /\[x\] 事项第79篇\s*$/)
  assert.equal(writes[0].content.match(/\[ \] 事项第/g)?.length, 79)
})

test('自动保存前撤销，保留原末尾换行、引用链接和旧图库，全部零写入', async t => {
  const documents = [
    { content: '原文' }, { content: '原文\n' },
    { content: '保留 [引用][r]\n\n[r]: https://example.org/doc' },
    { content: '旧图', images: ['/test/notes/.crow-note/assets/crow.png'] },
  ]
  const page = await indexedPage(t, { count: 8, documents })
  for (const [id, { images }] of documents.entries()) {
    const sheet = await openReader(page, id)
    if (images) await sheet.locator('.cn-reading img').waitFor()
    await editSheet(page)
    await page.keyboard.insertText('改')
    assert.match(await page.evaluate(() => localStorage.getItem('crow-note:drafts-v1:/test/notes')), /改/)
    await page.keyboard.press('Meta+z')
    assert.deepEqual(await dismissReader(page), [])
  }
  await page.waitForTimeout(500)
  assert.equal(await page.evaluate(() => window.catalogProbe.writes.length), 0)
})

for (const inFlight of [false, true]) {
  test('自动保存' + (inFlight ? '等待回执时' : '完成后') + '撤销再关闭，按新版本还原原文且只写两次', async t => {
    const content = '原文 [引用][r]\n\n[r]: https://example.org/doc'
    const page = await indexedPage(t, { count: 4, documents: [{ content }] })
    if (inFlight) await page.evaluate(() => {
      const api = window.__TAURI_INTERNALS__
      const invoke = api.invoke
      api.invoke = async (...args) => {
        const result = await invoke(...args)
        if (args[0] === 'save_note' && !window.releaseReceipt) await new Promise(resolve => { window.releaseReceipt = resolve })
        return result
      }
    })
    const sheet = await openReader(page)
    await editSheet(page)
    await page.keyboard.insertText('改')
    await page.waitForFunction(() => window.catalogProbe.writes.length === 1)
    if (!inFlight) await page.waitForFunction(() => !localStorage.getItem('crow-note:drafts-v1:/test/notes'))
    await page.keyboard.press('Meta+z')
    await page.mouse.click(45, 180)
    if (inFlight) {
      await page.waitForTimeout(200)
      assert.ok(await sheet.isVisible())
      assert.equal(await page.evaluate(() => window.catalogProbe.writes.length), 1)
      await page.evaluate(() => window.releaseReceipt())
    }
    await sheet.waitFor({ state: 'detached' })
    const writes = await page.evaluate(() => window.catalogProbe.writes)
    assert.equal(writes.length, 2)
    assert.match(writes[0].content, /^改原文/)
    assert.equal(writes[1].revision, 'saved1')
    assert.equal(writes[1].content, content)
    assert.equal(await page.evaluate(() => localStorage.getItem('crow-note:drafts-v1:/test/notes')), null)
  })
}

async function measureScroll({ drag = false, list = false, stride = 0, pauses = false }) {
  const pane = document.querySelector(list ? '.cn-index' : '.cn-main')
  const grid = pane.querySelector('.cn-masonry')
  const columns = list ? 1 : getComputedStyle(grid).gridTemplateColumns.split(' ').length
  const frame = () => new Promise(resolve => requestAnimationFrame(() => resolve(performance.now())))
  const times = []
  let blanks = 0
  let gaps = 0
  let stale = 0
  const seen = new WeakMap()
  let recycled = 0
  let maxCards = 0
  const steps = drag ? 90 : stride ? 500 : 180
  const before = drag || stride ? window.catalogProbe.batches.length : 0
  let reachedEnd = false
  let last = await frame()
  for (let i = 0; i < steps; i++) {
    if (drag) pane.scrollTop = pane.scrollHeight * ((i + 1) / steps)
    else if (pauses) {
      // Watch every transition from estimated heights to measured previews,
      // including the frames at rest before the next scroll gesture.
      if (i % 15 < 3) pane.scrollTop += i < steps / 2 ? 356 : -356
    }
    else pane.scrollTop += stride || (i < steps / 2 ? 96 : -96)
    const now = await frame()
    times.push(now - last)
    last = now
    const viewport = pane.getBoundingClientRect()
    const cards = [...pane.querySelectorAll('[data-note-id]')]
    maxCards = Math.max(maxCards, cards.length)
    const lanes = new Map()
    for (const card of cards) {
      const id = card.dataset.noteId
      if (seen.has(card) && seen.get(card) !== id) recycled++
      seen.set(card, id)
      const rect = card.getBoundingClientRect()
      if (rect.bottom <= viewport.top || rect.top >= viewport.bottom) continue
      if (!card.textContent.includes((list ? '笔记 ' : '原文 ') + id)) stale++
      const lane = lanes.get(rect.left) ?? []
      lane.push(rect)
      lanes.set(rect.left, lane)
    }
    if (!lanes.size) blanks++
    // The final row of a waterfall can be incomplete. Elsewhere every
    // column must reach both edges with no holes larger than a gutter.
    if (grid) {
      const bounds = grid.getBoundingClientRect()
      if (bounds.bottom > viewport.bottom + 540 && (lanes.size < columns || [...lanes.values()].some(lane => {
        lane.sort((a, b) => a.top - b.top)
        return lane[0].top > Math.max(bounds.top, viewport.top) + 18 ||
          lane.at(-1).bottom < viewport.bottom - 18 ||
          lane.some((rect, i) => i > 0 && rect.top - lane[i - 1].bottom > 18)
      }))) gaps++
    }
    if (stride && (stride > 0 ? pane.scrollHeight - pane.clientHeight - pane.scrollTop <= 1 : pane.scrollTop <= 1)) {
      reachedEnd = true
      break
    }
  }
  times.sort((a, b) => a - b)
  const reads = window.catalogProbe.batches.slice(before).flat()
  return { blanks, gaps, stale, recycled, maxCards, reads: reads.length, unique: new Set(reads).size,
    ...(stride && { reachedEnd, frames: times.length, visited: new Set(window.catalogProbe.batches.flat()).size }),
    p95: Math.round(times[Math.ceil(times.length * 0.95) - 1]), max: Math.round(times.at(-1)),
    over50: times.filter(time => time > 50).length }
}

async function traverseCatalog(t, page) {
  const client = process.env.CROW_UI_ENGINE === 'webkit' ? null : await page.context().newCDPSession(page)
  async function heapMiB() {
    if (!client) return
    await client.send('HeapProfiler.collectGarbage')
    const { usedSize } = await client.send('Runtime.getHeapUsage')
    return Math.round(usedSize / 1024 / 1024 * 10) / 10
  }
  if (client) t.diagnostic(JSON.stringify({ initialHeapMiB: await heapMiB() }))
  for (const stride of [356, -356]) {
    for (let segment = 0; segment < 10; segment++) {
      const metrics = await page.evaluate(measureScroll, { stride })
      t.diagnostic(JSON.stringify({ stride, ...metrics, heapMiB: await heapMiB() }))
      assert.equal(metrics.blanks, 0)
      assert.equal(metrics.gaps, 0)
      assert.equal(metrics.stale, 0)
      assert.ok(metrics.maxCards < 70)
      if (metrics.reachedEnd) break
    }
    const id = stride > 0 ? 9999 : 0
    const card = page.locator(`article[data-note-id="${id}"] .ProseMirror`)
    await card.filter({ hasText: '原文 ' + id }).waitFor()
    assert.ok(await card.evaluate(el => el.getBoundingClientRect().top < innerHeight && el.getBoundingClientRect().bottom > 0))
  }
}

test('万篇混合库连续滚动和回滑时保持可见内容，已读原文不会反复获取', async t => {
  const page = await indexedPage(t, { count: 10000 })
  await page.locator('article[data-note-id="0"] [role="checkbox"]').waitFor()
  const metrics = await page.evaluate(measureScroll, {})
  t.diagnostic(JSON.stringify(metrics))
  assert.equal(metrics.blanks, 0)
  assert.equal(metrics.gaps, 0)
  assert.equal(metrics.stale, 0)
  assert.ok(metrics.recycled > 0)
  assert.ok(metrics.maxCards < 70)
  assert.ok(metrics.reads > 55 && metrics.reads < 200)
  assert.equal(metrics.reads, metrics.unique)
  await page.locator('article[data-note-id="0"] [role="checkbox"]').waitFor()
  if (process.env.CROW_PERF_DEEP === '1') await traverseCatalog(t, page)
})

test('万篇库反复停下再滚动，摘要换成排版正文时每一列仍铺满视口', async t => {
  const page = await indexedPage(t, { count: 10000 })
  await page.locator('article[data-note-id="0"] [role="checkbox"]').waitFor()
  const metrics = await page.evaluate(measureScroll, { pauses: true })
  t.diagnostic(JSON.stringify(metrics))
  assert.equal(metrics.blanks, 0)
  assert.equal(metrics.gaps, 0)
  assert.equal(metrics.stale, 0)
  assert.ok(metrics.maxCards < 70)
  assert.ok(metrics.reads > 40 && metrics.reads === metrics.unique)
  await page.locator('article[data-note-id="0"] [role="checkbox"]').waitFor()
})

async function sampleJumps({ list = false, crossSections = false }) {
  const pane = document.querySelector(list ? '.cn-index' : '.cn-main')
  const grid = pane.querySelector(list ? '.cn-index-rows' : '.cn-masonry')
  const layer = pane.querySelector('.cn-scroll-window')
  const samples = []
  function sample() {
    const view = pane.getBoundingClientRect()
    const x = grid.getBoundingClientRect().left + 100
    return [.1, .5, .9].map(fraction => {
      const y = view.top + pane.clientHeight * fraction
      // A sample can land in the 12–16px gutter between cards.
      for (const dy of [0, 18, -18]) {
        const card = document.elementFromPoint(x, y + dy)?.closest('[data-note-id]')
        if (card && card.textContent.includes((list ? '笔记 ' : '原文 ') + card.dataset.noteId)) return Number(card.dataset.noteId)
      }
      return null
    })
  }
  for (const fraction of crossSections ? [.3, 0] : [.3, .75, .15, .9, .48]) {
    const before = layer.getBoundingClientRect().top
    pane.scrollTop = pane.scrollHeight * fraction
    // WebKit may only have pixels for the previous visible area. Checking
    // the DOM alone misses a frame of empty tiles on a fast reversal.
    const shift = Math.abs(layer.getBoundingClientRect().top - before)
    const pending = sample()
    await new Promise(requestAnimationFrame)
    samples.push({ fraction, shift, pending, rendered: sample(), overflow: pane.scrollWidth - pane.clientWidth })
  }
  if (crossSections) return samples
  // Below the threshold for replacing rows, the same row must still move
  // by the entire scroll delta. Check both directions across the paint edge.
  const row = grid.querySelector('[data-note-id="' + samples.at(-1).rendered[1] + '"]')
  const position = () => row.getBoundingClientRect().top - grid.getBoundingClientRect().top
  const start = position()
  for (const delta of [15, 42, 31, -65, -49, 26]) {
    pane.scrollTop += delta
    await new Promise(requestAnimationFrame)
    if (!row.isConnected || Math.abs(position() - start) > 1) throw new Error('滚动位置与界面不一致')
  }
  return samples
}

test('单张固定笔记收起再展开，后面的网格位置和可滚动高度同步恢复', async t => {
  // Settle the whole second section before comparing total heights. A new
  // row of estimates turning into measured cards also changes scrollHeight.
  const page = await indexedPage(t, { count: 5, documents: [{ pinned: true }] })
  await page.setViewportSize({ width: 1340, height: 861 })
  const card = page.locator('article[data-note-id="0"] [role="checkbox"]')
  await card.waitFor()
  await page.locator('article[data-note-id="4"] .ProseMirror').waitFor()
  await page.waitForFunction(() => {
    const sections = document.querySelector('.cn-card-sections')
    return sections.querySelectorAll('article .ProseMirror').length === 5 &&
      sections.offsetHeight === document.querySelector('.cn-notes-container').clientHeight
  })
  const geometry = () => {
    const first = document.querySelector('article[data-note-id="1"]')
    const pane = document.querySelector('.cn-main')
    return { y: first.getBoundingClientRect().top, height: pane.scrollHeight, top: pane.scrollTop }
  }
  const before = await page.evaluate(geometry)
  await page.locator('.cn-pin-fold').click()
  const open = page.locator('.cn-pin-open')
  await open.waitFor()
  await page.waitForFunction(height => document.querySelector('.cn-main').scrollHeight < height, before.height)
  const folded = await page.evaluate(geometry)
  assert.ok(before.y - folded.y > 300)
  assert.ok(Math.abs((before.y - folded.y) - (before.height - folded.height)) <= 1)
  await open.click()
  await card.waitFor()
  await page.waitForFunction(height => document.querySelector('.cn-main').scrollHeight === height, before.height)
  assert.deepEqual(await page.evaluate(geometry), before)
  assert.deepEqual(await page.evaluate(() => window.catalogProbe.writes), [])
})

test('向上回滑后立即按住一张卡片，松开仍能一次打开该篇', async t => {
  const page = await indexedPage(t, { count: 200 })
  const pane = page.locator('.cn-main')
  await pane.locator('article[data-note-id="0"] .ProseMirror').waitFor()
  await pane.evaluate(el => { el.scrollTop = el.scrollHeight })
  const last = pane.locator('article[data-note-id="199"]')
  await last.locator('.ProseMirror').waitFor()
  const [x, y] = await last.locator('.cn-card-title').evaluate(async el => {
    const pane = el.closest('.cn-main')
    pane.scrollTop -= pane.clientHeight / 2
    await new Promise(requestAnimationFrame)
    const rect = el.getBoundingClientRect()
    return [rect.left + rect.width / 2, rect.top + rect.height / 2]
  })
  // Hold across the transition from excerpts to previews. Re-inserting
  // the pressed element cancels WebKit's native click even at the same x/y.
  await page.mouse.click(x, y, { delay: 100 })
  const sheet = await readingSheet(page)
  assert.equal(await sheet.getAttribute('aria-label'), '笔记 199')
  assert.deepEqual(await dismissReader(page), [])
})

for (const pins of [2, 24]) {
  test('万篇库有 ' + pins + ' 篇置顶时首次滚动跨分区再回顶，输入框以外仍有卡片', async t => {
    const page = await indexedPage(t, { count: 10000, documents: Array(pins).fill({ pinned: true }) })
    await page.setViewportSize({ width: 1340, height: 861 })
    await page.locator('article[data-note-id="0"] [role="checkbox"]').waitFor()
    assert.equal(await page.locator('.cn-masonry').count(), 2)
    assert.equal(await page.locator('.cn-main .cn-scroll-window').count(), 1)
    const results = await page.evaluate(sampleJumps, { crossSections: true })
    for (const { fraction, shift, pending, rendered, overflow } of results) {
      assert.ok(shift <= 33, JSON.stringify(results))
      assert.ok(pending.every(id => id !== null && (fraction ? id === 0 : Math.abs(id - 3000) < 40)), JSON.stringify(results))
      assert.ok(rendered.every(id => id !== null && Math.abs(id - fraction * 10000) < 40), JSON.stringify(results))
      assert.equal(overflow, 0)
    }
    assert.equal(results[1].rendered[0], 0)
  })
}

for (const list of [false, true]) {
  test('万篇' + (list ? '目录' : '网格') + '一帧内连续跳到首尾时，焦点和屏幕一起到达最后一篇', async t => {
    const page = await indexedPage(t, { count: 10000, mode: list ? 'split' : 'grid' })
    const pane = page.locator(list ? '.cn-index' : '.cn-main')
    await pane.locator(list ? '.cn-entry-content' : '.cn-card').first().focus()
    await page.keyboard.press('End')
    const last = pane.locator(list ? '[data-note-id="9999"] .cn-entry-content:focus' : '.cn-card[data-note-id="9999"]:focus')
    await last.waitFor()
    await page.waitForFunction(() => document.activeElement.getBoundingClientRect().bottom <= innerHeight)
    const ids = await pane.evaluate(async el => {
      const ids = []
      const jump = async key => {
        document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key, code: key, bubbles: true, cancelable: true }))
        await Promise.resolve()
        ids.push(document.activeElement.closest('[data-note-id]')?.dataset.noteId)
      }
      const checkDestination = async () => {
        for (let i = 0; i < 8; i++) {
          await new Promise(requestAnimationFrame)
          const box = document.activeElement.getBoundingClientRect()
          const viewport = el.getBoundingClientRect()
          if (box.top < viewport.top - 1 || box.bottom > viewport.bottom + 1) throw new Error('焦点仍在屏外 ' + box.top)
        }
      }
      // Both focus changes must commit before the first scroll event.
      await jump('Home')
      await jump('End')
      await checkDestination()
      el.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: -3000 }))
      el.scrollTop -= 3000
      for (let i = 0; i < 12; i++) await new Promise(requestAnimationFrame)
      if (document.activeElement.getBoundingClientRect().top < el.getBoundingClientRect().bottom) {
        throw new Error('手动滚动后又被焦点拉回')
      }
      await jump('End')
      await checkDestination()
      return ids
    })
    assert.deepEqual(ids, ['0', '9999', '9999'])
    await last.waitFor()
  })

  test('万篇' + (list ? '目录' : '网格') + '跨屏跳转，滚动通知到达前仍有内容，下一帧显示目的位置', async t => {
    const page = await indexedPage(t, { count: 10000, mode: list ? 'split' : 'grid' })
    await page.locator((list ? '.cn-reader' : 'article[data-note-id="0"]') + ' .ProseMirror p').first().waitFor()
    const results = await page.evaluate(sampleJumps, { list })
    for (const { fraction, shift, pending, rendered, overflow } of results) {
      assert.ok(shift <= 33, JSON.stringify(results))
      assert.ok(pending.every(id => id !== null), JSON.stringify(results))
      assert.ok(rendered.every(id => id !== null && Math.abs(id - fraction * 10000) < 40), JSON.stringify(results))
      assert.equal(overflow, 0)
    }
  })

  test('万篇混合库拖动' + (list ? '目录' : '卡片') + '滚动条，逐帧有真内容且只读取停下处的正文', async t => {
    const page = await indexedPage(t, { count: 10000, mode: list ? 'split' : 'grid' })
    await page.locator((list ? '.cn-reader' : 'article[data-note-id="0"]') + ' .ProseMirror p').first().waitFor()
    const metrics = await page.evaluate(measureScroll, { drag: true, list })
    t.diagnostic(JSON.stringify(metrics))
    assert.equal(metrics.blanks, 0)
    assert.equal(metrics.gaps, 0)
    assert.equal(metrics.stale, 0)
    if (!list) assert.ok(metrics.recycled > 1000)
    assert.ok(metrics.maxCards < 70)
    assert.ok(metrics.reads < 70, '拖过的近万篇不应逐页取正文')
    const last = page.locator('[data-note-id="9999"]')
    if (!list) await last.locator('.ProseMirror p').first().waitFor()
    await last.locator(list ? '.cn-entry-content' : '.cn-card-title').click()
    const document = page.locator((list ? '.cn-reader' : '.cn-card-sheet') + ' .ProseMirror')
    await document.filter({ hasText: '罕见词 文末 9999' }).waitFor()
    assert.equal(await page.evaluate(() => window.catalogProbe.writes.length), 0)
  })
}

test('一万篇目录按视口分批读取，首尾可打开，勾选、改标签和关闭不截断原件或重读全库', async t => {
  const page = await indexedPage(t, { count: 10000, warm: true })
  const first = page.locator('article[data-note-id="0"]')
  const task = first.getByRole('checkbox')
  await task.waitFor()
  await page.waitForFunction(() => window.catalogProbe.loads.length === 2)
  const { batches, loads } = await page.evaluate(() => window.catalogProbe)
  assert.deepEqual(loads, [false, true])
  assert.ok(batches.length && batches.every(batch => batch.length <= 16))
  assert.ok(batches.flat().length < 80)
  assert.ok(!batches.flat().includes(9999))
  await task.focus()
  await page.keyboard.press('Space')
  await first.locator('[role="checkbox"][aria-checked="true"]').waitFor()
  assert.ok(await task.evaluate(el => el === document.activeElement))
  await first.hover()
  await first.getByRole('button', { name: '更多' }).click()
  await first.getByRole('menuitem', { name: '标签' }).click()
  await page.getByRole('checkbox', { name: '测试' }).click()
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => window.catalogProbe.writes.length === 2)
  const [checked, labeled] = await page.evaluate(() => window.catalogProbe.writes)
  assert.equal(checked.content.length, 36000)
  assert.match(checked.content, /- \[x\] 任务/)
  assert.match(checked.content, /文末 0$/)
  assert.equal(labeled.content, checked.content)
  assert.equal(labeled.revision, 'saved1')
  assert.deepEqual(labeled.labels, ['测试'])
  assert.ok(!('excerpt' in labeled))
  await first.focus()
  await page.keyboard.press('End')
  await page.waitForFunction(() => document.activeElement.dataset.noteId === '9999')
  await page.keyboard.press('Enter')
  await page.locator('.cn-card-sheet .ProseMirror').getByText('罕见词 文末 9999').waitFor({ state: 'attached' })
  await page.keyboard.press('Escape')
  await page.locator('.cn-card-sheet').waitFor({ state: 'detached' })
  const result = await page.evaluate(() => window.catalogProbe)
  assert.equal(result.writes.length, 2)
  assert.equal(result.loads.length, 2)
  assert.deepEqual([...new Set(result.refreshed.flat())], [0])
  assert.ok(result.batches.flat().length < 140)
})

test('无云端连接时文件通知更新单篇，正在搜索时勾选只重算该篇', async t => {
  const page = await indexedPage(t, { count: 100 })
  const first = page.locator('article[data-note-id="0"]')
  await first.getByRole('checkbox').waitFor()
  await page.evaluate(() => window.catalogProbe.edit(0, '- [ ] 新任务\n\n最后一段'))
  await first.getByText('最后一段').waitFor()
  await page.locator('#cn-global-search-input').fill('新任务')
  await page.waitForFunction(() => document.querySelectorAll('article[data-note-id]').length === 1)
  await first.getByRole('checkbox').click()
  await first.locator('[role="checkbox"][aria-checked="true"]').waitFor()
  await page.waitForFunction(() => window.catalogProbe.refreshed.length === 2)
  await page.waitForTimeout(120)
  const { searches, refreshed, loads, writes } = await page.evaluate(() => window.catalogProbe)
  assert.deepEqual(loads, [false])
  assert.deepEqual(refreshed, [[0], [0]])
  assert.deepEqual(searches, ['新任务'])
  assert.equal(writes[0].revision, 'external1')
  assert.equal(writes[0].content, '- [x] 新任务\n\n最后一段')
  assert.equal(await first.getByRole('checkbox').getAttribute('aria-checked'), 'true')
})

test('索引搜索命中文末，迟到结果不能覆盖新关键词，清单过滤排除代码示例', async t => {
  const page = await indexedPage(t, { count: 45 })
  const search = page.locator('#cn-global-search-input')
  await search.fill('示例')
  await page.waitForFunction(() => window.catalogProbe.searches.includes('示例'))
  await search.fill('罕')
  const end = page.locator('article[data-note-id="44"]')
  await end.waitFor()
  await page.waitForTimeout(550)
  assert.deepEqual(await page.locator('article[data-note-id]').evaluateAll(items => items.map(el => el.dataset.noteId)), ['44'])
  await search.fill('')
  await page.getByRole('button', { name: '筛选', exact: true }).click()
  await page.getByRole('button', { name: '清单', exact: true }).click()
  await page.waitForFunction(() => document.querySelectorAll('article[data-note-id]').length === 1 &&
    document.querySelector('article[data-note-id="0"] [role="checkbox"]'))
  assert.equal(await page.locator('article[data-note-id="1"]').count(), 0)
})

test('三栏目录只读当前一篇，慢读取和读取失败都不会把旧内容写入新文档', async t => {
  const page = await indexedPage(t, { count: 10000, mode: 'split', delay: 240 })
  await page.waitForFunction(() => window.catalogProbe.batches.length > 0)
  await page.locator('.cn-entry[data-note-id="2"] .cn-entry-content').click()
  await page.locator('.cn-reader .ProseMirror').getByText('原文 2', { exact: true }).waitFor()
  const batches = await page.evaluate(() => window.catalogProbe.batches)
  assert.deepEqual(batches, [[0], [2]])
  await page.evaluate(() => { window.catalogProbe.unreadable = 3 })
  await page.locator('.cn-entry[data-note-id="3"] .cn-entry-content').click()
  await page.getByText('原件已变化，请刷新后核对').waitFor()
  assert.equal(await page.locator('.cn-reader .ProseMirror').count(), 0)
  assert.equal(await page.evaluate(() => window.catalogProbe.writes.length), 0)
})

test('在万篇目录里移动一次只写相邻两篇，写入和后续按路径刷新均保留完整正文', async t => {
  const page = await indexedPage(t, { count: 10000 })
  const card = page.locator('article[data-note-id="2"]')
  await card.focus()
  await page.keyboard.press('Shift+j')
  await page.waitForFunction(() => window.catalogProbe.refreshed.length > 0)
  const { writes, refreshed, loads } = await page.evaluate(() => window.catalogProbe)
  assert.deepEqual(writes.map(note => note.id).sort(), ['2', '3'])
  assert.deepEqual(refreshed.flat().sort(), [2, 3])
  assert.deepEqual(loads, [false])
  for (const note of writes) {
    assert.equal(note.content.length, 10000)
    assert.ok(note.content.endsWith('文末 ' + note.id))
    assert.equal(note.order, note.id === '2' ? 3 : 2)
  }
  assert.deepEqual(await page.locator('article[data-note-id]').evaluateAll(items =>
    items.slice(0, 5).map(element => element.dataset.noteId)), ['0', '1', '3', '2', '4'])
})

test('无标题长模板用末尾差异命名和排序，只为无法区分的摘要补读原文', async t => {
  const prefix = '每周读书笔记'.repeat(70)
  const documents = [ { title: '', content: '普通短句' }, ...['Z', 'A'].map(end => ({ title: '', content: prefix + end })),
    { title: '', content: '独立的标题' + '字'.repeat(4000) } ]
  const page = await indexedPage(t, { mode: 'split', count: 10000, documents })
  const titles = page.locator('.cn-entry-content span')
  await page.getByText('每周读书…Z', { exact: true }).first().waitFor()
  assert.deepEqual((await titles.allTextContents()).slice(0, 4), ['普通短句...', '每周读书…Z', '每周读书…A', '独立的标题...'])
  assert.deepEqual(await page.evaluate(() => window.catalogProbe.batches.flat().sort()), [0, 1, 2])
  await page.getByRole('button', { name: '排序', exact: true }).click()
  await page.getByRole('button', { name: '标题升序' }).click()
  await page.locator('.cn-entry[data-note-id="0"] .cn-entry-content').focus()
  await page.keyboard.press('End')
  await page.waitForFunction(() => {
    const rows = [...document.querySelectorAll('.cn-entry')].map(row => row.dataset.noteId)
    return rows.includes('1') && rows.includes('2') && rows.indexOf('2') < rows.indexOf('1')
  })
  assert.ok(await page.evaluate(() => window.catalogProbe.batches.flat().length < 6))
})

test('长文连续输入和单次提交得到逐字一致的 Markdown，保留未编辑段落和中英文标点', async t => {
  const content = ['第一行 **粗体** *斜体* <u>下划线</u> [链接](https://example.test)',
    sample, '重复段落\n\n'.repeat(850), '文末 🐦'].join('\n\n')
  async function edit(chunks) {
    const page = await open(t, { mode: 'grid', content })
    await page.locator('article[data-note-id="0"] .cn-card-title').click()
    await editSheet(page)
    const editor = page.locator('.cn-card-sheet .ProseMirror')
    await editor.locator('p').first().waitFor()
    await editor.evaluate(el => {
      el.focus()
      const p = el.querySelector('p')
      getSelection().collapse(p.firstChild, 1)
    })
    for (const chunk of chunks) await page.keyboard.insertText(chunk)
    await page.keyboard.press('Escape')
    await page.locator('.cn-card-sheet').waitFor({ state: 'detached' })
    return (await storedNote(page)).content
  }
  const chunks = ['大', '段', '文字🐦', '*', '字', '_', ' ', '标点']
  const single = await edit([chunks.join('')])
  const continuous = await edit(chunks)
  assert.equal(continuous, single)
  assert.ok(continuous.startsWith('第大段文字🐦'))
  assert.equal(continuous.split('重复段落').length - 1, 850)
  assert.match(continuous, /<u>下划线<\/u>/)
  assert.match(continuous, /文末 🐦\s*$/)
})

test('长文旧保存回执晚到时只恢复已确认的新输入，独立副本不依赖原件也不重复导入', async t => {
  const content = ['起点', sample, '一段内容'.repeat(9000), '末尾🐦'].join('\n\n')
  const page = await open(t, { content, first: { revision: 'v1' } })
  await nativeWorkspace(page)
  await page.evaluate(() => {
    window.hold = []
    window.save = payload => new Promise(resolve => {
      window.hold.push(() => resolve({ ...payload, revision: 'v2', fileName: '0.md', updatedAt: 2 }))
    })
    window.backups = () => Object.fromEntries(Object.entries(localStorage).filter(([key]) => key.startsWith('crow-note:draft')))
  })
  const paragraph = page.locator('.cn-reader .ProseMirror p').first()
  await paragraph.evaluate(el => {
    el.closest('.ProseMirror').focus()
    getSelection().collapse(el.firstChild, 0)
  })
  await page.keyboard.insertText('先存。')
  await page.keyboard.press('Meta+s')
  await page.waitForFunction(() => window.hold.length === 1)
  const full = await page.evaluate(() => window.backups())
  const key = 'crow-note:drafts-v1:/local/Crow Note'
  assert.match(JSON.parse(full[key])[0].content, /^先存。起点/)
  await page.keyboard.insertText('后续。')
  const updated = await page.evaluate(() => window.backups())
  assert.equal(updated[key], full[key])
  const id = Object.keys(updated).find(name => name.startsWith('crow-note:draft-edits-v1:'))
  assert.ok(id)
  assert.ok(updated[id].length < 300)
  await page.evaluate(() => window.hold.shift()())
  await page.waitForFunction(() => window.hold.length === 0)
  const commit = await startComposition(page, 'yu tian')
  assert.deepEqual(await page.evaluate(() => window.backups()), updated)
  await commit('雨天')
  await page.keyboard.insertText('🌿')
  const captured = await page.evaluate(() => window.backups())
  assert.equal(captured[key], full[key])
  assert.ok(!captured[id].includes('yu tian'))

  // Use the exact backup at this moment. Pagehide in the original context
  // must not get a chance to rescue the simulated process exit.
  const fresh = await open(t, { content: '## Prerequisites\n\n磁盘原件已被修改' })
  await fresh.evaluate(records => {
    for (const [name, value] of Object.entries(records)) localStorage.setItem(name, value)
  }, captured)
  await fresh.reload()
  await fresh.waitForFunction(() => !Object.keys(localStorage).some(k => k.startsWith('crow-note:draft')))
  const documents = () => fresh.evaluate(() => JSON.parse(localStorage.getItem('crow-note:browser-workspace-v1')).notes)
  const notes = await documents()
  assert.equal(notes.length, 3)
  const restored = notes.find(note => note.id === JSON.parse(full[key])[0].recoveryId)
  assert.match(restored.content, /^先存。后续。雨天🌿起点/)
  assert.match(restored.content, /末尾🐦\s*$/)
  assert.equal(restored.content.split('一段内容').length - 1, 9000)
  assert.equal(notes.find(note => note.id === '0').content, '## Prerequisites\n\n磁盘原件已被修改')
  await fresh.reload()
  await fresh.getByRole('heading', { name: 'Prerequisites' }).first().waitFor()
  assert.deepEqual(await documents(), notes)
})

test('外部原件改动导致写入失败时，后台刷新等待用户离开，当前输入和恢复记录都保留', async t => {
  const page = await indexedPage(t, { count: 5, mode: 'split' })
  const heading = page.locator('.cn-reader .ProseMirror h2').first()
  await heading.waitFor()
  await heading.evaluate(el => {
    el.closest('.ProseMirror').focus()
    getSelection().collapse(el.firstChild, 0)
  })
  await page.keyboard.insertText('本地修改')
  await page.evaluate(() => window.catalogProbe.edit(0, '外部原件'))
  await page.keyboard.press('Meta+s')
  await page.getByRole('button', { name: '未写入 · 本机已备份' }).waitFor()
  await page.waitForTimeout(350)
  assert.match(await heading.innerText(), /^本地修改/)
  assert.deepEqual(await page.evaluate(() => window.catalogProbe.refreshed), [])
  await page.locator('.cn-entry[data-note-id="1"] .cn-entry-content').click()
  await page.waitForFunction(() => window.catalogProbe.refreshed.length > 0)
  const backup = await page.evaluate(() => JSON.parse(localStorage.getItem('crow-note:drafts-v1:/test/notes')))
  assert.equal(backup.length, 1)
  assert.match(backup[0].content, /本地修改/)
  await page.locator('.cn-entry[data-note-id="0"] .cn-entry-content').click()
  await page.locator('.cn-reader .ProseMirror').getByText('外部原件').waitFor()
  assert.equal(await page.evaluate(() => window.catalogProbe.writes.length), 0)
})

function holdFirstDocument(type = 'read') {
  const post = Worker.prototype.postMessage
  window.requestedDocuments = []
  Worker.prototype.postMessage = function (message, ...args) {
    if (message?.type === type) {
      window.requestedDocuments.push(message.content.split('\n', 1)[0])
      if (window.requestedDocuments.length === 1) {
        window.releaseDocument = () => post.call(this, message, ...args)
        return
      }
    }
    post.call(this, message, ...args)
  }
}

test('长清单从卡片预览切到全文时，纸张和第一行都留在原处', async t => {
  const content = Array.from({ length: 1000 }, (_, i) => '- 一段文字 ' + i + ' 重复测试。').join('\n')
  const page = await indexedPage(t, { count: 4, documents: [{ content }] })
  await page.addInitScript(holdFirstDocument)
  await page.reload()
  await page.locator('article[data-note-id="0"] .ProseMirror').waitFor()
  const sheet = await openReader(page)
  await page.waitForFunction(() => !!window.releaseDocument)
  const dimensions = () => sheet.evaluate(el => {
    const { top, height } = el.getBoundingClientRect()
    const line = el.querySelector('.cn-reading [data-block="0"]').getBoundingClientRect()
    return [top, height, line.top, line.left]
  })
  assert.equal(await sheet.locator('.cn-reading').getAttribute('aria-busy'), 'true')
  const before = await dimensions()
  await page.evaluate(() => window.releaseDocument())
  await sheet.locator('.cn-reading-page').first().waitFor()
  assert.deepEqual(await dimensions(), before)
  assert.ok(await sheet.locator('.cn-composer-body').evaluate(el => el.scrollHeight > 20000))
  assert.deepEqual(await dismissReader(page), [])
})

for (const action of ['切换任务', '全选替换', '插入链接']) {
  test('阅读长文时' + action + '，编辑器加载期间的操作按顺序生效', async t => {
    const content = '起始文字\n\n' + readingChapters
    const page = await indexedPage(t, { count: 4, documents: [{ content }] })
    await page.evaluate(holdFirstDocument, 'open')
    const sheet = await openReader(page)
    if (action === '插入链接') {
      await sheet.getByLabel('更多', { exact: true }).click()
      await sheet.getByText('显示格式栏').click()
      const toolbar = sheet.getByRole('toolbar', { name: '格式设置' })
      if (!await toolbar.locator('[data-tool="link"]').count()) await toolbar.getByLabel('更多格式').click()
      await toolbar.getByLabel('插入链接', { exact: true }).click()
    } else {
      await page.keyboard.press(action === '切换任务' ? 'ControlOrMeta+Shift+8' : 'ControlOrMeta+a')
      if (action === '全选替换') await page.keyboard.insertText('只留新正文')
    }
    await page.waitForFunction(() => !!window.releaseDocument)
    if (action !== '插入链接') await page.mouse.click(45, 180)
    await page.evaluate(() => window.releaseDocument())
    if (action === '插入链接') {
      await page.getByLabel('链接地址').waitFor()
      await page.keyboard.press('Escape')
      assert.deepEqual(await dismissReader(page), [])
      return
    }
    await sheet.waitFor({ state: 'detached' })
    const writes = await page.evaluate(() => window.catalogProbe.writes)
    assert.equal(writes.length, 1)
    if (action === '全选替换') assert.ok(writes[0].content.trimEnd() === '只留新正文')
    else {
      assert.equal(writes[0].content.split('\n', 1)[0], '* [ ] 起始文字')
      assert.ok(writes[0].content.trimEnd().endsWith('事项第79篇'))
    }
  })
}

test('阅读中外部换版，等新正文到达再编辑，保存的版本号与正文严格对应', async t => {
  const page = await indexedPage(t, { count: 5, documents: [{ content: '旧版正文' }] })
  const sheet = await openReader(page)
  const replacement = '外部新正文\n\n' + readingChapters
  await page.evaluate(content => {
    window.catalogProbe.delay = 270
    window.catalogProbe.edit(0, content)
  }, replacement)
  await page.waitForFunction(() => window.catalogProbe.refreshed.length === 1)
  assert.equal(await sheet.locator('.cn-reading p').first().textContent(), '旧版正文')
  const line = sheet.locator('.cn-reading .ProseMirror p').filter({ hasText: '外部新正文' })
  await line.waitFor()
  await page.mouse.click(...await characterPoint(line, '外部新正文', 2))
  await page.keyboard.insertText('【新】')
  const writes = await dismissReader(page)
  assert.equal(writes.length, 1)
  assert.equal(writes[0].revision, 'external1')
  assert.equal(writes[0].content, '外部【新】新正文\n\n' + readingChapters)
})

test('定位期间外部换版，拒绝插到错误段落，关闭时保留首字并允许另存副本', async t => {
  const page = await indexedPage(t, { count: 4, documents: [{ content: '旧版正文\n\n' + readingChapters }] })
  await page.evaluate(holdFirstDocument, 'open')
  const sheet = await openReader(page)
  await sheet.locator('.cn-reading-page').first().waitFor({ state: 'attached' })
  assert.deepEqual(await page.evaluate(() => window.requestedDocuments), [])
  await page.mouse.click(...await characterPoint(sheet.locator('.cn-reading p').first(), '旧版正文', 2))
  await page.waitForFunction(() => !!window.releaseDocument)
  await page.evaluate(() => window.catalogProbe.edit(0, '外部替换的正文'))
  await sheet.locator('.cn-reading').getByText('外部替换的正文').waitFor()
  await page.keyboard.insertText('未插入的首字')
  await page.mouse.click(45, 180)
  await page.evaluate(() => window.releaseDocument())
  await sheet.getByRole('alert').filter({ hasText: '无法定位' }).waitFor()
  assert.equal(await sheet.locator('.cn-opening-input').inputValue(), '未插入的首字')
  await page.keyboard.press('Escape')
  assert.equal(await page.evaluate(() => window.catalogProbe.writes.length), 0)
  await sheet.getByRole('button', { name: '另存副本' }).click()
  await sheet.waitFor({ state: 'detached' })
  const writes = await page.evaluate(() => window.catalogProbe.writes)
  assert.equal(writes.length, 1)
  assert.equal(writes[0].path, undefined)
  assert.equal(writes[0].content, '未插入的首字')
  assert.equal(await page.evaluate(() => localStorage.getItem('crow-note:drafts-v1:/test/notes')), null)
})

test('连续按下不同卡片后只预读最后一篇，已点开的长文不等待中间文章', async t => {
  const page = await indexedPage(t, { count: 8 })
  await page.addInitScript(holdFirstDocument)
  await page.reload()
  await page.locator('article[data-note-id="3"] .ProseMirror').waitFor()
  const press = id => page.locator(`article[data-note-id="${id}"] .cn-card-title`).dispatchEvent('pointerdown', { button: 0 })
  await press(0)
  await page.waitForFunction(() => !!window.releaseDocument)
  await press(1)
  await press(2)
  await page.locator('article[data-note-id="3"] .cn-card-title').click()
  await readingSheet(page)
  await page.evaluate(() => window.releaseDocument())
  await page.locator('.cn-card-sheet .cn-composer-body').evaluate(el => { el.scrollTop = el.scrollHeight })
  await page.locator('.cn-card-sheet .ProseMirror').filter({ hasText: '文末 3' }).waitFor()
  assert.deepEqual(await page.evaluate(() => window.requestedDocuments), ['## 原文 0', '## 原文 3'])
})

async function delayedOpening(t) {
  const page = await open(t, { mode: 'grid', content: sample + '\n\n' + '长文'.repeat(4000) + '全文末' })
  await page.addInitScript(holdFirstDocument)
  await page.reload()
  await page.locator('article[data-note-id="0"] .cn-card-title').click()
  await page.waitForFunction(() => !!window.releaseDocument)
  await page.locator('.cn-card-sheet .cn-opening-input:focus').waitFor({ state: 'attached' })
  await page.locator('.cn-card-sheet .cn-reading').waitFor()
  assert.equal(await page.locator('.cn-card-sheet [contenteditable=true]').count(), 0)
  return page
}

test('解析长文期间立即打字再关闭，首行不丢字且只插入一次', async t => {
  const page = await delayedOpening(t)
  await page.keyboard.insertText('立即输入')
  await page.keyboard.press('Escape')
  await page.waitForTimeout(220)
  assert.equal(await page.locator('.cn-card-sheet').count(), 1)
  await page.evaluate(() => window.releaseDocument())
  await page.locator('.cn-card-sheet').waitFor({ state: 'detached' })
  const { content } = await storedNote(page)
  assert.match(content, /^## 立即输入Prerequisites/)
  assert.equal(content.split('立即输入').length, 2)
  assert.match(content, /全文末\s*$/)
})

test('解析长文期间多行粘贴并立即关闭，保留换行、原首行和末尾', async t => {
  const page = await delayedOpening(t)
  await page.keyboard.insertText('第一行\n第二行')
  await page.keyboard.press('Escape')
  await page.evaluate(() => window.releaseDocument())
  await page.locator('.cn-card-sheet').waitFor({ state: 'detached' })
  const { content } = await storedNote(page)
  assert.match(content, /第一行[^\n]*\n[^]*第二行[^]*Prerequisites/)
  assert.equal(content.split('第一行').length, 2)
  assert.match(content, /全文末\s*$/)
})

test('解析未结束就开始中文组词，载入后保留候选焦点并只保存已确认的字符', async t => {
  const page = await delayedOpening(t)
  const commit = await startComposition(page, 'zao')
  await page.evaluate(() => window.releaseDocument())
  await page.waitForTimeout(250)
  assert.equal(await page.evaluate(() => document.activeElement.value), 'zao')
  assert.equal(await page.evaluate(() => localStorage.getItem('crow-note:drafts-v1:/local/Crow Note')), null)
  await commit('早安')
  await page.locator('.cn-card-sheet .ProseMirror:focus').waitFor()
  await page.keyboard.insertText('！')
  await page.keyboard.press('Escape')
  await page.locator('.cn-card-sheet').waitFor({ state: 'detached' })
  assert.match((await storedNote(page)).content, /^## 早安！Prerequisites/)
})

test('长文没有待提交输入时允许直接关闭，迟到的解析不抢回焦点或写入', async t => {
  const page = await delayedOpening(t)
  await page.keyboard.press('Escape')
  await page.locator('.cn-card-sheet').waitFor({ state: 'detached' })
  await page.locator('#cn-global-search-input').focus()
  await page.evaluate(() => window.releaseDocument())
  await page.waitForTimeout(200)
  assert.equal((await storedNote(page)).updatedAt, 1)
  assert.equal(await page.evaluate(() => document.activeElement.id), 'cn-global-search-input')
})

const codeArticle = sample + '\n\n' + '段落'.repeat(2500) + '\n\n~~~go\nfunc main(){}\n~~~'

test('单个超长代码块只创建视口附近的行，仍能完整复制且编辑最后一行', async t => {
  const code = 'fmt.Println(42)\n'.repeat(2249) + 'finish()'
  const page = await open(t, { mode: 'grid', content: '## Prerequisites\n\n~~~go\n' + code + '\n~~~\n\n全文结束' })
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', {
    value: { writeText: async text => { window.copiedCode = text } },
  }))
  await page.locator('article[data-note-id="0"] .cn-card-title').click()
  const sheet = page.locator('.cn-card-sheet')
  const lines = sheet.locator('.cm-line')
  // Wait for the complete block's first page, past the clipped card excerpt.
  await sheet.locator('[data-code-start="0"] .cm-line').first().waitFor()
  assert.ok(await lines.count() < 200)
  assert.equal(await sheet.locator('.cm-editor').count(), 0)
  const gutter = () => sheet.locator('.cm-content').evaluate(el => parseFloat(getComputedStyle(el).paddingLeft))
  const startWidth = await gutter()
  assert.equal(await lines.first().textContent(), 'fmt.Println(42)')
  await sheet.getByRole('button', { name: '复制代码' }).click()
  await page.waitForFunction(code => window.copiedCode === code, code)
  await sheet.getByText('全文结束', { exact: true }).scrollIntoViewIfNeeded()
  const last = lines.filter({ hasText: 'finish()' })
  await last.waitFor()
  assert.ok(await lines.count() < 200)
  assert.equal(await gutter(), startWidth)
  assert.equal(await last.evaluate(el => getComputedStyle(el, '::before').height), '21px')
  assert.equal(await sheet.locator('.cm-editor').count(), 0)
  await last.click({ position: { x: 240, y: 8 } })
  await page.keyboard.press(lineEnd)
  await page.keyboard.insertText('末')
  await sheet.getByRole('button', { name: '关闭', exact: true }).click()
  await sheet.waitFor({ state: 'detached' })
  const saved = await storedNote(page)
  assert.ok(saved.content.includes(code + '末'))
  assert.match(saved.content, /全文结束\s*$/)
})

test('长文滚动只展示代码，换行复制无需编辑器，按下鼠标就能定位、输入、撤销', async t => {
  const page = await open(t, { content: codeArticle })
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', {
    value: { writeText: async text => { window.copiedCode = text } },
  }))
  const code = page.locator('.milkdown-code-block')
  await code.last().scrollIntoViewIfNeeded()
  await code.last().locator('.cm-line').waitFor()
  assert.equal(await code.last().locator('.cm-line').textContent(), 'func main(){}')
  const first = code.first()
  await first.scrollIntoViewIfNeeded()
  await first.getByRole('button', { name: '关闭自动换行' }).click()
  await first.getByRole('button', { name: '复制代码' }).click()
  await page.waitForFunction(() => window.copiedCode === 'const x = 42')
  assert.equal(await page.locator('.cm-editor').count(), 0)
  await first.locator('.cm-line').click({ position: { x: 305, y: 8 } })
  await page.keyboard.insertText('首字')
  assert.equal(await first.locator('.cm-line').textContent(), 'const x = 42首字')
  assert.equal(await page.locator('.cm-editor').count(), 1)
  await first.getByRole('button', { name: '自动换行', exact: true }).waitFor()
  await page.getByRole('button', { name: /^撤销/ }).click()
  assert.equal(await first.locator('.cm-line').textContent(), 'const x = 42')
})

test('长文可直接切换嵌套代码语言并撤销，光标从正文进入时才加载对应编辑器', async t => {
  const page = await open(t, { content: codeArticle })
  const search = await openMenu(page)
  await search.fill('rust')
  await page.keyboard.press('Enter')
  await search.waitFor({ state: 'hidden' })
  await page.getByRole('combobox', { name: '代码语言，Rust' }).waitFor()
  await page.getByRole('button', { name: /^撤销/ }).click()
  await page.getByRole('combobox', { name: '代码语言，js' }).waitFor()
  await page.getByText('正文段落', { exact: true }).click()
  await page.keyboard.press(lineEnd)
  await page.keyboard.press('ArrowRight')
  await page.locator('.cm-editor .cm-content:focus').waitFor()
  await page.keyboard.insertText('#')
  assert.equal(await page.locator('.cm-editor .cm-line').textContent(), '#print("ok")')
})

test('读盘未完成就打开并输入，先看到真实摘录，关闭只保存一次完整原文', async t => {
  const page = await indexedPage(t, { count: 100, delay: 950 })
  await page.locator('article[data-note-id="0"] .cn-card-title').click()
  const sheet = page.locator('.cn-card-sheet')
  await sheet.locator('.cn-opening-input:focus').waitFor({ state: 'attached' })
  assert.match(await sheet.locator('.cn-opening-excerpt').innerText(), /原文 0/)
  assert.equal(await sheet.locator('.ProseMirror').count(), 0)
  await page.keyboard.insertText('先输入')
  assert.match(await page.evaluate(() => localStorage.getItem('crow-note:drafts-v1:/test/notes')), /先输入/)
  await page.keyboard.press('Escape')
  await sheet.waitFor({ state: 'detached' })
  const { writes, batches } = await page.evaluate(() => window.catalogProbe)
  assert.equal(writes.length, 1)
  assert.match(writes[0].content, /^## 先输入原文 0/)
  assert.match(writes[0].content, /文末 0\s*$/)
  assert.equal(writes[0].revision, 'r0')
  assert.equal(batches.flat().filter(i => i === 0).length, 1)
  assert.equal(await page.evaluate(() => localStorage.getItem('crow-note:drafts-v1:/test/notes')), null)
})

for (const key of ['Meta+s', 'Meta+n', 'Meta+Enter']) {
  test('读盘期间按 ' + key + '，原文载入后立即处理命令，和自动保存互不重复', async t => {
    const page = await indexedPage(t, { count: 50, delay: 800 })
    // Waiting for the normal debounce would falsely pass a swallowed ⌘S.
    await page.evaluate(() => {
      const set = window.setTimeout
      window.setTimeout = (callback, ms, ...args) => set(callback, ms === 450 ? 6000 : ms, ...args)
    })
    await page.locator('article[data-note-id="2"] .cn-card-title').click()
    await page.locator('.cn-opening-input:focus').waitFor({ state: 'attached' })
    await page.keyboard.insertText('命令输入')
    await page.keyboard.press(key)
    assert.equal(await page.evaluate(() => window.catalogProbe.writes.length), 0)
    await page.waitForFunction(() => window.catalogProbe.writes.length > 0)
    if (key === 'Meta+s') {
      await page.locator('.cn-card-sheet .ProseMirror:focus').waitFor()
      await page.keyboard.press('Escape')
    }
    await page.locator('.cn-card-sheet').waitFor({ state: 'detached' })
    if (key === 'Meta+n') await page.locator('.cn-composer-frame .ProseMirror:focus').waitFor()
    else await page.locator('article[data-note-id="2"]:focus').waitFor()
    const writes = await page.evaluate(() => window.catalogProbe.writes)
    assert.equal(writes.length, 1)
    assert.match(writes[0].content, /^## 命令输入原文 2/)
    assert.match(writes[0].content, /文末 2\s*$/)
  })
}

test('读盘期间输入法维持候选，短文到达后只插入最终提交的中文', async t => {
  const page = await indexedPage(t, { count: 50, delay: 850 })
  await page.locator('article[data-note-id="2"] .cn-card-title').click()
  await page.locator('.cn-opening-input:focus').waitFor({ state: 'attached' })
  const commit = await startComposition(page, 'niao')
  await page.waitForTimeout(1000)
  assert.equal(await page.evaluate(() => document.activeElement.value), 'niao')
  assert.equal(await page.evaluate(() => localStorage.getItem('crow-note:drafts-v1:/test/notes')), null)
  await commit('鸟')
  await page.locator('.cn-card-sheet .ProseMirror:focus').waitFor()
  await page.keyboard.insertText('！')
  await page.keyboard.press('Escape')
  await page.locator('.cn-card-sheet').waitFor({ state: 'detached' })
  const writes = await page.evaluate(() => window.catalogProbe.writes)
  assert.equal(writes.length, 1)
  assert.match(writes[0].content, /^## 鸟！原文 2/)
  assert.match(writes[0].content, /文末 2\s*$/)
})

test('读盘失败时不能用摘录覆盖原文，单独保留输入，未输入直接取消也不会迟到打开', async t => {
  const page = await indexedPage(t, { count: 100, delay: 920 })
  await page.locator('article[data-note-id="0"] .cn-card-title').click()
  await page.keyboard.press('Escape')
  await page.locator('.cn-card-sheet').waitFor({ state: 'detached' })
  await page.evaluate(() => { window.catalogProbe.unreadable = 1 })
  await page.locator('article[data-note-id="1"] .cn-card-title').click()
  await page.keyboard.insertText('保留输入')
  await page.locator('.cn-card-sheet [role="alert"]').waitFor()
  assert.equal(await page.locator('.cn-card-sheet .ProseMirror').count(), 0)
  await page.keyboard.press('Escape')
  assert.equal(await page.locator('.cn-card-sheet').count(), 1)
  const entries = await page.evaluate(() => JSON.parse(localStorage.getItem('crow-note:drafts-v1:/test/notes')))
  assert.equal(entries.length, 1)
  assert.equal(entries[0].content, '保留输入')
  assert.equal(entries[0].path, undefined)
  assert.equal(await page.evaluate(() => window.catalogProbe.writes.length), 0)
  await page.locator('.cn-card-sheet').getByRole('button', { name: '另存副本' }).click()
  await page.locator('.cn-card-sheet').waitFor({ state: 'detached' })
  const writes = await page.evaluate(() => window.catalogProbe.writes)
  assert.equal(writes.length, 1)
  assert.equal(writes[0].content, '保留输入')
  assert.equal(writes[0].path, undefined)
  assert.equal(writes[0].id, undefined)
  assert.equal(await page.evaluate(() => localStorage.getItem('crow-note:drafts-v1:/test/notes')), null)
})

test('读盘失败后重试，恢复原文前后的输入按顺序各插入一次', async t => {
  const page = await indexedPage(t, { count: 50, delay: 750 })
  await page.evaluate(() => { window.catalogProbe.unreadable = 2 })
  await page.locator('article[data-note-id="2"] .cn-card-title').click()
  await page.keyboard.insertText('保留输入')
  await page.keyboard.press('Escape')
  await page.locator('.cn-card-sheet [role="alert"]').waitFor()
  await page.evaluate(() => { window.catalogProbe.unreadable = undefined })
  await page.locator('.cn-card-sheet').getByRole('button', { name: '重试' }).click()
  await page.keyboard.insertText('继续')
  await page.locator('.cn-card-sheet .ProseMirror:focus').waitFor()
  await page.keyboard.insertText('！')
  await page.keyboard.press('Escape')
  await page.locator('.cn-card-sheet').waitFor({ state: 'detached' })
  const writes = await page.evaluate(() => window.catalogProbe.writes)
  assert.equal(writes.length, 1)
  assert.equal(writes[0].path, '/test/notes/2.md')
  assert.match(writes[0].content, /^## 保留输入继续！原文 2/)
  assert.match(writes[0].content, /文末 2\s*$/)
  assert.equal(await page.evaluate(() => localStorage.getItem('crow-note:drafts-v1:/test/notes')), null)
})

test('万篇库长短文连续开关，逐帧记录首屏、输入和返回，保存只写对应文章', async t => {
  const rounds = Number(process.env.CROW_PERF_ROUNDS ?? 3)
  assert.ok(Number.isInteger(rounds) && rounds >= 3)
  const paragraph = '性能样本段落'.repeat(26)
  const sections = Array.from({ length: 28 }, (_, i) => [
    '### 第 ' + i + ' 节', paragraph, '~~~go\n' + 'fmt.Println(42)\n'.repeat(20) + '~~~',
    paragraph, paragraph, '[相关原文](https://example.org/' + i + ')', paragraph, paragraph, paragraph,
  ].join('\n\n'))
  const content = ['## 原文 0', ...sections, '文末 0'].join('\n\n')
  const short = ['## 原文 2', ...Array(6).fill(paragraph), '文末 2'].join('\n\n')
  const page = await indexedPage(t, { count: 10000, documents: [{ content }, {}, { content: short }] })
  await page.locator('article[data-note-id="0"] .ProseMirror').waitFor()
  await page.locator('article[data-note-id="2"] .ProseMirror').waitFor()
  const { records, typing, loads, reads } = await page.evaluate(measureInteractions,
    { rounds, saveKey: process.platform === 'darwin' ? 'metaKey' : 'ctrlKey' })
  assert.deepEqual(loads, [false])
  assert.ok(reads < 70)
  assert.equal(records.length, 2 * rounds)
  const p95 = values => Math.ceil(values.toSorted((a, b) => a - b)[Math.ceil(.95 * values.length) - 1])
  for (const id of ['0', '2']) {
    const [first, ...others] = records.filter(item => item.id === id)
    const repeat = Object.fromEntries(['visible', 'accepts', 'full'].map(key =>
      [key, p95(others.map(item => item[key]).filter(value => value != null))]))
    t.diagnostic(JSON.stringify({ length: id === '0' ? content.length : short.length, first, repeat }))
  }
  const changed = records.filter(record => record.save != null)
  t.diagnostic(JSON.stringify({ rounds, typing: p95(typing), receipt: p95(changed.map(item => item.save)),
    clean: p95(records.filter(record => record.save == null).map(item => item.close)),
    dirty: p95(changed.map(item => item.close)) }))
})
