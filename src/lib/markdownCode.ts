import { HighlightStyle, LanguageDescription, LanguageSupport, LRLanguage, syntaxHighlighting } from '@codemirror/language'
import { languages } from '@codemirror/language-data'
import { Compartment, EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { styleTags, Tag, tags } from '@lezer/highlight'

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
      return new LanguageSupport(loaded.language.configure({ props: [roles] }), loaded.support)
    },
  })
}

// A compartment is local to each EditorState. Never insert newlines to wrap code.
const wrapping = new Compartment()
export const markdownCodeConfig = {
  languages: languages.map(markdownLanguage),
  theme: syntaxHighlighting(colors),
  extensions: [
    wrapping.of(EditorView.lineWrapping),
    EditorView.editable.compute([EditorState.readOnly], state => !state.readOnly),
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
