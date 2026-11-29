import { defineConfig } from 'vite'
const target = process.env.WEB_API_URL ?? 'http://127.0.0.1:4300'
const proxy = { '/api': { target }, '/reports': { target } }
export default defineConfig({
  server: { host: '127.0.0.1', port: 4310, strictPort: true, proxy },
  preview: { host: '127.0.0.1', port: 4310, strictPort: true, proxy },
})
