import assert from 'node:assert/strict'
import test from 'node:test'
import { dayKey, inDateRange, presetDates } from '../src/lib/noteDate.ts'

test('filter days include the whole local end date across year and month boundaries', () => {
  const today = new Date(2026, 0, 2, 0, 4)
  const last = presetDates('上月', today)
  assert.equal(last.from, '2025-12-01')
  assert.equal(last.to, '2025-12-31')
  assert.equal(presetDates('本月', today).from, '2026-01-01')
  assert.equal(presetDates('近 30 天', today).from, '2025-12-04')
  const week = presetDates('近 7 天', today)
  assert.equal(week.from, '2025-12-27')
  assert.equal(inDateRange(+new Date(2025, 11, 26, 23, 59), week), false)
  assert.equal(inDateRange(+new Date(2026, 0, 2, 23, 59), week), true)
  assert.equal(inDateRange(+new Date(2026, 0, 3), week), false)
})

test('on this day only shows earlier years, including leap days', () => {
  const today = new Date(2024, 1, 29)
  const memory = presetDates('那年今日', today)
  assert.equal(inDateRange(+new Date(2020, 1, 29), memory), true)
  assert.equal(inDateRange(+today, memory), false)
  assert.equal(inDateRange(+new Date(2023, 1, 28), memory), false)
  assert.equal(inDateRange(+today, { from: dayKey(today), to: '' }), true)
  assert.equal(inDateRange(+today, { from: '', to: '2024-02-28' }), false)
})
