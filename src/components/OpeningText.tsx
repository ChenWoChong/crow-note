import { useRef, type Ref } from 'react'
import { stripMarkdownSyntax } from '../lib/notes'

export interface OpeningInput {
  readonly text: string
  record: (text: string) => void
}

// A pending disk read and a pending editor parse must have identical IME,
// focus and recovery behaviour. Do not move the caret during composition.
export function OpeningText({ input, field, content, onCompose }: {
  input?: OpeningInput, field?: Ref<HTMLTextAreaElement>, content?: string, onCompose: (active: boolean) => void
}) {
  const composing = useRef(false)
  return <>
    {input && <textarea ref={field} className="cn-opening-input" aria-label="正文" rows={1}
      placeholder=" " data-initial-focus="editor" defaultValue={input.text}
      onChange={event => { if (!composing.current) input.record(event.target.value) }}
      onCompositionStart={() => {
        composing.current = true
        onCompose(true)
      }}
      onCompositionEnd={event => {
        composing.current = false
        input.record(event.currentTarget.value)
        // Some engines dispatch the final input event after compositionend.
        window.setTimeout(() => { if (!composing.current) onCompose(false) })
      }} />}
    {content && <p className="cn-opening-excerpt" aria-hidden>{stripMarkdownSyntax(content.slice(0, 320))}</p>}
  </>
}
