import { createHash } from 'node:crypto'
import { handleApi } from './api.js'

// One storage namespace per private device key, shared across paired browsers.
export function handleNotebook(request, store) {
  const header = request.headers.get('authorization') ?? ''
  const key = /^Bearer ([A-Za-z0-9_-]{43})$/i.exec(header)?.[1]
  // Reject noncanonical encodings, including nonzero padding bits.
  if (!key || Buffer.from(key, 'base64url').toString('base64url') !== key) {
    return handleApi(request, null, () => false)
  }

  const prefix = createHash('sha256').update(key).digest('hex') + '/'
  const scopedStore = {
    getWithMetadata: (name, options) => store.getWithMetadata(prefix + name, options),
    setJSON: (name, data, options) => store.setJSON(prefix + name, data, options),
  }
  return handleApi(request, scopedStore, () => true)
}
