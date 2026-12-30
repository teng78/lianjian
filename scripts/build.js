import { cp, copyFile, mkdir } from 'node:fs/promises'

await mkdir('dist/assets', { recursive: true })
await copyFile('index.html', 'dist/index.html')
await cp('src', 'dist/src', { recursive: true, filter: path => path === 'src' || /\.(css|js)$/.test(path) })
for (const name of ['mark', 'dumbbell', 'moon']) {
  await copyFile('assets/' + name + '.svg', 'dist/assets/' + name + '.svg')
}
await copyFile('node_modules/qrcode-generator/dist/qrcode.mjs', 'dist/assets/qr.js')
