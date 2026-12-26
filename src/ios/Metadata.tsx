import { BellOff, Check, Clock, Hash, Plus } from 'lucide-react'
import { useState } from 'react'
import { getNoteSurface, getReminderPresets, NOTE_COLORS, toDateTimeLocalValue } from '../lib/notes'
import { Row, Sheet } from './Controls'
import type { Vault } from './device'
import type { Draft } from './useDraft'

interface Props {
  vault: Vault
  draft: Draft
  change: (patch: Partial<Draft>) => void
  close: () => void
}

function LabelPicker({ vault, draft, change, close }: Props) {
  const [input, setInput] = useState('')
  const [adding, setAdding] = useState(false)
  const name = input.trim().replace(/^#+/, '').trim()
  const matches = vault.labels.filter((label) => label.toLowerCase().includes(name.toLowerCase()))
  const select = (label: string) => {
    const labels = draft.labels.includes(label)
      ? draft.labels.filter((item) => item !== label) : [...draft.labels, label]
    change({ labels })
  }
  const create = async () => {
    if (!name || adding) return
    setAdding(true)
    try {
      if (!vault.labels.includes(name)) await vault.addLabel(name)
      if (!draft.labels.includes(name)) select(name)
      setInput('')
    } catch {
      vault.showToast('标签创建失败，请重试')
    } finally {
      setAdding(false)
    }
  }
  return (
    <Sheet title="添加标签" close={close}>
      <form className="cn-ios-label-form" onSubmit={(event) => { event.preventDefault(); void create() }}>
        <Hash size={18} />
        <input placeholder="查找或新建标签" aria-label="标签名称" value={input}
          disabled={adding} onChange={(event) => setInput(event.target.value)} enterKeyHint="done" />
        <button type="submit" disabled={!name || adding} aria-label="添加标签">
          {vault.labels.includes(name) ? <Check size={20} /> : <Plus size={20} />}
        </button>
      </form>
      {name && !vault.labels.includes(name) && (
        <Row icon={Plus} disabled={adding} onClick={() => void create()}>创建「{name}」</Row>
      )}
      {matches.map((label) => (
        <Row key={label} icon={Hash} aria-pressed={draft.labels.includes(label)} disabled={adding}
          trailing={draft.labels.includes(label) ? <Check size={20} /> : undefined}
          onClick={() => select(label)}>{label}</Row>
      ))}
      <button className="cn-ios-primary" disabled={adding} onClick={close}>完成</button>
    </Sheet>
  )
}

function ReminderPicker({ draft, change, close }: Props) {
  const [custom, setCustom] = useState(() => toDateTimeLocalValue(draft.reminder))
  const apply = (reminder: string | null) => { change({ reminder }); close() }
  return (
    <Sheet title="提醒时间" close={close}>
      {getReminderPresets().map(({ label, time, value }) => (
        <Row key={value} icon={Clock} aria-label={`${label} ${time}`} trailing={time} onClick={() => apply(value)}>{label}</Row>
      ))}
      <div className="cn-ios-date">
        <input type="datetime-local" aria-label="自定义时间" value={custom} onChange={(event) => setCustom(event.target.value)} />
        <button disabled={!custom} onClick={() => apply(custom.replace('T', ' '))}>确定</button>
      </div>
      {draft.reminder && <Row icon={BellOff} danger onClick={() => apply(null)}>移除提醒</Row>}
    </Sheet>
  )
}

export function Metadata({ panel, ...props }: Props & { panel: 'labels' | 'reminder' | 'color' }) {
  if (panel === 'labels') return <LabelPicker {...props} />
  if (panel === 'reminder') return <ReminderPicker {...props} />
  return <ColorPicker color={props.draft.color} choose={color => props.change({ color })} close={props.close} />
}

export function ColorPicker({ color, choose, close }: {
  color?: string
  choose: (color: string) => void
  close: () => void
}) {
  return (
    <Sheet title="记事颜色" close={close}>
      <div className="cn-ios-swatches cn-ios-palette">
        {NOTE_COLORS.map(({ id, label }) => (
          <button key={id} aria-label={label} aria-pressed={color === id}
            onClick={() => { choose(id); close() }}>
            <span style={{ backgroundColor: getNoteSurface(id) }}>
              {color === id && <Check size={18} />}
            </span>
            {label}
          </button>
        ))}
      </div>
    </Sheet>
  )
}
