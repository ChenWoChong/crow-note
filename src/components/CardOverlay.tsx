import { useCallback, useLayoutEffect, useRef } from 'react'
import type { useNoteVault } from '../hooks/useNoteVault'
import type { Note } from '../types/note'
import { NoteComposer, type NoteComposerHandle } from './NoteComposer'

interface CardOverlayProps {
  note: Note
  origin: DOMRect
  vault: ReturnType<typeof useNoteVault>
  onCopy: (note: Note) => void
  onUploadChange: (busy: boolean) => void
  previousContent?: string
  onClose: (next?: boolean, saved?: Note) => void
}

export function CardOverlay({ note, origin, vault, onCopy, onUploadChange, previousContent, onClose }: CardOverlayProps) {
  const composer = useRef<NoteComposerHandle>(null)
  const backdrop = useRef<HTMLDivElement>(null)
  const outside = useRef(false)

  const transition = useCallback((reverse: boolean) => {
    const sheet = backdrop.current?.firstElementChild
    if (!sheet || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const x = origin.left + origin.width / 2 - innerWidth / 2
    const y = origin.top + origin.height / 2 - innerHeight / 2
    const scale = Math.min(1, origin.width / sheet.clientWidth)
    const frames = [
      { transform: `translate(${x}px, ${y}px) scale(${scale})`, opacity: 0 },
      { transform: 'none', opacity: 1 },
    ]
    return sheet.animate(reverse ? frames.reverse() : frames, {
      duration: reverse ? 150 : 200, easing: 'cubic-bezier(.2,.7,.25,1)', fill: reverse ? 'forwards' : 'none',
    })
  }, [origin])

  useLayoutEffect(() => {
    const animation = transition(false)
    return () => animation?.cancel()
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
        if (outside.current && event.target === event.currentTarget) void composer.current?.finish()
        outside.current = false
      }}>
      <NoteComposer ref={composer} note={note} vault={vault} previousContent={previousContent} onCopy={onCopy}
        autoFocus={!note.trashed} onUploadChange={onUploadChange}
        onAttachFile={file => vault.attachFile(file, note.path)}
        onFinish={async (saved, next) => {
          const animation = transition(true)
          if (animation) await animation.finished.catch(() => {})
          onClose(next, saved)
        }} />
    </div>
  )
}
