import { DurableObject } from 'cloudflare:workers'

const MiB = 1024 * 1024
const hashPattern = /^[a-f0-9]{64}$/
const encoder = new TextEncoder()
const error = status => new Response(null, { status })
const json = value => Response.json(value, { headers: { 'Cache-Control': 'no-store' } })
const signalPath = path => path === '/v1/signals' || path.startsWith('/v1/signals/')
const signalReply = value => new Response(null, {
  status: 204, headers: { 'Cache-Control': 'no-store', 'Crow-Signal': value },
})

async function sha256(data) {
  const digest = await crypto.subtle.digest('SHA-256', data)
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
}

export default {
  fetch(request, env) {
    const signals = signalPath(new URL(request.url).pathname)
    const token = signals ? env.SIGNAL_TOKEN : env.SYNC_TOKEN
    if (!token || (signals && token === env.SYNC_TOKEN)) return error(503)
    const actual = encoder.encode(request.headers.get('Authorization') ?? '')
    const expected = encoder.encode('Bearer ' + token)
    if (actual.length !== expected.length || !crypto.subtle.timingSafeEqual(actual, expected)) {
      return error(401)
    }
    return env.VAULT.getByName(signals ? 'signals' : 'personal').fetch(request)
  },
}

// One SQLite object serializes writes to a vault. A version number is also
// the change cursor. A deleted head stays in the feed for offline devices.
export class Vault extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env)
    this.sql = ctx.storage.sql
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS versions(
        seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL, hash TEXT,
        body TEXT, at INTEGER NOT NULL, head INTEGER NOT NULL DEFAULT 1
      );
      CREATE UNIQUE INDEX IF NOT EXISTS current_id ON versions(id) WHERE head=1;
      CREATE INDEX IF NOT EXISTS changes ON versions(seq) WHERE head=1;
      CREATE INDEX IF NOT EXISTS history ON versions(id, seq);
      CREATE TABLE IF NOT EXISTS parts(
        hash TEXT, part INTEGER, data BLOB NOT NULL, PRIMARY KEY(hash, part)
      );
      CREATE TABLE IF NOT EXISTS refs(
        seq INTEGER REFERENCES versions(seq) ON DELETE CASCADE, hash TEXT, PRIMARY KEY(seq, hash)
      );
      CREATE INDEX IF NOT EXISTS asset_refs ON refs(hash);
    `)
    this.workspace = ctx.id.toString()
    this.waiters = new Map()
    this.recent = new Set()
  }

  wait(after, request) {
    if (!Number.isSafeInteger(after) || after < 0) return error(400)
    const reply = seq => new Response(null, { status: 204, headers: {
      'Cache-Control': 'no-store', 'Crow-Workspace': this.workspace, 'Crow-Head': String(seq),
    } })
    // No await between reading the head and registering. A write that won
    // before the request arrived must wake this client too.
    const { seq } = this.sql.exec('SELECT COALESCE(MAX(seq),0) AS seq FROM versions').one()
    if (after > seq) return error(409)
    if (after < seq) return reply(seq)
    return this.subscribe(request, 'versions', 20_000, head => reply(head ?? seq))
  }

  // A separate object receives only opaque marker digests. Remember recent
  // posts across the gap between a client's HEAD and its wait request.
  signal(request, path) {
    if (path === '/v1/signals' && request.method === 'HEAD') return signalReply('v1')
    const key = path.slice('/v1/signals/'.length)
    if (!hashPattern.test(key)) return error(404)
    if (request.method === 'POST') {
      this.recent.add(key)
      if (this.recent.size > 128) this.recent.delete(this.recent.values().next().value)
      this.wake(key, true)
      return signalReply('changed')
    }
    if (request.method !== 'GET') return error(405)
    if (this.recent.has(key)) return signalReply('changed')
    return this.subscribe(request, key, 5000, changed => signalReply(changed ? 'changed' : 'timeout'))
  }

  wake(topic, value) {
    for (const waiter of this.waiters.values()) if (waiter.topic === topic) waiter.finish(value)
  }

  subscribe({ headers, signal }, topic, duration, reply) {
    // Some proxies keep a request alive after the device goes offline.
    // Retire only the previous wait from this client on this exact topic.
    const listener = headers.get('Crow-Listener')
    if (listener !== null && !hashPattern.test(listener)) return error(400)
    const id = listener ? topic + '/' + listener : Symbol()
    this.waiters.get(id)?.finish()
    if (this.waiters.size >= 64) return error(429)
    return new Promise(resolve => {
      const finish = head => {
        this.waiters.delete(id)
        clearTimeout(timer)
        signal.removeEventListener('abort', close)
        resolve(reply(head))
      }
      const close = () => finish()
      const timer = setTimeout(close, duration)
      this.waiters.set(id, { topic, finish })
      if (signal.aborted) close()
      else signal.addEventListener('abort', close, { once: true })
    })
  }

  async fetch(request) {
    const { pathname, searchParams } = new URL(request.url)
    const { method, headers } = request
    if (signalPath(pathname)) return this.signal(request, pathname)
    if (pathname === '/v1/changes' && method === 'GET') {
      const after = Number(searchParams.get('after') ?? 0)
      if (!Number.isSafeInteger(after) || after < 0) return error(400)
      const changes = this.sql.exec(
        'SELECT seq,id,hash FROM versions WHERE head=1 AND seq>? ORDER BY seq LIMIT 100', after,
      ).toArray()
      return json({ workspace: this.workspace, changes })
    }
    if (headers.get('Crow-Workspace') !== this.workspace) return error(409)
    if (pathname === '/v1/wait' && method === 'GET') {
      return this.wait(Number(searchParams.get('after') ?? 0), request)
    }
    if (pathname === '/v1/history' && method === 'GET') {
      const before = Number(searchParams.get('before') ?? Number.MAX_SAFE_INTEGER)
      if (!Number.isSafeInteger(before)) return error(400)
      return json(this.sql.exec(`
        SELECT seq,at,hash,json_extract(body,'$.path') AS path FROM versions
        WHERE id!='labels' AND head=0 AND seq<? ORDER BY seq DESC LIMIT 30`, before).toArray())
    }
    const [, route, key] = pathname.match(/^\/v1\/(items|assets|versions)\/([a-z0-9]+)$/) ?? []
    if (route === 'versions' && method === 'GET') {
      const row = this.sql.exec('SELECT body FROM versions WHERE seq=?', key).next().value
      return row?.body ? new Response(row.body, {
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
      }) : error(404)
    }
    if (route === 'assets' && hashPattern.test(key)) return this.asset(request, key)
    if (route !== 'items' || !(hashPattern.test(key) || key === 'labels')) return error(404)
    if (method !== 'PUT' && (method !== 'DELETE' || key === 'labels')) return error(405)

    let body = null, hash = null, assets = []
    if (method === 'PUT') {
      if (Number(headers.get('Content-Length')) > MiB) return error(413)
      const bytes = await request.arrayBuffer()
      if (bytes.byteLength > MiB) return error(413)
      hash = await sha256(bytes)
      try {
        body = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
        const doc = JSON.parse(body)
        if (typeof doc.path !== 'string' || typeof doc.text !== 'string' ||
            doc.path.length > 1024 || typeof doc.assets !== 'object' || Array.isArray(doc.assets)) return error(400)
        assets = [...new Set(Object.values(doc.assets))]
        if (assets.some(h => typeof h !== 'string' || !hashPattern.test(h))) return error(400)
      } catch { return error(400) }
    }

    // No await between the conditional check and the commit.
    const change = this.ctx.storage.transactionSync(() => {
      const head = this.sql.exec('SELECT seq,hash FROM versions WHERE id=? AND head=1', key).next().value
      const matches = head
        ? head.hash && headers.get('If-Match') === '"' + head.seq + '"'
        : method === 'PUT' && headers.get('If-None-Match') === '*'
      if (!matches) return error(412)
      if (assets.some(h => !this.hasAsset(h))) return error(409)
      if (head) this.sql.exec('UPDATE versions SET head=0 WHERE seq=?', head.seq)
      const { seq } = this.sql.exec(
        'INSERT INTO versions(id,hash,body,at) VALUES(?,?,?,?) RETURNING seq',
        key, hash, body, Date.now(),
      ).one()
      for (const h of assets) this.sql.exec('INSERT INTO refs VALUES(?,?)', seq, h)
      this.prune(key, hash ? 20 : 1)
      return { seq, id: key, hash }
    })
    if (change instanceof Response) return change
    this.wake('versions', change.seq)
    return json(change)
  }

  prune(id, keep) {
    const expired = this.sql.exec(
      'SELECT seq FROM versions WHERE id=? ORDER BY seq DESC LIMIT -1 OFFSET ?', id, keep,
    ).toArray()
    for (const { seq } of expired) {
      const refs = this.sql.exec('SELECT hash FROM refs WHERE seq=?', seq).toArray()
      this.sql.exec('DELETE FROM versions WHERE seq=?', seq)
      for (const { hash } of refs) {
        this.sql.exec('DELETE FROM parts WHERE hash=? AND NOT EXISTS (SELECT 1 FROM refs WHERE hash=?)', hash, hash)
      }
    }
  }

  hasAsset(hash) {
    return !!this.sql.exec('SELECT 1 FROM parts WHERE hash=? LIMIT 1', hash).next().value
  }

  async asset(request, hash) {
    if (request.method === 'HEAD') return error(this.hasAsset(hash) ? 200 : 404)
    if (request.method === 'GET') {
      const rows = this.sql.exec('SELECT data FROM parts WHERE hash=? ORDER BY part', hash).toArray()
      if (!rows.length) return error(404)
      return new Response(new Blob(rows.map(row => row.data)), {
        headers: { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store' },
      })
    }
    if (request.method !== 'PUT') return error(405)
    if (Number(request.headers.get('Content-Length')) > 16 * MiB) return error(413)
    const bytes = await request.arrayBuffer()
    if (bytes.byteLength > 16 * MiB) return error(413)
    if (await sha256(bytes) !== hash) return error(400)
    if (!this.hasAsset(hash)) {
      const chunk = MiB / 2
      this.ctx.storage.transactionSync(() => {
        for (let i = 0; i < Math.max(bytes.byteLength, 1); i += chunk) {
          this.sql.exec('INSERT INTO parts VALUES(?,?,?)', hash, i / chunk, bytes.slice(i, i + chunk))
        }
      })
    }
    return error(204)
  }
}
