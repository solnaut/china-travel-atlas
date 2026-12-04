import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const rawBase = process.env.VITE_BASE_PATH || '/'
const base = rawBase.endsWith('/') ? rawBase : `${rawBase}/`

export default defineConfig({
  base,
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
