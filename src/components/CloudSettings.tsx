import { Cloud, CloudCheck } from 'lucide-react'
import { useState } from 'react'
import type { CloudSync, CloudVersion } from '../hooks/useCloudSync'
import { Button } from './ui/button'
import { Input } from './ui/input'

interface CloudSettingsProps {
  vault: string
  cloud: CloudSync
}

export function CloudSettings({ vault, cloud }: CloudSettingsProps) {
  const [history, setHistory] = useState<CloudVersion[] | null>(null)
  const [more, setMore] = useState(false)

  function loadHistory(before?: number) {
    void cloud.history(rows => {
      setHistory(prev => before && prev ? [...prev, ...rows] : rows)
      setMore(rows.length === 30)
    }, before)
  }

  return (
    <div className="cn-settings-card cn-cloud-body">
      <div className="cn-cloud-vault">
        {cloud.url ? <CloudCheck size={20} /> : <Cloud size={20} />}
        <strong title={vault}>{vault.split('/').at(-1)}</strong>
      </div>
      {!cloud.available ? (
        <p>浏览器预览仅保存在本机。请在 macOS 桌面端连接云同步。</p>
      ) : cloud.url ? (
        <>
          <p>{cloud.url}</p>
          <p role="status">{cloud.busy ? '正在连接云端…' : cloud.message || '自动同步已开启'}</p>
          <div className="cn-cloud-actions">
            <Button disabled={cloud.busy} variant="ghost" size="sm" onClick={() => {
              setHistory(null)
              void cloud.disconnect()
            }}>断开连接</Button>
            <Button disabled={cloud.busy} variant="outline" size="sm"
              onClick={() => history ? setHistory(null) : loadHistory()}>
              {history ? '收起历史' : '版本历史'}
            </Button>
            <Button disabled={cloud.busy} size="sm" onClick={() => void cloud.sync()}>立即同步</Button>
          </div>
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
                onClick={() => loadHistory(history.at(-1)?.seq)}>更早版本</Button>}
            </section>
          )}
        </>
      ) : (
        <form onSubmit={e => {
          e.preventDefault()
          const data = new FormData(e.currentTarget)
          void cloud.connect(String(data.get('url')), String(data.get('token')))
        }}>
          <p>首次同步会合并两端的笔记、标签和附件，草稿保留在本机。服务端可读取内容，请仅连接可信服务。</p>
          <label>服务地址
            <Input name="url" type="url" required placeholder="https://…workers.dev" autoCapitalize="none"
              autoComplete="off" spellCheck={false} />
          </label>
          <label>访问令牌
            <Input name="token" type="password" required autoComplete="off" placeholder="保存在 macOS 钥匙串" />
          </label>
          <div className="cn-confirm-actions">
            <Button type="submit" disabled={cloud.busy}>{cloud.busy ? '验证中…' : '连接并同步'}</Button>
          </div>
        </form>
      )}
      {cloud.error && <div className="cn-cloud-error" role="alert">{cloud.error}</div>}
    </div>
  )
}
