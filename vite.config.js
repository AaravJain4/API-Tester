import { spawn } from 'node:child_process'
import { resolve } from 'node:path'
import process from 'node:process'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// The Cloudflare Worker relay cannot disable TLS verification, so a small Node
// relay starts with `npm run dev` and gives the app true "ignore certificate"
// behavior locally. Production builds keep using VITE_PROXY_URL (the Worker).
const localRelay = () => {
  let child = null

  const stop = () => {
    if (child && !child.killed) child.kill()
    child = null
  }

  return {
    name: 'signal-local-relay',
    apply: 'serve',
    configureServer(server) {
      if (process.env.SIGNAL_LOCAL_RELAY === 'off') return

      const script = resolve(process.cwd(), 'api-tester-proxy', 'node-relay.mjs')
      child = spawn(process.execPath, [script], {
        stdio: ['ignore', 'pipe', 'pipe'],
        env: { ...process.env, RELAY_PORT: process.env.RELAY_PORT || '8788' },
        windowsHide: true,
      })

      const log = (level, chunk) => {
        const text = String(chunk).trim()
        if (text) server.config.logger[level](`[relay] ${text}`)
      }

      child.stdout?.on('data', (chunk) => log('info', chunk))
      child.stderr?.on('data', (chunk) => log('warn', chunk))
      child.on('error', (error) => {
        server.config.logger.warn(`[relay] could not start: ${error.message}`)
      })
      child.on('exit', (code, signal) => {
        if (code && code !== 0) {
          server.config.logger.warn(`[relay] exited (${code}${signal ? `, ${signal}` : ''})`)
        }
      })

      server.httpServer?.once('close', stop)
      process.once('exit', stop)

      // Keep an eye on the relay so a crashed helper is visible in the logs.
    },
    closeBundle: stop,
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), localRelay()],
})
