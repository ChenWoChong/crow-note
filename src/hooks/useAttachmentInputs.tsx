import { useRef, type ChangeEvent, type ClipboardEvent, type RefObject } from 'react'
import type { NoteEditorHandle } from '../components/NoteMilkdown'

export interface AttachmentProps {
  onAttachImage: (file: File) => Promise<string | null>
  onAttachFile: (file: File) => Promise<string | null>
}

export function useAttachmentInputs({
  editor, disabled, multiple, onAttachImage, onAttachFile, onImages, onBusy,
}: AttachmentProps & {
  editor: RefObject<NoteEditorHandle | null>
  disabled: boolean
  multiple?: boolean
  onImages: (paths: string[]) => void
  onBusy?: (busy: boolean) => void
}) {
  const imageInput = useRef<HTMLInputElement>(null)
  const fileInput = useRef<HTMLInputElement>(null)

  async function attach(files: File[], asImage: boolean) {
    if (disabled || !files.length) return
    onBusy?.(true)
    try {
      if (!asImage) {
        const file = files[0]
        const href = await onAttachFile(file)
        if (href) editor.current?.insertLink(file.name.replace(/[\r\n]/g, ' '), href)
        return
      }
      const paths: string[] = []
      for (const file of files) {
        const path = await onAttachImage(file)
        if (path) paths.push(path)
      }
      if (paths.length) onImages(paths)
    } finally {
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

  return {
    inputs: <>
      <input ref={imageInput} type="file" accept="image/*" multiple={multiple} hidden onChange={pick} />
      <input ref={fileInput} type="file" hidden onChange={pick} />
    </>,
    onPaste,
    onImage: () => imageInput.current?.click(),
    onFile: () => fileInput.current?.click(),
  }
}
