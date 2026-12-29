import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { resolve, rolldownOptions } from '../vite.shared.ts'

export default defineConfig({
  root: 'src/ios',
  publicDir: '../../public',
  plugins: [react(), tailwindcss()],
  resolve,
  build: {
    rolldownOptions,
    target: 'safari17',
    outDir: '../../src-tauri/target/ios-dist',
    emptyOutDir: true,
  },
})
