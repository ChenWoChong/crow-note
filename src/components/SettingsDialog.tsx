import { Switch } from '@base-ui/react/switch'
import {
  Cloud, FolderOpen, Keyboard, RefreshCw, RotateCcw, Search, SlidersHorizontal, X,
} from 'lucide-react'
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { CloudSync } from '../hooks/useCloudSync'
import { useDialogFocus } from '../hooks/useDialogFocus'
import { providers, type Provider } from '../lib/cloud'
import type { useSidebar } from '../hooks/useSidebar'
import { formatShortcut, isComposing, isEditableTarget, settingsShortcut, SHORTCUT_GROUPS } from '../lib/shortcuts'
import type { ThemeMode } from '../types/note'
import { CloudSettings, type CloudSection } from './CloudSettings'
import { Button } from './ui/button'
import { Input } from './ui/input'

const pages = {
  general: { name: '常规', icon: SlidersHorizontal },
  shortcuts: { name: '快捷键', icon: Keyboard },
  sync: { name: '云同步', icon: Cloud },
}
export type SettingsPage = keyof typeof pages
type Pane = Pick<ReturnType<typeof useSidebar>, 'collapsed' | 'toggle' | 'reset'>

interface SettingsProps {
  page: SettingsPage
  onNavigate: (page: SettingsPage) => void
  onClose: () => void
  vaultPath: string | null
  isDefaultVault: boolean
  canPickVault: boolean
  onOpenVault: () => Promise<void>
  onRefresh: () => Promise<boolean>
  busy: boolean
  error?: string | null
  refreshFailed: boolean
  theme: ThemeMode
  onTheme: (theme: ThemeMode) => void
  sidebar: Pane
  indexPane: Pane
  cloud: CloudSync
}

interface Group {
  page: SettingsPage
  title: string
  items: { label: string; detail?: string; error?: string | null; keywords?: string; control: ReactNode }[]
}

function Toggle({ label, checked, onChange }: {
  label: string; checked: boolean; onChange: (value: boolean) => void
}) {
  return (
    <Switch.Root className="cn-settings-switch" aria-label={label} checked={checked} onCheckedChange={onChange}>
      <Switch.Thumb />
    </Switch.Root>
  )
}

export function SettingsDialog({
  page, onNavigate, onClose, vaultPath, isDefaultVault, canPickVault, onOpenVault, onRefresh, busy, error, refreshFailed,
  theme, onTheme, sidebar, indexPane, cloud,
}: SettingsProps) {
  const dialog = useRef<HTMLDivElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const resultsPane = useRef<HTMLDivElement>(null)
  const [query, setQuery] = useState('')
  const [cloudSection, setCloudSection] = useState<CloudSection>()
  const [refreshing, setRefreshing] = useState(false)
  const [refreshed, setRefreshed] = useState<string | null>(null)
  const needle = query.trim().toLowerCase()
  const name = isDefaultVault ? '默认库' : vaultPath?.split(/[\\/]/).filter(Boolean).at(-1) || '未选择笔记库'
  const matches = (text: string) => text.toLowerCase().includes(needle)
  const clear = () => {
    setQuery('')
    search.current?.focus()
  }
  useDialogFocus(dialog, true, query ? clear : onClose)
  useLayoutEffect(() => {
    if (needle && resultsPane.current) resultsPane.current.scrollTop = 0
  }, [needle])

  const refresh = async () => {
    setRefreshing(true)
    setRefreshed(null)
    try {
      if (await onRefresh()) setRefreshed(vaultPath)
    } finally {
      setRefreshing(false)
    }
  }

  const groups: Group[] = [
    {
      page: 'general', title: '笔记库', items: [
        {
          label: name, detail: vaultPath ?? '选择存放 Markdown 文件的文件夹', keywords: '本地 目录 切换 文件夹',
          control: canPickVault ? (
            <Button variant="outline" size="sm" disabled={busy} onClick={() => void onOpenVault()}>
              <FolderOpen size={15} />切换
            </Button>
          ) : <span className="cn-settings-hint">浏览器预览</span>,
        },
        {
          label: '刷新笔记库', detail: '重新读取本地文件的最新更改', error: refreshFailed ? error : null,
          control: <>
            {refreshed && refreshed === vaultPath && <span className="cn-settings-hint" role="status">已刷新</span>}
            <Button variant="outline" size="icon" className={refreshing ? 'is-spinning' : ''}
              aria-busy={refreshing} title="刷新笔记库" aria-label="刷新笔记库"
              disabled={busy || !vaultPath || refreshing} onClick={() => void refresh()}>
              <RefreshCw size={16} />
            </Button>
          </>,
        },
      ],
    },
    {
      page: 'general', title: '外观', items: [{
        label: '深色模式', keywords: '主题 浅色 暗色 夜间',
        control: <Toggle label="深色模式" checked={theme === 'dark'} onChange={dark => onTheme(dark ? 'dark' : 'light')} />,
      }],
    },
    {
      page: 'general', title: '布局', items: [
        {
          label: '显示侧栏', detail: '收起后将鼠标移至左侧可临时展开',
          control: <Toggle label="显示侧栏" checked={!sidebar.collapsed} onChange={sidebar.toggle} />,
        },
        {
          label: '显示笔记目录', detail: '在列表视图左侧显示笔记标题列表',
          control: <Toggle label="显示笔记目录" checked={!indexPane.collapsed} onChange={indexPane.toggle} />,
        },
      ],
    },
    ...SHORTCUT_GROUPS.map(group => ({
      page: 'shortcuts' as const, title: group.title,
      items: group.items.map(item => ({
        label: item.desc, keywords: formatShortcut(item.keys),
        control: <kbd className="cn-shortcut-kbd">{formatShortcut(item.keys)}</kbd>,
      })),
    })),
  ]
  const results = groups.flatMap(group => {
    if (!needle) return group.page === page ? [group] : []
    if (matches(pages[group.page].name + group.title)) return [group]
    const items = group.items.filter(item => matches([item.label, item.detail, item.keywords].join(' ')))
    return items.length ? [{ ...group, items }] : []
  })
  const cloudItems = [
    {
      label: '云同步连接', section: 'connection',
      detail: cloud.current?.target.url ?? '选择存储服务并验证凭据',
      keywords: '自动 手动 连接 服务地址 访问令牌 密钥 存储桶 凭据',
    },
    { label: '实时通知', section: 'relay', detail: cloud.current ? '自动同步时接收其他设备的更新' : '连接后可配置实时通知' },
    { label: '版本历史', section: 'history', detail: cloud.current ? '查看此连接保存的版本' : '连接后可查看版本历史' },
    { label: '恢复副本', section: 'history', detail: cloud.current ? '从历史版本新建一篇笔记，保留原文' : '连接后可从版本历史恢复副本' },
  ] as const
  const cloudMatches: { label: string; detail: string; section: CloudSection }[] = needle
    ? cloudItems.filter(item => matches(item.label) || ('keywords' in item && matches(item.keywords)))
    : []
  if (needle) {
    for (const id of Object.keys(providers) as Provider[]) {
      const label = providers[id].name
      if (!matches(label + ' ' + id + (id === 'aws' ? ' 亚马逊' : ''))) continue
      const current = cloud.current?.target
      cloudMatches.push(current?.provider === id
        ? { label, detail: current.url, section: 'connection' }
        : { label, detail: '选择此服务并填写连接信息', section: { provider: id } })
    }
  }
  const showCloud = !needle && page === 'sync'
  const keys = Object.keys(pages) as SettingsPage[]
  return (
    <div className="cn-modal-backdrop cn-settings-backdrop" role="presentation"
      onClick={event => { if (event.target === event.currentTarget) onClose() }}>
      <div className="cn-settings" ref={dialog} role="dialog" aria-modal="true" aria-label="设置"
        onKeyDown={event => {
          if (isComposing(event.nativeEvent)) return
          const destination = settingsShortcut(event.nativeEvent)
          if (destination) {
            event.preventDefault()
            if (event.repeat) return
            if (!query && page === destination) onClose()
            else {
              clear()
              onNavigate(destination)
            }
            return
          }
          if (event.ctrlKey || event.metaKey || event.altKey) return
          if (event.key === '/' && (!isEditableTarget(event.target) || (event.target === search.current && !query))) {
            event.preventDefault()
            search.current?.select()
          } else if (event.key === 'Escape' && query) {
            event.preventDefault()
            event.stopPropagation()
            clear()
          }
        }}>
        <div className="cn-settings-sidebar" data-scrollbar="">
          <div className="cn-settings-search">
            <Search size={16} />
            <Input type="search" ref={search} value={query} onChange={event => {
              setCloudSection(undefined)
              setQuery(event.target.value)
            }}
              placeholder="搜索" aria-label="搜索设置" autoComplete="off" spellCheck={false} />
            {query ? (
              <Button variant="ghost" size="icon-sm" aria-label="清除搜索" onClick={clear}><X size={14} /></Button>
            ) : <kbd>/</kbd>}
          </div>
          <nav aria-label="设置分类" onKeyDown={event => {
            const rows = Array.from(event.currentTarget.querySelectorAll('button'))
            const i = rows.indexOf(event.target as HTMLButtonElement)
            const targets: Record<string, number> = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: rows.length - 1 }
            if (!(event.key in targets)) return
            event.preventDefault()
            const button = rows[(targets[event.key] + rows.length) % rows.length]
            button.focus()
            button.click()
          }}>
            {keys.map(id => {
              const { icon: Icon, name } = pages[id]
              return (
                <Button key={id} variant="ghost" aria-current={!needle && page === id ? 'page' : undefined}
                  onClick={() => { setQuery(''); setCloudSection(undefined); onNavigate(id) }}>
                  <Icon size={16} />{name}
                  {id === 'sync' && cloud.error && <i className="cn-settings-alert" title={cloud.error} />}
                </Button>
              )
            })}
          </nav>
        </div>

        <div className="cn-settings-main">
          <div className="cn-settings-top">
            <span>设置</span><span aria-hidden="true">/</span><strong>{needle ? '搜索结果' : pages[page].name}</strong>
            {!needle && page === 'general' && (
              <Button variant="ghost" size="sm"
                title="切换为浅色，展开侧栏和笔记目录并恢复默认宽度"
                aria-description="切换为浅色，展开侧栏和笔记目录并恢复默认宽度"
                onClick={() => {
                  onTheme('light')
                  sidebar.reset()
                  indexPane.reset()
                }}>
                <RotateCcw size={14} />重置外观与布局
              </Button>
            )}
            <Button variant="ghost" size="icon-sm" title="关闭" aria-label="关闭" onClick={onClose}><X size={16} /></Button>
          </div>
          <div ref={resultsPane} key={needle ? 'search' : page} className="cn-settings-scroll" data-scrollbar="" tabIndex={0} role="region"
            aria-label={needle ? '搜索结果' : pages[page].name}>
            <div className="cn-settings-content">
              {results.map(group => (
                <section key={group.page + group.title}>
                  <h2>{group.title}</h2>
                  <div className="cn-settings-card">
                    {group.items.map(({ label, detail, error: rowError, control }) => (
                      <div key={label} className="cn-settings-row">
                        <div>
                          <strong>{label}</strong>
                          {rowError ? <p className="cn-refresh-error" role="alert">{rowError}</p> : detail && <p>{detail}</p>}
                        </div>
                        {control}
                      </div>
                    ))}
                  </div>
                </section>
              ))}
              {error && !refreshFailed && <p className="cn-danger-text" role="alert">{error}</p>}
              {cloudMatches.length > 0 && (
                <section>
                  <h2>云同步</h2>
                  <div className="cn-settings-card">
                    {cloudMatches.map(item => (
                      <div className="cn-settings-row" key={item.label}>
                        <div>
                          <strong>{item.label}</strong>
                          <p>{cloud.available ? item.detail : '请在 Mac 或 iPhone 客户端连接云同步。'}</p>
                        </div>
                        {cloud.available && (
                          <Button variant="outline" size="sm" onClick={() => {
                            setCloudSection(cloud.current || typeof item.section === 'object' ? item.section : 'provider')
                            setQuery('')
                            onNavigate('sync')
                          }}>{typeof item.section === 'object' ? '填写连接' : cloud.current ? '打开' : '选择服务'}</Button>
                        )}
                      </div>
                    ))}
                  </div>
                </section>
              )}
              {showCloud && (
                <section>
                  <h2>连接</h2>
                  {vaultPath ? <CloudSettings key={vaultPath} vault={vaultPath} cloud={cloud} initialSection={cloudSection} /> : <p>请先选择笔记库</p>}
                </section>
              )}
              {!results.length && !showCloud && !cloudMatches.length && <p className="cn-settings-hint" role="status">没有匹配的设置</p>}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
