import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname } from 'node:path'
import { createStore } from './tests/store.js'
import { handleNotebook } from './worker/auth.js'

// Loopback preview only. Each test user gets an independent in-memory notebook.
const origin = 'http://127.0.0.1:5173'
const store = createStore()
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
}

async function serve(req) {
  const url = new URL(req.url, origin)
  if (req.headers.host !== url.host || url.origin !== origin) {
    return new Response('Forbidden', { status: 403 })
  }
  if (url.pathname.startsWith('/api/')) {
    const request = new Request(url, {
      method: req.method,
      headers: req.headers,
      ...(req.method === 'PUT' && { body: req, duplex: 'half' }),
    })
    return handleNotebook(request, store)
  }

  const path = url.pathname === '/' ? '/index.html' : url.pathname
  if (!/^\/(?:index\.html|src\/[\w.-]+\.(?:js|css)|assets\/(?:[\w.-]+\.svg|qr\.js))$/.test(path)) {
    return new Response('Not found', { status: 404 })
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return new Response('Method not allowed', { status: 405 })
  }
  const file = path === '/assets/qr.js' ? './node_modules/qrcode-generator/dist/qrcode.mjs' : '.' + path
  const content = await readFile(new URL(file, import.meta.url))
  return new Response(content, { headers: { 'Content-Type': mime[extname(path)], 'Cache-Control': 'no-store' } })
}

const server = createServer(async (req, res) => {
  try {
    const response = await serve(req)
    const body = new Uint8Array(await response.arrayBuffer())
    res.writeHead(response.status, Object.fromEntries(response.headers))
    res.end(body)
  } catch (error) {
    const missing = error.code === 'ENOENT'
    if (!missing) console.error(error)
    res.writeHead(missing ? 404 : 500)
    res.end(missing ? 'Not found' : 'Internal server error')
  }
})
server.listen(5173, '127.0.0.1', () => {
  console.log(`练笺本地测试地址 ${origin}/（测试记录仅存于内存，服务重启后清空）`)
})
