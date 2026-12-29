import { fileURLToPath } from 'node:url'
import type { UserConfig } from 'vite'

// The Markdown parser is shared by the editor and the preview worker. The
// browser export of this transitive dependency uses document at import time.
export const resolve: UserConfig['resolve'] = {
  alias: { 'decode-named-character-reference': fileURLToPath(import.meta.resolve('decode-named-character-reference')) },
}

// Keep optional grammars and clipboard code lazy. Split shared editor and UI
// libraries independently of the application so edits can reuse their cache.
export const rolldownOptions: NonNullable<UserConfig['build']>['rolldownOptions'] = {
  output: {
    codeSplitting: {
      includeDependenciesRecursively: false,
      groups: [
        { name: 'react', test: /node_modules\/(react(-dom)?|scheduler)\//, entriesAware: true },
        { name: 'controls', test: /node_modules\/(@base-ui|@floating-ui|lucide-react)\//, entriesAware: true },
        { name: 'code', test: /node_modules\/(@codemirror|@lezer)\//, entriesAware: true },
        { name: 'prose', test: /node_modules\/prosemirror-/, entriesAware: true },
        { name: 'milkdown', test: /node_modules\/(@milkdown|@vue|vue)\//, entriesAware: true },
        { name: 'vendor', test: /node_modules\//, entriesAware: true, maxSize: 850_000 },
      ],
    },
  },
}
