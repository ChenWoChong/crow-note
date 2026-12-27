import { ChevronLeft, ChevronRight, Trash2, X, ZoomIn, ZoomOut } from 'lucide-react'
import { useRef, useState, type TouchEvent } from 'react'
import { createPortal } from 'react-dom'
import { useModalFocus } from '../hooks/useModalFocus'
import { resolveImageSrc } from '../lib/notes'
import { IconButton } from './Controls'

interface PhotoProps {
  images: string[]
  remove?: (index: number) => void
  preview?: boolean
}

const fit = { x: 0, y: 0, scale: 1 }

export function PhotoViewer({ images, index, remove, close, resolved }: PhotoProps & {
  index: number; close: () => void; resolved?: boolean
}) {
  const dialog = useModalFocus(close)
  const image = useRef<HTMLImageElement>(null)
  const [page, setPage] = useState(index)
  const [view, setView] = useState(fit)
  const lastTap = useRef(0)
  const gesture = useRef<{ x: number; y: number; distance: number; initial: typeof fit } | null>(null)
  const go = (next: number) => {
    if (next < 0 || next >= images.length) return
    setPage(next)
    setView(fit)
    lastTap.current = 0
  }
  const distance = (a: React.Touch, b: React.Touch) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)
  const start = (event: TouchEvent) => {
    const [a, b] = Array.from(event.touches)
    gesture.current = { x: a.clientX, y: a.clientY, initial: view, distance: b ? distance(a, b) : 0 }
  }
  const move = (event: TouchEvent) => {
    const origin = gesture.current
    const el = image.current
    if (!origin || !el) return
    const [a, b] = Array.from(event.touches)
    const base = origin.initial
    const scale = origin.distance && b
      ? Math.max(1, Math.min(5, base.scale * distance(a, b) / origin.distance)) : base.scale
    const clamp = (point: number, length: number) => {
      const max = (scale - 1) * length / 2
      return Math.max(-max, Math.min(max, point))
    }
    setView({
      scale,
      x: clamp(base.x + (b ? 0 : a.clientX - origin.x), el.clientWidth),
      y: clamp(base.y + (b ? 0 : a.clientY - origin.y), el.clientHeight),
    })
  }
  const zoom = () => setView(view.scale > 1 ? fit : { ...fit, scale: 2.5 })
  const end = (event: TouchEvent) => {
    const origin = gesture.current
    gesture.current = null
    if (!origin || origin.distance) return
    const touch = event.changedTouches[0]
    const dx = touch.clientX - origin.x
    const dy = touch.clientY - origin.y
    if (Math.hypot(dx, dy) < 10) {
      const now = performance.now()
      if (lastTap.current && now - lastTap.current < 330) { zoom(); lastTap.current = 0 }
      else lastTap.current = now
    } else if (view.scale === 1) {
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) go(page + (dx < 0 ? 1 : -1))
      else if (dy > 100 && dy > Math.abs(dx)) close()
    }
  }
  return createPortal(
    <div className="cn-ios-gallery" role="dialog" aria-modal="true" aria-label="图片预览" ref={dialog} tabIndex={-1}
      onTouchStart={e => e.stopPropagation()} onTouchMove={e => e.stopPropagation()}
      onTouchEnd={e => e.stopPropagation()} onTouchCancel={e => e.stopPropagation()}
      onKeyDown={event => {
        if (event.key === 'ArrowRight') go(page + 1)
        if (event.key === 'ArrowLeft') go(page - 1)
      }}>
      <header>
        <IconButton label="关闭" icon={X} onClick={close} />
        <span aria-live="polite">{page + 1} / {images.length}</span>
        <IconButton label={view.scale === 1 ? '放大图片' : '还原大小'}
          icon={view.scale === 1 ? ZoomIn : ZoomOut} onClick={zoom} />
      </header>
      <div className="cn-ios-photo" onTouchStart={start} onTouchMove={move}
        onTouchEnd={end} onTouchCancel={() => { gesture.current = null }}>
        <img ref={image} key={page} src={resolved ? images[page] : resolveImageSrc(images[page])} alt="笔记图片" draggable={false}
          style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }} />
      </div>
      <footer>
        {images.length > 1 && <IconButton label="上一张" icon={ChevronLeft} disabled={!page} onClick={() => go(page - 1)} />}
        {remove && <button className="cn-ios-remove-photo" onClick={() => { remove(page); close() }}>
          <Trash2 size={18} />移除图片
        </button>}
        {images.length > 1 && <IconButton label="下一张" icon={ChevronRight} disabled={page === images.length - 1}
          onClick={() => go(page + 1)} />}
      </footer>
    </div>,
    document.querySelector('.cn-ios')!,
  )
}

export function Photos({ images, remove, preview }: PhotoProps) {
  const [photo, setPhoto] = useState<number | null>(null)
  const shown = preview ? images.slice(0, 3) : images
  return (
    <div className={preview ? 'cn-ios-thumbs' : 'cn-ios-photos'}>
      {shown.map((src, i) => (
        <button key={src + i} aria-label={`${preview ? '预览' : '查看'}图片 ${i + 1}`} onClick={() => setPhoto(i)}>
          <img loading={preview ? 'lazy' : 'eager'} src={resolveImageSrc(src)} alt="" />
          {preview && i === 2 && images.length > 3 && <span>+{images.length - 3}</span>}
        </button>
      ))}
      {photo !== null && images[photo] && (
        <PhotoViewer images={images} index={photo} remove={remove} close={() => setPhoto(null)} />
      )}
    </div>
  )
}
