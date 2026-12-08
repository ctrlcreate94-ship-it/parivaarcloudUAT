import { readFileSync } from 'node:fs'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'
import type { ProxyOptions } from 'vite'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const target = env.PARIVAAR_API_PROXY_TARGET || 'http://127.0.0.1:3001'
  const caPath = env.PARIVAAR_API_PROXY_CA
  const apiProxy: string | ProxyOptions = target.startsWith('https://')
    ? {
        target,
        changeOrigin: true,
        secure: true,
        ...(caPath ? { ca: readFileSync(caPath, 'utf8') } : {}),
      }
    : target

  return {
    plugins: [react()],
    server: {
      host: '0.0.0.0',
      port: 5174,
      strictPort: true,
      allowedHosts: ['jrbt4dsb-5173.inc1.devtunnels.ms', 'jrbt4dsb-5174.inc1.devtunnels.ms', '192.168.68.105'],
      proxy: { '/api': apiProxy },
    },
    preview: {
      host: '127.0.0.1',
      port: 4174,
      strictPort: true,
    },
  }
})
