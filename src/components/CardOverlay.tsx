import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { X } from 'lucide-react'
import { useDialogFocus } from '../hooks/useDialogFocus'
import { blankCard } from '../hooks/useRecovery'
import type { useNoteVault } from '../hooks/useNoteVault'
import { noteFields } from '../lib/notePayload'
import { excerpt } from '../lib/notes'
import { OpeningText } from './OpeningText'
import { composerShortcut, isComposing, type ComposerCommand } from '../lib/shortcuts'
import type { Note, NoteEntry, SaveNotePayload } from '../types/note'
import { Button } from './ui/button'
import { NoteComposer, type NoteComposerHandle } from './NoteComposer'

interface CardOverlayProps {
  note: NoteEntry
  error?: string
  onRetry: () => void
  origin: DOMRect
  vault: ReturnType<typeof useNoteVault>
  onCopy: (note: Note) => void
  onUploadChange: (busy: boolean) => void
  previousContent?: string
  onClose: (next?: boolean, saved?: Note) => void
}

export function CardOverlay({ note, error, onRetry, origin, vault, onCopy, onUploadChange, previousContent, onClose }: CardOverlayProps) {
  const composer = useRef<NoteComposerHandle>(null)
  const backdrop = useRef<HTMLDivElement>(null)
  const outside = useRef(false)
  const pending = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  const [composing, setComposing] = useState(false)
  const [copying, setCopying] = useState(false)
  const [hasInput, setHasInput] = useState(false)
  const afterRead = useRef<ComposerCommand | null>(null)
  const loaded = 'content' in note && !composing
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
    } else if (error) vault.showToast('当前输入尚未保存，请重试或另存副本')
    else if (command !== 'save' || !afterRead.current) afterRead.current = command
  }
  useDialogFocus(pending, !loaded, submit)
  useEffect(() => {
    if (error) afterRead.current = null
    if (!loaded || !afterRead.current) return
    void composer.current?.submit(afterRead.current)
    afterRead.current = null
  }, [loaded, error])

  const transition = useCallback((reverse: boolean, width?: number) => {
    const sheet = backdrop.current?.firstElementChild
    if (!sheet || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const x = origin.left + origin.width / 2 - innerWidth / 2
    const y = origin.top + origin.height / 2 - innerHeight / 2
    const scale = Math.min(1, origin.width / (width ?? sheet.clientWidth))
    const frames = [
      { transform: `translate(${x}px, ${y}px) scale(${scale})`, opacity: reverse ? 0 : 1 },
      { transform: 'none', opacity: 1 },
    ]
    return sheet.animate(reverse ? frames.reverse() : frames, {
      duration: reverse ? 100 : 180, easing: 'cubic-bezier(.2,.7,.25,1)', fill: reverse ? 'forwards' : 'none',
    })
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
      {loaded ? <NoteComposer ref={composer} note={note} vault={vault} previousContent={previousContent}
        openingInput={input} onCopy={onCopy}
        autoFocus={!note.trashed} onUploadChange={onUploadChange}
        onAttachFile={file => vault.attachFile(file, note.path)}
        onFinish={async (saved, next) => {
          const animation = transition(true)
          if (animation) await animation.finished.catch(() => {})
          // Restore the card in the animation's final frame.
          flushSync(() => onClose(next, saved))
        }} /> : (
        <div className="cn-composer-wrap is-page cn-card-sheet" ref={pending} role="dialog" aria-modal
          aria-label={note.title || '编辑笔记'} aria-busy={!error}
          onKeyDown={event => {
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
              {error && <div role="alert" className="cn-write-failure">{error}
                {hasInput && <Button variant="ghost" size="sm" onClick={saveInput}>另存副本</Button>}
                <Button variant="outline" size="sm" onClick={() => { onRetry(); field.current?.focus() }}>重试</Button>
              </div>}
              <OpeningText field={field} input={note.trashed ? undefined : input} content={excerpt(note)} onCompose={setComposing} />
            </div></div>
          </div>
        </div>
      )}
    </div>
  )
}
