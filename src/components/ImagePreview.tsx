import { Minus, Plus, X } from 'lucide-react'
import { useContext, useRef, useState, type ReactNode } from 'react'
import { resolveImageSrc } from '../lib/notes'
import { isComposing } from '../lib/shortcuts'
import { Button } from './ui/button'
import { PreviewImage } from './previewImageContext'

function Attachment({ src, inCard }: { src: string, inCard: boolean }) {
  const show = useContext(PreviewImage)
  const source = resolveImageSrc(src)
  const image = <img src={source} alt="" className="cn-note-image" />
  if (inCard) return image
  return (
    <button type="button" className="cn-image-open" aria-label="预览图片" onClick={() => show(source)}>
      {image}
    </button>
  )
}

// Only external or unresolvable legacy paths reach this fallback.
export function NoteImages({ images, onRemove, inCard = false }: {
  images: string[]
  inCard?: boolean
  onRemove?: (remaining: string[]) => void
}) {
  if (!images.length) return null
  return (
    <div className="cn-note-images">
      {images.map((src, index) => (
        <div key={`${src}-${index}`} className="cn-note-image-wrap">
          <Attachment src={src} inCard={inCard} />
          {onRemove && (
            <button type="button" className="cn-image-remove" title="移除图片" aria-label="移除图片"
              onClick={() => onRemove(images.filter((_, i) => i !== index))}>
              <X size={13} />
            </button>
          )}
        </div>
      ))}
    </div>
  )
}

export function ImagePreview({ children }: { children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const image = useRef<HTMLImageElement>(null)
  const [source, setSource] = useState('')
  const [width, setWidth] = useState<number>()
  const drag = useRef({ x: 0, width: 0 })

  function zoom(next: number) {
    setWidth(Math.max(64, Math.min(next, window.innerWidth * 4)))
  }

  return (
    <PreviewImage.Provider value={setSource}>
      {children}
      {source && (
        <dialog ref={node => {
          dialog.current = node
          if (node && !node.open) node.showModal()
        }} className="cn-preview" aria-label="图片预览" aria-modal="true"
          onClose={() => { setSource(''); setWidth(undefined) }}
          onKeyDown={event => {
            event.stopPropagation()
            if (event.key !== 'Escape' || isComposing(event.nativeEvent)) return
            // WebKit can forward the Escape keypress to the selected image
            // when the dialog's default dismissal returns focus to the editor.
            event.preventDefault()
            event.currentTarget.close()
          }}
          onClick={event => {
            if (event.target === event.currentTarget) dialog.current?.close()
          }}>
          <div className="cn-preview-tools">
            <Button size="icon" variant="ghost" aria-label="缩小图片"
              onClick={() => zoom(image.current!.width / 1.25)}><Minus /></Button>
            <Button size="sm" variant="ghost" onClick={() => setWidth(undefined)}>适应窗口</Button>
            <Button size="icon" variant="ghost" aria-label="放大图片"
              onClick={() => zoom(image.current!.width * 1.25)}><Plus /></Button>
            <Button size="icon" variant="ghost" aria-label="关闭预览" onClick={() => dialog.current?.close()}><X /></Button>
          </div>
          <div className="cn-preview-frame">
            <img ref={image} alt="图片预览" src={source} width={width} draggable={false}
              onDoubleClick={event => width ? setWidth(undefined) : zoom(event.currentTarget.width * 2)} />
            <span className="cn-preview-edge" aria-hidden="true"
              onPointerDown={event => {
                if (event.button !== 0) return
                event.currentTarget.setPointerCapture(event.pointerId)
                drag.current = { x: event.clientX, width: image.current!.width }
              }}
              onPointerMove={event => {
                if (!event.currentTarget.hasPointerCapture(event.pointerId)) return
                zoom(drag.current.width + 2 * (event.clientX - drag.current.x))
              }} />
          </div>
        </dialog>
      )}
    </PreviewImage.Provider>
  )
}
