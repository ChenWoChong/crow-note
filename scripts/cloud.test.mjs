import assert from 'node:assert/strict'
import { test } from 'node:test'
import { connection, targetFor } from '../src/lib/cloud.ts'

function form(fields) {
  const data = new FormData()
  for (const [key, value] of Object.entries(fields)) data.set(key, value)
  return data
}

test('两端用相同参数生成同一目标，不把账号密钥或会话令牌放进公开配置', () => {
  for (const [provider, bucket, region, account, address] of [
    ['aws', 'notes', 'us-west-2', '', 'notes.s3.us-west-2.amazonaws.com'],
    ['aws', 'notes', 'cn-north-1', '', 'notes.s3.cn-north-1.amazonaws.com.cn'],
    ['aws', 'my.notes', 'us-east-2', '', 's3.us-east-2.amazonaws.com/my.notes'],
    ['oss', 'notes', 'cn-hangzhou', '', 'notes.oss-cn-hangzhou.aliyuncs.com'],
    ['cos', 'notes-1250000000', 'ap-guangzhou', '', 'notes-1250000000.cos.ap-guangzhou.myqcloud.com'],
    ['obs', 'notes', 'cn-north-4', '', 'notes.obs.cn-north-4.myhuaweicloud.com'],
    ['r2', 'notes', 'auto', 'ab'.repeat(16), 'ab'.repeat(16) + '.r2.cloudflarestorage.com/notes'],
    ['gcs', 'notes', 'auto', '', 'storage.googleapis.com/notes'],
    ['azure', 'notes', '', 'mystorage', 'mystorage.blob.core.windows.net/notes'],
  ]) {
    const input = form({ provider, bucket, account, region, prefix: '/personal/crow-note/',
      access: 'private-id', token: provider === 'azure' ? '?sig=private-token' : 'private-token',
      session: 'private-session', mode: 'manual' })
    const result = connection(input)
    assert.deepEqual(result.target, { provider, url: 'https://' + address + '/personal/crow-note',
      bucket: provider === 'oss' ? 'notes' : '', region })
    assert.equal(result.manual, true)
    assert.ok(!JSON.stringify(result.target).includes('private'))
  }
})

test('自建 S3 两种桶寻址、WebDAV 既有目录及旧 Worker 地址', () => {
  const s3 = { provider: 's3', bucket: 'notes', region: 'us-east-1', url: 'https://storage.example.com/' }
  assert.equal(targetFor(form(s3)).url, 'https://storage.example.com/notes')
  assert.equal(targetFor(form({ ...s3, style: 'host' })).url, 'https://notes.storage.example.com')
  for (const provider of ['webdav', 'worker']) {
    const result = connection(form({ provider, url: ' http://127.0.0.1:8080/notes/ ',
      token: ' secret ', access: 'user' }))
    assert.equal(result.target.url, 'http://127.0.0.1:8080/notes')
    assert.equal(result.credentials.secret, provider === 'webdav' ? ' secret ' : 'secret')
    assert.equal(result.manual, false)
  }
})

test('地址拒绝凭据、非本机明文、跨目录路径以及拼接域名的表单值', () => {
  for (const url of ['http://nas.local', 'https://user:pass@nas.com', 'https://nas.com?sig=x',
    'https://nas.com#secret', 'file:///tmp', 'https://nas.com/a/../b', 'https://nas.com/%2E%2E/b']) {
    assert.throws(() => targetFor(form({ provider: 'webdav', url })))
  }
  for (const fields of [
    { prefix: 'dir/../private' }, { prefix: 'x%2fy' }, { prefix: 'a//b' }, { bucket: 'a@b' },
    { region: 'us-east-2.example.com/' }, { provider: 'r2', account: 'not-an-account' },
    { provider: 'azure', account: 'user@other' }, { provider: 'oss', region: 'oss-cn-hangzhou' },
  ]) {
    assert.throws(() => targetFor(form({ provider: 'aws', bucket: 'notes', region: 'us-east-2', ...fields })))
  }
})
