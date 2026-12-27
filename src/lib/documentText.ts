// Status and clipboard contents both refer to the original Markdown.
export function documentLength(content: string) {
  return content.replace(/\s/g, '').length
}

export async function copyNoteText({ title, content }: { title: string; content: string }, notify: (message: string) => void) {
  if (!navigator.clipboard?.writeText) {
    notify('当前环境无法访问剪贴板，请选中文字后手动复制')
    return
  }
  try {
    await navigator.clipboard.writeText(title ? title + '\n\n' + content : content)
    notify('已复制')
  } catch {
    notify('复制失败，请检查剪贴板权限')
  }
}
