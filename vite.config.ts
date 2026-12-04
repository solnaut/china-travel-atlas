import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const rawBase = process.env.VITE_BASE_PATH || '/'
const base = rawBase.endsWith('/') ? rawBase : `${rawBase}/`

function readAppMeta() {
  const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version?: string }
  let versionCode = 1
  try {
    const gradle = readFileSync(new URL('./android/app/build.gradle', import.meta.url), 'utf8')
    const match = gradle.match(/\bversionCode\s+(\d+)/)
    if (match) versionCode = Number(match[1])
  } catch {
    // Web-only checkout without android/ directory falls back to 1.
  }
  return {
    version: pkg.version || '0.1.0',
    versionCode,
  }
}

const appMeta = readAppMeta()

export default defineConfig({
  base,
  define: {
    __APP_VERSION__: JSON.stringify(appMeta.version),
    __APP_VERSION_CODE__: JSON.stringify(appMeta.versionCode),
  },
  plugins: [react(), tailwindcss()],
  build: {
    outDir: process.env.VITE_OUT_DIR || 'dist',
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.endsWith('/src/data/china-geo.json')) return 'china-geo'
          if (id.includes('/src/data/')) return 'atlas-data'
        },
      },
    },
  },
})
