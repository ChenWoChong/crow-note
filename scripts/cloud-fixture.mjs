// Loopback only. Verify wire requests using Node's crypto independently of Rust.
// No SDK, real provider account, persisted data or external network access.
import { createServer } from 'node:http'
import { createHash, createHmac } from 'node:crypto'
import assert from 'node:assert/strict'

const hash = data => createHash('sha256').update(data).digest('hex')
const hmac = (key, data) => createHmac('sha256', key).update(data).digest()
const objects = new Map()
const signals = new Set()

function verify({ method, headers: h }, url, data, provider) {
  if (provider === 'azure') {
    assert.equal(url.searchParams.get('sig'), 'fixture-secret')
    assert.equal(url.searchParams.get('sp'), 'rcwd')
    assert.ok(Date.parse(h['x-ms-date']))
    if (method === 'PUT') assert.equal(h['x-ms-blob-type'], 'BlockBlob')
  } else if (provider === 'webdav') {
    assert.equal(h.authorization, 'Basic ' + Buffer.from('fixture-id:fixture-secret').toString('base64'))
  } else {
    const oss = provider === 'oss'
    const google = provider === 'gcs'
    const prefix = { oss: 'oss', gcs: 'goog' }[provider] ?? 'amz'
    const algorithm = prefix === 'amz' ? 'AWS4-HMAC-SHA256' : prefix.toUpperCase() + '4-HMAC-SHA256'
    const date = h['x-' + prefix + '-date']
    const day = date.slice(0, 8)
    const region = { oss: 'cn-hangzhou', aws: 'us-west-2', r2: 'auto', gcs: 'auto', cos: 'ap-guangzhou', obs: 'cn-north-4', s3: 'us-east-1' }[provider]
    assert.ok(region)
    const service = { oss: ['oss', 'aliyun_v4_request'], gcs: ['storage', 'goog4_request'] }
    const scope = [day, region, ...service[provider] ?? ['s3', 'aws4_request']]
    const sha = oss || provider === 'obs' ? 'UNSIGNED-PAYLOAD' : hash(data)
    assert.equal(h['x-' + prefix + '-content-sha256'], sha)
    const fields = Object.keys(h).filter(name => name.startsWith('x-' + prefix + '-') || name.endsWith('-forbid-overwrite') ||
      name === 'host' || name === 'if-none-match').sort()
    const signed = oss ? 'host' : fields.join(';')
    const canonical = [method, (oss ? '/notes' : '') + url.pathname, '',
      ...fields.map(name => name + ':' + h[name].trim()), '', signed, sha].join('\n')
    const key = scope.reduce(hmac, (oss ? 'aliyun_v4' : google ? 'GOOG4' : 'AWS4') + 'fixture-secret')
    const sig = hmac(key, [algorithm, date, scope.join('/'), hash(canonical)].join('\n')).toString('hex')
    assert.equal(h.authorization, algorithm + ' Credential=fixture-id/' + scope.join('/') +
      ', ' + (oss ? 'AdditionalHeaders' : 'SignedHeaders') + '=' + signed + ', Signature=' + sig)
  }
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost')
  const [,provider, scenario] = url.pathname.split('/')
  const key = url.pathname
  const reply = (status, body) => { res.writeHead(status); res.end(body) }
  if (url.pathname.endsWith('/v1/changes')) {
    if (req.headers.authorization !== 'Bearer test' || req.headers['crow-workspace'] !== 'space') return reply(401)
    const after = Number(url.searchParams.get('after'))
    const change = seq => ({ id: hash(String(seq)), seq, hash: null })
    const page = (changes, more) => reply(200, JSON.stringify({ workspace: 'space', changes, more }))
    if (provider === 'short') return after < 3 ? page([change(after + 1)], after < 2) : page([])
    if (provider === 'full') return page(Array.from({ length: Math.min(100, 101 - after) }, (_, i) => change(after + i + 1)))
    if (provider === 'duplicate') return page([change(1), change(1)])
    if (provider === 'stuck') return page([], true)
    if (provider === 'unordered') return page([change(2), change(1)])
    if (provider === 'oversized') return page(Array.from({ length: 101 }, (_, i) => change(i + 1)))
    if (provider === 'invalid') return page([change(1), { ...change(2), id: 'labels' }])
    return reply(404)
  }
  if (url.pathname.includes('/v1/signals')) {
    if (provider === 'redirect') return res.writeHead(307, { Location: '/v1/signals' }).end()
    if (req.headers.authorization !== 'Bearer signal-test' || req.headers['crow-workspace'] || url.search) {
      return reply(401)
    }
    if (provider === 'broken') return reply(503)
    const id = url.pathname.split('/').at(-1)
    const listener = req.headers['crow-listener']
    if (req.method === 'GET' ? !/^[a-f0-9]{64}$/.test(listener) || listener === id : listener) return reply(400)
    if (req.method === 'HEAD') res.setHeader('Crow-Signal', 'v1')
    else {
      if (!/^[0-9a-f]{64}$/.test(id)) return reply(400)
      if (req.method === 'POST') signals.add(id)
      res.setHeader('Crow-Signal', signals.has(id) ? 'changed' : 'timeout')
    }
    return reply(204)
  }
  if (url.pathname.endsWith('/v1/wait')) {
    if (provider === 'legacy') return reply(404)
    if (!/^[a-f0-9]{64}$/.test(req.headers['crow-listener'])) return reply(400)
    if (provider === 'denied' || req.headers.authorization !== 'Bearer test' ||
      req.headers['crow-workspace'] !== 'space') return reply(401)
    res.setHeader('Crow-Head', '5')
    res.setHeader('Crow-Workspace', provider === 'other-space' ? 'other' : 'space')
    return reply(204)
  }
  const chunks = []
  for await (const part of req) chunks.push(part)
  const data = Buffer.concat(chunks)
  try { verify(req, url, data, provider) } catch { return reply(403) }
  if (scenario === 'redirect') return res.writeHead(307, { Location: '/webdav/private' }).end()
  if (req.method === 'PUT') {
    const forbid = ['cos', 'obs', 'oss'].includes(provider)
    const exclusive = forbid ? req.headers['x-' + provider + '-forbid-overwrite'] === 'true'
      : provider === 'gcs' ? req.headers['x-goog-if-generation-match'] === '0' : req.headers['if-none-match'] === '*'
    if (!exclusive) return reply(400)
    const versioned = scenario === 'versioned' && objects.has('/' + provider + '/versioned/crow-v1.json')
    if (objects.has(key) && scenario !== 'unsafe' && !versioned) return reply(forbid ? 409 : 412)
    objects.set(key,data)
    if (scenario === 'lost' && key.endsWith('-commit-1')) return reply(503)
    return reply(201)
  }
  if (!objects.has(key)) return reply(404)
  if (req.method === 'DELETE') {
    if (scenario === 'readonly') return reply(403)
    objects.delete(key)
    return reply(204)
  }
  if (req.method === 'HEAD') return reply(200)
  if (scenario === 'corrupt' && key.includes('-blob-')) return reply(200,'damaged bytes')
  if (scenario === 'bad-index' && key.includes('-index-')) return reply(200, '{}')
  return reply(200, objects.get(key))
})
server.listen(0,'127.0.0.1', () => console.log('http://127.0.0.1:' + server.address().port))
process.stdin.resume()
process.stdin.on('end', () => { server.closeAllConnections(); server.close() })
