import { Cloud, CloudCheck, Plus } from 'lucide-react'
import { useState } from 'react'
import type { CloudSync, CloudVersion } from '../hooks/useCloudSync'
import { providers, type CloudProfile, type Preset } from '../lib/cloud'
import { CloudConnection, Mode, RelaySettings } from './CloudConnection'
import { Button } from './ui/button'

function History({ cloud }: { cloud: CloudSync }) {
  const [history, setHistory] = useState<CloudVersion[] | null>(null)
  const [more, setMore] = useState(false)
  function load(before?: number) {
    void cloud.history(rows => {
      setHistory(prev => before && prev ? [...prev, ...rows] : rows)
      setMore(rows.length === 30)
    }, before)
  }

  return (
    <div className="cn-cloud-history">
      <Button disabled={cloud.busy} variant="ghost" size="sm" aria-expanded={!!history}
        onClick={() => history ? setHistory(null) : load()}>
        {history ? '收起历史' : '版本历史'}
      </Button>
      {history && (
        <section aria-label="版本历史">
          <p>{history.length ? '恢复会新建一篇笔记，原文保留。' : '暂无历史版本'}</p>
          {history.map(v => (
            <div className="cn-cloud-version" key={v.seq}>
              <div><strong>{v.path}</strong><p>{new Date(v.at).toLocaleString()}</p></div>
              <Button size="sm" variant="outline" disabled={cloud.busy}
                onClick={() => void cloud.restore(v)}>恢复副本</Button>
            </div>
          ))}
          {more && <Button variant="ghost" size="sm" disabled={cloud.busy}
            onClick={() => load(history.at(-1)?.seq)}>更早版本</Button>}
        </section>
      )}
    </div>
  )
}

function Destination({ profile }: { profile: CloudProfile }) {
  return (
    <div className="cn-cloud-destination">
      <strong>{providers[profile.target.provider].name}</strong>
      <p>{profile.target.url}</p>
    </div>
  )
}

export function CloudSettings({ vault, cloud }: { vault: string, cloud: CloudSync }) {
  const { current, busy } = cloud
  const preset: Preset | undefined = current && providers[current.target.provider]
  const saved = cloud.profiles.filter(p => !p.active)
  const [editing, setEditing] = useState<'add' | 'renew' | null>(null)
  const [removing, setRemoving] = useState<CloudProfile | null>(null)
  const close = () => { setEditing(null); setRemoving(null) }
  return (
    <div className="cn-settings-card cn-cloud-body">
      <div className="cn-cloud-vault">
        {current ? <CloudCheck size={20} /> : <Cloud size={20} />}
        <strong title={vault}>{vault.split('/').at(-1)}</strong>
      </div>
      {!cloud.available ? (
        <p>浏览器预览仅保存在本机。请在 Mac 或 iPhone 客户端连接云同步。</p>
      ) : editing || !cloud.profiles.length ? (
        <CloudConnection cloud={cloud} renew={editing === 'renew' ? current : undefined} close={close} />
      ) : removing ? (
        <section>
          <Destination profile={removing} />
          <p>从本机钥匙串移除此连接的凭据。本地文件、同步进度和云端内容都会保留。</p>
          <div className="cn-cloud-actions">
            <Button variant="ghost" disabled={busy} onClick={close}>取消</Button>
            <Button variant="destructive" disabled={busy} onClick={async () => {
              const ok = removing.active ? await cloud.disconnect() :
                await cloud.configure({ kind: 'forget', target: removing.target })
              if (ok) close()
            }}>{removing.active ? '确认断开' : '确认移除'}</Button>
          </div>
        </section>
      ) : (
        <>
          {current && (
            <section>
              <Destination profile={current} />
              <Mode manual={current.manual} disabled={busy}
                onChange={manual => void cloud.configure({ kind: 'mode', manual })} />
              <p role="status">{busy ? '正在连接云端…' : cloud.message ||
                (current.manual ? '点「立即同步」传输笔记' : '自动同步已开启')}</p>
              {cloud.fallback && <p role="status">实时通知暂不可用，正在定时检查存储。</p>}
              <div className="cn-cloud-actions">
                <Button disabled={busy} variant="ghost" size="sm" onClick={() => setRemoving(current)}>断开连接</Button>
                <Button disabled={busy} variant="outline" size="sm" onClick={() => setEditing('renew')}>更新凭据</Button>
                <Button disabled={busy} className="cn-cloud-primary" size="sm" onClick={() => void cloud.sync()}>立即同步</Button>
              </div>
              {!preset?.builtInNotifications && <RelaySettings key={JSON.stringify(current.target)} cloud={cloud} />}
              <History key={'history-' + JSON.stringify(current.target)} cloud={cloud} />
            </section>
          )}
          {!!saved.length && <section aria-label="已保存的连接">
            <strong>已保存的连接</strong>
            <p>每次只连接一个服务。同步会将本机已保存内容与所选库合并，不迁移旧服务的历史版本。</p>
            {saved.map(profile => {
              const { target, manual } = profile
              return (
                <div key={JSON.stringify(target)} className="cn-cloud-version cn-cloud-saved">
                  <Destination profile={profile} />
                  <Button variant="ghost" size="sm" disabled={busy} onClick={() => setRemoving(profile)}>移除</Button>
                  <Button variant="outline" size="sm" disabled={busy}
                    onClick={() => void cloud.configure({ kind: 'connect', target, manual })}>
                    {manual ? '切换（手动）' : '切换并同步'}
                  </Button>
                </div>
              )
            })}
          </section>}
          <Button className="cn-cloud-add" variant="outline" disabled={busy} onClick={() => setEditing('add')}>
            <Plus size={16} />添加连接
          </Button>
        </>
      )}
      {cloud.error && <div className="cn-cloud-error" role="alert">{cloud.error}</div>}
    </div>
  )
}
