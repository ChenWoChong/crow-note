export function motionAllowed() {
  return !document.hidden && !matchMedia('(prefers-reduced-motion: reduce)').matches
}

// A hidden webview can suspend its animation clock indefinitely. Once
// saving has succeeded, leaving the editor must not depend on another frame.
export async function waitForExit(animation: Animation) {
  const hide = () => {
    if (document.hidden) animation.cancel()
  }
  document.addEventListener('visibilitychange', hide)
  await animation.finished.catch(() => {})
  document.removeEventListener('visibilitychange', hide)
}
