import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    // Local demo integration only (prototype ?integration=local): forward the
    // demo namespace to the loopback Worker. Unused by the production app.
    proxy: {
      '/api/vision': 'http://127.0.0.1:8766',
      '/api/demo': {
        target: 'http://127.0.0.1:8787',
        changeOrigin: true,
      },
      '/ws/demo': {
        target: 'http://127.0.0.1:8787',
        ws: true,
        changeOrigin: true,
      },
    },
  },
})
