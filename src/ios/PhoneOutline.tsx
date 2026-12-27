import { ChevronRight, ListTree } from 'lucide-react'
import { useLayoutEffect, useRef, type RefObject } from 'react'
import { useDocumentOutline } from '../hooks/useDocumentOutline'
import { IconButton, Sheet } from './Controls'

export function usePhoneOutline(scroll: RefObject<HTMLDivElement | null>) {
  const { sections, current, open, setOpen, folded, visible, fold, jump } = useDocumentOutline(scroll)
  const list = useRef<HTMLElement>(null)

  useLayoutEffect(() => {
    if (!open) return
    list.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' })
  }, [open])

  const trigger = sections.length > 0 && (
    <IconButton label="章节目录" icon={ListTree} aria-expanded={open} onClick={event => {
      // Return focus to the button instead of reopening the keyboard at the old caret.
      event.currentTarget.focus({ preventScroll: true })
      setOpen(true)
    }} />
  )
  const panel = open && (
    <Sheet title="章节目录" close={() => setOpen(false)}>
      <nav className="cn-ios-outline" ref={list} aria-label="文内导航">
        {sections.map((section, i) => {
          if (!visible[i]) return null
          const collapsed = folded.has(section.element)
          return (
            <div key={i} data-level={section.level} data-current={current === i}
              style={{ paddingInlineStart: section.depth * 14 }}>
              {sections[i + 1]?.parent === i && (
                <IconButton label={(collapsed ? '展开 ' : '收起 ') + section.title} icon={ChevronRight}
                  aria-expanded={!collapsed} onClick={() => fold(section.element)} />
              )}
              <button aria-current={current === i ? 'location' : undefined}
                onClick={() => { setOpen(false); jump(section, i) }}>
                <span>{section.title}</span>
              </button>
            </div>
          )
        })}
      </nav>
    </Sheet>
  )
  return { trigger, panel, open }
}
