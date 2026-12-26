import type { MouseEvent } from 'react'

// Tauri 默认在第二次按下时最大化，macOS 则在松开时执行。保留第一次按下的原生拖动。
function preventNativeZoom(event: MouseEvent) {
  if (event.detail === 2 && event.target === event.currentTarget) event.stopPropagation()
}

export function windowDragRegion(toggleFullscreen: () => void) {
  return {
    'data-tauri-drag-region': true,
    onMouseDown: preventNativeZoom,
    onMouseUp: preventNativeZoom,
    onDoubleClick(event: MouseEvent) {
      if (event.button === 0 && event.target === event.currentTarget) toggleFullscreen()
    },
  }
}
