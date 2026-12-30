// Inject with page.addInitScript. Use the desktop IPC protocol, without any
// access to a real file system, clipboard, settings, or network.
export function installCatalog({ count, mode = 'grid', warm = false, delay = 0, documents = [] }) {
  const vaultPath = '/test/notes'
  const probe = window.catalogProbe = { loads: [], refreshed: [], batches: [], writes: [], searches: [], delay }
  const labels = ['测试']
  const path = id => vaultPath + '/' + id + '.md'
  const lengths = [36000, 10000, 1000]
  const stored = new Map()
  const last = count - 1
  const length = i => i === last || i % 100 === 0 ? lengths[0] : lengths[i % 100 < 10 ? 1 : 2]
  const start = i => '## 原文 ' + i + '\n\n' + (i === 0 ? '- [ ] 任务\n\n' : i === 1 ? '~~~md\n- [x] 示例\n~~~\n\n' : '')
  const end = i => '\n\n' + (i === last ? '罕见词 ' : '') + '文末 ' + i
  const paragraph = '性能样本段落'.repeat(15) + '\n\n'
  function header(i) {
    return {
      id: String(i), fileName: i + '.md', path: path(i), revision: 'r' + i, title: '笔记 ' + i,
      pinned: false, archived: false, trashed: false, isChecklist: false, color: 'default',
      labels: [], reminder: null, images: [], order: i, createdAt: 1, updatedAt: 1,
    }
  }
  function original(i) {
    if (stored.has(i)) return stored.get(i)
    const size = length(i) - start(i).length - end(i).length
    return { ...header(i), content: start(i) + paragraph.repeat(Math.ceil(size / paragraph.length)).slice(0, size) + end(i) }
  }
  function row(i) {
    const note = stored.get(i)
    const result = note ? { ...note } : header(i)
    delete result.content
    result.excerpt = note ? Array.from(note.content).slice(0, 160).join('') : (start(i) + paragraph.repeat(2)).slice(0, 160)
    result.contentLength = note?.content.length ?? length(i)
    result.candidates = i < 2 ? ['lists'] : []
    return result
  }
  documents.forEach((doc, i) => stored.set(i, { ...original(i), ...doc }))
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
  const index = name => Number(name.slice(vaultPath.length + 1, -3))
  let notify
  let revision = 0
  probe.edit = (i, content) => {
    stored.set(i, { ...original(i), content, revision: 'external' + (++revision) })
    notify({ payload: { vaultPath, paths: [path(i)] } })
  }
  localStorage.setItem('crow-note:view', mode)
  window.isTauri = true
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} }
  window.__TAURI_INTERNALS__ = {
    transformCallback: fn => { notify = fn; return 1 },
    async invoke(command, { payload, check, targets, keyword, paths } = {}) {
      switch (command) {
        case 'get_default_vault': return vaultPath
        case 'plugin:path|resolve_directory': return '/test'
        case 'load_catalog':
          probe.loads.push(check)
          return { vaultPath, labels, indexed: true, cached: warm && !check, notes: Array.from({ length: count }, (_, i) => row(i)) }
        case 'refresh_catalog':
          probe.refreshed.push(paths.map(index))
          return paths.map(path => row(index(path)))
        case 'read_notes':
          probe.batches.push(targets.map(target => index(target.path)))
          if (probe.delay) await wait(probe.delay)
          return targets.map(target => {
            const i = index(target.path)
            const note = original(i)
            return note.revision === target.revision && probe.unreadable !== i
              ? { note } : { error: '原件已变化，请刷新后核对' }
          })
        case 'save_note': {
          const i = payload.path ? index(payload.path) : count++
          const before = payload.path ? original(i) : header(i)
          if (payload.path && (before.revision !== payload.revision || probe.unreadable === i)) throw new Error('原件已变化')
          probe.writes.push(payload)
          const note = { ...before, ...payload, id: payload.id ?? before.id, path: before.path,
            revision: 'saved' + probe.writes.length, updatedAt: performance.now() }
          stored.set(i, note)
          return note
        }
        case 'search_catalog': {
          probe.searches.push(keyword)
          if (keyword === '示例') await wait(500)
          return Array.from({ length: count }, (_, i) => original(i)).filter(note =>
            (note.title + '\n' + note.content + '\n' + note.labels.join(' ')).toLowerCase().includes(keyword)).map(note => note.revision)
        }
        case 'cloud_profiles': return []
        case 'plugin:event|listen':
        case 'plugin:event|unlisten': return null
        default: throw new Error(command)
      }
    },
  }
}

// Run in the same clock as the UI. Sample the first frame that actually
// contains text and the frame with keyboard focus separately. This fixture
// measures the client through a simulated IPC receipt, never disk latency.
export async function measureInteractions({ rounds, saveKey }) {
  const probe = window.catalogProbe
  const one = selector => document.querySelector(selector)
  const frame = () => new Promise(resolve => requestAnimationFrame(() => resolve(performance.now())))
  async function until(check, stage) {
    const start = performance.now()
    while (performance.now() - start < 5000) {
      const time = await frame()
      if (check()) return time
    }
    throw new Error('等待超时 ' + stage)
  }

  const pane = one('.cn-main')
  const sheet = '.cn-card-sheet'
  const reading = sheet + ' .cn-reading .ProseMirror'
  const editable = sheet + ' .ProseMirror[contenteditable="true"]'
  const scratch = 'crow-note:drafts-v1:/test/notes'
  const records = []
  const typing = []
  const sample = async (id, change) => {
    const cardSelector = 'article[data-note-id="' + id + '"]'
    const card = one(cardSelector)
    const top = card.getBoundingClientRect().top
    const title = card.querySelector('.cn-card-title')
    const writes = probe.writes.length
    const click = performance.now()
    title.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'mouse', isPrimary: true, button: 0 }))
    title.click()
    const visible = await until(() => one(sheet + ' .cn-opening-excerpt, ' + reading)?.textContent.includes('原文 ' + id),
      '正文首屏')
    await new Promise(resolve => setTimeout(resolve, 210))
    if (one(editable) || !one(reading) || probe.writes.length !== writes) throw new Error('点击卡片应只阅读')
    let save, accepts, full
    if (change) {
      const target = one(reading + ' p')
      const rect = target.getBoundingClientRect()
      const request = performance.now()
      target.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: rect.left + 3, clientY: rect.top + 8 }))
      const input = () => document.activeElement.matches(sheet + ' .cn-opening-input, ' + editable)
      accepts = await until(input, '接收输入') - request
      const ready = () => document.activeElement.matches(editable)
      full = ready() ? accepts : await until(ready, '全文焦点') - request
      const paragraph = one(editable + ' p')
      getSelection().collapse(paragraph, 0)
      await frame()
      for (let i = 0; i < 12; i++) {
        const start = performance.now()
        if (!document.execCommand('insertText', false, '改')) throw new Error('输入失败')
        typing.push(await frame() - start)
      }
      if (!paragraph.textContent.startsWith('改'.repeat(12))) throw new Error('输入丢失')
      const start = performance.now()
      document.activeElement.dispatchEvent(new KeyboardEvent('keydown', {
        key: 's', code: 'KeyS', [saveKey]: true, bubbles: true, cancelable: true,
      }))
      save = await until(() => probe.writes.length === writes + 1 && !localStorage.getItem(scratch), '保存回执') - start
      if (!document.execCommand('insertText', false, '终')) throw new Error('关闭前输入失败')
    }
    const close = performance.now()
    one(sheet + ' [aria-label="关闭"]').click()
    const back = await until(() => !one(sheet) && document.activeElement === one(cardSelector)
      && !pane.closest('[inert]'), '返回原卡')
    if (Math.abs(one(cardSelector).getBoundingClientRect().top - top) > 1) throw new Error('原卡位置发生变化')
    if (probe.writes.length !== writes + (change ? 2 : 0)) throw new Error('保存次数不符')
    if (change) {
      const last = probe.writes.at(-1)
      if (last.id !== id || !last.content.includes('改'.repeat(12) + '终') ||
        !last.content.includes('文末 ' + id)) throw new Error('关闭前未保存完整版本')
    }
    records.push({ id, visible: visible - click, accepts, full, save, close: back - close })
    await new Promise(resolve => setTimeout(resolve, 260))
  }
  for (let round = 0; round < rounds; round++) {
    await sample('0', !!(round % 2))
    await sample('2', !!(round % 2))
  }
  return { records, typing, loads: probe.loads, reads: probe.batches.flat().length }
}
