import type { DocumentSnapshot } from '../lib/documentMarkdown'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { X } from 'lucide-react'
import { useDialogFocus } from '../hooks/useDialogFocus'
import { blankCard } from '../hooks/useRecovery'
import type { useNoteVault } from '../hooks/useNoteVault'
import { noteFields } from '../lib/notePayload'
import { contentLength, excerpt } from '../lib/notes'
import { longDocumentCharacters } from '../lib/markdownPreview'
import { motionAllowed, waitForExit } from '../lib/motion'
import { OpeningText } from './OpeningText'
import { composerShortcut, isComposing, type ComposerCommand } from '../lib/shortcuts'
import type { Note, NoteEntry, SaveNotePayload } from '../types/note'
import { Button } from './ui/button'
import { NoteComposer, type NoteComposerHandle } from './NoteComposer'

interface CardOverlayProps {
  note: NoteEntry
  edit: boolean
  error?: string
  onRetry: () => void
  origin: DOMRect
  vault: ReturnType<typeof useNoteVault>
  onCopy: (note: Note) => void
  onUploadChange: (busy: boolean) => void
  previousDocument?: DocumentSnapshot
  onClose: (next?: boolean, saved?: Note, before?: DocumentSnapshot) => void
}

export function CardOverlay({ note, edit, error, onRetry, origin, vault, onCopy, onUploadChange, previousDocument, onClose }: CardOverlayProps) {
  const composer = useRef<NoteComposerHandle>(null)
  const backdrop = useRef<HTMLDivElement>(null)
  const outside = useRef(false)
  const pending = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  const [composing, setComposing] = useState(false)
  const [copying, setCopying] = useState(false)
  const [hasInput, setHasInput] = useState(false)
  const [editing, setEditing] = useState(edit)
  const afterRead = useRef<ComposerCommand | null>(null)
  const [positionLost, setPositionLost] = useState(false)
  const loaded = 'content' in note && !composing && !positionLost
  const failure = positionLost ? '正文已变化，无法定位。下方是尚未插入的文字。' : error
  // Until a verified body is available, keep only the user's confirmed
  // keystrokes in a separate recovery entry. Never write a catalog excerpt.
  const [input] = useState(() => {
    const { recover } = vault.recovery
    const { hold } = vault.cloud
    const title = note.title
    let backup: SaveNotePayload | null = null
    let resume: (() => void) | undefined
    function release() {
      resume?.()
      resume = undefined
    }
    return {
      release,
      lostPosition() {
        if (backup) setPositionLost(true)
        else vault.showToast('正文已变化，请重新定位')
      },
      get text() { return backup?.content ?? '' },
      get copy() { return backup && noteFields(backup) },
      record(text: string) {
        if (text === (backup?.content ?? '')) return
        if (!!text !== !!backup) setHasInput(!!text)
        if (text) resume ??= hold()
        else release()
        const draft = text ? noteFields(backup ?? blankCard({ kind: 'home' }), { title, content: text }) : null
        backup = recover(draft, backup)?.entry ?? null
      },
    }
  })
  useEffect(() => input.release, [input])

  async function saveInput() {
    const copy = input.copy
    if (!copy || copying || composing) return
    setCopying(true)
    if (await vault.upsertNote(copy, {}, vault.showToast)) {
      input.record('')
      vault.showToast('已另存为副本，原件未改动')
      onClose()
    } else setCopying(false)
  }
  function submit(command: ComposerCommand = 'close') {
    if (copying) return
    if (loaded) void composer.current?.submit(command)
    else if (!input.text && !composing) {
      if (command !== 'save') onClose(command === 'new')
    } else if (failure) vault.showToast(positionLost ? '当前输入尚未保存，请另存副本' : '当前输入尚未保存，请重试或另存副本')
    else if (command !== 'save' || !afterRead.current) afterRead.current = command
  }
  useDialogFocus(pending, !loaded, submit)
  useEffect(() => {
    if (failure) afterRead.current = null
    if (!loaded || !afterRead.current) return
    void composer.current?.submit(afterRead.current)
    afterRead.current = null
  }, [loaded, failure])

  const transition = useCallback((reverse: boolean, width?: number) => {
    const layer = backdrop.current
    const sheet = layer?.firstElementChild
    if (!layer || !sheet || !motionAllowed()) return
    const x = origin.left + origin.width / 2 - innerWidth / 2
    const y = origin.top + origin.height / 2 - innerHeight / 2
    const scale = Math.min(1, origin.width / (width ?? sheet.clientWidth))
    const card = `translate(${x}px, ${y}px) scale(${scale})`
    const easing = 'cubic-bezier(.2,.7,.25,1)'
    if (!reverse) return sheet.animate({ transform: [card, 'none'] }, { duration: 180, easing })
    // A second click may arrive mid-expansion. Return from the displayed
    // size, and stop accepting edits once the save has been acknowledged.
    const current = getComputedStyle(sheet).transform
    // Retire the dialog before making its entire subtree inaccessible.
    // WebKit otherwise searches for a visible modal for every text node.
    sheet.removeAttribute('aria-modal')
    layer.inert = true
    const timing = { duration: 84, easing, fill: 'forwards' } as const
    sheet.animate({ transform: [current, card] }, timing)
    return layer.animate({ opacity: [1, 0] }, timing)
  }, [origin])

  useLayoutEffect(() => {
    // ResizeObserver supplies the actual sheet width before paint, without
    // forcing another layout immediately after focusing the initial input.
    let animation: Animation | undefined
    const size = new ResizeObserver(([entry]) => {
      size.disconnect()
      animation = transition(false, entry.contentRect.width)
    })
    size.observe(backdrop.current!.firstElementChild!)
    return () => {
      size.disconnect()
      animation?.cancel()
    }
  }, [transition])

  return (
    <div className="cn-modal-backdrop cn-card-backdrop" ref={backdrop}
      data-long={contentLength(note) >= longDocumentCharacters || undefined}
      onPointerDown={event => {
        // Let the editor blur so the input method can commit before the click.
        outside.current = event.target === event.currentTarget && event.button === 0 && event.isPrimary
      }}
      onPointerCancel={() => { outside.current = false }}
      onPointerUp={event => {
        // A drag across the edge can dispatch a click on the common ancestor.
        if (event.target !== event.currentTarget) outside.current = false
      }}
      onClick={event => {
        if (outside.current && event.target === event.currentTarget) submit()
        outside.current = false
      }}>
      {loaded ? <NoteComposer ref={composer} note={note} vault={vault} previousDocument={previousDocument}
        openingInput={input} readFirst={!editing || note.trashed} onCopy={onCopy}
        autoFocus={!note.trashed} onUploadChange={onUploadChange}
        onAttachFile={file => vault.attachFile(file, note.path)}
        onFinish={async (saved, next, before) => {
          const animation = transition(true)
          if (animation) await waitForExit(animation)
          flushSync(() => onClose(next, saved, before))
        }} /> : (
        <div className="cn-composer-wrap is-page cn-card-sheet" ref={pending} role="dialog" aria-modal
          aria-label={note.title || '编辑笔记'} aria-busy={!failure}
          onKeyDown={event => {
            if (event.key === 'F2' && !note.trashed && !isComposing(event.nativeEvent)) {
              event.preventDefault()
              setEditing(true)
              return
            }
            const command = composerShortcut(event.nativeEvent)
            if (!command || isComposing(event.nativeEvent)) return
            event.preventDefault()
            event.stopPropagation()
            if (!event.repeat) submit(command)
          }}>
          <div className="cn-composer-expanded cn-editor-page">
            <div className="cn-note-toolbar cn-document-header">
              <strong className="cn-document-title">{note.title}</strong>
              <Button variant="ghost" size="icon" data-initial-focus aria-label="关闭" onClick={() => submit()}><X /></Button>
            </div>
            <div className="cn-document" inert={copying}><div className="cn-composer-body">
              {failure && <div role="alert" className="cn-write-failure">{failure}
                {hasInput && <Button variant="ghost" size="sm" onClick={saveInput}>另存副本</Button>}
                {!positionLost && <Button variant="outline" size="sm" onClick={() => { onRetry(); field.current?.focus() }}>重试</Button>}
              </div>}
              <OpeningText field={field} input={note.trashed ? undefined : input}
                content={positionLost ? undefined : excerpt(note)} onCompose={setComposing} />
            </div></div>
          </div>
        </div>
      )}
    </div>
  )
}
