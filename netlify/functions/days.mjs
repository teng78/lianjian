import { getStore } from '@netlify/blobs'
import { handleNotebook } from '../../worker/auth.js'

export const config = {
  path: ['/api/days', '/api/days/:iso'],
  rateLimit: { action: 'rate_limit', aggregateBy: 'ip', windowSize: 60, windowLimit: 180 },
}

export default function days(request) {
  const store = getStore({ name: 'repnote', consistency: 'strong' })
  return handleNotebook(request, store)
}
