import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'

const { SYNC_TOKEN, CROW_TEST_URL } = process.env
const hash = bytes => createHash('sha256').update(bytes).digest('hex')

test('isolated Worker: auth, assets, race, cursor, history and terminal delete', {
  skip: !CROW_TEST_URL && 'Set CROW_TEST_URL and SYNC_TOKEN for an isolated test Worker',
}, async () => {
  assert.ok(SYNC_TOKEN, 'Set SYNC_TOKEN for the isolated test Worker')
  const url = CROW_TEST_URL + '/v1/'
  const id = hash(randomUUID())
  const item = 'items/' + id
  const headers = { Authorization: 'Bearer ' + SYNC_TOKEN }
  const get = (path, method = 'GET', body, extra) =>
    fetch(url + path, { method, headers: { ...headers, ...extra }, body, redirect: 'error' })
  assert.equal((await fetch(url + 'changes')).status, 401)
  const { workspace } = await (await get('changes')).json()
  assert.ok(workspace)
  headers['Crow-Workspace'] = workspace
  const bytes = Buffer.alloc(1100000, id)
  const asset = 'assets/' + hash(bytes)
  const doc = text => JSON.stringify({ path: '同步.md', text, assets: { '图.png': hash(bytes) } })
  const create = { 'If-None-Match': '*' }
  assert.equal((await get(item, 'PUT', doc('a'), create)).status, 409)
  assert.equal((await get(asset, 'PUT', 'bad')).status, 400)
  assert.equal((await get(asset, 'PUT', bytes)).status, 204)
  assert.equal((await get(asset, 'HEAD')).status, 200)
  assert.equal(hash(await (await get(asset)).bytes()), hash(bytes))
  assert.equal((await get(item, 'PUT', doc('a'), { ...create, 'Crow-Workspace': 'other' })).status, 409)
  const first = await (await get(item, 'PUT', doc('a'), create)).json()
  assert.equal(first.hash, hash(doc('a')))
  const match = seq => ({ 'If-Match': '"' + seq + '"' })
  const race = await Promise.all(['b', 'c'].map(text => get(item, 'PUT', doc(text), match(first.seq))))
  assert.deepEqual(race.map(r => r.status).sort(), [200, 412])
  const winner = await race.find(r => r.ok).json()
  const delta = await (await get('changes?after=' + first.seq)).json()
  assert.deepEqual(delta.changes.find(row => row.id === id), winner)
  assert.equal((await get('versions/' + first.seq)).status, 200)
  assert.ok((await (await get('history')).json()).some(row => row.seq === first.seq))
  assert.equal((await get(item, 'DELETE', null, match(first.seq))).status, 412)
  const deleted = await (await get(item, 'DELETE', null, match(winner.seq))).json()
  assert.equal(deleted.hash, null)
  assert.equal((await get(item, 'PUT', doc('a'), create)).status, 412)
  assert.equal((await get('versions/' + first.seq)).status, 404)
  assert.equal((await get(asset)).status, 404)
})

test('wait wakes all clients only after a commit, recovers missed updates and signals deletion', {
  skip: !CROW_TEST_URL && 'Set CROW_TEST_URL and SYNC_TOKEN for an isolated test Worker',
}, async () => {
  const url = CROW_TEST_URL + '/v1/'
  const auth = { Authorization: 'Bearer ' + SYNC_TOKEN }
  const { workspace, changes } = await (await fetch(url + 'changes', { headers: auth })).json()
  const cursor = changes.at(-1)?.seq ?? 0
  const headers = { ...auth, 'Crow-Workspace': workspace }
  const wait = (after, signal = AbortSignal.timeout(26_000)) =>
    fetch(url + 'wait?after=' + after, { headers, signal, redirect: 'error' })
  const hint = async (response, expected) => {
    assert.equal(response.status, 204)
    assert.equal(response.headers.get('Crow-Workspace'), workspace)
    assert.equal(response.headers.get('Crow-Head'), String(expected))
    assert.equal(response.headers.get('Cache-Control'), 'no-store')
    assert.equal(await response.text(), '')
  }
  assert.equal((await fetch(url + 'wait?after=0')).status, 401)
  assert.equal((await fetch(url + 'wait?after=0', { headers: auth })).status, 409)
  assert.equal((await wait(-1)).status, 400)
  assert.equal((await wait(cursor + 1)).status, 409)
  const urlItem = url + 'items/' + hash(randomUUID())
  const body = JSON.stringify({ path: 'wait.md', text: 'test', assets: {} })
  const controller = new AbortController()
  const unplug = wait(cursor, controller.signal).catch(error => error.name)
  const a = wait(cursor)
  const b = wait(cursor)
  const stale = await fetch(urlItem, { method: 'PUT', headers, body })
  assert.equal(stale.status, 412)
  const timeout = new Promise(resolve => setTimeout(() => resolve('pending'), 100))
  assert.equal(await Promise.race([a, b, timeout]), 'pending')
  controller.abort()
  assert.equal(await unplug, 'AbortError')
  const first = await (await fetch(urlItem, { method: 'PUT', headers: { ...headers, 'If-None-Match': '*' }, body })).json()
  await hint(await a, first.seq)
  await hint(await b, first.seq)
  await hint(await wait(cursor), first.seq)
  const deletion = wait(first.seq)
  const removed = await (await fetch(urlItem, {
    method: 'DELETE', headers: { ...headers, 'If-Match': '"' + first.seq + '"' },
  })).json()
  await hint(await deletion, removed.seq)
  await hint(await wait(removed.seq), removed.seq)
})

test('object notifications use separate authorization, opaque keys and bounded waits', {
  skip: (!CROW_TEST_URL || !process.env.SIGNAL_TOKEN) && 'Set SIGNAL_TOKEN for isolated notification tests',
}, async () => {
  const base = CROW_TEST_URL + '/v1/signals'
  const request = (key, method = 'GET', token = process.env.SIGNAL_TOKEN) =>
    fetch(base + key, { headers: { Authorization: 'Bearer ' + token }, method, signal: AbortSignal.timeout(9000) })
  const first = '/' + hash(randomUUID()), other = '/' + hash(randomUUID())
  assert.equal((await request(first, 'POST', SYNC_TOKEN)).status, 401)
  assert.equal((await fetch(CROW_TEST_URL + '/v1/changes', {
    headers: { Authorization: 'Bearer ' + process.env.SIGNAL_TOKEN },
  })).status, 401)
  const probe = await request('', 'HEAD')
  assert.equal(probe.status, 204)
  assert.equal(probe.headers.get('Crow-Signal'), 'v1')
  assert.equal((await request('/notes.md')).status, 404)
  assert.equal((await request(first, 'DELETE')).status, 405)
  const a = request(first)
  const b = request(first)
  const unrelated = request(other)
  await new Promise(resolve => setTimeout(resolve, 80))
  assert.equal((await request(first, 'POST')).status, 204)
  for (const reply of await Promise.all([a, b, request(first)])) {
    assert.equal(reply.status, 204)
    assert.equal(reply.headers.get('Crow-Signal'), 'changed')
    assert.equal(reply.headers.get('Cache-Control'), 'no-store')
    assert.equal(await reply.text(), '')
  }
  const timeout = await unrelated
  assert.equal(timeout.status, 204)
  assert.equal(timeout.headers.get('Crow-Signal'), 'timeout')
})

test('a reconnect replaces the stale wait only for that listener and topic', {
  skip: (!CROW_TEST_URL || !process.env.SIGNAL_TOKEN) && 'Set both tokens for isolated notification tests',
}, async () => {
  const root = CROW_TEST_URL + '/v1/'
  const headers = { Authorization: 'Bearer ' + SYNC_TOKEN }
  const { workspace, changes } = await (await fetch(root + 'changes', { headers })).json()
  const after = changes.at(-1)?.seq ?? 0
  const client = hash(randomUUID())
  const wait = (topic, id = client) => {
    const auth = topic.startsWith('signals/')
      ? { Authorization: 'Bearer ' + process.env.SIGNAL_TOKEN }
      : { ...headers, 'Crow-Workspace': workspace }
    return fetch(root + topic, {
      headers: { ...auth, 'Crow-Listener': id }, signal: AbortSignal.timeout(4000),
    })
  }
  const delay = ms => new Promise(resolve => setTimeout(() => resolve('pending'), ms))
  const topic = 'signals/' + hash(randomUUID())
  const feed = 'wait?after=' + after
  assert.equal((await wait(topic, 'invalid')).status, 400)
  assert.equal((await wait(feed, 'invalid')).status, 400)
  const oldFeed = wait(feed)
  const oldTopic = wait(topic)
  const peer = wait(topic, hash(randomUUID()))
  const otherTopic = 'signals/' + hash(randomUUID())
  const other = wait(otherTopic)
  await delay(100)
  const nextFeed = wait(feed)
  const nextTopic = wait(topic)
  const [first, second] = await Promise.all([oldFeed, oldTopic])
  assert.equal(first.headers.get('Crow-Head'), String(after))
  assert.equal(second.headers.get('Crow-Signal'), 'timeout')
  assert.equal(await Promise.race([peer, other, nextTopic, nextFeed, delay(80)]), 'pending')
  for (const key of [topic, otherTopic]) {
    const response = await fetch(root + key, { method: 'POST',
      headers: { Authorization: 'Bearer ' + process.env.SIGNAL_TOKEN } })
    assert.equal(response.status, 204)
  }
  for (const response of await Promise.all([peer, other, nextTopic])) {
    assert.equal(response.headers.get('Crow-Signal'), 'changed')
  }
  const item = root + 'items/' + hash(randomUUID())
  const { seq } = await (await fetch(item, { method: 'PUT',
    headers: { ...headers, 'Crow-Workspace': workspace, 'If-None-Match': '*' },
    body: JSON.stringify({ path: 'wait.md', text: 'again', assets: {} }),
  })).json()
  assert.equal((await nextFeed).headers.get('Crow-Head'), String(seq))
  assert.equal((await fetch(item, { method: 'DELETE',
    headers: { ...headers, 'Crow-Workspace': workspace, 'If-Match': '"' + seq + '"' },
  })).status, 200)
})
