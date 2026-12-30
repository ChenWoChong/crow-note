import { ByteCache } from './byteCache'
import { markdownParser, type MarkdownTree } from './markdownIndex'
import { markdownPreview, previewCharacters } from './markdownPreview'

// The raw tree stays off the UI thread until an editor explicitly requests it.
// Card and reading views receive projections of the same parse.
const documents = new ByteCache<string, MarkdownTree>(24 * 1024 * 1024)

export type PreviewRequest =
  | { type: 'preview', title: string, content: string }
  | { type: 'read' | 'open', content: string }

self.onmessage = ({ data }: MessageEvent<PreviewRequest>) => {
  const { content } = data
  let tree = documents.get(content)
  if (!tree) {
    tree = markdownParser.parse(content)
    if (content.length >= previewCharacters) {
      documents.set(content, tree, 2 * (content.length + JSON.stringify(tree).length))
    }
  }
  if (data.type === 'open') self.postMessage(tree)
  else if (data.type === 'preview') self.postMessage(markdownPreview(data, undefined, tree))
  else self.postMessage(markdownPreview({ title: '', content }, 'document', tree))
}
