import { readFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const __dirname = dirname(fileURLToPath(import.meta.url))

function readProjectVersion() {
  for (const relPath of ['../package.json', './package.json']) {
    try {
      const pkg = JSON.parse(readFileSync(resolve(__dirname, relPath), 'utf8'))
      if (pkg?.version) return String(pkg.version).trim()
    } catch {
      // fall through to next candidate
    }
  }
  return '2.0.0'
}

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react()],
  define: {
    __APP_VERSION__: JSON.stringify(readProjectVersion()),
  },
  server: {
    proxy: {
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: true,
      }
    }
  }
})
