import { Check, ChevronLeft, ChevronRight, Folder, Keyboard, Library, Moon, Smartphone, Sun, Tags } from 'lucide-react'
import { useRef, useState } from 'react'
import { EditLabelsModal } from '../components/EditLabelsModal'
import { useModalFocus } from '../hooks/useModalFocus'
import type { Appearance, PhoneLibrary, PhonePreferences } from '../hooks/usePhonePreferences'
import { IconButton, Row } from './Controls'
import type { Vault } from './device'
import { PhoneKeys } from './PhoneKeys'
import { slideOut, useBackSwipe } from './useBackSwipe'

const appearances = [
  ['system', '跟随系统', Smartphone],
  ['light', '浅色', Sun],
  ['dark', '深色', Moon],
] as const

export function Settings({ vault, preferences, close }: {
  vault: Vault
  preferences: PhonePreferences
  close: () => void
}) {
  const [keys, setKeys] = useState(false)
  const [labels, setLabels] = useState(false)
  const { appearance, simulator, library } = preferences
  const demo = library === 'demo'
  const root = useRef<HTMLDivElement>(null)
  async function back() {
    if (labels || keys) return
    await slideOut(root.current)
    close()
  }
  useModalFocus(() => void back(), root)
  const swipe = useBackSwipe(back)
  const check = (value: Appearance | PhoneLibrary) =>
    (value === appearance || value === library) && <Check size={20} aria-hidden />
  const switchLibrary = (next: PhoneLibrary) => {
    if (next === library || vault.syncing) return
    vault.setRoute({ kind: 'home' })
    preferences.chooseLibrary(next)
  }

  return (
    <>
      <div ref={root} role="dialog" tabIndex={-1} aria-modal="true" aria-label="设置"
        className="cn-ios-editor cn-ios-settings" {...swipe}>
        <header className="cn-ios-header">
          <IconButton label="返回首页" icon={ChevronLeft} onClick={() => void back()} />
          <h1>设置</h1>
        </header>
        <div className="cn-ios-scroll">
          <h2 className="cn-ios-section">外观</h2>
          <div className="cn-ios-group">
            {appearances.map(([value, label, icon]) => (
              <Row key={value} icon={icon} aria-label={label} aria-pressed={value === appearance}
                onClick={() => preferences.chooseAppearance(value)} trailing={check(value)}>{label}</Row>
            ))}
          </div>
          <h2 className="cn-ios-section">笔记库</h2>
          <div className="cn-ios-group">
            {simulator && <Row icon={Library} aria-label="演示库" aria-pressed={demo} disabled={vault.syncing}
              trailing={check('demo')} onClick={() => switchLibrary('demo')}>演示库</Row>}
            <Row icon={Folder} aria-label="本机库" aria-pressed={!demo} disabled={vault.syncing}
              trailing={check('device')} onClick={() => switchLibrary('device')}>本机库</Row>
          </div>
          <p>{demo ? '演示笔记仅在模拟器中显示。切换到本机库后，演示内容和草稿会留在这里。'
            : '笔记以 Markdown 文件保存在本机，可在「文件」的「我的 iPhone」中打开 Crow Note。'}</p>
          <h2 className="cn-ios-section">当前笔记库</h2>
          <div className="cn-ios-group">
            <Row icon={Tags} aria-label="管理标签" disabled={!vault.vaultPath || vault.syncing}
              trailing={<>{vault.labels.length}<ChevronRight size={17} /></>} onClick={() => setLabels(true)}>管理标签</Row>
          </div>
          <p>{vault.notes.filter(note => !note.trashed).length} 条笔记，含归档。回收站内的笔记单独保留。</p>
          <h2 className="cn-ios-section">使用帮助</h2>
          <div className="cn-ios-group">
            <Row icon={Keyboard} trailing={<ChevronRight size={17} />} onClick={() => setKeys(true)}>外接键盘</Row>
          </div>
        </div>
      </div>
      {keys && <PhoneKeys close={() => setKeys(false)} />}
      {labels && <EditLabelsModal labels={vault.labels} onClose={() => setLabels(false)}
        onCreateLabel={vault.addLabel} onRenameLabel={vault.renameLabel} onDeleteLabel={vault.deleteLabel} />}
    </>
  )
}
