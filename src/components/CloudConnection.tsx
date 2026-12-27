import { ChevronDown, ChevronRight } from 'lucide-react'
import { useState } from 'react'
import type { CloudSync } from '../hooks/useCloudSync'
import { connection, providers, targetFor, type CloudProfile, type Provider } from '../lib/cloud'
import { Button } from './ui/button'
import { Input } from './ui/input'

const regions: Partial<Record<Provider, string>> = {
  aws: 'us-west-2', oss: 'cn-hangzhou', cos: 'ap-guangzhou', obs: 'cn-north-4', s3: 'us-east-1',
}
const secrets: Partial<Record<Provider, string>> = {
  worker: '访问令牌', webdav: '应用密码', azure: '容器 SAS 参数', oss: 'AccessKey Secret',
  gcs: 'HMAC Secret', cos: 'SecretKey', obs: 'Secret Access Key (SK)',
}
const accounts: Partial<Record<Provider, string>> = {
  webdav: '用户名', gcs: 'HMAC Access ID', cos: 'SecretId', obs: 'Access Key ID (AK)', oss: 'AccessKey ID',
}
const addresses = {
  worker: 'https://…workers.dev', webdav: 'https://…/remote.php/dav/files/user/Crow/',
  s3: 'https://s3.example.com',
}
const plain = { autoCapitalize: 'none', autoComplete: 'off', spellCheck: false, autoCorrect: 'off' } as const

function Location({ provider }: { provider: Provider }) {
  if (provider === 'worker' || provider === 'webdav') return (
    <label>{provider === 'worker' ? '服务地址' : '已创建的 WebDAV 目录地址'}
      <Input {...plain} name="url" type="url" required placeholder={addresses[provider]} />
    </label>
  )
  return (
    <>
      {provider === 's3' && <>
        <p>可填写 MinIO、Backblaze B2、Wasabi 等兼容服务的区域端点，需支持条件写入。</p>
        <label>服务端点（不含桶名）
          <Input {...plain} name="url" type="url" required placeholder={addresses.s3} />
        </label>
        <label>桶寻址方式
          <select name="style">
            <option value="path">路径式 · 端点/桶名</option>
            <option value="host">虚拟主机式 · 桶名.端点</option>
          </select>
        </label>
      </>}
      {(provider === 'r2' || provider === 'azure') && (
        <label>{provider === 'r2' ? 'Cloudflare 账户 ID' : '存储账户名'}
          <Input {...plain} required name="account" placeholder={provider === 'r2' ? '32 位账户 ID' : 'mystorage'} />
        </label>
      )}
      <div className="cn-cloud-fields">
        <label>{provider === 'azure' ? '容器名' : '存储桶名称'}
          <Input {...plain} name="bucket" required placeholder={provider === 'cos' ? 'notes-1250000000' : 'my-notes'} />
        </label>
        {regions[provider] && <label>区域 ID
          <Input {...plain} name="region" required placeholder={regions[provider]}
            defaultValue={provider === 's3' ? regions.s3 : ''} />
        </label>}
        <label>库目录
          <Input {...plain} name="prefix" defaultValue="crow-note" placeholder="留空使用桶根目录" />
        </label>
      </div>
      {['oss', 'cos', 'obs'].includes(provider) && <p>请使用从未开启版本控制的专用桶，确保同名写入不会覆盖其他设备的版本。</p>}
    </>
  )
}

export function Mode({ manual, onChange, disabled }: {
  manual: boolean, onChange: (manual: boolean) => void, disabled: boolean,
}) {
  return (
    <label className="cn-cloud-mode">同步方式
      <select name="mode" value={manual ? 'manual' : 'auto'} disabled={disabled}
        onChange={event => onChange(event.target.value === 'manual')}>
        <option value="auto">自动同步</option>
        <option value="manual">仅手动同步</option>
      </select>
    </label>
  )
}

export function CloudConnection({ cloud, renew, close }: {
  cloud: CloudSync, renew?: CloudProfile, close: () => void,
}) {
  const [provider, setProvider] = useState<Provider>(renew?.target.provider ?? 'aws')
  const [manual, setManual] = useState(renew?.manual ?? false)
  const [temporary, setTemporary] = useState(false)
  const [preview, setPreview] = useState('')
  const [error, setError] = useState('')

  return (
    <form autoComplete="off" onChange={e => {
      setError('')
      if (renew || (e.target instanceof HTMLInputElement && ['token', 'access', 'session'].includes(e.target.name))) return
      if (e.target instanceof HTMLSelectElement && e.target.name === 'provider') {
        setPreview('')
        setTemporary(false)
        return
      }
      try { setPreview(targetFor(new FormData(e.currentTarget)).url) } catch { setPreview('') }
    }} onSubmit={async e => {
      e.preventDefault()
      try {
        const config = connection(new FormData(e.currentTarget), renew?.target)
        if (await cloud.configure({ kind: 'connect', ...config })) close()
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      }
    }}>
      <fieldset disabled={cloud.busy}>
        {renew ? <><strong>{providers[provider]} · 更新凭据</strong><p>{renew.target.url}</p></> : <>
          <label>存储服务
            <select name="provider" value={provider} onChange={e => setProvider(e.target.value as Provider)}>
              {Object.entries(providers).map(([value, name]) => <option value={value} key={value}>{name}</option>)}
            </select>
          </label>
          <Location key={provider} provider={provider} />
          {preview && <output className="cn-cloud-address">{preview}</output>}
        </>}
        <div key={provider}>
          <div className="cn-cloud-fields cn-cloud-keys">
            {provider !== 'azure' && provider !== 'worker' && (
              <label>{accounts[provider] ?? 'Access Key ID'}<Input {...plain} name="access" required /></label>
            )}
            <label>{secrets[provider] ?? 'Secret Access Key'}
              <Input {...plain} type="password" name="token" required
                placeholder={provider === 'azure' ? 'sv=…&sp=rcwd&…&sig=…' : '仅保存在本机钥匙串'} />
            </label>
          </div>
          {['aws', 'oss', 'r2', 's3'].includes(provider) && (
            <Button type="button" size="sm" variant="ghost" className="cn-cloud-session"
              aria-expanded={temporary} onClick={() => setTemporary(!temporary)}>
              {temporary ? <ChevronDown size={15} /> : <ChevronRight size={15} />}使用临时凭据
            </Button>
          )}
          {temporary && <label>会话令牌
            <Input {...plain} required type="password" name="session" placeholder="Session Token" />
          </label>}
        </div>
        <Mode manual={manual} onChange={setManual} disabled={cloud.busy} />
        <p>{manual ? '连接时只验证服务并初始化目录，点「立即同步」才会传输笔记。' :
          '连接后自动双向合并已保存的笔记、标签和附件，草稿留在本机。'}服务端可读取内容，请仅连接可信的私有存储。</p>
        {error && <div role="alert" className="cn-cloud-error">{error}</div>}
        <div className="cn-cloud-actions">
          {cloud.profiles.length > 0 && <Button type="button" variant="ghost" onClick={close}>取消</Button>}
          <Button className="cn-cloud-primary" type="submit">
            {cloud.busy ? '验证中…' : manual ? '验证并连接' : '连接并同步'}
          </Button>
        </div>
      </fieldset>
    </form>
  )
}
