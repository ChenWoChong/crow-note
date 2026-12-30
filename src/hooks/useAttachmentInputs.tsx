import { useRef, type ChangeEvent, type ClipboardEvent, type DragEvent, type RefObject } from 'react'
import type { NoteEditorHandle } from '../components/NoteMilkdown'
import type { Attachment, DropPoint } from '../lib/markdownAttachments'

export interface AttachmentProps {
  onAttachFile: (file: File) => Promise<string | null>
}

export function useAttachmentInputs({
  editor, disabled, onAttachFile, onBusy, onInserted, holdSync,
}: AttachmentProps & {
  editor: RefObject<NoteEditorHandle | null>
  disabled: boolean
  onBusy?: (busy: boolean) => void
  onInserted?: (afterLeave?: string) => void
  holdSync?: () => () => void
}) {
  const imageInput = useRef<HTMLInputElement>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const pending = useRef(false)

  async function attach(files: File[], image?: boolean, point?: DropPoint) {
    if (disabled || pending.current || !files.length) return
    pending.current = true
    const release = holdSync?.()
    onBusy?.(true)
    try {
      const insert = await editor.current?.prepareAttachment(point)
      if (!insert) return
      const items: Attachment[] = []
      for (const file of files) {
        const href = await onAttachFile(file)
        if (href) items.push({
          href, name: file.name.replace(/[\r\n]/g, ' ') || '图片',
          image: image ?? file.type.startsWith('image/'),
        })
      }
      const afterLeave = insert(items)
      if (items.length) onInserted?.(afterLeave)
    } finally {
      pending.current = false
      release?.()
      onBusy?.(false)
    }
  }

  function pick({ currentTarget }: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(currentTarget.files ?? [])
    currentTarget.value = ''
    void attach(files, currentTarget === imageInput.current)
  }

  function onPaste(event: ClipboardEvent) {
    const { files, items } = event.clipboardData
    const pasted = files.length ? Array.from(files) : Array.from(items, item => item.getAsFile())
    const images = pasted.filter((file): file is File => file?.type.startsWith('image/') ?? false)
    if (!images.length) return
    event.preventDefault()
    event.stopPropagation()
    void attach(images, true)
  }

  function onDragOver(event: DragEvent) {
    if (!event.dataTransfer.types.includes('Files')) return
    event.preventDefault()
    event.stopPropagation()
    event.dataTransfer.dropEffect = disabled || pending.current ? 'none' : 'copy'
  }

  function onDrop(event: DragEvent) {
    if (!event.dataTransfer.files.length) return
    event.preventDefault()
    event.stopPropagation()
    void attach(Array.from(event.dataTransfer.files), undefined, { left: event.clientX, top: event.clientY })
  }

  return {
    inputs: <>
      <input ref={imageInput} type="file" accept="image/*" multiple hidden onChange={pick} />
      <input ref={fileInput} type="file" hidden onChange={pick} />
    </>,
    onPaste, onDragOver, onDrop,
    onImage: () => imageInput.current?.click(),
    onFile: () => fileInput.current?.click(),
  }
}
