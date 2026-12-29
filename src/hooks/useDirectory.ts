import { useEffect, useMemo, useState } from 'react'
import { excerpt, firstChars, indexTitles } from '../lib/notes'
import { compareTitles, titleSource } from '../lib/noteQuery'
import type { NoteReader } from '../lib/noteReader'
import type { NoteEntry } from '../types/note'

type Title = ReturnType<typeof indexTitles>[number]
type Detail = { title?: Title, group: number, rank: number }
type Group = { members: NoteEntry[], pending: Set<NoteEntry> }

// Most untitled documents can be identified by their first few words. Only
// fetch longer inputs if formatting hid the text, or a truncated prefix is
// ambiguous. Never put those documents in the directory's React state.
function groupTitles(notes: NoteEntry[], titles?: Title[]) {
  const incomplete = (note: NoteEntry) => !('content' in note) && !note.title.trim() && note.excerpt.length < note.contentLength
  if (!notes.some(incomplete)) return []
  const groups = new Map<string, Group>()
  const prefixes = new Set<string>()
  const repeated = new Set<string>()
  const keys: (string | undefined)[] = []
  for (const [i, note] of notes.entries()) {
    if (titles && note.title.trim()) continue
    const prefix = titles ? titles[i].description : firstChars(titleSource(note), 160)
    if (prefixes.has(prefix)) repeated.add(prefix)
    prefixes.add(prefix)
    keys[i] = prefix
  }
  const groupKey = (prefix: string) => titles ? firstChars(prefix, 5) : prefix
  for (const [i, note] of notes.entries()) {
    if (!incomplete(note)) continue
    const prefix = keys[i]!
    if (repeated.has(prefix) || (titles && (prefix.length < 100 || excerpt(note).includes('[')))) {
      const key = groupKey(prefix)
      const group = groups.get(key)
      if (group) group.pending.add(note)
      else groups.set(key, { members: [], pending: new Set([note]) })
    }
  }
  if (!groups.size) return []
  keys.forEach((key, i) => {
    if (key !== undefined) groups.get(groupKey(key))?.members.push(notes[i])
  })
  return [...groups.values()]
}

async function resolveTitles(groups: Group[], reader: NoteReader, captions: boolean, signal: AbortSignal) {
  const resolved = new Map<NoteEntry, Detail>()
  for (const [group, { members, pending }] of groups.entries()) {
    const full: NoteEntry[] = []
    for (let i = 0; i < members.length; i += 16) {
      signal.throwIfAborted()
      const batch = members.slice(i, i + 16)
      full.push(...await Promise.all(batch.map(entry => pending.has(entry)
        ? reader.read(entry, { signal }).catch(() => entry) : entry)))
    }
    signal.throwIfAborted()
    if (captions) {
      indexTitles(full).forEach((title, i) => resolved.set(members[i], { title, group, rank: 0 }))
      continue
    }
    const order = full.map((_, i) => i).sort((a, b) => compareTitles(full[a], full[b]))
    let rank = 0
    order.forEach((i, j) => {
      if (j && compareTitles(full[order[j - 1]], full[i])) rank++
      resolved.set(members[i], { group, rank })
    })
  }
  return resolved
}

export function useDirectory(notes: NoteEntry[] | null, reader: NoteReader, captions: boolean) {
  const initial = useMemo(() => notes && captions ? indexTitles(notes) : undefined, [notes, captions])
  const groups = useMemo(() => notes ? groupTitles(notes, initial) : [], [notes, initial])
  const [result, setResult] = useState<{ groups: Group[], details: Map<NoteEntry, Detail> }>()
  useEffect(() => {
    if (!groups.length) return
    const controller = new AbortController()
    const { signal } = controller
    void resolveTitles(groups, reader, captions, signal).then(details => {
      if (!signal.aborted) setResult({ groups, details })
    }, error => { if (!signal.aborted) console.error(error) })
    return () => controller.abort()
  }, [groups, reader, captions])
  const details = result?.groups === groups ? result.details : undefined
  const titles = useMemo(() => initial && details && notes
    ? initial.map((title, i) => details.get(notes[i])?.title ?? title) : initial, [initial, notes, details])
  return { titles, details }
}
