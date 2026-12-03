import { readdirSync, statSync, writeFileSync } from 'node:fs'
import { relative, resolve, sep } from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath, URL } from 'node:url'
import { defineConfig, type Plugin } from 'vite'

function gratitudeServiceWorker(): Plugin {
  let distDir = resolve('dist')

  return {
    name: 'gratitude-service-worker',
    apply: 'build',
    enforce: 'post',
    configResolved(config) {
      distDir = resolve(config.root, config.build.outDir)
    },
    closeBundle() {
      const files: string[] = []
      const walk = (dir: string) => {
        for (const entry of readdirSync(dir)) {
          if (entry.startsWith('.')) continue
          const full = resolve(dir, entry)
          if (statSync(full).isDirectory()) {
            walk(full)
            continue
          }
          if (entry.endsWith('.map') || entry === 'sw.js') continue
          const path = relative(distDir, full).split(sep).join('/')
          files.push(`./${path}`)
        }
      }

      walk(distDir)
      writeFileSync(resolve(distDir, 'sw.js'), renderServiceWorker(files), 'utf8')
    },
  }
}

function renderServiceWorker(precache: string[]): string {
  const cacheName = `jinri-ganen-${Date.now().toString(36)}`
  return `const CACHE = ${JSON.stringify(cacheName)}
const PRECACHE = ${JSON.stringify(precache, null, 2)}

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(PRECACHE)))
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)))),
  )
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return

  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone()
          caches.open(CACHE).then((cache) => cache.put('./index.html', copy))
          return response
        })
        .catch(async () => {
          const cache = await caches.open(CACHE)
          return (await cache.match('./index.html')) || Response.error()
        }),
    )
    return
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      const networked = fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone()
            caches.open(CACHE).then((cache) => cache.put(request, copy))
          }
          return response
        })
        .catch(() => cached || Response.error())
      return cached || networked
    }),
  )
})
`
}

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss(), gratitudeServiceWorker()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    host: '127.0.0.1',
    port: 47331,
    strictPort: true,
  },
  preview: {
    host: '127.0.0.1',
    port: 47332,
    strictPort: true,
  },
})
