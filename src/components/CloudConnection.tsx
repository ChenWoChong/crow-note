import { ChevronDown, ChevronRight } from 'lucide-react'
import { useState } from 'react'
import type { CloudSync } from '../hooks/useCloudSync'
import { connection, providers, targetFor, type CloudProfile, type Preset, type Provider } from '../lib/cloud'
import { Button } from './ui/button'
import { Input } from './ui/input'

const plain = { autoCapitalize: 'none', autoComplete: 'off', spellCheck: false, autoCorrect: 'off' } as const

export function RelaySettings({ cloud }: { cloud: CloudSync }) {
  // Load the public address only on demand. A saved token never returns to the view.
  const [url, setUrl] = useState<string | null>()
  const [configuring, setConfiguring] = useState(false)
  const open = url !== undefined
  const manual = cloud.current?.manual
  return (
    <div className="cn-cloud-history">
      <Button variant="ghost" size="sm" disabled={cloud.busy} aria-expanded={open} data-cloud-section="relay"
        onClick={() => {
          setConfiguring(false)
          if (open) setUrl(undefined)
          else void cloud.relay({ kind: 'status' }, setUrl)
        }}>
        {open ? '收起实时通知' : '实时通知'}
      </Button>
      {open && manual && <p>仅手动同步时不会自动接收通知。切换到自动同步后生效。</p>}
      {open && (url ? <>
        <p>已启用通知服务</p>
        <p>{url}</p>
        <div className="cn-cloud-actions">
          <Button variant="ghost" size="sm" disabled={cloud.busy} onClick={() => {
            setConfiguring(true)
            setUrl(null)
          }}>更换通知服务</Button>
          <Button variant="outline" size="sm" disabled={cloud.busy}
            onClick={() => void cloud.relay({ kind: 'disable' }, value => {
              setConfiguring(false)
              setUrl(value)
            })}>停用通知</Button>
        </div>
      </> : manual && !configuring ? (
        <Button variant="outline" size="sm" disabled={cloud.busy} onClick={() => setConfiguring(true)}>
          仍要配置通知
        </Button>
      ) : (
        <form autoComplete="off" onSubmit={event => {
          event.preventDefault()
          const data = new FormData(event.currentTarget)
          void cloud.relay({ kind: 'enable', url: String(data.get('relayUrl')), token: String(data.get('relayToken')) }, setUrl)
        }}>
          <fieldset disabled={cloud.busy}>
            <p>选填。各端连接同一通知服务，提交后即可提醒其他设备。不发送笔记内容或存储密钥。未配置时定时检查。</p>
            <label>通知服务地址
              <Input {...plain} type="url" name="relayUrl" required placeholder="https://…workers.dev" />
            </label>
            <label>独立通知令牌
              <Input {...plain} type="password" name="relayToken" required placeholder="SIGNAL_TOKEN，勿填存储密钥" />
            </label>
            <div className="cn-cloud-actions">
              <Button className="cn-cloud-primary" type="submit" size="sm">验证并启用</Button>
            </div>
          </fieldset>
        </form>
      ))}
      {!cloud.busy && cloud.errorSource === 'relay' && cloud.error &&
        <div className="cn-cloud-error" role="alert">{cloud.error}</div>}
    </div>
  )
}

function Location({ preset }: { preset: Preset }) {
  const { url, account, bucket, region, address } = preset
  const [prefix, setPrefix] = useState('crow-note')
  const [style, setStyle] = useState('path')
  const directory = (
    <label>库目录
      <Input {...plain} name="prefix" value={prefix} onChange={event => setPrefix(event.target.value)}
        placeholder="留空使用桶根目录" />
    </label>
  )
  return (
    <>
      {url && address && <p>可填写 MinIO、Backblaze B2、Wasabi 等兼容服务的区域端点，需支持条件写入。</p>}
      {url && <label>{url[0]}
        <Input {...plain} name="url" type="url" required placeholder={url[1]} />
      </label>}
      {account && <label>{account[0]}
        <Input {...plain} required name="account" placeholder={account[1]} />
      </label>}
      {address && <div className="cn-cloud-fields">
        <label>{bucket?.[0] ?? '存储桶名称'}
          <Input {...plain} name="bucket" required placeholder={bucket?.[1] ?? 'my-notes'} />
        </label>
        {region && <label>区域 ID
          <Input {...plain} name="region" required placeholder={region} defaultValue={preset.defaultRegion} />
        </label>}
        {!url && directory}
      </div>}
      {url && address && (
        <details className="cn-cloud-advanced">
          <summary>高级设置
            {(style !== 'path' || prefix !== 'crow-note') && (
              <span>{style === 'host' ? '虚拟主机式' : '路径式'} · {prefix.trim() || '桶根目录'}</span>
            )}
          </summary>
          <div className="cn-cloud-fields">
            <label>桶寻址方式
              <select name="style" value={style} onChange={event => setStyle(event.target.value)}>
                <option value="path">路径式 · 端点/桶名</option>
                <option value="host">虚拟主机式 · 桶名.端点</option>
              </select>
            </label>
            {directory}
          </div>
        </details>
      )}
      {preset.checkVersioning && <p>请使用从未开启版本控制的专用桶，确保同名写入不会覆盖其他设备的版本。</p>}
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

export function CloudConnection({ cloud, renew, defaultProvider, close }: {
  cloud: CloudSync, renew?: CloudProfile, defaultProvider?: Provider, close: () => void,
}) {
  const [provider, setProvider] = useState<Provider>(renew?.target.provider ?? defaultProvider ?? 'aws')
  const preset: Preset = providers[provider]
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
        {renew ? <><strong>{preset.name} · 更新凭据</strong><p>{renew.target.url}</p></> : <>
          <label>存储服务
            <select name="provider" data-cloud-section="provider" value={provider} onChange={e => setProvider(e.target.value as Provider)}>
              {Object.entries(providers).map(([value, { name }]) => <option value={value} key={value}>{name}</option>)}
            </select>
          </label>
          <Location key={provider} preset={preset} />
        </>}
        <div key={provider}>
          <div className="cn-cloud-fields cn-cloud-keys">
            {preset.access !== false && (
              <label>{preset.access ?? 'Access Key ID'}<Input {...plain} name="access" required /></label>
            )}
            <label>{preset.secret ?? 'Secret Access Key'}
              <Input {...plain} type="password" name="token" required
                placeholder={preset.secretHint ?? '仅保存在本机钥匙串'} />
            </label>
          </div>
          {preset.session && (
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
          '连接后自动双向合并已保存的笔记、标签和附件，未写入的恢复记录留在本机。'}服务端可读取内容，请仅连接可信的私有存储。</p>
        {preview && <output className="cn-cloud-address">目标 · {preview}</output>}
        {(error || (!cloud.busy && cloud.error && (!cloud.profiles.length || cloud.errorSource === 'connection'))) && (
          <div role="alert" className="cn-cloud-error">{error || cloud.error}</div>
        )}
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
