// Use production assets and native IPC branches with an in-memory Keychain substitute.
// Run after building desktop and phone bundles. All network requests stay in the test.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { providers } from '../src/lib/cloud.ts'

const { chromium } = await import(process.env.CROW_PLAYWRIGHT || 'playwright')
const origin = 'https://sync.crow.test'
let browser
before(async () => { browser = await chromium.launch({ channel: 'chrome', headless: true }) })
after(async () => { await browser?.close() })

async function open(t, mobile, theme, live = false) {
  const dist = new URL(mobile ? '../src-tauri/target/ios-dist/' : '../dist/', import.meta.url)
  const page = await browser.newPage({
    viewport: mobile ? { width: 402, height: 874 } : { width: 1000, height: 740 },
    isMobile: mobile, hasTouch: mobile, locale: 'zh-CN', reducedMotion: 'reduce',
  })
  const errors = []
  page.setDefaultTimeout(4500)
  page.on('pageerror', e => errors.push(e.message))
  t.after(async () => { await page.close(); assert.deepEqual(errors, []) })
  await page.route('**/*', route => {
    const url = new URL(route.request().url())
    const path = new URL(url.pathname === '/' ? 'index.html' : url.pathname.slice(1), dist)
    if (url.origin !== origin || !path.href.startsWith(dist.href)) {
      errors.push('unexpected network request')
      return route.abort()
    }
    return route.fulfill({ path: fileURLToPath(path) })
  })
  await page.addInitScript(({ theme, live, mobile }) => {
    localStorage.setItem('crow-note:ios-library', 'device')
    for (const key of ['theme', 'ios-appearance']) localStorage.setItem('crow-note:' + key, theme)
    window.isTauri = true
    window.syncCount = 0
    window.reused = false
    const vaultPath = '/local/Crow Note'
    let profiles = []
    const relays = new Map()
    let notes = []
    if (live) {
      localStorage.setItem('crow-note:view', 'split')
      profiles = [{ target: { provider: 'worker', url: 'https://example.org', region: '', bucket: '' }, active: true, manual: false }]
      notes = [{ id: 'one', path: vaultPath + '/one.md', fileName: 'one.md', title: '两端记录', content: '起点',
        revision: 'v1', color: 'default', labels: [], images: [], pinned: false, archived: false, trashed: false,
        createdAt: 1, updatedAt: 1, isChecklist: false, reminder: null }]
      window.writes = []
      window.rejections = 0
      window.transfers = []
      window.change = patch => { window.incoming = patch; window.wake('changed'); window.wake = null }
    }
    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} }
    window.__TAURI_INTERNALS__ = {
      transformCallback: () => 1,
      async invoke(command, { action, payload, target } = {}) {
        switch (command) {
          case 'plugin:path|resolve_directory': return '/local'
          case 'get_default_vault': return vaultPath
          case mobile ? 'load_workspace' : 'load_catalog':
            // Tauri rejects a Result::Err(String) with the string itself.
            if (sessionStorage.vaultError) return Promise.reject(sessionStorage.vaultError)
            return { notes: structuredClone(notes), labels: [], vaultPath }
          case 'save_note':
            if (payload.revision !== notes[0]?.revision) {
              window.rejections++
              throw new Error('原件已变化')
            }
            window.writes.push(payload.content)
            notes[0] = { ...notes[0], ...payload, revision: 'local-' + window.writes.length }
            return structuredClone(notes[0])
          case 'plugin:event|listen':
          case 'plugin:event|unlisten': return null
          case 'cloud_profiles': return structuredClone(profiles)
          case 'cloud_relay': {
            if (target.url !== profiles[0]?.target.url) throw new Error('连接已切换')
            if (action.kind === 'enable') {
              if (action.token !== 'distinct-relay-token') throw new Error('通知令牌错误')
              relays.set(target.url, action.url)
            }
            if (action.kind === 'disable') relays.delete(target.url)
            return relays.get(target.url) ?? null
          }
          case 'cloud_configure': {
            const { kind, target, manual, credentials } = action
            if (kind === 'mode') profiles[0].manual = manual
            else if (kind === 'forget') {
              if (window.removeError) throw new Error('未能移除凭据')
              profiles = profiles.filter(p => p.target.url !== target.url)
            } else {
              if (credentials?.session) throw new Error('上一个服务的临时凭据仍在使用')
              if (credentials?.secret === 'wrong') throw new Error('密钥错误，原连接未变')
              window.reused = !credentials && profiles.some(p => p.target.url === target.url)
              profiles = profiles.filter(p => p.target.url !== target.url)
              for (const profile of profiles) profile.active = false
              profiles.unshift({ target, manual, active: true })
            }
            return
          }
          case 'cloud_wait': return new Promise(resolve => { window.wake = resolve })
          case 'cloud_sync':
            window.syncCount++
            if (window.syncError) throw new Error('暂时离线')
            if (live) {
              window.transfers.push(notes[0]?.content)
              if (window.incoming) {
                if (window.slow) await new Promise(resolve => { window.finish = resolve })
                notes[0] = { ...notes[0], ...window.incoming, revision: 'remote-' + window.syncCount }
                window.incoming = null
                return { pulled: 1, pushed: 0, copies: 0 }
              }
            }
            return { pulled: 0, pushed: 1, copies: 0 }
          case 'cloud_history': return [{ path: '旧版本.md', hash: 'h', seq: 1, at: 1 }]
          case 'cloud_restore': return '恢复的副本.md'
          case 'cloud_disconnect': profiles = profiles.filter(p => !p.active); return
          default: throw new Error(command)
        }
      },
    }
  }, { theme, live, mobile })
  await page.goto(origin)
  if (live) {
    await page.waitForFunction(() => !!window.wake)
    if (mobile) await page.locator('#ios-note-one .cn-ios-open').tap()
    return page
  }
  if (!mobile) await page.getByRole('button', { name: '设置', exact: true }).click()
  await page.getByRole('button', { name: '云同步', exact: true }).click()
  return page
}

for (const mobile of [false, true]) for (const theme of ['light', 'dark']) {
  test((mobile ? 'iPhone' : 'Mac') + ' · ' + theme + ' · 密钥隔离、手动、切换失败、复用与历史', async t => {
    const page = await open(t, mobile, theme)
    const body = page.locator('.cn-cloud-body')
    const field = name => body.locator('[name="' + name + '"]')
    const click = name => body.getByRole('button', { name, exact: true }).click()
    const count = () => page.evaluate(() => window.syncCount)
    await field('provider').waitFor()
    assert.equal(await field('provider').locator('option').count(), Object.keys(providers).length)
    await click('使用临时凭据')
    await field('session').fill('previous-session')
    await field('token').fill('previous-secret')
    await field('provider').selectOption('gcs')
    assert.equal(await field('session').count(), 0)
    assert.equal(await field('token').inputValue(), '')
    for (const provider of Object.keys(providers)) {
      await field('provider').selectOption(provider)
      assert.equal(await field('token').getAttribute('type'), 'password')
      assert.ok(await body.evaluate(el => el.scrollWidth <= el.clientWidth + 1))
      if (provider === 's3') {
        assert.equal(await field('style').isVisible(), false)
        await body.getByText('高级设置', { exact: true }).click()
        assert.equal(await field('prefix').inputValue(), 'crow-note')
      }
      if (mobile) assert.ok(await body.locator('input, select, button').evaluateAll(items =>
        items.every(item => item.getBoundingClientRect().height >= 44)))
    }
    await field('url').fill('https://server.test/DAV/notes')
    await field('access').fill('user')
    await field('token').fill('test-private-password')
    await field('mode').selectOption('manual')
    await click('验证并连接')
    await body.getByText('WebDAV', { exact: true }).waitFor()
    assert.equal(await count(), 0)
    await click('实时通知')
    await click('仍要配置通知')
    await field('relayUrl').fill('https://notify.crow.test')
    assert.equal(await field('relayToken').getAttribute('type'), 'password')
    await field('relayToken').fill('distinct-relay-token')
    await click('验证并启用')
    await body.getByText('https://notify.crow.test', { exact: true }).waitFor()
    assert.equal(await field('relayToken').count(), 0)
    assert.ok(!await page.evaluate(() => /distinct-relay-token/.test(JSON.stringify(localStorage) + document.body.innerText)))
    await click('收起实时通知')
    await click('更新凭据')
    await field('access').fill('new-user')
    await field('token').fill('renewed')
    await click('验证并连接')
    assert.equal(await count(), 0)
    await click('立即同步')
    await body.getByText(/已同步 · 上传 1/).waitFor()
    await click('版本历史')
    await body.getByText('旧版本.md').waitFor()
    assert.equal(await body.getByRole('button', { name: '恢复副本' }).count(), 0)
    await body.getByText('旧版本.md').click()
    await click('恢复副本')
    await page.getByText('已恢复为 恢复的副本.md').waitFor()
    await click('添加连接')
    await field('provider').selectOption('oss')
    await field('bucket').fill('my-notes')
    await field('region').fill('cn-hangzhou')
    await field('access').fill('private-access-id')
    await field('token').fill('wrong')
    await click('连接并同步')
    await body.getByRole('alert').waitFor()
    assert.equal(await count(), 1)
    await field('token').fill('test-private-password')
    await click('连接并同步')
    await body.getByText('阿里云 OSS', { exact: true }).waitFor()
    assert.equal(await count(), 2)
    assert.equal(await body.locator('input').count(), 0)
    assert.ok(!await page.evaluate(() => /test-private-password|private-access-id/.test(
      JSON.stringify(localStorage) + document.body.innerText)))
    await click('切换（手动）')
    assert.ok(await page.evaluate(() => window.reused))
    assert.equal(await count(), 2)
    assert.equal(await field('mode').inputValue(), 'manual')
    assert.equal(await body.getByText('旧版本.md').count(), 0)
    await click('实时通知')
    await body.getByText('https://notify.crow.test', { exact: true }).waitFor()
    await click('更换通知服务')
    await field('relayUrl').fill('https://other.crow.test')
    await field('relayToken').fill('wrong')
    await click('验证并启用')
    await body.getByRole('alert').waitFor()
    await click('收起实时通知')
    await click('实时通知')
    await body.getByText('https://notify.crow.test', { exact: true }).waitFor()
    await click('停用通知')
    await click('仍要配置通知')
    await field('relayUrl').waitFor()
    assert.equal(await field('relayUrl').inputValue(), '')
    assert.equal(await count(), 2)
    await click('收起实时通知')
    await click('切换并同步')
    assert.equal(await count(), 3)
    const more = body.getByRole('button', { name: /^更多操作/ })
    await more.click()
    await body.getByRole('menuitem', { name: '移除凭据' }).click()
    const confirm = page.getByRole('alertdialog')
    await confirm.waitFor()
    await page.evaluate(() => { window.removeError = true })
    await click('移除凭据')
    await confirm.getByRole('alert').filter({ hasText: '未能移除凭据' }).waitFor()
    await page.keyboard.press('Escape')
    assert.equal(await more.evaluate(el => document.activeElement === el), true)
    await click('断开连接')
    assert.equal(await confirm.getByRole('alert').count(), 0)
    await click('取消')
    await page.evaluate(() => { window.removeError = false })
    await more.click()
    await body.getByRole('menuitem', { name: '移除凭据' }).click()
    await click('移除凭据')
    await click('断开连接')
    await click('取消')
    await click('断开连接')
    await click('确认断开')
    await field('provider').waitFor()
    if (mobile) {
      await page.getByRole('button', { name: '返回笔记' }).click()
      await page.getByRole('button', { name: '写笔记' }).waitFor()
    }
  })
}

test('Mac · 设置搜索按连接状态直达对应存储服务和历史，手动同步错误留在状态行', async t => {
  const page = await open(t, false, 'light')
  const search = page.getByLabel('搜索设置')
  const click = name => page.getByRole('button', { name, exact: true }).click()
  const form = page.locator('.cn-cloud-body')
  const field = name => form.locator('[name="' + name + '"]')
  await search.fill('版本历史')
  await page.getByText('连接后可查看版本历史').waitFor()
  assert.equal(await field('provider').count(), 0)
  await click('选择服务')
  await field('provider').waitFor()
  await search.fill('WebDAV')
  await click('填写连接')
  assert.equal(await field('provider').inputValue(), 'webdav')
  await field('url').fill('https://cloud.example.org/notes')
  await field('access').fill('writer')
  await field('token').fill('local-test')
  await field('mode').selectOption('manual')
  await click('验证并连接')
  await search.fill('恢复副本')
  await click('打开')
  await form.getByText('旧版本.md').waitFor()
  assert.equal(await form.getByRole('button', { name: '恢复副本' }).count(), 0)
  await page.evaluate(() => { window.syncError = true })
  await click('立即同步')
  await form.getByRole('alert').filter({ hasText: '暂时离线' }).waitFor()
  assert.equal(await form.getByRole('alert').count(), 1)
  assert.ok(await form.getByRole('alert').evaluate(el => el.nextElementSibling.classList.contains('cn-cloud-actions')))
  await click('实时通知')
  await form.getByRole('button', { name: '仍要配置通知' }).waitFor()
  await form.getByRole('alert').filter({ hasText: '暂时离线' }).waitFor()
  await page.evaluate(() => { window.syncError = false })
  await click('立即同步')
  await form.getByText(/已同步 ·/).waitFor()
  assert.equal(await form.getByRole('alert').count(), 0)
})

test('Mac · 无权读取时保留上次刷新结果，重新打开后可重试，不显示空库', async t => {
  const page = await open(t, false, 'light', true)
  const error = '无法读取笔记库，请检查文件夹访问权限或重新选择笔记库。'
  const button = name => page.getByRole('button', { name, exact: true })
  const note = page.locator('.cn-modal-body .ProseMirror').getByText('起点')
  await note.waitFor()
  await page.evaluate(message => { sessionStorage.vaultError = message }, error)
  await button('设置').click()
  await button('刷新笔记库').click()
  await page.locator('.cn-settings-row').getByText(error).waitFor()
  assert.equal(await page.getByText(error).count(), 1)
  assert.equal(await page.getByText('已刷新', { exact: true }).count(), 0)
  await button('关闭').click()
  await page.locator('.cn-feedback').getByText(error).waitFor()
  await note.waitFor()
  await button('设置').click()
  await page.locator('.cn-settings-row').getByText(error).waitFor()
  await button('关闭').click()

  await page.reload()
  await page.getByRole('main').getByText(error).waitFor()
  assert.equal(await page.getByText('还没有笔记').count(), 0)
  await button('选择笔记库').waitFor()
  await page.evaluate(() => sessionStorage.removeItem('vaultError'))
  await button('重试').click()
  await note.waitFor()
  assert.equal(await page.getByText(error).count(), 0)
})

// End can scroll the page without moving a mobile contenteditable caret.
async function focusAtEnd(body, expected) {
  await body.focus()
  const position = await body.evaluate(el => {
    const text = el.querySelector('p').firstChild
    const selection = getSelection()
    selection.collapse(text, text.length)
    return [selection.anchorNode.textContent, selection.anchorOffset]
  })
  assert.deepEqual(position, [expected, expected.length])
}

function savedDrafts(page) {
  return page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith('crow-note:drafts-v1:'))
    .flatMap(key => JSON.parse(localStorage.getItem(key)).map(draft => draft.content.trim())))
}

for (const mobile of [false, true]) {
  const label = mobile ? 'iPhone' : 'Mac'
  const editor = mobile ? '.cn-ios-editor .ProseMirror' : '.cn-modal-body .ProseMirror'

  test(label + ' · 打开的文档实时更新并保留焦点，中文输入和自动保存不会被通知打断', async t => {
    const page = await open(t, mobile, 'light', true)
    const body = page.locator(editor)
    await body.waitFor()
    await body.focus()
    await page.evaluate(() => window.change({ content: '对端修改' }))
    await body.getByText('对端修改').waitFor()
    assert.equal(await body.evaluate(el => document.activeElement === el), true)
    await page.waitForFunction(() => !!window.wake)
    await focusAtEnd(body, '对端修改')
    await body.dispatchEvent('compositionstart', { data: '' })
    await page.keyboard.insertText('本机输入')
    await page.evaluate(() => window.change({ pinned: true }))
    // WebKit can hide the page before compositionend. The provisional text
    // must not reach the disk or another device in the meantime.
    await body.dispatchEvent('focusout')
    await page.evaluate(() => window.dispatchEvent(new Event('pagehide')))
    await page.waitForTimeout(750)
    assert.equal(await page.evaluate(() => window.transfers.length), 2)
    assert.deepEqual(await page.evaluate(() => window.writes), [])
    await body.dispatchEvent('compositionend', { data: '本机输入' })
    await page.waitForFunction(() => window.transfers.some(s => s.includes('本机输入')))
    assert.equal((await body.innerText()).trim(), '对端修改本机输入')
    await page.waitForFunction(() => !!window.wake)
    await page.evaluate(() => window.change({ content: '第二次更新' }))
    await body.getByText('第二次更新').waitFor()
    await page.waitForTimeout(600)
    assert.deepEqual(await page.evaluate(() => window.writes.map(s => s.trim())), ['对端修改本机输入'])
    if (mobile) {
      await page.waitForFunction(() => !!window.wake)
      await page.evaluate(() => window.change({ trashed: true }))
      await body.waitFor({ state: 'hidden' })
      await page.locator('#ios-note-one').waitFor({ state: 'hidden' })
    }
  })

  test(label + ' · 组词中切到后台，只保存已确认文字，回前台选词后再上传', async t => {
    const page = await open(t, mobile, 'light', true)
    const body = page.locator(editor)
    await focusAtEnd(body, '起点')
    await page.keyboard.insertText('已确认')
    await body.dispatchEvent('compositionstart', { data: '' })
    await page.keyboard.insertText('组词')
    const hide = hidden => page.evaluate(value => {
      Object.defineProperty(document, 'hidden', { value, configurable: true })
      document.dispatchEvent(new Event('visibilitychange'))
    }, hidden)
    await hide(true)
    await page.waitForFunction(() => window.writes.length === 1)
    await hide(false)
    await page.waitForTimeout(550)
    assert.deepEqual(await page.evaluate(() => window.writes.map(s => s.trim())), ['起点已确认'])
    assert.equal(await page.evaluate(() => window.transfers.length), 1)
    await body.dispatchEvent('compositionend', { data: '组词' })
    await page.waitForFunction(() => window.transfers.some(s => s.includes('已确认组词')))
    assert.deepEqual(await page.evaluate(() => window.writes.map(s => s.trim())), ['起点已确认', '起点已确认组词'])
  })

  async function editDuringDownload(t, quotaFull = false) {
    const page = await open(t, mobile, 'dark', true)
    const body = page.locator(editor)
    await body.waitFor()
    await page.evaluate(full => {
      if (full) {
        const set = Storage.prototype.setItem
        Storage.prototype.setItem = function (key, value) {
          if (key.startsWith('crow-note:drafts-v1:')) throw new DOMException('已满', 'QuotaExceededError')
          set.call(this, key, value)
        }
        window.freeSpace = () => { Storage.prototype.setItem = set }
      }
      window.slow = true
      window.change({ content: '远端已经保存' })
    }, quotaFull)
    await page.waitForFunction(() => !!window.finish)
    await focusAtEnd(body, '起点')
    await page.keyboard.insertText('本地新内容')
    await page.evaluate(() => window.finish())
    await page.waitForFunction(() => window.rejections === 1)
    return { page, body }
  }

  test(label + ' · 云端已在写入时开始输入，旧版本被拒绝后可从本机草稿找回', async t => {
    const { page, body } = await editDuringDownload(t)
    assert.deepEqual(await savedDrafts(page), ['起点本地新内容'])
    await body.getByText('远端已经保存').waitFor()
    assert.deepEqual(await page.evaluate(() => window.writes), [])
    await focusAtEnd(body, '远端已经保存')
    await page.keyboard.insertText('再次编辑')
    await page.waitForFunction(() => window.transfers.some(text => text.includes('再次编辑')))
    assert.deepEqual(await page.evaluate(() => window.writes.map(s => s.trim())), ['远端已经保存再次编辑'])
    assert.deepEqual(await savedDrafts(page), ['起点本地新内容'])
  })

  test(label + ' · 冲突时恢复空间已满，继续保留输入，备份成功后才显示已下载版本', async t => {
    const { page, body } = await editDuringDownload(t, true)
    await page.getByText(/本机恢复记录未写入/).first().waitFor()
    assert.deepEqual(await savedDrafts(page), [])
    await page.evaluate(() => window.freeSpace())
    await focusAtEnd(body, '起点本地新内容')
    await page.keyboard.insertText('补充')
    await body.getByText('远端已经保存').waitFor()
    assert.deepEqual(await page.evaluate(() => window.writes), [])
    assert.deepEqual(await savedDrafts(page), ['起点本地新内容补充'])
  })
}
