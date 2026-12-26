import { useRef, useState, type ClipboardEvent } from 'react'

export function useImageUpload(
  saveImage: (file: File) => Promise<string | null>,
  append: (paths: string[]) => Promise<boolean> | boolean,
) {
  const pending = useRef<Promise<boolean> | null>(null)
  const [uploading, setUploading] = useState(false)

  const upload = (files: File[]) => {
    const previous = pending.current
    const run = async () => {
      const previousOk = previous ? await previous : true
      const paths: string[] = []
      for (const file of files) {
        const path = await saveImage(file)
        if (path) paths.push(path)
      }
      const added = paths.length > 0 && await append(paths)
      return previousOk && added && paths.length === files.length
    }
    setUploading(true)
    const task = run()
    pending.current = task
    void task.finally(() => {
      if (pending.current !== task) return
      pending.current = null
      setUploading(false)
    })
  }

  const onPaste = (event: ClipboardEvent<HTMLDivElement>) => {
    const files = Array.from(event.clipboardData.files).filter((file) => file.type.startsWith('image/'))
    if (!files.length) return
    event.preventDefault()
    event.stopPropagation()
    upload(files)
  }

  return { upload, onPaste, uploading, waitForImages: () => pending.current ?? true }
}
