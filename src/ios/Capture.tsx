import { ImagePlus, Layers, ListChecks, Plus, SquarePen } from 'lucide-react'
import { useRef } from 'react'
import { stripMarkdownSyntax } from '../lib/notes'
import { captureActions, type CaptureProps } from './captureActions'
import { IconButton } from './Controls'

export function Capture(props: CaptureProps) {
  const file = useRef<HTMLInputElement>(null)
  const { create, edit, resume, shown } = captureActions(props)
  const summary = shown.title || stripMarkdownSyntax(shown.content).trim() || '图片'

  return (
    <div className="cn-ios-capture" role="group" aria-label="快速记录">
      <button className="cn-ios-compose" aria-label={resume ? '继续草稿' : '新建笔记'}
        onClick={() => resume ? edit() : create()}>
        <SquarePen size={21} aria-hidden />
        <span>{resume ? `草稿 · ${summary}` : '记录此刻的想法…'}</span>
      </button>
      {resume && <IconButton label="切换草稿" icon={Layers} onClick={props.vault.showDrafts} />}
      {resume && <IconButton label="新建笔记" icon={Plus} onClick={() => create()} />}
      <IconButton label="新建清单" icon={ListChecks} onClick={() => create(true)} />
      <IconButton label="从图片新建" icon={ImagePlus} onClick={() => file.current?.click()} />
      <input ref={file} type="file" hidden multiple accept="image/*" onChange={(event) => {
        const files = Array.from(event.target.files ?? [])
        event.target.value = ''
        if (files.length) create(false, files)
      }} />
    </div>
  )
}
