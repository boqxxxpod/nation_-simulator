import { createHash } from 'node:crypto'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'

const output = path.resolve(process.argv[2] ?? 'dist')
const staticAsset = /\.(?:html|js|css|webmanifest|json|svg|png|webp|jpe?g|avif|ico|woff2?|ttf|otf)$/i

async function listAssets(directory) {
  const files = []
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const fullPath = path.join(directory, entry.name)
    if (entry.name.startsWith('.')) continue
    if (entry.isDirectory()) files.push(...await listAssets(fullPath))
    else if (entry.isFile() && entry.name !== 'sw.js' && staticAsset.test(entry.name)) files.push(fullPath)
  }
  return files
}

const files = (await listAssets(output)).sort()
const digest = createHash('sha256')
const assets = []
for (const file of files) {
  const asset = path.relative(output, file).split(path.sep).map(encodeURIComponent).join('/')
  digest.update(asset).update('\0').update(createHash('sha256').update(await readFile(file)).digest())
  assets.push(asset)
}
if (!assets.includes('index.html')) throw new Error('Build the web app before generating its offline cache.')
const version = digest.digest('hex').slice(0, 20)
const worker = `// Generated from the static production build. Do not edit.
const scope = self.registration.scope
const prefix = 'macro-nation:' + scope + ':'
const name = prefix + '${version}'
const files = ${JSON.stringify(assets)}.map(file => new URL(file, scope).href)
const assets = new Set(files)
const index = new URL('index.html', scope).href

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(name)
    await cache.addAll(files.map(url => new Request(url, { cache: 'reload' })))
  })())
})

// Let existing game tabs finish using their matching app version before activation.
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith(prefix) && key !== name) await caches.delete(key)
    }
    await self.clients.claim()
  })())
})

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return
  const url = new URL(event.request.url)
  let key = url.href
  const page = url.origin + url.pathname
  if (event.request.mode === 'navigate' && (page === scope || page === index)) key = index
  if (!assets.has(key)) return
  event.respondWith((async () => {
    const cache = await caches.open(name)
    return (await cache.match(key)) || fetch(event.request)
  })())
})
`
await writeFile(path.join(output, 'sw.js'), worker)
console.log('Offline build:', assets.length, 'static assets, version', version)
