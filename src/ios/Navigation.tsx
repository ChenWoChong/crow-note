import { Archive, Hash, Layers, Moon, NotebookText, Settings, Sun, Trash2, type LucideIcon } from 'lucide-react'
import { useState } from 'react'
import type { PhonePreferences } from '../hooks/usePhonePreferences'
import { APP_NAME } from '../lib/brand'
import { dayKey } from '../lib/noteDate'
import { hasCardContent, routeTitle, toHashRoute } from '../lib/notes'
import type { AppRoute } from '../types/note'
import { Activity, CalendarSheet } from './Activity'
import { BottomBar, IconButton, Row, Sheet } from './Controls'
import type { Vault } from './device'

export function Navigation({ vault, preferences, settings, close }: {
  vault: Vault
  preferences: PhonePreferences
  settings: () => void
  close: () => void
}) {
  const [calendar, setCalendar] = useState(false)
  const current = toHashRoute(vault.route)
  const drafts = vault.drafts.cards.filter(hasCardContent)
  const active = vault.notes.filter((note) => !note.trashed)
  const destinations: [AppRoute, LucideIcon, number][] = [
    [{ kind: 'home' }, NotebookText, active.filter((note) => !note.archived).length],
    [{ kind: 'archive' }, Archive, active.filter((note) => note.archived).length],
    [{ kind: 'trash' }, Trash2, vault.notes.length - active.length],
  ]
  const labels = new Map<string, number>()
  const days = new Map<string, number>()
  for (const note of active) {
    const key = dayKey(new Date(note.createdAt))
    days.set(key, (days.get(key) ?? 0) + 1)
    for (const label of note.labels) labels.set(label, (labels.get(label) ?? 0) + 1)
  }
  const destination = ([route, icon, count]: [AppRoute, LucideIcon, number]) => (
    <Row key={toHashRoute(route)} icon={icon} trailing={count} aria-label={route.kind === 'home' ? '全部笔记' : routeTitle(route)}
      aria-current={current === toHashRoute(route) ? 'page' : undefined}
      onClick={() => { vault.setRoute(route); close() }}>
      {route.kind === 'home' ? '全部笔记' : routeTitle(route)}
    </Row>
  )

  if (calendar) return (
    <CalendarSheet days={days} back={() => setCalendar(false)} select={key => {
      vault.setRoute({ kind: 'home' })
      vault.setDateFilter({ from: key, to: key })
      close()
    }} />
  )

  return (
    <Sheet title={APP_NAME} brand close={close}
      action={<IconButton label="设置" icon={Settings} onClick={settings} />}>
      <Activity days={days} total={active.length} labels={vault.labels.length} open={() => setCalendar(true)} />
      {destinations.map(destination)}
      {drafts.length > 0 && <Row icon={Layers} trailing={drafts.length} aria-label="草稿"
        onClick={vault.showDrafts}>草稿</Row>}
      {vault.labels.length > 0 && (
        <>
          <h3 className="cn-ios-section">标签</h3>
          {vault.labels.map((label) => destination([{ kind: 'label', label }, Hash, labels.get(label) ?? 0]))}
        </>
      )}
      <BottomBar label="外观">
        <Row icon={vault.theme === 'dark' ? Sun : Moon}
          onClick={() => preferences.chooseAppearance(vault.theme === 'dark' ? 'light' : 'dark')}>
          {vault.theme === 'dark' ? '使用浅色外观' : '使用深色外观'}
        </Row>
      </BottomBar>
    </Sheet>
  )
}
