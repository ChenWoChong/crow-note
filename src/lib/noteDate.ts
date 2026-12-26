export const datePresets = ['本月', '上月', '近 7 天', '近 30 天', '那年今日'] as const
export type DatePreset = typeof datePresets[number]
export type DateFilter = { from: string; to: string; preset?: DatePreset }

// Calendar days in the device's time zone. Local midnights need not be 24 hours apart.
export function dayKey(date: Date) {
  const two = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`
}

export function presetDates(preset: DatePreset, now = new Date()): DateFilter {
  const day = (offset: number, month = 0) => dayKey(new Date(now.getFullYear(), now.getMonth() + month, offset))
  const to = dayKey(now)
  switch (preset) {
    case '本月': return { preset, from: day(1), to }
    case '上月': return { preset, from: day(1, -1), to: day(0) }
    case '近 7 天': return { preset, from: day(now.getDate() - 6), to }
    case '近 30 天': return { preset, from: day(now.getDate() - 29), to }
    case '那年今日': return { preset, from: '', to }
  }
}

export function inDateRange(timestamp: number, range: DateFilter) {
  const created = dayKey(new Date(timestamp))
  if (range.preset === '那年今日') return created < range.to && created.slice(5) === range.to.slice(5)
  return (!range.from || created >= range.from) && (!range.to || created <= range.to)
}
