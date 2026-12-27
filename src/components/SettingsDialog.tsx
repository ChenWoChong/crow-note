import { Switch } from '@base-ui/react/switch'
import {
  Cloud, FolderOpen, Keyboard, RefreshCw, RotateCcw, Search, SlidersHorizontal, X,
} from 'lucide-react'
import { useRef, useState, type ReactNode } from 'react'
import type { CloudSync } from '../hooks/useCloudSync'
import { useDialogFocus } from '../hooks/useDialogFocus'
import { providers } from '../lib/cloud'
import type { useSidebar } from '../hooks/useSidebar'
import { formatShortcut, isComposing, isEditableTarget, settingsShortcut, SHORTCUT_GROUPS } from '../lib/shortcuts'
import type { ThemeMode } from '../types/note'
import { CloudSettings } from './CloudSettings'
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
  theme: ThemeMode
  onTheme: (theme: ThemeMode) => void
  sidebar: Pane
  indexPane: Pane
  cloud: CloudSync
}

interface Group {
  page: SettingsPage
  title: string
  items: { label: string; detail?: string; keywords?: string; control: ReactNode }[]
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
  page, onNavigate, onClose, vaultPath, isDefaultVault, canPickVault, onOpenVault, onRefresh, busy, error,
  theme, onTheme, sidebar, indexPane, cloud,
}: SettingsProps) {
  const dialog = useRef<HTMLDivElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState('')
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
          label: '刷新笔记库', detail: '重新读取本地文件的最新更改',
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
  const showCloud = needle ? matches('云同步 自动 手动 连接 服务地址 访问令牌 密钥 存储桶 实时通知 版本历史 恢复副本 亚马逊 ' +
    Object.values(providers).map(p => p.name).join(' ')) : page === 'sync'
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
        <div className="cn-settings-sidebar">
          <div className="cn-settings-search">
            <Search size={16} />
            <Input type="search" ref={search} value={query} onChange={event => setQuery(event.target.value)}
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
                  onClick={() => { setQuery(''); onNavigate(id) }}>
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
              <Button variant="ghost" size="sm" onClick={() => {
                onTheme('light')
                sidebar.reset()
                indexPane.reset()
              }}>
                <RotateCcw size={14} />恢复默认外观
              </Button>
            )}
            <Button variant="ghost" size="icon-sm" title="关闭" aria-label="关闭" onClick={onClose}><X size={16} /></Button>
          </div>
          <div key={needle ? 'search' : page} className="cn-settings-scroll" tabIndex={0} role="region"
            aria-label={needle ? '搜索结果' : pages[page].name}>
            <div className="cn-settings-content">
              {results.map(group => (
                <section key={group.page + group.title}>
                  <h2>{group.title}</h2>
                  <div className="cn-settings-card">
                    {group.items.map(({ label, detail, control }) => (
                      <div key={label} className="cn-settings-row">
                        <div><strong>{label}</strong>{detail && <p>{detail}</p>}</div>
                        {control}
                      </div>
                    ))}
                  </div>
                </section>
              ))}
              {error && results.some(group => group.page === 'general') && <p className="cn-danger-text" role="alert">{error}</p>}
              {showCloud && (
                <section>
                  <h2>连接</h2>
                  {vaultPath ? <CloudSettings key={vaultPath} vault={vaultPath} cloud={cloud} /> : <p>请先选择笔记库</p>}
                </section>
              )}
              {!results.length && !showCloud && <p className="cn-settings-hint" role="status">没有匹配的设置</p>}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
