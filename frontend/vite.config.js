import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { offlineShell } from './tooling/offline-shell.js'

export default defineConfig({
  plugins: [react(), offlineShell()],
  server: {
    port: 3000,
    host: '0.0.0.0',
    proxy: {
      '/api': {
        target: 'http://localhost:8000',
        changeOrigin: true,
      },
      '/static': {
        target: 'http://localhost:8000',
        changeOrigin: true,
      },
    },
  },
})
