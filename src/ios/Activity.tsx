import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react'
import { useState } from 'react'
import { dayKey } from '../lib/noteDate'
import { IconButton, Sheet } from './Controls'

type Entries = Map<string, number>

export function Activity({ days, total, labels, open }: {
  days: Entries
  total: number
  labels: number
  open: () => void
}) {
  const [today] = useState(() => new Date())
  const week = (today.getDay() + 6) % 7
  // Each column starts on Monday. Blank the remaining days of this week.
  const recent = Array.from({ length: 21 * 7 }, (_, index) => {
    const offset = index - 20 * 7 - week
    const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset)
    return offset > 0 ? undefined : Math.min(4, days.get(dayKey(date)) ?? 0)
  })
  const months = Array.from({ length: 21 }, (_, index) => {
    const monday = new Date(today.getFullYear(), today.getMonth(), today.getDate() + (index - 20) * 7 - week)
    return monday.getDate() <= 7 && index < 19 ? monday.getMonth() + 1 : null
  })
  return (
    <button className="cn-ios-activity" aria-label="记录日历" onClick={open}>
      <span className="cn-ios-stats">
        <span><strong>{total}</strong>笔记</span>
        <span><strong>{days.size}</strong>记录天数</span>
        <span><strong>{labels}</strong>标签</span>
        <CalendarDays size={20} />
      </span>
      <span className="cn-ios-heatmap" aria-hidden>
        {recent.map((level, i) => <span key={i} data-level={level} />)}
      </span>
      <span className="cn-ios-month-axis" aria-hidden>
        {months.map((month, i) => month && <span key={i} style={{ gridColumn: `${i + 1} / span 3` }}>{month} 月</span>)}
      </span>
    </button>
  )
}

export function CalendarSheet({ days, back, select }: {
  days: Entries
  back: () => void
  select: (key: string) => void
}) {
  const [today] = useState(() => new Date())
  const [offset, setOffset] = useState(0)
  const date = (n: number) => new Date(today.getFullYear(), today.getMonth() + offset, n)
  const first = date(1)
  const leading = (first.getDay() + 6) % 7
  const count = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate()
  const month = Array.from({ length: count }, (_, i) => dayKey(date(i + 1)))
  const total = month.reduce((sum, key) => sum + (days.get(key) ?? 0), 0)
  return (
    <Sheet title="记录日历" close={back}>
      <div className="cn-ios-month">
        <IconButton label="上个月" icon={ChevronLeft} onClick={() => setOffset(offset - 1)} />
        <label>
          <strong>{first.getFullYear()} 年 {first.getMonth() + 1} 月</strong><ChevronDown size={17} />
          <input type="month" aria-label="跳转年月" value={dayKey(first).slice(0, 7)} max={dayKey(today).slice(0, 7)}
            onChange={event => {
              const [year, month] = event.target.value.split('-').map(Number)
              if (year && month) setOffset(Math.min(0, (year - today.getFullYear()) * 12 + month - 1 - today.getMonth()))
            }} />
        </label>
        <IconButton label="下个月" icon={ChevronRight} disabled={!offset} onClick={() => setOffset(offset + 1)} />
      </div>
      <div className="cn-ios-calendar">
        {Array.from('一二三四五六日').map(day => <span key={day}>{day}</span>)}
        {Array.from({ length: leading }, (_, i) => <i key={i} />)}
        {month.map((key, index) => {
          const number = days.get(key) ?? 0
          return (
            <button key={key} disabled={!number} aria-current={key === dayKey(today) ? 'date' : undefined}
              aria-label={`${key}，${number} 条笔记`} onClick={() => select(key)}>
              {index + 1}
              {number > 0 && <i />}
            </button>
          )
        })}
      </div>
      <div className="cn-ios-month">
        <span>当月共 {total} 条笔记</span>
        <button onClick={() => setOffset(0)} disabled={!offset}>回到本月</button>
      </div>
    </Sheet>
  )
}
