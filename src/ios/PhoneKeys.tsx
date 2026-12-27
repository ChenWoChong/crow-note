import { Sheet } from './Controls'

const shortcuts = {
  导航: [
    ['↑ ↓ 或 J K', '前后浏览笔记'],
    ['Home / End', '跳到首条或末条'],
    ['Enter', '展开、收起或打开全文'],
    ['⌘ G', '切换卡片与列表'],
    ['/ 或 ⌘ K', '搜索笔记'],
    ['⌘ ,', '设置'],
    ['? 或 ⌘ /', '外接键盘帮助'],
  ],
  笔记: [
    ['C / L', '速记或新建清单'],
    ['⌘ N', '另写一篇，速记输入时先保存'],
    ['F2', '编辑聚焦的笔记'],
    ['⇧ J / K', '默认顺序下移或上移'],
    ['X / ⌘ A', '选择当前项或全部'],
    ['F / E', '切换置顶或归档'],
    ['Delete', '移至回收站'],
    ['Esc', '退出选择、聚焦或搜索'],
  ],
  正文: [
    ['⌘ S 或 ⌘ ↵', '保存'],
    ['⌘ B / I / U', '粗体、斜体、下划线'],
    ['⌘ ⇧ 8 / 9', '切换任务列表'],
    ['⌘ ] / [', '增加或减少缩进'],
    ['⌘ O / P', '下一项或上一项任务'],
    ['⌘ ⇧ O / P', '下移或上移任务'],
    ['Esc', '关闭菜单或退出编辑'],
  ],
}

export function PhoneKeys({ close }: { close: () => void }) {
  return (
    <Sheet title="外接键盘" close={close}>
      {Object.entries(shortcuts).map(([title, items]) => (
        <section className="cn-ios-keys" key={title}>
          <h3 className="cn-ios-section">{title}</h3>
          {items.map(([keys, description]) => (
            <div key={keys}><span>{description}</span><kbd>{keys}</kbd></div>
          ))}
        </section>
      ))}
    </Sheet>
  )
}
