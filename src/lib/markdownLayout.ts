import { tableRowHeight } from './markdownPreview.ts'

export const CODE_BLOCK_CHROME_HEIGHT = 60
export const CODE_LINE_HEIGHT = 21
export const TEXT_LINE_HEIGHT = 26
export const TABLE_CHROME_HEIGHT = 48
export const IMAGE_ESTIMATE_HEIGHT = 208

export function estimateCodeBlockHeight(lineCount: number) {
  return CODE_BLOCK_CHROME_HEIGHT + Math.max(1, lineCount) * CODE_LINE_HEIGHT
}

export function estimateTableHeight(rowCount: number) {
  return TABLE_CHROME_HEIGHT + Math.max(1, rowCount) * tableRowHeight
}

export function estimateListItemHeight(lineCount: number, childCount = 1) {
  return Math.max(1, lineCount, childCount) * TEXT_LINE_HEIGHT
}

export function estimateTextBlockHeight(lineCount: number, childCount = 1) {
  return 12 + Math.max(1, childCount, lineCount) * TEXT_LINE_HEIGHT
}

export function estimateParagraphHeight(lineCount: number, imageCount = 0) {
  if (imageCount <= 0) return estimateTextBlockHeight(lineCount, 1)
  return 12 + Math.max(0, lineCount) * TEXT_LINE_HEIGHT + imageCount * IMAGE_ESTIMATE_HEIGHT
}

export interface ImageDimensions {
  width: number
  height: number
}

const MAX_IMAGE_ENTRIES = 500
const LONG_IMAGE_KEY_THRESHOLD = 512
const imageDimensions = new Map<string, ImageDimensions>()

// Fingerprint long Data URLs so inline images still hit the dimension cache
// without holding megabyte strings as Map keys.
function imageCacheKey(src?: string) {
  if (!src) return
  if (src.length <= LONG_IMAGE_KEY_THRESHOLD) return src
  let h1 = 0x811c9dc5
  let h2 = 0x01000193
  for (let i = 0; i < src.length; i++) {
    const code = src.charCodeAt(i)
    h1 = Math.imul(h1 ^ code, 0x01000193)
    h2 = Math.imul(h2 ^ (code + i), 0x85ebca6b)
  }
  return `${src.length}:${(h1 >>> 0).toString(36)}:${(h2 >>> 0).toString(36)}:${src.slice(0, 48)}:${src.slice(-48)}`
}

// Keep intrinsic dimensions of already-decoded images so switching between
// reading and editing preserves layout boxes before async decode completes.
export function cachedImageDimensions(src?: string): ImageDimensions | undefined {
  const key = imageCacheKey(src)
  if (!key) return
  const entry = imageDimensions.get(key)
  if (!entry) return
  imageDimensions.delete(key)
  imageDimensions.set(key, entry)
  return entry
}

export function rememberImageDimensions(src: string | undefined, width: number, height: number) {
  const key = imageCacheKey(src)
  if (!key || width <= 0 || height <= 0) return
  imageDimensions.delete(key)
  if (imageDimensions.size >= MAX_IMAGE_ENTRIES) {
    imageDimensions.delete(imageDimensions.keys().next().value!)
  }
  imageDimensions.set(key, { width, height })
}

export function forgetImageDimensions(src?: string) {
  const key = imageCacheKey(src)
  if (key) imageDimensions.delete(key)
}
