import {
  memo, useCallback, useEffect, useMemo, useState,
  type ClipboardEventHandler, type KeyboardEventHandler, type MouseEvent, type RefObject,
} from 'react'
import { markdownPreview, previewCharacters, type MarkdownPreview as Preview } from '../lib/markdownPreview'
import { afterOpeningPaint, cachedPreview, prepareReading } from '../lib/previewQueue'
import { readingPosition, type ReadingPosition } from '../lib/readingPosition'
import { textSelectionIn } from '../lib/shortcuts'
import type { Note } from '../types/note'
import { MarkdownPreview } from './MarkdownPreview'
import { OpeningText } from './OpeningText'

export interface ReadingIntent {
  position?: ReadingPosition
  edge?: 'start' | 'end'
  task?: number
}

// Only the projection can be reused from the card. Neither its excerpt nor
// its clipped blocks can become input to the editor or the save queue.
export const ReadingBody = memo(function ReadingBody({ note, content, host, onEdit, onImage, onKeyDown, onPaste }: {
  note: Note
  content: string
  host: RefObject<HTMLDivElement | null>
  onEdit?: (intent: ReadingIntent) => void
  onImage: (event: MouseEvent<HTMLDivElement>) => void
  onKeyDown?: KeyboardEventHandler<HTMLDivElement>
  onPaste?: ClipboardEventHandler<HTMLDivElement>
}) {
  const [loaded, setLoaded] = useState<{ content: string, preview: Preview }>()
  const first = useMemo(() => {
    const cached = cachedPreview(note, content)
    if (cached && (!cached.clipped || content.length >= previewCharacters)) return cached
    if (content.length < previewCharacters) return markdownPreview({ title: '', content }, 'document')
  }, [note, content])
  const preview = loaded?.content === content ? loaded.preview : first
  const complete = preview && !preview.clipped
  useEffect(() => {
    if (complete) return
    let live = true
    void Promise.all([prepareReading(content), first && afterOpeningPaint()]).then(([result]) => {
      if (live) setLoaded({ content, preview: result ?? markdownPreview({ title: '', content }, 'document') })
    })
    return () => { live = false }
  }, [content, complete, first])
  function click(event: MouseEvent<HTMLDivElement>) {
    const element = event.target as Element
    if (!preview || element.closest('a,button,input,.tools,.cn-markdown-actions,.cn-markdown-positioner')) return
    if (element.closest('img')) return onImage(event)
    if (!onEdit || event.button !== 0) return
    if (textSelectionIn(event.currentTarget)) return
    const position = readingPosition(event.currentTarget, event.clientX, event.clientY)
    onEdit({ position, edge: 'end' })
  }

  const toggle = useCallback((_: number, button: HTMLButtonElement, task: number) => {
    if (!host.current) return
    const rect = button.getBoundingClientRect()
    const position = readingPosition(host.current, rect.right + 8, rect.top + rect.height / 2)
    onEdit?.({ task, position })
  }, [host, onEdit])

  return <div className="cn-reading" ref={host} tabIndex={-1} aria-busy={!complete || undefined}
    onClick={click} onKeyDown={onKeyDown} onPaste={onPaste}>
    {preview
      ? <MarkdownPreview reading preview={preview} path={note.path} content={content} onToggle={onEdit && toggle} />
      : <OpeningText content={content} />}
  </div>
})
