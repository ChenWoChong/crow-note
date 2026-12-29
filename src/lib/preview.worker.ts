import { ByteCache } from './byteCache'
import { markdownParser, type MarkdownTree } from './markdownIndex'
import { markdownPreview, previewCharacters } from './markdownPreview'

// The raw tree stays off the UI thread until a reader chooses this document.
// Opening a card transfers a copy, so Milkdown can freely transform its nodes.
const documents = new ByteCache<string, MarkdownTree>(24 * 1024 * 1024)

export type PreviewRequest =
  | { type: 'preview', title: string, content: string }
  | { type: 'open', content: string }

self.onmessage = ({ data }: MessageEvent<PreviewRequest>) => {
  const { content } = data
  let tree = documents.get(content)
  if (!tree) {
    tree = markdownParser.parse(content)
    if (content.length >= previewCharacters) {
      documents.set(content, tree, 2 * (content.length + JSON.stringify(tree).length))
    }
  }
  self.postMessage(data.type === 'open' ? tree : markdownPreview(data, undefined, tree))
}
