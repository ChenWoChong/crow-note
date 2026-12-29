import type { Note, SearchTypeFilter } from '../types/note'
import { matchesType } from './noteQuery'

self.onmessage = ({ data }: MessageEvent<{ notes: Note[], type: SearchTypeFilter }>) => {
  self.postMessage(data.notes.map(note => matchesType(note, data.type)))
}
