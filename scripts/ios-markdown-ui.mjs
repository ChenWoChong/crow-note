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
    localStorage.setItem('crow-note:ios-library', 'device')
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

test('旧清单里的标题、代码和任务原位编辑，任务快捷键只改当前段落', async t => {
  const content = '## 手册\n\n- [x] 已归档\n- [ ] 待处理\n\n第三件事\n\n~~~md\n- [ ] 保留示例\n~~~'
  const page = await phone(t, { content, first: { isChecklist: true } })
  const editor = await detail(page)
  const body = editor.locator('.ProseMirror')
  assert.equal(await body.getByRole('checkbox').count(), 2)
  assert.equal(await body.locator('h2').innerText(), '手册')
  await body.getByText('第三件事').click()
  await page.keyboard.press('Meta+Shift+8')
  assert.equal(await body.getByRole('checkbox').count(), 3)
  assert.equal(await editor.locator('.cn-ios-checklist').count(), 0)
  await button(editor, '完成').tap()
  await editor.waitFor({ state: 'detached' })
  const note = (await workspace(page)).notes[0]
  assert.equal(note.isChecklist, false)
  assert.match(note.content, /## 手册/)
  assert.match(note.content, /\[ \] 第三件事/)
  assert.match(note.content, /- \[ \] 保留示例/)
  const restored = await detail(page)
  assert.equal(await restored.getByRole('checkbox').count(), 3)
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

test('单独打开旧纯清单仍按原顺序，可切到手机分组再回原文，不偷偷写文件', async t => {
  const content = '- [x] 香草\n- [ ] 柠檬\n- [x] 牛奶'
  const page = await phone(t, { content, first: { isChecklist: true } })
  const editor = await detail(page)
  assert.deepEqual(await editor.locator('.cn-md-task p').allTextContents(), ['香草', '柠檬', '牛奶'])
  await button(editor, '按完成状态分组').tap()
  assert.equal(await editor.getByLabel('清单内容').inputValue(), '柠檬')
  assert.equal(await editor.getByLabel('已完成清单').inputValue(), '香草\n牛奶')
  await button(editor, '按原顺序编辑').tap()
  await editor.locator('.ProseMirror').waitFor()
  assert.deepEqual(await editor.locator('.cn-md-task p').allTextContents(), ['香草', '柠檬', '牛奶'])
  await button(editor, '完成').tap()
  await editor.waitFor({ state: 'detached' })
  const note = (await workspace(page)).notes[0]
  assert.equal(note.isChecklist, true)
  assert.equal(note.content, content)
})

test('触控上移任务和撤销保持富文本、完成状态及原有正文', async t => {
  const page = await phone(t, { content: '开场\n\n- [x] **相机**\n- [ ] 车票\n\n收尾' })
  const editor = await detail(page)
  const body = editor.locator('.ProseMirror')
  await body.getByText('车票', { exact: true }).tap()
  await button(editor, '格式').tap()
  await button(editor, '上移任务').tap()
  assert.deepEqual(await body.locator('.cn-md-task p').allTextContents(), ['车票', '相机'])
  assert.ok(await body.getByRole('checkbox').nth(1).isChecked())
  assert.ok(await button(editor, '上移任务').isDisabled())
  await button(editor, '撤销输入').tap()
  assert.deepEqual(await body.locator('.cn-md-task p').allTextContents(), ['相机', '车票'])
  assert.equal(await body.locator('strong').textContent(), '相机')
  assert.equal(await body.locator(':scope > p').first().textContent(), '开场')
  assert.equal(await body.locator(':scope > p').last().textContent(), '收尾')
})

test('从专用清单保存后，卡片立即显示可勾选的任务，正文不会误报成输入框', async t => {
  const page = await phone(t, { content: '旧记录' })
  await page.locator('.cn-ios-quick').waitFor()
  await button(page, '新建清单').tap()
  const editor = page.locator('.cn-ios-editor')
  await editor.getByLabel('清单内容').fill('核对日期\n整理照片')
  await button(editor, '保存').tap()
  await editor.waitFor({ state: 'detached' })
  const card = page.locator('article').filter({ hasText: '核对日期' }).first()
  await card.getByRole('checkbox', { name: '核对日期' }).tap()
  assert.equal(await card.getByRole('textbox').count(), 0)
  await page.waitForFunction(() => document.querySelector('article [aria-label="核对日期"]')?.ariaChecked === 'true')
  await card.getByRole('button', { name: /核对日期/ }).tap()
  await editor.locator('.ProseMirror').waitFor()
  assert.ok(await editor.getByRole('checkbox').first().isChecked())
})

test('速记和全文有相同格式工具，按选区插入链接与第三级标题', async t => {
  const page = await phone(t, { content: '原始段落' })
  const quick = page.locator('.cn-ios-quick')
  const input = quick.locator('.ProseMirror')
  await input.tap()
  await page.keyboard.insertText('准备工作')
  await button(quick, '速记格式').tap()
  const tools = scope => scope.getByRole('group', { name: '文字格式' })
  const labels = scope => tools(scope).locator('button').evaluateAll(nodes => nodes.map(node => node.ariaLabel))
  const actions = await labels(quick)
  for (const name of ['撤销输入', '重做', '段落样式', '粗体', '斜体', '下划线', '删除线', '行内代码', '任务列表', '插入链接', '更多格式']) {
    assert.ok(actions.includes(name), name + ' 没有入口')
  }
  await button(quick, '段落样式').tap()
  await button(page, '标题 3').tap()
  assert.equal(await input.locator('h3').textContent(), '准备工作')
  await page.keyboard.press('Meta+ArrowRight')
  await page.keyboard.press('Enter')
  await page.keyboard.insertText('参考手册')
  await page.keyboard.press('Shift+Meta+ArrowLeft')
  await button(tools(quick), '插入链接').tap()
  await page.getByLabel('链接地址').fill('https://example.org/guide')
  await button(page, '插入').tap()
  assert.equal(await input.locator('a').innerText(), '参考手册')
  await button(quick, '继续草稿').tap()
  const editor = page.locator('.cn-ios-editor')
  await button(editor, '格式').tap()
  assert.deepEqual(await labels(editor), actions)
  assert.equal(await editor.locator('h3').textContent(), '准备工作')
  assert.equal(await editor.locator('.ProseMirror a').getAttribute('href'), 'https://example.org/guide')
  await button(editor, '保存').tap()
  await editor.waitFor({ state: 'detached' })
  assert.ok((await workspace(page)).notes.some(note => note.content.includes('### 准备工作') && note.content.includes('[参考手册](https://example.org/guide)')))
})

test('更多格式包含桌面块操作，代码内不让富文本命令覆盖语言和内容', async t => {
  const page = await phone(t, { content: '~~~js\nconst ready = true\n~~~' })
  const editor = await detail(page)
  await editor.locator('.cm-content').tap()
  await button(editor, '格式').tap()
  for (const name of ['任务列表','插入链接','粗体','删除线']) assert.ok(await button(editor, name).isDisabled(), name)
  await button(editor, '更多格式').tap()
  const sheet = page.getByRole('dialog', { name: '更多格式' })
  for (const name of ['附件','引用','分隔线','插入表格','清除格式','增加缩进','减少缩进','代码块']) {
    assert.ok(await button(sheet, name).isDisabled(), name)
  }
  await button(sheet, '关闭').tap()
  await button(editor, '完成').tap()
  await editor.waitFor({ state: 'detached' })
  assert.equal((await workspace(page)).notes[0].content, '~~~js\nconst ready = true\n~~~')
})

test('附件经笔记库插入链接，提交后再次打开保留文件名和内容', async t => {
  const page = await phone(t, { content: '会议记录' })
  const editor = await detail(page)
  const body = editor.locator('.ProseMirror')
  await body.tap()
  await page.keyboard.press('Meta+ArrowRight')
  await button(editor, '格式').tap()
  await button(editor, '更多格式').tap()
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), button(page, '附件').tap()])
  await chooser.setFiles({ name: '预算 2026.txt', mimeType: 'text/plain', buffer: Buffer.from('draft') })
  await body.locator('a').waitFor()
  assert.equal(await body.locator('a').textContent(), '预算 2026.txt')
  await button(editor, '完成').tap()
  await editor.waitFor({ state: 'detached' })
  const note = (await workspace(page)).notes[0]
  assert.match(note.content, /会议记录\[预算 2026.txt\]\(data:.*base64,ZHJhZnQ=\)/)
  assert.deepEqual(note.images, [])
  const reopened = await detail(page)
  assert.equal(await reopened.locator('.ProseMirror a').textContent(), '预算 2026.txt')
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

test('章节目录跟随真实标题，折叠层级，跳转和返回不改正文', async t => {
  const content = ['# 窗边记录', '### 日出', mixed, '## 正午', '阳光。\n\n'.repeat(9),
    '### 西窗', '夕阳。\n\n'.repeat(6), '## 天黑', '### 入夜', '安静了。'].join('\n\n')
  const page = await phone(t, { content, width: 320 })
  const editor = await detail(page)
  const trigger = button(editor, '章节目录')
  await trigger.tap()
  const list = page.getByRole('dialog', { name: '章节目录' })
  const current = list.locator('[aria-current=location]')
  assert.equal(await current.innerText(), '离线工作手册')
  await button(list, '收起 窗边记录').tap()
  assert.equal(await button(list, '西窗').count(), 0)
  await button(list, '展开 窗边记录').tap()
  await button(list, '正午').tap()
  await list.waitFor({ state: 'hidden' })
  const writing = editor.locator('.cn-ios-writing')
  await page.waitForFunction(() => {
    const title = [...document.querySelectorAll('.cn-ios-writing h2')].find(node => node.textContent === '正午')
    return title && Math.abs(title.getBoundingClientRect().top - document.querySelector('.cn-ios-writing').getBoundingClientRect().top - 16) < 3
  })
  await trigger.tap()
  assert.equal(await current.innerText(), '正午')
  await button(list, '天黑').tap()
  await trigger.tap()
  assert.equal(await current.innerText(), '天黑', '末尾多个标题不能覆盖指定章节')
  await button(list, '离线工作手册').tap()
  assert.equal(await writing.evaluate(n => n.scrollTop), 0)
  await button(editor, '完成').tap()
  assert.equal((await workspace(page)).notes[0].content, content)
})

test('全文的标签、图片在正文前，字数与桌面一致，复制取当前内容', async t => {
  const content = '## 第一节\n\n**随笔**   🌳'
  const page = await phone(t, { content, first: { labels: ['随想'], images: ['data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs='] } })
  const editor = await detail(page)
  const body = editor.locator('.ProseMirror')
  assert.ok(await editor.locator('.cn-ios-tags').evaluate(tags => {
    const paper = tags.parentElement
    const before = (a, b) => a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING
    const image = paper.querySelector('img')
    return before(paper.querySelector('.cn-ios-title'), tags) && before(tags, image) && before(image, paper.querySelector('.ProseMirror'))
  }))
  assert.equal(await button(editor, '章节目录').count(), 0)
  const counter = editor.getByLabel('正文字数')
  assert.equal(await counter.innerText(), content.replace(/\s/g, '').length + ' 字')
  const title = editor.getByLabel('笔记标题')
  await title.fill('林间\n手记')
  assert.equal(await title.inputValue(), '林间 手记')
  await body.locator('p').last().tap()
  await page.keyboard.press('End')
  await page.keyboard.insertText('好')
  await button(editor, '复制').tap()
  const copied = await page.evaluate(() => window.copied)
  assert.equal(copied, '林间 手记\n\n' + content + '好\n')
  assert.equal(await counter.innerText(), (content.replace(/\s/g, '').length + 1) + ' 字')
  await button(editor, '完成').tap()
  await editor.waitFor({ state: 'hidden' })
  const saved = (await workspace(page)).notes[0]
  assert.equal(copied, saved.title + '\n\n' + saved.content)
})

for (const theme of ['light', 'dark']) {
  test('卡片按桌面分组并使用同一画布，图钉和编辑可直接触控 · ' + theme, async t => {
    const page = await phone(t, { theme, width: 320, first: { pinned: true, labels: ['随想', '山川'.repeat(35)] },
      extra: [{ title: '另一篇', content: '简短正文' }] })
    const card = page.locator('#ios-note-0')
    await card.locator('.ProseMirror').waitFor()
    assert.deepEqual(await page.locator('.cn-ios-feed > h2').allTextContents(), ['已固定', '其他'])
    const buttonTag = button(card, '#随想')
    assert.equal(await buttonTag.textContent(), '随想')
    for (const target of [button(card, '取消置顶'), button(card, '编辑笔记'), button(card, '更多操作'), buttonTag]) {
      const box = await target.boundingBox()
      assert.ok(box.height >= 44 && box.width >= 44 && box.x + box.width <= 320)
    }
    assert.ok(await card.evaluate(node => {
      const sample = document.createElement('i')
      sample.style.transition = 'none'
      node.appendChild(sample)
      const same = (target, name) => {
        sample.style.backgroundColor = 'var(--cn-' + name + ')'
        return getComputedStyle(target).backgroundColor === getComputedStyle(sample).backgroundColor
      }
      const valid = same(node.closest('.cn-ios'), 'card-canvas') && same(node.querySelector('.cn-ios-card'), 'surface') &&
        same(node.querySelector('.cn-ios-tags span'), 'pill-active') && node.scrollWidth <= node.clientWidth
      sample.remove()
      return valid
    }))
    await button(card, '取消置顶').tap()
    await button(card, '置顶笔记').waitFor()
    assert.equal(await page.locator('.cn-ios-feed > h2').count(), 0)
    assert.equal((await workspace(page)).notes.find(n => n.id === '0').content, mixed)
    await button(card, '置顶笔记').tap()
    await button(card, '取消置顶').waitFor()
    assert.equal(await page.locator('article').first().getAttribute('id'), 'ios-note-0')
    await button(card, '编辑笔记').tap()
    await page.locator('.cn-ios-writing .ProseMirror:focus').waitFor()
    await button(page, '完成').tap()
    await buttonTag.tap()
    await button(page, '随想，排序与操作').waitFor()
    assert.equal(await page.locator('article').count(), 1)
  })
}

test('回收站卡片没有置顶和直接编辑，仍需二次确认', async t => {
  const page = await phone(t, { route: 'trash', first: { trashed: true, pinned: true } })
  const row = page.locator('#ios-note-0')
  assert.equal(await row.getByRole('button', { name: /置顶|编辑笔记/ }).count(), 0)
  await button(row, '更多操作').tap()
  await button(page, '永久删除').tap()
  await page.getByText('永久删除这条笔记？', { exact: true }).waitFor()
  await button(page, '取消').tap()
  assert.equal((await workspace(page)).notes[0].content, mixed)
})

test('单栏列表沿用桌面标题，切换和重开保留视图，直接编辑仍用完整 Markdown', async t => {
  const page = await phone(t, { width: 375, first: { pinned: true },
    extra: [{ title: '', content: '## 可靠的离线编辑' }, { title: '没有溢出的超长标题'.repeat(18), content: '正文' }] })
  const row = page.locator('#ios-note-0')
  await button(page, '列表视图').tap()
  assert.equal(await button(page, '列表视图').getAttribute('aria-pressed'), 'true')
  await row.locator('.cn-ios-entry').waitFor()
  assert.equal(await page.locator('article .ProseMirror').count(), 0)
  assert.equal(await page.locator('#ios-note-1 .cn-ios-open').innerText(), '可靠的离线...')
  assert.ok(await page.locator('#ios-note-2').evaluate(row => row.clientWidth === row.scrollWidth))
  await page.reload()
  await row.locator('.cn-ios-entry').waitFor()
  await button(row, '离线工作手册').tap()
  const doc = page.locator('.cn-ios-editor')
  await doc.locator('.ProseMirror h2').waitFor()
  assert.equal(await doc.getByRole('checkbox').count(), 2)
  await button(doc, '返回列表').tap()
  await button(row, '更多操作').tap()
  await button(page, '多选笔记').tap()
  await button(page, '选择 离线工作手册').waitFor()
  await button(page, '完成').tap()
  await button(page, '卡片视图').tap()
  await row.locator('.ProseMirror h2').waitFor()
  assert.equal((await workspace(page)).notes[0].content, mixed)
})

test('中途切换视图以正在读的条目为锚点，320pt 顶栏可操作', async t => {
  const page = await phone(t, { width: 320, extra: Array.from({ length: 55 }, (_, i) =>
    ({ content: i % 2 ? mixed : '短句。' })) })
  const row = page.locator('#ios-note-19')
  const position = () => row.evaluate(el => el.getBoundingClientRect().top - el.closest('main').getBoundingClientRect().top)
  const align = () => row.evaluate(el => el.scrollIntoView({ block: 'start' }))
  await align()
  await row.locator('.ProseMirror').waitFor()
  await align()
  for (const name of ['列表视图', '卡片视图']) {
    const target = button(page, name)
    const box = await target.boundingBox()
    assert.ok(box.x >= 0 && box.x + box.width <= 320 && box.width >= 44 && box.height >= 44)
    await target.tap()
    await row.locator(name === '列表视图' ? '.cn-ios-entry' : '.ProseMirror').waitFor()
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    assert.ok(Math.abs(await position()) <= 3, name + '切换后偏移 ' + await position())
  }
  const header = page.locator('.cn-ios-timeline')
  assert.ok(await header.evaluate(el => el.scrollWidth === el.clientWidth))
})

test('320pt 速记把插入与保存分开，长文字的行宽、字数和触控区都保持稳定', async t => {
  const page = await phone(t, { width: 320 })
  const quick = page.locator('.cn-ios-quick')
  const body = quick.locator('.ProseMirror')
  await body.waitFor()
  const before = await body.boundingBox()
  const title = '青色的 海面'
  const text = title.repeat(24)
  await body.tap()
  await page.keyboard.insertText(text)
  const after = await body.boundingBox()
  assert.ok(Math.abs(after.width - before.width) < 1 && after.width >= 256)
  const counter = quick.locator('.cn-ios-count')
  assert.equal(await counter.innerText(), '120')
  assert.ok((await counter.boundingBox()).height <= 24, '字数应保持单行')
  for (const name of ['速记添加图片', '速记任务列表', '速记添加附件', '更多速记操作', '新建笔记', '继续草稿',
    '速记标签', '速记格式', '无序列表', '有序列表', '新建清单', '保存速记']) {
    const target = button(quick, name)
    const box = await target.boundingBox()
    assert.ok(box && box.width >= 44 && box.height >= 44, name)
    assert.ok(await target.evaluate(el => {
      const rect = el.getBoundingClientRect()
      return [rect.left + 4, rect.right - 4].every(x => el.contains(document.elementFromPoint(x, rect.top + rect.height / 2)))
    }), name + ' 被截断')
  }
  assert.equal(await button(quick, '保存速记').textContent(), '保存')
  await button(quick, '速记任务列表').tap()
  await quick.getByRole('checkbox').waitFor()
  await button(quick, '保存速记').tap()
  await page.waitForFunction(() => document.querySelectorAll('article').length === 2)
  assert.ok((await workspace(page)).notes.some(note => note.content.trimEnd() === '* [ ] ' + text))
})

test('万字速记在小屏仍能完整看到字数及保存按钮', async t => {
  const page = await phone(t, { width: 320 })
  const quick = page.locator('.cn-ios-quick')
  await quick.locator('.ProseMirror').tap()
  await page.keyboard.insertText('海'.repeat(12345))
  const count = quick.locator('.cn-ios-count')
  assert.equal(await count.innerText(), '12345')
  assert.ok(await count.evaluate(el => el.scrollWidth <= el.clientWidth && el.clientHeight <= 24))
  const box = await button(quick, '保存速记').boundingBox()
  assert.ok(box.width >= 44 && box.height >= 44 && box.x + box.width <= 320)
})

test('速记菜单置顶、配色、取消放弃和保存并归档', async t => {
  const page = await phone(t, { width: 375 })
  const quick = page.locator('.cn-ios-quick')
  await quick.locator('.ProseMirror').tap()
  await page.keyboard.insertText('哪怕雨还没停')
  const more = button(quick, '更多速记操作')
  const panel = page.getByRole('dialog', { name: '速记操作' })
  await more.tap()
  await button(panel, '置顶').tap()
  await more.tap()
  await button(panel, '取消置顶').waitFor()
  await button(panel, '背景色').tap()
  await button(page, '薄荷绿').tap()
  await more.tap()
  await button(panel, '放弃草稿').tap()
  await button(page, '取消').tap()
  assert.equal(await quick.locator('.ProseMirror').innerText(), '哪怕雨还没停')
  await more.tap()
  await button(panel, '保存并归档').tap()
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('crow-note:browser-workspace-v1')).notes.length === 2)
  const saved = (await workspace(page)).notes.find(note => note.content.includes('哪怕雨还没停'))
  assert.equal(saved.color, 'mint')
  assert.equal(saved.archived, true)
  assert.equal(saved.pinned, false)
  assert.equal(await page.locator('article').count(), 1)
})

test('速记空任务没有可保存内容，不把编辑器占位符算作字数或写入文件', async t => {
  const page = await phone(t)
  const quick = page.locator('.cn-ios-quick')
  await button(quick, '速记任务列表').tap()
  await quick.getByRole('checkbox').waitFor()
  assert.ok(await button(quick, '保存速记').isDisabled())
  assert.equal(await quick.locator('.cn-ios-count').innerText(), '')
  await page.keyboard.press('Meta+Enter')
  assert.equal((await workspace(page)).notes.length, 1)
  await page.keyboard.insertText('归还书籍')
  assert.ok(await button(quick, '保存速记').isEnabled())
})

test('草稿栈可在重启后选择、继续写和单独放弃，保存不会覆盖另一篇', async t => {
  const page = await phone(t, { width: 375 })
  const quick = page.locator('.cn-ios-quick')
  const editor = page.locator('.cn-ios-editor')
  await quick.locator('.ProseMirror').tap()
  await page.keyboard.insertText('山谷和小溪')
  await button(quick, '新建笔记').tap()
  await editor.locator('.ProseMirror:focus').waitFor()
  await page.keyboard.insertText('海边的贝壳')
  await button(editor, '返回列表').tap()
  await page.reload()
  await button(quick, '切换草稿').tap()
  const shelf = page.getByRole('dialog', { name: '草稿' })
  await button(shelf, '继续编辑 山谷和小溪').tap()
  await editor.locator('.ProseMirror:focus').waitFor()
  await page.keyboard.press('End')
  await page.keyboard.insertText('。')
  await button(editor, '返回列表').tap()
  assert.equal((await workspace(page)).notes.length, 1)
  await button(page, '打开导航').tap()
  await button(page, '草稿').tap()
  await button(shelf, '放弃 海边的贝壳').tap()
  await button(page, '取消').tap()
  await button(shelf, '放弃 海边的贝壳').tap()
  await button(page, '放弃草稿').tap()
  assert.equal(await button(shelf, '继续编辑 海边的贝壳').count(), 0)
  await button(shelf, '继续编辑 山谷和小溪。').tap()
  await button(editor, '保存').tap()
  await page.waitForFunction(() => document.querySelectorAll('article').length === 2)
  await page.reload()
  await quick.locator('.ProseMirror').waitFor()
  assert.equal(await button(quick, '继续草稿').count(), 0)
  const saved = (await workspace(page)).notes
  assert.ok(saved.some(note => note.content.trim() === '山谷和小溪。'))
  assert.ok(!saved.some(note => note.content.includes('贝壳')))
})

test('分别恢复每份正文的选区，关闭全文、切换草稿和冷启动后能从原处输入', async t => {
  const page = await phone(t)
  const quick = page.locator('.cn-ios-quick')
  const editor = page.locator('.cn-ios-editor')
  const body = editor.locator('.ProseMirror')
  await button(quick, '新建笔记').tap()
  await body.waitFor()
  await page.keyboard.insertText('Monday Morning')
  for (let i = 0; i < ' Morning'.length; i++) await page.keyboard.press('ArrowLeft')
  for (let i = 0; i < 'Monday'.length; i++) await page.keyboard.press('Shift+ArrowLeft')
  assert.equal(await page.evaluate(() => document.getSelection().toString()), 'Monday')
  await button(editor, '返回列表').tap()
  await button(quick, '新建笔记').tap()
  await body.waitFor()
  await page.keyboard.insertText('Other page')
  // ProseMirror ignores a collapsed selection at the document start during
  // its first 200 ms of focus. Move at keyboard repeat speed.
  for (let i = 0; i < 'Other page'.length; i++) await page.keyboard.press('ArrowLeft', { delay: 25 })
  assert.equal(await page.evaluate(() => document.getSelection().anchorOffset), 0)
  await button(editor, '返回列表').tap()
  await page.reload()
  await button(quick, '切换草稿').tap()
  await button(page, '继续编辑 Monday Morning').tap()
  await editor.locator('.ProseMirror:focus').waitFor()
  await page.keyboard.insertText('Friday')
  assert.equal(await body.innerText(), 'Friday Morning')
  await button(editor, '保存').tap()
  await button(quick, '继续草稿').tap()
  await editor.locator('.ProseMirror:focus').waitFor()
  await page.keyboard.insertText('Next: ')
  assert.equal(await body.innerText(), 'Next: Other page')
  assert.equal((await workspace(page)).notes.length, 2)
})

test('长速记冷启动后恢复卡内阅读位置，不抢焦点，滚到底也能切换草稿', async t => {
  const page = await phone(t, { width: 320, extra: Array.from({ length: 14 }, () => ({ content: '便条' })) })
  const quick = page.locator('.cn-ios-quick')
  const body = quick.locator('.ProseMirror')
  const scroll = quick.locator('.cn-ios-quick-body')
  await body.tap()
  await page.keyboard.insertText('一条很长很长的河。'.repeat(120))
  await body.blur()
  await scroll.evaluate(el => { el.scrollTop = 344 })
  await page.reload()
  await body.waitFor()
  await page.waitForFunction(() => document.querySelector('.cn-ios-quick-body').scrollTop === 344)
  assert.equal(await page.locator('.ProseMirror:focus').count(), 0)
  const trigger = button(page.locator('.cn-ios-capture'), '切换草稿')
  await page.locator('#ios-note-14').scrollIntoViewIfNeeded()
  await trigger.tap()
  await page.getByRole('dialog', { name: '草稿' }).waitFor()
  await button(page, '关闭').tap()
  assert.ok(await trigger.isVisible())
  assert.equal((await workspace(page)).notes.length, 15)
})

test('在草稿列表放弃当前项后，露出的旧草稿仍使用自己的滚动位置', async t => {
  const page = await phone(t)
  const quick = page.locator('.cn-ios-quick')
  const body = quick.locator('.ProseMirror')
  const scroll = quick.locator('.cn-ios-quick-body')
  await body.tap()
  await page.keyboard.insertText('溪流穿过的山谷。'.repeat(136))
  await body.blur()
  await scroll.evaluate(el => { el.scrollTop = 244 })
  await button(quick, '新建笔记').tap()
  const doc = page.locator('.cn-ios-editor')
  await doc.locator('.ProseMirror:focus').waitFor()
  await page.keyboard.insertText('取消的计划')
  await button(doc, '返回列表').tap()
  await button(quick, '切换草稿').tap()
  await button(page, '放弃 取消的计划').tap()
  await button(page, '放弃草稿').tap()
  await button(page, '关闭').tap()
  await body.waitFor()
  assert.equal(await scroll.evaluate(el => el.scrollTop), 244)
})
