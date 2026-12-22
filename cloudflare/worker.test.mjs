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
