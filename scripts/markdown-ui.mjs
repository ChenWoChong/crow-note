// Run after npm run build with node --test scripts/markdown-ui.mjs.
// Uses a local Playwright installation, optionally pointed to by CROW_PLAYWRIGHT.
// The test context serves the build from disk. No server, vault or OS clipboard.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'

const { chromium } = await import(process.env.CROW_PLAYWRIGHT || 'playwright')
const dist = new URL('../dist/', import.meta.url)
const origin = 'https://crow.test'
const lineEnd = process.platform === 'darwin' ? 'Meta+ArrowRight' : 'End'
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

async function open(t, {
  content = sample, mode = 'split', theme = 'light', trash = false, extra = 0, first = {},
  viewport = { width: 1400, height: 940 }, init, empty = false, hash = '',
} = {}) {
  const page = await browser.newPage({ viewport, locale: 'zh-CN' })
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
  await page.addInitScript(({ content, mode, theme, trash, extra, first, empty }) => {
    const key = 'crow-test-note:browser-workspace-v1'
    if (localStorage.getItem(key)) return
    const vaultPath = '/local/Crow Note'
    const notes = (empty ? [] : [content, '切换后的另一篇', ...Array(extra).fill(content)]).map((text, i) => ({
      id: String(i), fileName: i + '.md', path: vaultPath + '/' + i + '.md',
      title: i ? '对照笔记' : '数据科学环境准备', content: text,
      pinned: false, archived: false, trashed: trash, isChecklist: false, color: 'default',
      labels: [], reminder: null, images: [], order: i, createdAt: 1, updatedAt: 1,
      ...(!i && first),
    }))
    localStorage.setItem(key, JSON.stringify({ vaultPath, notes, labels: notes[0]?.labels ?? [] }))
    localStorage.setItem('crow-test-note:view', mode)
    localStorage.setItem('crow-test-note:theme', theme)
  }, { content, mode, theme, trash, extra, first, empty })
  if (init) await page.addInitScript(init)
  await page.goto(origin + '/' + (hash || (trash ? '#trash' : '#home')))
  if (empty) await page.locator('.cn-empty-state').first().waitFor()
  else await page.getByRole('heading', { name: 'Prerequisites' }).first().waitFor()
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

for (const theme of ['light', 'dark']) {
  test(theme + ' 品牌标记、蓝色书本与图标线宽保持统一', async t => {
    const page = await open(t, {
      mode: 'split',
      theme,
      first: { labels: ['排版精选 10', '研究', '工作'] },
    })
    const brand = page.locator('.cn-logo-mark')
    const brandBox = await brand.boundingBox()
    assert.deepEqual(
      await brand.evaluate(el => {
        const style = getComputedStyle(el)
        return [style.width, style.height, style.borderRadius, style.backgroundColor]
      }),
      ['28px', '28px', '8px', theme === 'light' ? 'rgb(0, 185, 107)' : 'rgb(64, 216, 154)'],
    )
    assert.deepEqual([Math.round(brandBox.x), Math.round(brandBox.y)], [12, 24])
    assert.equal(await brand.locator('svg.cn-brand-mark').count(), 1)
    assert.equal(await brand.locator('.cn-brand-mark-fill').count(), 1)
    assert.equal(Math.round((await page.locator('.cn-sidebar-search').boundingBox()).y), 73)

    const bookColors = await page.locator('.cn-label-book')
      .evaluateAll(icons => icons.map(icon => getComputedStyle(icon).color))
    assert.equal(new Set(bookColors).size, 1)
    assert.equal(
      bookColors[0],
      await page.locator('.cn-index-book svg').evaluate(icon => getComputedStyle(icon).color),
    )

    const iconStyle = async selector => page.locator(selector).first().evaluate(icon => {
      const style = getComputedStyle(icon)
      return [style.width, style.height, style.strokeWidth]
    })
    assert.deepEqual(await iconStyle('.cn-nav-icon svg'), ['18px', '18px', '1.8px'])
    assert.deepEqual(await iconStyle('.cn-document-toolbar .cn-format-btn svg'), ['17px', '17px', '2px'])
  })
}

for (const theme of ['light', 'dark']) {
  test(theme + ' 侧栏、目录头与文档工具行采用参考尺寸节律', async t => {
    const page = await open(t, {
      mode: 'split',
      theme,
      viewport: { width: 1800, height: 940 },
      first: { labels: ['排版精选 10', '研究'] },
    })
    await page.waitForTimeout(300)
    const rect = async selector => {
      const box = await page.locator(selector).first().boundingBox()
      assert.ok(box)
      return [box.x, box.y, box.width, box.height].map(Math.round)
    }
    assert.deepEqual(await rect('.cn-sidebar-search'), [12, 73, 140, 32])
    assert.deepEqual(await rect('.cn-sidebar .cn-create'), [163, 73, 32, 32])
    assert.deepEqual(await rect('.cn-nav-item'), [0, 111, 200, 34])
    assert.deepEqual(await rect('.cn-header--index'), [200, 0, 256, 78])
    assert.deepEqual(await rect('.cn-entry'), [210, 84, 235, 32])
    assert.deepEqual(await rect('.cn-document-toolbar'), [456, 52, 1344, 44])
    assert.equal(Math.round((await page.locator('.cn-document-info').boundingBox()).x), 483)

    const sidebarCreate = page.locator('.cn-sidebar .cn-create')
    assert.equal(
      await sidebarCreate.evaluate(el => getComputedStyle(el).backgroundColor),
      theme === 'light' ? 'rgb(255, 255, 255)' : 'rgb(35, 38, 43)',
    )
    assert.equal(await sidebarCreate.evaluate(el => getComputedStyle(el).borderRadius), '6px')
    assert.equal(
      await page.locator('.cn-index-create').evaluate(el => getComputedStyle(el).borderRadius),
      '8px',
    )
    assert.equal(await page.locator('.cn-entry').first().evaluate(el => getComputedStyle(el).borderRadius), '6px')
    assert.equal(await page.locator('.cn-document-state').evaluate(el => getComputedStyle(el).fontSize), '12px')
  })
}

for (const theme of ['light', 'dark']) {
  test(theme + ' 宽屏目录与文档细节采用语雀节律', async t => {
    const content = [
      '## Prerequisites', '正文段落用于核对字阶、行高与章节跳转。',
      '### 环境事实', '这一节用于核对二级标题和右侧目录层级。',
      '#### 配置说明', '补充内容。',
      '## 计算过程', '> 引用块用于核对左侧竖线与文字间距。',
      '使用 `inline-code` 补充说明。',
      '~~~js\nconst ready = true\nconst count = 42\n~~~',
      '| 项目 | 实测 |\n| --- | --- |\n| 行高 | 1.75 |\n| 正文 | 15px |\n| 标题 | 36px |',
      ...Array.from({ length: 18 }, (_, i) => `补充段落 ${i + 1}，用于确保文档可滚动并展示右侧目录。`),
    ].join('\n\n')
    const page = await open(t, {
      content,
      mode: 'split',
      theme,
      viewport: { width: 1920, height: 994 },
      first: { labels: ['排版精选 10'] },
    })
    await page.waitForTimeout(400)

    const outline = await page.locator('.cn-outline-wide').boundingBox()
    assert.deepEqual([outline.x, outline.y, outline.width].map(Math.round), [1600, 140, 280])
    const outlineTitle = await page.locator('.cn-outline-wide-title').evaluate(el => {
      const range = document.createRange()
      range.selectNodeContents(el)
      const rect = range.getBoundingClientRect()
      return [rect.x, rect.y].map(Math.round)
    })
    assert.deepEqual(outlineTitle, [1633, 141])

    const outlineRows = await page.locator('.cn-outline-wide-row').evaluateAll(rows => rows.map(row => {
      const link = row.querySelector('.cn-outline-wide-link')
      const range = document.createRange()
      range.selectNodeContents(link)
      const text = range.getBoundingClientRect()
      const box = row.getBoundingClientRect()
      return {
        title: link.textContent.trim(),
        x: Math.round(text.x),
        y: Math.round(box.y),
        height: Math.round(box.height),
        padding: getComputedStyle(row).paddingInlineStart,
      }
    }))
    assert.deepEqual(outlineRows.map(row => row.y), [168, 196, 224, 252, 280])
    assert.ok(outlineRows.every(row => row.height === 28))
    assert.deepEqual(outlineRows.map(row => row.x), [1633, 1633, 1649, 1665, 1633])
    assert.deepEqual(outlineRows.map(row => row.padding), ['20px', '20px', '36px', '52px', '20px'])

    const documentTitle = await page.locator('.cn-document-title').evaluate(el => {
      const box = el.getBoundingClientRect()
      const style = getComputedStyle(el)
      return [Math.round(box.height), style.fontSize, style.lineHeight]
    })
    assert.deepEqual(documentTitle, [52, '36px', '52px'])

    const chip = await page.locator('.cn-chip').evaluate(el => {
      const box = el.getBoundingClientRect()
      const style = getComputedStyle(el)
      return [Math.round(box.y), Math.round(box.height), style.fontSize, style.borderRadius]
    })
    assert.deepEqual(chip, [220, 23, '12px', '6px'])

    const quote = await page.locator('blockquote').evaluate(el => {
      const style = getComputedStyle(el)
      return [style.borderLeftWidth, style.paddingLeft]
    })
    assert.deepEqual(quote, ['1px', '12px'])

    const inlineCode = await page.locator('.ProseMirror :not(pre) > code').evaluate((el, theme) => {
      const box = el.getBoundingClientRect()
      const style = getComputedStyle(el)
      return [Math.round(box.height), style.borderLeftWidth, style.borderRadius, style.paddingLeft,
        theme === 'light' ? style.borderLeftColor : style.backgroundColor]
    }, theme)
    assert.deepEqual(inlineCode.slice(0, 4), [20, '1px', '4px', '5.1px'])
    assert.ok(inlineCode[4] !== 'rgba(0, 0, 0, 0)')

    const codeBlock = await page.locator('.milkdown-code-block').evaluate(el => {
      const tools = el.querySelector('.tools').getBoundingClientRect()
      const editor = el.querySelector('.cm-scroller')
      const style = getComputedStyle(el)
      const editorStyle = getComputedStyle(editor)
      return [style.borderRadius, Math.round(tools.height), editorStyle.fontSize, editorStyle.lineHeight]
    })
    assert.deepEqual(codeBlock, ['8px', 30, '13px', '17.875px'])

    const table = await page.evaluate(() => {
      const th = document.querySelector('table th').getBoundingClientRect()
      const rows = Array.from(document.querySelectorAll('table tr')).slice(1).map(row => row.getBoundingClientRect())
      return [th.height, rows[0].height, rows[1].y - rows[0].y].map(Math.round)
    })
    assert.deepEqual(table, [38, 37, 37])
  })
}

for (const theme of ['light', 'dark']) {
  test(theme + ' 卡片收起、展开与原地编辑保持同一内边距和对齐', async t => {
    const image = 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="400" height="200"/%3E'
    const content = '## Prerequisites\n\n这是一段十五像素正文。\n\n[参考文档](https://example.org/docs/clone)'
    const page = await open(t, {
      content,
      mode: 'grid',
      theme,
      viewport: { width: 1800, height: 1040 },
      first: { labels: ['排版精选 10'], images: [image], pinned: false },
    })
    const card = page.locator('article[data-note-id="0"]')
    await card.waitFor()

    const alignment = selector => selector.evaluate(scope => {
      const find = query => scope.matches(query) ? scope : scope.querySelector(query)
      const x = query => Math.round(find(query).getBoundingClientRect().x)
      const body = find('.cn-card-body .ProseMirror, .cn-composer-body .ProseMirror')
      const heading = find('.cn-card-body h2, .cn-composer-body h2')
      const link = find('.cn-link-preview')
      return {
        title: x('.cn-card-title, .cn-document-title'),
        body: x('.cn-card-body .ProseMirror > :first-child, .cn-composer-body .ProseMirror > :first-child'),
        link: x('.cn-link-preview-text'),
        bodyColor: getComputedStyle(body).color,
        headingColor: getComputedStyle(heading).color,
        linkPadding: getComputedStyle(link).padding,
        linkHeight: Math.round(link.getBoundingClientRect().height),
      }
    })

    const collapsed = await alignment(card)
    assert.equal(collapsed.title, collapsed.body)
    assert.equal(collapsed.body, collapsed.link)
    assert.equal(collapsed.bodyColor, collapsed.headingColor)
    if (theme === 'light') assert.equal(collapsed.bodyColor, 'rgb(38, 38, 38)')
    assert.equal(collapsed.linkPadding, '8px 18px')
    assert.equal(collapsed.linkHeight, 46)
    assert.equal(await card.locator('.cn-card-image').count(), 1)
    assert.equal(
      await card.locator('.cn-card-images').evaluate(el => getComputedStyle(el).borderRadius),
      '8px 8px 0px 0px',
    )

    await card.hover()
    await page.waitForTimeout(250)
    const hover = await card.evaluate(el => {
      const cardBox = el.getBoundingClientRect()
      const rail = el.querySelector('.cn-card-side-actions')
      const edit = rail.querySelector('button').getBoundingClientRect()
      const pin = el.querySelector('.cn-card-pin')
      const pinBox = pin.getBoundingClientRect()
      const pinSvg = getComputedStyle(pin.querySelector('svg'))
      return {
        opacity: getComputedStyle(rail).opacity,
        offset: Math.round(edit.x - cardBox.right),
        size: [Math.round(edit.width), Math.round(edit.height)],
        gap: getComputedStyle(rail).gap,
        pin: [Math.round(pinBox.width), Math.round(pinBox.height)],
        pinIcon: [pinSvg.width, pinSvg.height, pinSvg.strokeWidth],
      }
    })
    assert.deepEqual(hover, {
      opacity: '1', offset: 8, size: [32, 32], gap: '8px', pin: [34, 34],
      pinIcon: ['14px', '14px', '2px'],
    })

    await card.locator('.cn-card-title').click()
    await page.waitForFunction(() => document.querySelector('.cn-card')?.dataset.expanded === 'true')
    await page.waitForTimeout(250)
    const expanded = page.locator('.cn-card[data-expanded="true"]')
    const expandedBox = await expanded.boundingBox()
    assert.ok(expandedBox.width >= 480)
    const expandedAlignment = await alignment(expanded)
    assert.equal(expandedAlignment.title, expandedAlignment.body)
    assert.equal(expandedAlignment.body, expandedAlignment.link)
    assert.equal(expandedAlignment.bodyColor, expandedAlignment.headingColor)
    assert.equal(expandedAlignment.linkPadding, '8px 24px')
    assert.equal(expandedAlignment.linkHeight, 46)
    assert.equal(
      await expanded.locator('.cn-card-inner').evaluate(el => getComputedStyle(el).padding),
      '20px 24px 5px',
    )
    assert.equal(Math.round(expandedAlignment.title - expandedBox.x), 24)

    await expanded.hover()
    await expanded.getByRole('button', { name: '编辑笔记' }).click()
    const inline = page.locator('.is-inline')
    await inline.waitFor()
    await page.waitForTimeout(250)
    const inlineBox = await inline.boundingBox()
    assert.ok(inlineBox.width >= 480)
    const inlineAlignment = await alignment(inline)
    assert.equal(inlineAlignment.title, inlineAlignment.body)
    assert.equal(inlineAlignment.body, inlineAlignment.link)
    assert.equal(inlineAlignment.bodyColor, inlineAlignment.headingColor)
    assert.equal(inlineAlignment.linkPadding, '8px 24px')
    assert.equal(inlineAlignment.linkHeight, 46)
    assert.equal(
      await inline.locator('.cn-composer-body').evaluate(el => getComputedStyle(el).padding),
      '4px 24px 6px',
    )
    assert.equal(Math.round(inlineAlignment.title - inlineBox.x), 24)
    assert.equal(await inline.locator('.cn-card-image').count(), 1)
    assert.equal(await inline.getByRole('button', { name: '取消', exact: true }).count(), 1)
    assert.equal(await inline.getByRole('button', { name: '保存', exact: true }).count(), 1)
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
    assert.equal(full.p[2], '15px')
    assert.equal(full.h2[2], '24px')
    assert.equal(full.p[3], '26.25px')
    await page.getByRole('button', { name: '快捷记录', exact: true }).click()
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
  const workspace = () => page.evaluate(() => localStorage.getItem('crow-test-note:browser-workspace-v1'))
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
  await page.getByRole('menuitem', { name: '标题 3', exact: true }).click()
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

test('卡片标签排在链接下方，与无文字的收展箭头对齐', async t => {
  const page = await open(t, { mode: 'grid', first: { labels: ['排版精选 10'] } })
  const card = page.locator('article[data-note-id="0"]')
  const label = card.getByRole('button', { name: '排版精选 10' })
  const links = card.locator('.cn-card-links')
  for (const name of ['展开笔记', '收起笔记']) {
    const toggle = card.getByRole('button', { name })
    await toggle.scrollIntoViewIfNeeded()
    const [preview, chip, arrow] = await Promise.all([links, label, toggle].map(el => el.boundingBox()))
    assert.ok(chip.y >= preview.y + preview.height)
    assert.ok(Math.abs(chip.y + chip.height / 2 - arrow.y - arrow.height / 2) <= 1)
    assert.equal(await toggle.innerText(), '')
    await toggle.click()
  }
  await label.click()
  assert.match(page.url(), /#label\//)
})

test('卡片菜单只保留五项，旧提醒不再触发，修改标签保留原字段', async t => {
  const reminder = '2000-01-01 08:00'
  const page = await open(t, { mode: 'grid', first: { reminder, labels: ['排版'] } })
  assert.equal(await page.getByText(/提醒/).count(), 0)
  const card = page.locator('article[data-note-id="0"]')
  await card.hover()
  await card.getByRole('button', { name: '更多' }).click()
  assert.deepEqual(await card.getByRole('menuitem').allTextContents(), ['背景色', '标签', '复制', '归档', '删除'])
  await card.getByRole('menuitem', { name: '标签' }).click()
  const picker = page.getByRole('dialog', { name: '修改标签' })
  await picker.getByRole('checkbox', { name: '排版' }).click()
  await page.keyboard.press('Escape')
  await picker.waitFor({ state: 'hidden' })
  await page.waitForFunction(() =>
    JSON.parse(localStorage.getItem('crow-test-note:browser-workspace-v1')).notes.find(n => n.id === '0').labels.length === 0)
  assert.equal(await page.evaluate(() =>
    JSON.parse(localStorage.getItem('crow-test-note:browser-workspace-v1')).notes.find(n => n.id === '0').reminder), reminder)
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

async function storedNote(page) {
  return page.evaluate(() => JSON.parse(localStorage.getItem('crow-test-note:browser-workspace-v1')).notes.find(n => n.id === '0'))
}

test('旧列表偏好与提醒地址回到卡片首页，勾选旧清单保留混排原文和提醒值', async t => {
  const content = '## Prerequisites\r\n\r\n前言\r\n\r\n- [X] 第一项\r\n- [ ] 第二项\r\n\r\n后记'
  const reminder = '2020-01-01 09:00'
  const page = await open(t, { content, first: { reminder, isChecklist: true } })
  await page.evaluate(() => {
    localStorage.setItem('crow-test-note:view', 'list')
    history.replaceState(null, '', '#reminders')
  })
  await page.reload()
  const card = page.locator('article[data-note-id="0"]')
  await card.getByRole('checkbox').first().waitFor()
  assert.equal(await page.evaluate(() => localStorage.getItem('crow-test-note:view')), 'grid')
  assert.equal((await storedNote(page)).updatedAt, 1)
  await card.getByRole('checkbox').first().click()
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('crow-test-note:browser-workspace-v1')).notes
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
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('crow-test-note:browser-workspace-v1')).notes
    .find(n => n.id === '0').content.includes('[x] **水电费**'))
  assert.equal((await storedNote(page)).content, content.replace('[ ] **', '[x] **'))
  assert.equal(await card.getAttribute('data-expanded'), 'false')
  await card.locator('.cn-md-task > [aria-checked="true"]').nth(1).waitFor()
  await boxes.nth(2).click()
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('crow-test-note:browser-workspace-v1')).notes
    .find(n => n.id === '0').content.includes('[x] 收据'))
  assert.equal((await storedNote(page)).content, content.replace('[ ] **', '[x] **').replace('[ ] 收据', '[x] 收据'))
})

test('旧清单原地编辑和卡片放大共用任务项，保留已完成项原序，允许退出接着写', async t => {
  const content = '## Prerequisites\n\n- [x] 水电费\n- [ ] 第三方'
  const page = await open(t, { mode: 'grid', content, first: { isChecklist: true } })
  const card = page.locator('article[data-note-id="0"]')
  assert.deepEqual(await card.locator('.cn-md-task p').allTextContents(), ['水电费', '第三方'])
  await card.hover()
  await card.getByRole('button', { name: '编辑笔记' }).click()
  const draft = page.locator('.is-inline')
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
  await draft.getByRole('button', { name: '放大' }).click()
  const enlarged = page.locator('.cn-composer-wrap.is-page')
  await enlarged.getByText('保留普通段落').waitFor()
  assert.equal(await enlarged.getByRole('checkbox').count(), 3)
  await enlarged.getByRole('button', { name: '保存', exact: true }).click()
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
  assert.equal(await draft.getByRole('button', { name: '保存', exact: true }).isDisabled(), true)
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
  await dialog.getByRole('button', { name: '恢复默认外观' }).click()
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
  await trigger.click()
  const appendix = rail.getByRole('button', { name: '附录甲', exact: true })
  const before = await trigger.boundingBox()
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
    return el.querySelector('.cn-card-toggle').getBoundingClientRect().top - content.getBoundingClientRect().bottom
  })
  const other = page.locator('article[data-note-id="1"]')
  await other.locator('.ProseMirror p').waitFor()
  for (const state of ['展开笔记', '收起笔记']) {
    const distance = await gap(card)
    assert.ok(distance >= 6 && distance <= 16, '任务与底栏的间距 ' + distance)
    assert.ok(Math.abs(distance - await gap(other)) <= 1)
    await card.getByRole('button', { name: state }).click()
  }
})

test('在窗口下沿进入长卡片编辑，正文开头和光标留有可写空间', async t => {
  const page = await open(t, { mode: 'grid', content: chapterNote, extra: 12 })
  await page.setViewportSize({ width: 1340, height: 860 })
  // Leave enough rows above the card to position it near the bottom even
  // after the first scroll collapses the composer and releases 256px.
  const card = page.locator('article[data-note-id="9"]')
  await card.locator('.cn-card-title').evaluate(el => el.scrollIntoView({ block: 'center' }))
  await page.locator('.cn-composer-collapsed').waitFor()
  await card.locator('.ProseMirror').waitFor()
  await card.evaluate(el => {
    const main = el.closest('.cn-main')
    main.scrollTop += el.getBoundingClientRect().top - main.getBoundingClientRect().bottom + 148
  })
  const initial = await card.boundingBox()
  assert.ok(initial.y > 560, '卡片距下沿 ' + (860 - initial.y))
  await page.mouse.move(initial.x + 40, initial.y + 26)
  // WebKit doesn't focus a button before its click (which would reveal the entire card).
  await card.getByRole('button', { name: '编辑笔记' }).evaluate(button => button.click())
  const inline = page.locator('.is-inline')
  await inline.locator('.ProseMirror:focus').waitFor()
  await page.waitForFunction(() => {
    const text = document.querySelector('.is-inline .ProseMirror').getBoundingClientRect()
    const footer = document.querySelector('.is-inline .cn-composer-footer').getBoundingClientRect()
    return footer.top - text.top > 120 && text.top >= document.querySelector('.cn-main').getBoundingClientRect().top
  })
  await page.keyboard.insertText('首行编辑')
  assert.match(await inline.locator('h2').first().innerText(), /首行编辑/)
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
    const workspace = JSON.parse(localStorage.getItem('crow-test-note:browser-workspace-v1'))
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
  const code = await card.locator('.cm-editor').elementHandle()
  await boxes.first().focus()
  await page.keyboard.press('Space')
  await card.locator('.cn-md-task > [aria-checked="true"]').waitFor()
  assert.ok(await boxes.first().evaluate(el => el === document.activeElement))
  await page.keyboard.press('Tab')
  assert.ok(await boxes.nth(1).evaluate(el => el === document.activeElement))
  await page.keyboard.press('Space')
  await card.locator('.cn-md-task > [aria-checked="true"]').nth(1).waitFor()
  assert.ok(await code.evaluate(el => el.isConnected))
  assert.equal(await card.getAttribute('data-expanded'), 'false')
  assert.equal((await storedNote(page)).content, content.replaceAll('[ ]', '[x]'))
})

// Exercise the production IPC branch without opening real note directories.
async function nativeWorkspace(page) {
  await page.addInitScript(() => {
    const original = JSON.parse(localStorage.getItem('crow-test-note:browser-workspace-v1'))
    window.isTauri = true
    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} }
    window.__TAURI_INTERNALS__ = {
      transformCallback: () => 1,
      convertFileSrc: () => 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg"/%3E',
      async invoke(command, { vaultPath, payload, oldName, newName, fileName, bytes }) {
        switch (command) {
          case 'plugin:path|resolve_directory': return '/local'
          case 'get_default_vault': return original.vaultPath
          case 'plugin:dialog|open': return '/other'
          case 'load_workspace':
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
  await page.evaluate(() => localStorage.setItem('crow-test-note:last-vault', '/missing'))
  await nativeWorkspace(page)
  assert.equal(await page.evaluate(() => localStorage.getItem('crow-test-note:last-vault')), '/local/Crow Note')
  await page.evaluate(() => {
    window.save = () => new Promise((_, reject) => { window.failOld = () => reject(new Error('旧库写入失败')) })
  })
  const card = page.locator('article[data-note-id="0"]')
  await card.hover()
  await card.getByRole('button', { name: '置顶笔记' }).click()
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
    await card.getByRole('button', { name: '置顶笔记' }).click()
  }
  await page.getByRole('button', { name: '取消置顶', exact: true }).nth(1).waitFor()
  assert.equal(await page.locator('.cn-card-pin[aria-pressed="true"]').count(), 2)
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

test('连续写入失败仅留一份恢复稿，迟到的成功不会删掉另改的副本', async t => {
  const page = await open(t, { first: { revision: 'v1' } })
  await nativeWorkspace(page)
  await page.evaluate(() => {
    window.drafts = () => JSON.parse(localStorage.getItem('crow-test-note:drafts-v1:/local/Crow Note') || '[]')
    window.save = async () => { throw new Error('无法写入') }
  })
  let id
  for (const value of ['未写入', '最后一次']) {
    await page.locator('.cn-note-title-input').fill(value)
    await page.keyboard.press('Meta+s')
    await page.waitForFunction(value => window.drafts()[0]?.title === value, value)
    const drafts = await page.evaluate(() => window.drafts())
    assert.equal(drafts.length, 1)
    id ??= drafts[0].id
    assert.notEqual(id, '0')
    assert.equal(drafts[0].id, id)
    for (const key of ['path', 'revision', 'createdAt', 'order']) assert.equal(key in drafts[0], false)
  }
  await page.evaluate(() => {
    window.save = payload => new Promise(resolve => {
      window.retry = () => resolve({ ...payload, fileName: '0.md', updatedAt: 2, revision: 'v2' })
    })
  })
  await page.getByRole('button', { name: '快捷记录', exact: true }).click()
  const paragraph = page.locator('.cn-composer-frame .ProseMirror > p').first()
  await paragraph.click()
  await page.keyboard.insertText('单独编辑')
  await page.waitForFunction(() => window.drafts()[0]?.content.includes('单独编辑'))
  await page.evaluate(() => window.retry())
  await page.getByRole('alert').waitFor({ state: 'hidden' })
  assert.match(await page.evaluate(() => window.drafts()[0]?.content), /单独编辑/)
})

test('标签改名保留原地编辑占位，原件另改时不推进草稿版本', async t => {
  const page = await open(t, { mode: 'grid', first: { labels: ['手册'], revision: 'v1' } })
  await nativeWorkspace(page)
  await page.evaluate(() => {
    window.rename = (ws, old, name) => {
      const note = ws.notes[0]
      if (old === '工作') note.content = '外部已改写'
      ws.labels = note.labels = [name]
      note.revision = 'v' + (++note.updatedAt)
      return structuredClone(ws)
    }
  })
  const drafts = () => page.evaluate(() => JSON.parse(localStorage.getItem('crow-test-note:drafts-v1:/local/Crow Note') || '[]'))
  const rename = async (old, name) => {
    await page.getByRole('button', { name: '修改标签', exact: true }).click()
    const modal = page.getByRole('dialog', { name: '修改标签' })
    await modal.getByText(old, { exact: true }).click()
    await modal.getByLabel('重命名标签 ' + old).fill(name)
    await page.keyboard.press('Enter')
    await modal.getByText(name, { exact: true }).waitFor()
    await modal.getByRole('button', { name: '完成' }).click()
  }
  const card = page.locator('article[data-note-id="0"]')
  await card.hover()
  await card.getByRole('button', { name: '编辑笔记' }).click()
  await rename('手册', '记录')
  assert.deepEqual(await drafts(), [])
  const editing = page.locator('.is-inline')
  await editing.getByText('正文段落').click()
  await page.keyboard.insertText('草稿')
  await rename('记录', '工作')
  const current = (await drafts()).find(draft => draft.path)
  assert.deepEqual([current.revision, current.updatedAt, current.labels], ['v3', 3, ['工作']])
  await rename('工作', '出差')
  const stale = (await drafts()).find(draft => draft.path)
  assert.deepEqual([stale.revision, stale.updatedAt, stale.labels], ['v3', 3, ['出差']])
  await editing.getByRole('button', { name: '保存', exact: true }).click()
  await page.getByText('原笔记已更改或不存在，已保留草稿').waitFor()
})

test('旧搜索地址、归档分区、目录和键盘导航使用相同结果顺序', async t => {
  const page = await open(t, { mode: 'grid', extra: 2 })
  await page.evaluate(() => {
    const key = 'crow-test-note:browser-workspace-v1'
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
  await page.locator('article[data-note-id="2"]').waitFor()
  assert.deepEqual(await order('article[data-note-id]'), ['0', '2'])
  const search = page.getByRole('textbox', { name: '搜索全部笔记' })
  await search.fill('匹配')
  await page.locator('article[data-note-id="1"]').waitFor()
  assert.deepEqual(await page.locator('.cn-section-heading').allTextContents(), ['笔记', '归档'])
  assert.deepEqual(await order('article[data-note-id]'), ['0', '2', '1'])
  await page.locator('article[data-note-id="2"]').focus()
  await page.keyboard.press('j')
  assert.equal(await page.evaluate(() => document.activeElement.dataset.noteId), '1')
  await page.getByRole('button', { name: '列表视图' }).click()
  await page.locator('.cn-entry').first().waitFor()
  assert.deepEqual(await order('.cn-entry'), ['0', '2', '1'])
  await search.press('Escape')
  await page.waitForFunction(() => location.hash === '#home')
  assert.deepEqual(await order('.cn-entry'), ['0', '2'])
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
  await card.getByRole('button', { name: '置顶笔记' }).click()
  await card.waitFor({ state: 'detached' })
  await page.locator('.cn-snackbar-undo').click()
  const note = await storedNote(page)
  assert.equal(note.archived, false)
  assert.equal(note.pinned, true)
})

test('全选跳过修改稿，保护分区重排，回收站禁止快捷修改且还原不重新置顶', async t => {
  const page = await open(t, { mode: 'grid', extra: 1, first: { pinned: true } })
  const card = id => page.locator('article[data-note-id="' + id + '"]')
  await card('1').focus()
  await page.keyboard.press('F2')
  const editing = page.locator('.is-inline')
  await editing.locator('.ProseMirror').click()
  await page.keyboard.insertText('暂存')
  await editing.getByRole('button', { name: '取消', exact: true }).click()
  await card('2').focus()
  await page.keyboard.press('Shift+k')
  await page.getByText('请先保存或放弃该分区正在编辑的笔记').waitFor()
  await page.keyboard.press('Meta+a')
  await page.getByText('已选择 2 项').waitFor()
  assert.equal(await card('1').locator('[aria-pressed="true"]').count(), 0)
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

test('卡片首页留白拖选可批量选择，Esc 清除选框和选择状态', async t => {
  const page = await open(t, { mode: 'grid', content: '## Prerequisites\n\n短卡内容', extra: 2 })
  assert.equal(await page.locator('.cn-header').evaluate(el => el.getBoundingClientRect().height), 52)
  const first = await page.locator('article[data-note-id="0"]').boundingBox()
  const second = await page.locator('article[data-note-id="1"]').boundingBox()
  assert.ok(first && second)
  await page.mouse.move(first.x + 4, first.y + first.height / 2)
  await page.mouse.down()
  await page.mouse.move(second.x + second.width - 6, second.y + second.height / 2, { steps: 8 })
  assert.equal(await page.locator('.cn-main').getAttribute('data-selecting'), '')
  assert.equal(await page.locator('.cn-card-marquee').isVisible(), true)
  await page.mouse.up()
  await page.locator('.cn-header--selection').waitFor()
  assert.ok(await page.locator('article.is-selected').count() >= 2)
  await page.keyboard.press('Escape')
  await page.locator('.cn-header--selection').waitFor({ state: 'hidden' })
  assert.equal(await page.locator('article.is-selected').count(), 0)
  assert.equal(await page.locator('.cn-main[data-selecting]').count(), 0)
})

test('820×560 最小窗可在卡片与文档间切换，收展两栏后仍能编辑', async t => {
  const page = await open(t, {
    mode: 'grid', content: '## Prerequisites\n\n最小窗正文', extra: 2,
    viewport: { width: 820, height: 560 },
  })
  const app = page.locator('.cn-app')
  const workspace = page.locator('.cn-workspace')
  const modal = page.locator('.cn-modal')
  const width = locator => locator.evaluate(el => el.getBoundingClientRect().width)
  await page.waitForFunction(() => document.querySelector('.cn-composer-expanded')?.getBoundingClientRect().width < 600)
  assert.equal(await width(page.locator('.cn-sidebar-slot')), 200)
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)

  await page.keyboard.press('Meta+g')
  await page.waitForFunction(() => document.querySelector('.cn-app')?.getAttribute('data-split') === 'true')
  await page.waitForFunction(() => document.querySelector('.cn-workspace')?.getBoundingClientRect().width === 242)
  assert.equal(await width(workspace), 242)
  assert.equal(await width(modal), 378)
  const editor = modal.locator('.ProseMirror')
  await editor.click()
  await page.keyboard.press('Meta+ArrowDown')
  await page.keyboard.insertText('窄窗可编辑')
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('crow-test-note:browser-workspace-v1'))
    .notes.find(note => note.id === '0').content.includes('窄窗可编辑'))
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)

  await page.locator('.cn-sidebar-edge[aria-controls="cn-index"]').click()
  await page.waitForFunction(() => document.querySelector('.cn-workspace')?.getBoundingClientRect().width === 26)
  assert.equal(await width(workspace), 26)
  await page.locator('.cn-sidebar-edge[aria-controls="cn-navigation"]').click()
  await page.waitForFunction(() => document.querySelector('.cn-sidebar-slot')?.getBoundingClientRect().width === 72)
  assert.equal(await width(page.locator('.cn-sidebar-slot')), 72)
  assert.ok(await width(modal) > 700)
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)

  await page.keyboard.press('Meta+g')
  await page.waitForFunction(() => document.querySelector('.cn-app')?.getAttribute('data-split') === 'false')
  await app.locator('.cn-composer-expanded').waitFor()
  assert.equal(await page.locator('.cn-header').evaluate(el => el.getBoundingClientRect().height), 52)
})

test('默认排序只在聚焦笔记所在分区移动，其他排序禁止重排', async t => {
  const page = await open(t, { mode: 'grid', extra: 1, first: { pinned: true } })
  const orders = () => page.evaluate(() => JSON.parse(localStorage.getItem('crow-test-note:browser-workspace-v1'))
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
      await page.locator('.cn-composer-frame .cn-image-open').nth(1).waitFor()
      await page.locator('.cn-composer-frame').getByRole('button', { name: '保存', exact: true }).click()
    }
    await page.waitForFunction(() => window.writes.at(-1)?.images.length === 2)
    assert.deepEqual(await page.evaluate(() => window.imports), [['a.png', 97], ['bad.png', 98], ['b.png', 98]])
    const saved = await page.evaluate(() => window.writes.at(-1))
    assert.deepEqual(saved.images.map(path => path.split('/').pop()), ['a.png', 'b.png'])
    if (mode === 'split') {
      assert.deepEqual([saved.id, saved.title], ['0', '导入时改名'])
      assert.equal(await page.locator('.cn-note-title-input').inputValue(), '对照笔记')
      assert.equal(await page.locator('.cn-reader .cn-image-open').count(), 0)
    }
  })
}

test('目录中的文件链接相对原件，选图失败保留恢复稿，重试后能移除图片', async t => {
  const page = await open(t, { first: { path: '/local/Crow Note/a/b/0.md' } })
  await nativeWorkspace(page)
  await page.evaluate(() => {
    window.upload = async name => '/local/Crow Note/.crow-note/assets/' + name
    window.save = async payload => {
      if (payload.images.length && !window.retry) throw new Error('写入失败')
      window.latest = payload
      return { ...payload, fileName: '0.md', updatedAt: 2 }
    }
    window.drafts = () => JSON.parse(localStorage.getItem('crow-test-note:drafts-v1:/local/Crow Note') || '[]')
  })
  await page.getByText('正文段落').click()
  await page.locator('.cn-reader input[type="file"]:not([accept])').setInputFiles({
    name: '记录 1.pdf', mimeType: 'application/pdf', buffer: Buffer.from('data'),
  })
  await page.waitForFunction(() => window.latest?.content.includes('1.pdf'))
  assert.ok((await page.evaluate(() => window.latest.content)).includes('../../.crow-note/assets/%E8%AE%B0%E5%BD%95%201.pdf'))
  const picker = page.locator('.cn-reader input[accept="image/*"]')
  await picker.setInputFiles({ name: 'example.png', mimeType: 'image/png', buffer: Buffer.from('img') })
  await page.waitForFunction(() => window.drafts()[0]?.images.length === 1)
  assert.equal(await picker.inputValue(), '')
  await page.evaluate(() => { window.retry = true; window.dispatchEvent(new Event('pagehide')) })
  await page.waitForFunction(() => !window.drafts().length && window.latest.images.length === 1)
  await page.getByTitle('移除图片').click()
  await page.waitForFunction(() => !window.latest.images.length)
  assert.equal(await page.locator('.cn-reader .cn-image-open').count(), 0)
})

for (const theme of ['light', 'dark']) {
  test(theme + ' 交互焦点、按下态与减少动态效果保持一致', async t => {
    const content = [
      '## Prerequisites', '正文段落',
      '### 环境事实', '补充说明',
      '填充正文段落。\n\n'.repeat(30).trim(),
    ].join('\n\n')
    const page = await open(t, {
      mode: 'split',
      theme,
      content,
      extra: 1,
      first: { labels: ['排版'] },
      viewport: { width: 1800, height: 940 },
    })
    const primary = theme === 'light' ? 'rgb(0, 185, 107)' : 'rgb(64, 216, 154)'
    const hasFocusRing = async selector => page.locator(selector).first().evaluate((el, color) =>
      getComputedStyle(el).boxShadow.includes(color), primary)

    const nav = page.locator('.cn-nav-item').first()
    await nav.focus()
    assert.equal(await nav.evaluate(el => el.matches(':focus-visible')), true)
    assert.equal(
      await nav.evaluate((el, color) => getComputedStyle(el, '::before').boxShadow.includes(color), primary),
      true,
    )

    await page.locator('.cn-sidebar .cn-create').focus()
    assert.equal(await hasFocusRing('.cn-sidebar .cn-create'), true)

    await page.locator('.cn-sidebar-footer').focus()
    await page.keyboard.press('Tab')
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-controls')), 'cn-navigation')
    await page.waitForFunction(() =>
      getComputedStyle(document.querySelector('.cn-sidebar-edge[aria-controls="cn-navigation"] span')).opacity === '1')
    assert.equal(
      await page.locator('.cn-sidebar-edge[aria-controls="cn-navigation"] span').evaluate(el =>
        getComputedStyle(el).opacity === '1' && getComputedStyle(el).boxShadow !== 'none'),
      true,
    )

    const entry = page.locator('.cn-entry').first()
    await entry.locator('.cn-entry-content').focus()
    assert.equal(await entry.evaluate((el, color) => getComputedStyle(el).boxShadow.includes(color), primary), true)
    assert.equal(await hasFocusRing('.cn-entry-content'), false)

    const format = page.locator('.cn-document-toolbar .cn-format-btn:not(:disabled)').first()
    await format.focus()
    assert.equal(await hasFocusRing('.cn-document-toolbar .cn-format-btn:not(:disabled)'), true)

    const create = page.locator('.cn-sidebar .cn-create')
    await create.focus()
    const createBox = await create.boundingBox()
    assert.ok(createBox)
    await page.mouse.move(createBox.x + 8, createBox.y + 8)
    await page.mouse.down()
    assert.match(await create.evaluate(el => getComputedStyle(el).backgroundImage), /linear-gradient/)
    await page.mouse.move(8, 8)
    await page.mouse.up()

    await page.emulateMedia({ reducedMotion: 'reduce' })
    assert.equal(await page.locator('.cn-outline-wide-fold svg').first().evaluate(el =>
      getComputedStyle(el).transitionDuration), '0s')
    assert.equal(await page.locator('.cn-sidebar-search').evaluate(el => getComputedStyle(el).transitionDuration), '0s')
    assert.equal(await page.locator('.cn-logo-mark svg').first().evaluate(el => {
      el.classList.add('is-spinning')
      return getComputedStyle(el).animationDuration
    }), '0s')
    await page.keyboard.press('Meta+g')
    await page.locator('.cn-card').first().waitFor()
    assert.equal(await page.locator('.cn-card').first().evaluate(el => getComputedStyle(el).transitionDuration), '0s')
  })
}

test('卡片菜单、筛选排序与危险确认保持轻量样式和焦点归还', async t => {
  const page = await open(t, { mode: 'grid', first: { labels: ['排版'] } })
  const card = page.locator('article[data-note-id="0"]')
  await card.hover()
  const more = card.getByRole('button', { name: '更多' })
  await more.click()
  const menu = page.getByRole('menu')
  await menu.waitFor()
  assert.equal(await menu.evaluate(el => getComputedStyle(el).borderRadius), '8px')
  assert.notEqual(await menu.evaluate(el => getComputedStyle(el).boxShadow), 'none')
  assert.equal(await menu.getByRole('menuitem').first().evaluate(el =>
    el.getBoundingClientRect().height), 36)
  assert.equal(await menu.getByRole('menuitem').first().evaluate(el => document.activeElement === el), true)
  await page.keyboard.press('ArrowDown')
  assert.equal(await page.evaluate(() => document.activeElement?.textContent?.trim()), '标签')
  await page.keyboard.press('Escape')
  await menu.waitFor({ state: 'hidden' })
  assert.equal(await more.evaluate(el => document.activeElement === el), true)

  await more.click()
  await page.getByRole('menuitem', { name: '背景色' }).click()
  const palette = page.getByRole('dialog', { name: '背景色' })
  await palette.waitFor()
  assert.equal(await palette.locator('.cn-color-swatch[aria-pressed="true"]').evaluate(el =>
    document.activeElement === el), true)
  await page.keyboard.press('Escape')
  await palette.waitFor({ state: 'hidden' })
  assert.equal(await more.evaluate(el => document.activeElement === el), true)

  await more.click()
  await page.getByRole('menuitem', { name: '标签' }).click()
  const picker = page.getByRole('dialog', { name: '修改标签' })
  await picker.waitFor()
  assert.equal(await picker.getByLabel('标签名称').evaluate(el => document.activeElement === el), true)
  await page.keyboard.press('Escape')
  await picker.waitFor({ state: 'hidden' })
  assert.equal(await more.evaluate(el => document.activeElement === el), true)

  const sort = page.getByRole('button', { name: '排序', exact: true })
  await sort.click()
  await page.getByRole('group', { name: '排序方式' }).waitFor()
  await page.keyboard.press('Escape')
  assert.equal(await sort.evaluate(el => document.activeElement === el), true)

  const filter = page.getByRole('button', { name: '筛选', exact: true })
  await filter.click()
  await page.getByRole('group', { name: '筛选条件' }).waitFor()
  await page.keyboard.press('Escape')
  assert.equal(await filter.evaluate(el => document.activeElement === el), true)

  const trashPage = await open(t, { mode: 'grid', trash: true })
  const trashCard = trashPage.locator('article[data-note-id="0"]')
  await trashCard.hover()
  const remove = trashCard.getByTitle('彻底删除')
  await remove.click()
  const confirm = trashPage.getByRole('alertdialog')
  await confirm.waitFor()
  assert.equal(await confirm.evaluate(el => getComputedStyle(el).borderRadius), '8px')
  assert.equal(await confirm.evaluate(el => getComputedStyle(el).borderTopWidth), '1px')
  assert.equal(await confirm.getByRole('button', { name: '取消' }).evaluate(el =>
    document.activeElement === el), true)
  assert.equal(await confirm.getByRole('button', { name: '删除' }).evaluate(el =>
    el.getBoundingClientRect().height), 32)
  await trashPage.keyboard.press('Shift+Tab')
  assert.equal(await confirm.getByRole('button', { name: '删除' }).evaluate(el =>
    document.activeElement === el), true)
  await trashPage.keyboard.press('Tab')
  assert.equal(await confirm.getByRole('button', { name: '取消' }).evaluate(el =>
    document.activeElement === el), true)
  await trashPage.keyboard.press('Escape')
  await confirm.waitFor({ state: 'hidden' })
  assert.equal(await remove.evaluate(el => document.activeElement === el), true)
})

test('首帧和视图切换不闪动栏宽，手动收展与悬停预览保留短缓动', async t => {
  const page = await open(t, {
    mode: 'split',
    viewport: { width: 1800, height: 940 },
    init: () => {
      window.__initialWidths = []
      const start = performance.now()
      const sample = () => {
        const width = document.querySelector('.cn-workspace')?.getBoundingClientRect().width
        if (width != null) window.__initialWidths.push(width)
        if (performance.now() - start < 700) requestAnimationFrame(sample)
      }
      requestAnimationFrame(sample)
    },
  })
  await page.waitForTimeout(500)
  const initialWidths = await page.evaluate(() => window.__initialWidths)
  assert.ok(initialWidths.length > 5)
  assert.ok(initialWidths.every(width => Math.abs(width - 256) < 0.6))

  const app = page.locator('.cn-app')
  const workspace = page.locator('.cn-workspace')
  const width = locator => locator.evaluate(el => el.getBoundingClientRect().width)
  await page.getByRole('button', { name: '快捷记录', exact: true }).click()
  await page.locator('.cn-card').first().waitFor()
  assert.equal(await app.getAttribute('data-split'), 'false')

  const cardMotion = await page.locator('.cn-card').first().evaluate(el => ({
    properties: getComputedStyle(el).transitionProperty,
    duration: getComputedStyle(el).transitionDuration,
  }))
  assert.match(cardMotion.properties, /box-shadow/)
  assert.match(cardMotion.duration, /0\.16s/)
  await page.getByRole('button', { name: '排序', exact: true }).click()
  const sortMenu = page.getByRole('group', { name: '排序方式' })
  await sortMenu.waitFor()
  assert.deepEqual(await sortMenu.evaluate(el => ({
    name: getComputedStyle(el).animationName,
    duration: getComputedStyle(el).animationDuration,
  })), { name: 'cn-popover-in', duration: '0.12s' })
  await page.keyboard.press('Escape')

  const switchFrames = await page.evaluate(() => new Promise(resolve => {
    const app = document.querySelector('.cn-app')
    const frames = []
    const button = Array.from(document.querySelectorAll('.cn-nav-item'))
      .find(el => el.textContent?.includes('文档'))
    button.click()
    const sample = () => {
      const target = document.querySelector('.cn-workspace')
      frames.push({
        width: target?.getBoundingClientRect().width,
        motion: app.getAttribute('data-pane-motion'),
        duration: target ? getComputedStyle(target).transitionDuration : '',
      })
      if (frames.length < 10) requestAnimationFrame(sample)
      else resolve(frames)
    }
    requestAnimationFrame(sample)
  }))
  assert.ok(switchFrames.every(frame => Math.abs(frame.width - 256) < 0.6))
  assert.equal(switchFrames[0].motion, 'false')
  assert.equal(switchFrames[0].duration, '0s')
  await page.waitForTimeout(80)
  assert.equal(await app.getAttribute('data-pane-motion'), 'true')
  assert.equal(await workspace.evaluate(el => getComputedStyle(el).transitionDuration), '0.16s')

  const collapseFrames = await page.evaluate(() => new Promise(resolve => {
    const frames = []
    document.querySelector('.cn-sidebar-edge[aria-controls="cn-index"]').click()
    const sample = () => {
      frames.push(document.querySelector('.cn-workspace')?.getBoundingClientRect().width)
      if (frames.length < 18) requestAnimationFrame(sample)
      else resolve(frames)
    }
    requestAnimationFrame(sample)
  }))
  assert.ok(collapseFrames.some(frame => frame > 28 && frame < 254))
  assert.equal(Math.round(collapseFrames.at(-1)), 26)

  await page.waitForTimeout(220)
  await page.evaluate(() => {
    window.__previewFrames = []
    const sample = () => {
      const main = document.querySelector('.cn-main')
      const header = document.querySelector('.cn-header--index')
      const edge = document.querySelector('.cn-sidebar-edge[aria-controls="cn-index"]')
      window.__previewFrames.push([
        main?.getBoundingClientRect().width,
        header?.getBoundingClientRect().width,
        edge?.getBoundingClientRect().x,
      ])
      if (window.__previewFrames.length < 28) requestAnimationFrame(sample)
    }
    requestAnimationFrame(sample)
  })
  const workspaceBox = await workspace.boundingBox()
  assert.ok(workspaceBox)
  await page.mouse.move(workspaceBox.x + 10, 300)
  await page.waitForFunction(() => document.querySelector('.cn-workspace')?.getAttribute('data-index-preview') === 'true')
  await page.waitForTimeout(320)
  const previewFrames = await page.evaluate(() => window.__previewFrames)
  assert.ok(previewFrames.some(([main]) => main > 26 && main < 255))
  assert.ok(previewFrames.some(([, header]) => header > 1 && header < 255))
  const previewLayout = await page.evaluate(() => {
    const result = selector => {
      const box = document.querySelector(selector).getBoundingClientRect()
      return { x: box.x, width: box.width, opacity: getComputedStyle(document.querySelector(selector)).opacity }
    }
    return {
      main: result('.cn-main'),
      header: result('.cn-header--index'),
      edge: result('.cn-sidebar-edge[aria-controls="cn-index"]'),
    }
  })
  assert.equal(Math.round(previewLayout.main.width), 256)
  assert.equal(Math.round(previewLayout.header.width), 256)
  assert.equal(previewLayout.main.opacity, '1')
  assert.equal(Math.round(previewLayout.edge.x), Math.round(workspaceBox.x + 256 - 8))

  await page.mouse.move(1000, 300)
  await page.waitForFunction(() => document.querySelector('.cn-workspace')?.getAttribute('data-index-preview') === 'false')
  await page.waitForTimeout(220)
  assert.equal(Math.round(await width(page.locator('.cn-main'))), 26)

  await page.locator('.cn-sidebar-edge[aria-controls="cn-index"]').evaluate(el => el.click())
  await page.waitForTimeout(220)
  const edgeBox = await page.locator('.cn-sidebar-edge[aria-controls="cn-index"]').boundingBox()
  assert.ok(edgeBox)
  await page.mouse.move(edgeBox.x + 8, 300)
  await page.mouse.down()
  await page.mouse.move(edgeBox.x + 48, 300, { steps: 4 })
  await page.waitForFunction(() => document.querySelector('.cn-app')?.getAttribute('data-resizing') === 'true')
  const resizing = await page.evaluate(() => {
    const elements = [
      '.cn-workspace',
      '.cn-sidebar-slot',
      '.cn-header--index',
    ]
    return {
      widths: elements.map(selector => document.querySelector(selector).getBoundingClientRect().width),
      durations: elements.map(selector => getComputedStyle(document.querySelector(selector)).transitionDuration),
      motion: getComputedStyle(document.querySelector('.cn-workspace')).transitionProperty,
    }
  })
  assert.ok(Math.abs(resizing.widths[0] - 296) < 2)
  assert.ok(resizing.durations.every(duration => duration === '0s'))
  assert.equal(resizing.motion, 'flex-basis')
  await page.mouse.up()
  await page.waitForFunction(() => document.querySelector('.cn-app')?.getAttribute('data-resizing') === 'false')
  assert.ok(Math.abs(await width(workspace) - 296) < 1)
})

test('目录跳转平滑，宽屏目录自动定位不扰动正文滚动', async t => {
  const sections = [
    '## Prerequisites\n\n',
    '开头正文。\n\n'.repeat(6),
    ...Array.from({ length: 36 }, (_, i) => `## Section ${i + 1}\n\n第 ${i + 1} 节正文。\n\n`),
  ].join('')
  const page = await open(t, {
    mode: 'split',
    content: sections,
    viewport: { width: 1800, height: 940 },
  })
  const body = page.locator('.cn-modal-scroll')
  const wide = page.locator('.cn-outline-wide')
  await wide.waitFor({ state: 'visible' })
  assert.ok(await wide.locator('.cn-outline-wide-row').count() > 30)
  const section20 = wide.getByRole('button', { name: 'Section 20', exact: true })
  await section20.waitFor()

  await page.evaluate(() => {
    window.__scrollFrames = []
    const scroller = document.querySelector('.cn-modal-scroll')
    const start = performance.now()
    const sample = () => {
      window.__scrollFrames.push(scroller.scrollTop)
      if (performance.now() - start < 700) requestAnimationFrame(sample)
    }
    requestAnimationFrame(sample)
  })
  await section20.click()
  await page.waitForTimeout(700)
  const scrollFrames = await page.evaluate(() => window.__scrollFrames)
  const destination = scrollFrames.at(-1)
  assert.ok(destination > 300)
  assert.ok(scrollFrames.some(position => position > 0 && position < destination - 4))

  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  })
  await body.evaluate(el => { el.scrollTop = el.scrollHeight })
  await page.waitForFunction(() => {
    const nav = document.querySelector('.cn-outline-wide')
    const current = nav?.querySelector('[aria-current="location"]')
    if (!nav || !current) return false
    const navBox = nav.getBoundingClientRect()
    const rowBox = current.closest('.cn-outline-wide-row').getBoundingClientRect()
    return current.textContent?.trim() === 'Section 36' &&
      rowBox.top >= navBox.top - 1 && rowBox.bottom <= navBox.bottom + 1
  })
  assert.ok(await wide.evaluate(el => el.scrollTop) > 0)
  assert.ok(await body.evaluate(el =>
    Math.abs(el.scrollTop + el.clientHeight - el.scrollHeight) < 2))

  await page.emulateMedia({ reducedMotion: 'reduce' })
  const instantFrames = await page.evaluate(() => new Promise(resolve => {
    const scroller = document.querySelector('.cn-modal-scroll')
    const link = Array.from(document.querySelectorAll('.cn-outline-wide button'))
      .find(el => el.textContent?.trim() === 'Section 20')
    scroller.scrollTop = 0
    window.requestAnimationFrame(() => {
      link.click()
      const frames = []
      const sample = () => {
        frames.push(scroller.scrollTop)
        if (frames.length < 4) window.requestAnimationFrame(sample)
        else resolve(frames)
      }
      sample()
    })
  }))
  assert.ok(instantFrames[0] > 300)
  assert.ok(instantFrames.every(position => position === instantFrames[0]))
})

for (const theme of ['light', 'dark']) {
  test(theme + ' 空库、归档、回收站与标签空页采用统一空状态层级', async t => {
    const page = await open(t, { mode: 'grid', theme, empty: true })
    const empty = page.locator('.cn-main > .cn-empty-state')
    await empty.waitFor()
    assert.equal(await empty.locator('.cn-empty-title').innerText(), '还没有笔记')
    assert.match(await empty.locator('.cn-empty-description').innerText(), /保存/)
    assert.equal(await empty.getByRole('button', { name: '新建笔记' }).count(), 0)
    const styles = await empty.evaluate(el => {
      const icon = el.querySelector('.cn-empty-icon')
      const title = el.querySelector('.cn-empty-title')
      const desc = el.querySelector('.cn-empty-description')
      return {
        icon: [
          icon.getBoundingClientRect().width, icon.getBoundingClientRect().height,
          getComputedStyle(icon).borderRadius, getComputedStyle(icon).backgroundColor,
        ],
        title: [getComputedStyle(title).fontSize, getComputedStyle(title).fontWeight, getComputedStyle(title).color],
        desc: [getComputedStyle(desc).fontSize, getComputedStyle(desc).color],
        crow: el.querySelector('.cn-empty-crow').getBoundingClientRect().width,
      }
    })
    assert.deepEqual(styles.icon, [
      64, 64, '8px', theme === 'light' ? 'rgb(239, 240, 240)' : 'rgb(44, 47, 53)',
    ])
    assert.deepEqual(styles.title, [
      '15px', '500', theme === 'light' ? 'rgb(33, 36, 42)' : 'rgb(236, 237, 236)',
    ])
    assert.deepEqual(styles.desc, [
      '13px', theme === 'light' ? 'rgb(116, 125, 136)' : 'rgb(150, 158, 153)',
    ])
    assert.equal(styles.crow, 34)

    await page.locator('.cn-nav-item[title="归档"]').click()
    await page.locator('.cn-empty-title').getByText('暂无归档笔记').waitFor()
    assert.match(await page.locator('.cn-empty-description').innerText(), /归档后/)
    assert.equal(await page.locator('.cn-empty-icon svg').count(), 1)

    await page.locator('.cn-nav-item[title="回收站"]').click()
    await page.locator('.cn-empty-title').getByText('回收站为空').waitFor()
    assert.match(await page.locator('.cn-empty-description').innerText(), /菜单选择删除/)
    const banner = page.locator('.cn-trash-banner')
    await banner.waitFor()
    assert.equal(await banner.locator('svg').count(), 1)
    assert.equal(
      await banner.evaluate(el => getComputedStyle(el).backgroundColor),
      theme === 'light' ? 'rgb(239, 240, 240)' : 'rgb(44, 47, 53)',
    )
    assert.equal(await banner.evaluate(el => getComputedStyle(el).borderRadius), '8px')
    assert.equal(await banner.getByRole('button', { name: '清空回收站' }).count(), 0)

    await page.evaluate(() => { location.hash = '#label/' + encodeURIComponent('空标签') })
    await page.locator('.cn-empty-title').getByText('尚无带有“空标签”标签的笔记').waitFor()
    assert.match(await page.locator('.cn-empty-description').innerText(), /空标签/)
    assert.equal(await page.locator('.cn-empty-title').getAttribute('title'), '空标签')
  })
}

test('列表空库在主区提供新建，搜索无结果可清除条件', async t => {
  const page = await open(t, { mode: 'split', empty: true })
  const empty = page.locator('.cn-reader--empty .cn-empty-state')
  await empty.waitFor()
  assert.equal(await page.locator('.cn-index-empty').innerText(), '暂无笔记')
  const workspaceBox = await page.locator('.cn-workspace').boundingBox()
  const readerBox = await page.locator('.cn-reader--empty').boundingBox()
  assert.ok(workspaceBox && readerBox)
  assert.ok(Math.abs(workspaceBox.width - 256) < 1)
  assert.ok(readerBox.x >= workspaceBox.x + workspaceBox.width - 1)
  const create = empty.getByRole('button', { name: '新建笔记' })
  assert.equal(await create.evaluate(el => el.getBoundingClientRect().height), 32)
  await create.click()
  await page.locator('.cn-reader .cn-modal-body').waitFor()
  assert.equal(await page.locator('.cn-reader--empty').count(), 0)

  const searching = await open(t, { mode: 'split' })
  const search = searching.locator('#cn-global-search-input')
  await search.fill('不存在的关键词')
  const noMatch = searching.locator('.cn-reader--empty .cn-empty-state')
  await noMatch.waitFor()
  assert.equal(await searching.locator('.cn-index-empty').innerText(), '没有匹配的笔记')
  assert.equal(await noMatch.locator('.cn-empty-title').innerText(), '没有匹配的笔记')
  assert.match(await noMatch.locator('.cn-empty-description').innerText(), /关键词|筛选条件/)
  const clear = noMatch.getByRole('button', { name: '清除搜索条件' })
  assert.equal(await clear.evaluate(el => el.getBoundingClientRect().height), 32)
  await clear.click()
  await searching.getByRole('heading', { name: 'Prerequisites' }).waitFor()
  assert.equal(await search.inputValue(), '')
  assert.equal(await searching.locator('.cn-reader--empty').count(), 0)
})

test('列表回收站提示条位于目录栏内，正文只读且还原与清空保持可用', async t => {
  const page = await open(t, { mode: 'split', trash: true })
  const reader = page.locator('.cn-reader')
  await reader.locator('.cn-modal-body').waitFor()
  assert.equal(await reader.locator('.ProseMirror').getAttribute('contenteditable'), 'false')
  assert.equal(await reader.locator('.cn-note-title-input').evaluate(el => el.readOnly), true)

  const banner = page.locator('.cn-main > .cn-trash-banner')
  const bannerBox = await banner.boundingBox()
  const entryBox = await page.locator('.cn-entry').first().boundingBox()
  assert.ok(bannerBox && entryBox)
  assert.ok(bannerBox.y >= 78 && bannerBox.y < 110)
  assert.ok(bannerBox.width <= 244)
  assert.ok(entryBox.y >= bannerBox.y + bannerBox.height)
  assert.equal(await banner.evaluate(el => getComputedStyle(el).fontStyle), 'normal')
  assert.equal(await banner.evaluate(el => getComputedStyle(el).borderRadius), '8px')
  assert.equal(await banner.locator('span').evaluate(el => el.getBoundingClientRect().height), 18)

  await reader.getByRole('button', { name: '还原' }).click()
  await page.waitForFunction(() => document.querySelectorAll('.cn-entry').length === 1)
  assert.equal(await page.locator('.cn-reader .cn-note-title-input').inputValue(), '对照笔记')

  await banner.getByRole('button', { name: '清空回收站' }).click()
  const confirm = page.getByRole('alertdialog')
  await confirm.waitFor()
  assert.equal(await confirm.getByRole('button', { name: '取消' }).evaluate(el =>
    document.activeElement === el), true)
  await page.keyboard.press('Escape')
  await confirm.waitFor({ state: 'hidden' })

  await banner.getByRole('button', { name: '清空回收站' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: '清空回收站' }).click()
  const empty = page.locator('.cn-reader--empty .cn-empty-state')
  await empty.waitFor()
  assert.equal(await empty.locator('.cn-empty-title').innerText(), '回收站为空')
  assert.equal(await page.locator('.cn-index-empty').innerText(), '回收站为空')
  assert.equal(await banner.getByRole('button', { name: '清空回收站' }).count(), 0)
})

for (const theme of ['light', 'dark']) {
  test(theme + ' Toast 与错误条保持轻量表面、撤销和关闭', async t => {
    const page = await open(t, { mode: 'grid', theme })
    const card = page.locator('article[data-note-id="0"]')
    await card.focus()
    await page.keyboard.press('e')
    const toast = page.locator('.cn-snackbar')
    await toast.waitFor()
    assert.equal(await toast.locator('span').first().innerText(), '已归档')
    assert.equal(
      await toast.evaluate(el => getComputedStyle(el).backgroundColor),
      theme === 'light' ? 'rgb(255, 255, 255)' : 'rgb(35, 38, 43)',
    )
    assert.equal(await toast.evaluate(el => getComputedStyle(el).borderRadius), '8px')
    assert.equal(await toast.evaluate(el => getComputedStyle(el).borderTopWidth), '1px')
    assert.equal(await toast.evaluate(el => getComputedStyle(el).fontSize), '13px')
    const undo = toast.locator('.cn-snackbar-undo')
    assert.equal(
      await undo.evaluate(el => getComputedStyle(el).color),
      theme === 'light' ? 'rgb(0, 185, 107)' : 'rgb(64, 216, 154)',
    )
    assert.equal(await toast.getByRole('button', { name: '关闭通知' }).count(), 1)
    await undo.click()
    await toast.waitFor({ state: 'hidden' })
    await page.locator('article[data-note-id="0"]').waitFor()

    await nativeWorkspace(page)
    await page.evaluate(() => { window.save = async () => { throw new Error('磁盘已满') } })
    const restored = page.locator('article[data-note-id="0"]')
    await restored.hover()
    await restored.getByRole('button', { name: '置顶笔记' }).click()
    const error = page.locator('.cn-error-banner[role="alert"]')
    await error.waitFor()
    assert.match(await error.innerText(), /磁盘已满/)
    assert.equal(await error.locator('svg.cn-feedback-icon').count(), 1)
    assert.equal(await error.evaluate(el => getComputedStyle(el).borderRadius), '8px')
    assert.equal(await error.evaluate(el => getComputedStyle(el).borderTopWidth), '1px')
    assert.equal(
      await error.evaluate(el => getComputedStyle(el).backgroundColor),
      theme === 'light' ? 'rgb(255, 255, 255)' : 'rgb(35, 38, 43)',
    )
    await error.getByRole('button', { name: '关闭错误提示' }).click()
    await error.waitFor({ state: 'hidden' })
  })
}

test('损坏的草稿数据保留原值并显示可读警告条', async t => {
  const page = await open(t, {
    mode: 'grid',
    init: () => localStorage.setItem('crow-test-note:drafts-v1:/local/Crow Note', '{bad'),
  })
  const error = page.locator('.cn-error-banner[role="alert"]')
  await error.waitFor()
  assert.equal(await error.innerText(), '草稿无法读取，已保留原数据。请先备份输入内容。')
  assert.equal(await error.locator('svg.cn-feedback-icon').count(), 1)
  assert.equal(await error.evaluate(el => getComputedStyle(el).borderRadius), '8px')
  assert.equal(await error.evaluate(el => getComputedStyle(el).borderTopWidth), '1px')
  assert.equal(
    await page.evaluate(() => localStorage.getItem('crow-test-note:drafts-v1:/local/Crow Note')),
    '{bad',
  )
})
