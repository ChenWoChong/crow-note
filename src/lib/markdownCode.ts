import { foldInside, foldNodeProp, HighlightStyle, LanguageDescription, LanguageSupport, LRLanguage, syntaxHighlighting, type Language } from '@codemirror/language'
import { languages } from '@codemirror/language-data'
import { Compartment, EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { highlightTree, styleTags, Tag, tags } from '@lezer/highlight'
import { ByteCache } from './byteCache.ts'

// Use the active Crepe language parser so highlighting follows edits immediately.
const parameter = Tag.define()
const colors = HighlightStyle.define([
  { tag: [tags.keyword, tags.modifier, tags.tagName], class: 'cn-syntax-keyword' },
  { tag: [tags.name, tags.propertyName], class: 'cn-syntax-name' },
  { tag: [tags.function(tags.variableName), tags.function(tags.propertyName)], class: 'cn-syntax-function' },
  { tag: [tags.typeName, tags.className], class: 'cn-syntax-type' },
  { tag: parameter, class: 'cn-syntax-parameter' },
  { tag: [tags.null, tags.constant(tags.name)], class: 'cn-syntax-constant' },
  { tag: [tags.number, tags.bool, tags.atom], class: 'cn-syntax-number' },
  { tag: [tags.string, tags.regexp], class: 'cn-syntax-string' },
  { tag: tags.operator, class: 'cn-syntax-operator' },
  { tag: [tags.punctuation, tags.derefOperator], class: 'cn-syntax-punctuation' },
  { tag: tags.comment, class: 'cn-syntax-comment' },
])

// Refine just the token roles these parsers otherwise group with plain names.
// Keep Crepe's lazy loading and all editing support for each language.
const roles = styleTags({
  'CallExpr/SelectorExpr/FieldName': tags.function(tags.propertyName),
  'ParamList/VariableDefinition': parameter,
  'TypeAnnotation/":"': tags.keyword,
})
function markdownLanguage(description: LanguageDescription) {
  if (!['Go', 'JavaScript', 'JSX', 'TypeScript', 'TSX'].includes(description.name)) return description
  return LanguageDescription.of({
    name: description.name,
    alias: description.alias,
    async load() {
      const loaded = await description.load()
      if (!(loaded.language instanceof LRLanguage)) return loaded
      // In Go the braces belong to StructBody, below the struct keyword.
      const props = description.name === 'Go' ? [roles, foldNodeProp.add({ StructBody: foldInside })] : [roles]
      return new LanguageSupport(loaded.language.configure({ props }), loaded.support)
    },
  })
}

// A compartment is local to each EditorState. Never insert newlines to wrap code.
const wrapping = new Compartment()
export const markdownCodeConfig = {
  languages: languages.map(markdownLanguage),
  theme: syntaxHighlighting(colors),
  extensions: [
    EditorState.phrases.of({
      'Fold line': '折叠代码', 'Unfold line': '展开代码', 'folded code': '已折叠的代码', unfold: '展开代码',
    }),
    wrapping.of(EditorView.lineWrapping),
    EditorView.editable.compute([EditorState.readOnly], state => !state.readOnly),
    // WebKit can clamp the outer document's scroll offset in the instant
    // between removing old lines and inserting their virtual spacers.
    EditorView.editorAttributes.of(view =>
      view.viewport.from || view.viewport.to < view.state.doc.length
        ? { style: 'min-height: ' + view.contentHeight + 'px' }
        : null),
    // Clicking read-only code must not hand Backspace to the underlying card.
    EditorView.contentAttributes.of(view => view.state.readOnly ? { tabindex: '-1' } : null),
  ],
}

export function codeView(block: HTMLElement) {
  const editor = block.querySelector<HTMLElement>('.cm-editor')
  return editor && EditorView.findFromDOM(editor)
}

export function setCodeWrapping(view: EditorView, wrap: boolean) {
  if (view.lineWrapping === wrap) return
  view.dispatch({ effects: wrapping.reconfigure(wrap ? EditorView.lineWrapping : []) })
}

export type CodeTokenLines = { text: string, style?: string }[][]

const SYNCHRONOUS_HIGHLIGHT_LIMIT = 4096
const tokenCache = new ByteCache<string, CodeTokenLines>(4 * 1024 * 1024)
const loadedGrammars = new Map<string, Language>()

function highlightWithGrammar(grammar: Language, source: string): CodeTokenLines {
  const lines: CodeTokenLines = [[]]
  let offset = 0
  function append(end: number, style?: string) {
    for (const [i, text] of source.slice(offset, end).split('\n').entries()) {
      if (i) lines.push([])
      if (text) lines.at(-1)!.push({ text, style })
    }
    offset = end
  }
  highlightTree(grammar.parser.parse(source), colors, (from, to, style) => {
    append(from)
    append(to, style)
  })
  append(source.length)
  return lines
}

function storeTokens(key: string, source: string, lines: CodeTokenLines) {
  tokenCache.set(key, lines, source.length * 4 + lines.length * 48 + 128)
  return lines
}

// Return cached static tokens immediately so reading -> editing handoff
// paints highlighted lines on frame 1 without falling back to plain text.
export function cachedCodeTokens(language: string, source: string): CodeTokenLines | undefined {
  const description = LanguageDescription.matchLanguageName(markdownCodeConfig.languages, language)
  if (!description) return
  const key = description.name + '\0' + source
  const cached = tokenCache.get(key)
  if (cached) return cached
  const grammar = loadedGrammars.get(description.name)
  if (!grammar || source.length > SYNCHRONOUS_HIGHLIGHT_LIMIT) return
  return storeTokens(key, source, highlightWithGrammar(grammar, source))
}

// A clipped preview needs only the grammar and the shared theme. It owns
// neither an EditorView nor the language picker/selection plugins.
export async function codeTokens(language: string, source: string) {
  const description = LanguageDescription.matchLanguageName(markdownCodeConfig.languages, language)
  if (!description) return
  const key = description.name + '\0' + source
  const cached = tokenCache.get(key)
  if (cached) return cached
  const grammar = loadedGrammars.get(description.name) ?? (await description.load()).language
  loadedGrammars.set(description.name, grammar)
  return storeTokens(key, source, highlightWithGrammar(grammar, source))
}
