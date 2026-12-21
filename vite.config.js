import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const proxy = { '/api': 'http://127.0.0.1:3001' }

export default defineConfig({
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy,
    fs: {
      deny: [
        '.env', '.env.*', '.envrc', '*.{crt,pem,key}', '**/.git/**', '**/.data/**',
        '**/server/**', '**/api/**', '**/*.sqlite*', '**/*.db', '**/*.db-*',
      ],
    },
  },
  preview: { host: '127.0.0.1', port: 4173, strictPort: true, proxy },
})
