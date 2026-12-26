import type { ReactNode } from 'react'

export function highlight(value: string, term: string) {
  const needle = term.trim().toLowerCase()
  if (!needle) return value
  const text = value.toLowerCase()
  const parts: ReactNode[] = []
  let offset = 0
  for (let i = text.indexOf(needle); i !== -1; i = text.indexOf(needle, offset)) {
    parts.push(value.slice(offset, i), <mark key={i}>{value.slice(i, i + needle.length)}</mark>)
    offset = i + needle.length
  }
  parts.push(value.slice(offset))
  return parts
}
