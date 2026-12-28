import { Cloud, CloudCheck, MoreHorizontal, Plus, Trash2 } from 'lucide-react'
import { Fragment, useEffect, useRef, useState } from 'react'
import type { CloudSync, CloudVersion } from '../hooks/useCloudSync'
import { usePopover } from '../hooks/usePopover'
import { providers, type CloudProfile, type Preset, type Provider } from '../lib/cloud'
import { dayKey } from '../lib/noteDate'
import { CloudConnection, Mode, RelaySettings } from './CloudConnection'
import { ConfirmDialog } from './ConfirmDialog'
import { Button } from './ui/button'

export type CloudSection = 'provider' | 'relay' | 'history' | 'connection' | { provider: Provider }

function History({ cloud }: { cloud: CloudSync }) {
  const [history, setHistory] = useState<CloudVersion[] | null>(null)
  const [more, setMore] = useState(false)
  const [selected, setSelected] = useState<number | null>(null)
  const [restoring, setRestoring] = useState<number | null>(null)
  const error = !cloud.busy && (cloud.errorSource === 'history' || cloud.errorSource === 'restore') && cloud.error
  function load(before?: number) {
    void cloud.history(rows => {
      setHistory(prev => before && prev ? [...prev, ...rows] : rows)
      setMore(rows.length === 30)
    }, before)
  }

  return (
    <div className="cn-cloud-history">
      <Button disabled={cloud.busy} variant="ghost" size="sm" aria-expanded={!!history} data-cloud-section="history"
        onClick={() => {
          if (history) {
            setHistory(null)
            setSelected(null)
            setRestoring(null)
            cloud.dismissError('restore')
          } else load()
        }}>
        {history ? '收起历史' : '版本历史'}
      </Button>
      {history && (
        <section aria-label="版本历史">
          <p>{history.length ? '选择一个版本恢复为新笔记，原文保留。' : '暂无历史版本'}</p>
          {history.map((v, index) => {
            const date = new Date(v.at)
            const day = dayKey(date)
            const active = v.seq === selected
            return (
              <Fragment key={v.seq}>
                {(!index || dayKey(new Date(history[index - 1].at)) !== day) && (
                  <h3 className="cn-version-day">{day}</h3>
                )}
                <div className="cn-cloud-version" data-selected={active}>
                  <button type="button" className="cn-version-select" aria-pressed={active}
                    onClick={() => setSelected(v.seq)} onFocus={() => setSelected(v.seq)}>
                    <span>{v.path}</span>
                    <time dateTime={date.toISOString()}>{date.toLocaleTimeString('zh-CN', { hour12: false })}</time>
                  </button>
                  {active && <Button size="sm" variant="outline" disabled={cloud.busy}
                    title="新建一篇笔记，保留原文" onClick={() => {
                      setRestoring(v.seq)
                      void cloud.restore(v)
                    }}>恢复副本</Button>}
                </div>
                {error && v.seq === restoring && cloud.errorSource === 'restore' &&
                  <div className="cn-cloud-error" role="alert">{error}</div>}
              </Fragment>
            )
          })}
          {more && <Button variant="ghost" size="sm" disabled={cloud.busy}
            onClick={() => load(history.at(-1)?.seq)}>更早版本</Button>}
        </section>
      )}
      {error && (cloud.errorSource === 'history' || !history || restoring === null) &&
        <div className="cn-cloud-error" role="alert">{error}</div>}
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

function SavedConnection({ cloud, profile, onRemove }: {
  cloud: CloudSync, profile: CloudProfile, onRemove: () => void
}) {
  const { target, manual } = profile
  const anchor = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const [menu, setMenu] = usePopover<'more'>(anchor)
  return (
    <div className="cn-cloud-version cn-cloud-saved">
      <Destination profile={profile} />
      <Button variant="outline" size="sm" disabled={cloud.busy}
        onClick={() => void cloud.configure({ kind: 'connect', target, manual })}>
        {manual ? '切换（手动）' : '切换并同步'}
      </Button>
      <div ref={anchor} className="cn-popover-anchor">
        <Button variant="ghost" size="icon" disabled={cloud.busy} ref={trigger} aria-haspopup="menu"
          aria-expanded={!!menu} title="更多" aria-label={`更多操作 · ${target.url}`}
          onClick={() => setMenu(menu ? null : 'more')}>
          <MoreHorizontal size={16} />
        </Button>
        {menu && (
          <div className="cn-popover cn-more-menu" role="menu">
            <button type="button" role="menuitem" className="cn-menu-item" onClick={() => {
              setMenu(null)
              trigger.current?.focus({ preventScroll: true })
              onRemove()
            }}><Trash2 size={15} />移除凭据</button>
          </div>
        )}
      </div>
    </div>
  )
}

export function CloudSettings({ vault, cloud, initialSection }: {
  vault: string, cloud: CloudSync, initialSection?: CloudSection,
}) {
  const { current, busy } = cloud
  const preset: Preset | undefined = current && providers[current.target.provider]
  const saved = cloud.profiles.filter(p => !p.active)
  const provider = typeof initialSection === 'object' ? initialSection.provider : undefined
  const [editing, setEditing] = useState<'add' | 'renew' | null>(
    provider || (initialSection === 'provider' && saved.length) ? 'add' : null)
  const [removing, setRemoving] = useState<CloudProfile | null>(null)
  const body = useRef<HTMLDivElement>(null)
  const jump = useRef(provider ? 'provider' : initialSection)
  const error = busy ? '' : cloud.error
  const removalError = removing && cloud.errorSource === 'remove' ? error : ''
  const statusError = !removalError && !['relay', 'history', 'restore'].includes(cloud.errorSource ?? '') && error

  useEffect(() => {
    if (!jump.current || busy) return
    const control = body.current?.querySelector<HTMLElement>(`[data-cloud-section="${jump.current}"]`)
    if (!control) return
    jump.current = undefined
    control.focus({ preventScroll: true })
    control.scrollIntoView({ block: 'center' })
    if (control.matches('button[aria-expanded="false"]')) control.click()
  }, [busy, current])

  return (
    <div className="cn-settings-card cn-cloud-body" ref={body}>
      <div className="cn-cloud-vault" data-cloud-section="connection" tabIndex={-1}>
        {current ? <CloudCheck size={20} /> : <Cloud size={20} />}
        <strong title={vault}>{vault.split('/').at(-1)}</strong>
      </div>
      {!cloud.available ? (
        <p>浏览器预览仅保存在本机。请在 Mac 或 iPhone 客户端连接云同步。</p>
      ) : editing || !cloud.profiles.length ? (
        <CloudConnection cloud={cloud} defaultProvider={provider} renew={editing === 'renew' ? current : undefined}
          close={() => {
            cloud.dismissError('connection')
            setEditing(null)
          }} />
      ) : (
        <>
          {current ? (
            <section>
              <Destination profile={current} />
              <Mode manual={current.manual} disabled={busy}
                onChange={manual => void cloud.configure({ kind: 'mode', manual })} />
              {statusError ? <div className="cn-cloud-error" role="alert">{statusError}</div> : (
                <p role="status">{busy ? '正在连接云端…' : cloud.message ||
                  (current.manual ? '点「立即同步」传输笔记' : '自动同步已开启')}</p>
              )}
              {cloud.fallback && <p role="status">实时通知暂不可用，正在定时检查存储。</p>}
              <div className="cn-cloud-actions">
                <Button disabled={busy} variant="ghost" size="sm" onClick={event => {
                  event.currentTarget.focus({ preventScroll: true })
                  setRemoving(current)
                }}>断开连接</Button>
                <Button disabled={busy} variant="outline" size="sm" onClick={() => setEditing('renew')}>更新凭据</Button>
                <Button disabled={busy} className="cn-cloud-primary" size="sm" onClick={() => void cloud.sync()}>立即同步</Button>
              </div>
              {!preset?.builtInNotifications
                ? <RelaySettings key={JSON.stringify(current.target)} cloud={cloud} />
                : initialSection === 'relay' &&
                  <p tabIndex={-1} data-cloud-section="relay">此服务内置实时通知，无需另行配置。</p>}
              <History key={'history-' + JSON.stringify(current.target)} cloud={cloud} />
            </section>
          ) : error && !removalError && <div className="cn-cloud-error" role="alert">{error}</div>}
          {!!saved.length && <section aria-label="已保存的连接">
            <strong>已保存的连接</strong>
            <p>每次只连接一个服务。同步会将本机已保存内容与所选库合并，不迁移旧服务的历史版本。</p>
            {saved.map(profile => (
              <SavedConnection key={JSON.stringify(profile.target)} cloud={cloud} profile={profile}
                onRemove={() => setRemoving(profile)} />
            ))}
          </section>}
          <Button className="cn-cloud-add" variant="outline" disabled={busy} onClick={() => setEditing('add')}>
            <Plus size={16} />添加连接
          </Button>
        </>
      )}
      {removing && (
        <ConfirmDialog destructive busy={busy} error={removalError}
          title={removing.active ? '断开当前连接？' : '移除已保存的凭据？'}
          message={`${providers[removing.target.provider].name} · ${removing.target.url}。将从本机钥匙串移除此连接的凭据。本地文件、同步进度和云端内容都会保留。`}
          confirmLabel={removing.active ? '确认断开' : '移除凭据'}
          onCancel={() => {
            cloud.dismissError('remove')
            setRemoving(null)
          }}
          onConfirm={async () => {
            const ok = removing.active ? await cloud.disconnect() :
              await cloud.configure({ kind: 'forget', target: removing.target })
            if (ok) setRemoving(null)
          }} />
      )}
    </div>
  )
}
