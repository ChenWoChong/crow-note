import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  root: 'src/ios',
  publicDir: '../../public',
  plugins: [react(), tailwindcss()],
  build: {
    target: 'safari17',
    outDir: '../../src-tauri/target/ios-dist',
    emptyOutDir: true,
  },
})
