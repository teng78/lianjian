const maxDayBytes = 256 * 1024
// Leave headroom for platform response limits when syncing a whole notebook.
const maxNotebookBytes = 4 * 1024 * 1024

function apiResponse(data, status = 200) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } })
}

function validIso(iso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false
  const date = new Date(iso)
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === iso
}

function validExercise(row) {
  // Keep partially filled rows, including a decimal point while entering a weight.
  return row && typeof row.name === 'string' && row.name.length <= 100 &&
    typeof row.weight === 'string' && /^\d{0,6}(?:\.\d{0,3})?$/.test(row.weight) &&
    typeof row.sets === 'string' && /^\d{0,6}$/.test(row.sets) &&
    typeof row.reps === 'string' && /^\d{0,6}$/.test(row.reps) &&
    Object.keys(row).length === 4
}

function validDay(day) {
  return day === null || (
    day && typeof day.note === 'string' && day.note.length <= 5000 &&
    Array.isArray(day.parts) && day.parts.length <= 32 &&
    day.parts.every(part => typeof part === 'string' && part.trim() && part.length <= 32) &&
    Array.isArray(day.exercises) && day.exercises.length <= 200 &&
    day.exercises.every(validExercise) &&
    (Object.hasOwn(day, 'rest')
      ? typeof day.rest === 'boolean' && Object.keys(day).length === 4
      : Object.keys(day).length === 3)
  )
}

async function readDay(request) {
  if (Number(request.headers.get('content-length')) > maxDayBytes) return apiResponse({ error: 'too_large' }, 413)
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let size = 0
  let text = ''
  try {
    for await (const chunk of request.body) {
      size += chunk.byteLength
      if (size > maxDayBytes) return apiResponse({ error: 'too_large' }, 413)
      text += decoder.decode(chunk, { stream: true })
    }
    const input = JSON.parse(text + decoder.decode())
    if (Number.isSafeInteger(input?.rev) && input.rev >= 0 && validDay(input.day)) return input
  } catch {
    return apiResponse({ error: 'invalid_json' }, 400)
  }
  return apiResponse({ error: 'invalid_record' }, 400)
}

const notebookKey = 'notebook-v1'

async function readNotebook(store) {
  const snapshot = await store.getWithMetadata(notebookKey, { type: 'json' })
  if (snapshot === null) return { days: {}, etag: null }
  const days = snapshot.data?.days
  // Never overwrite an unreadable notebook as if it were empty.
  if (!snapshot.etag || !days || typeof days !== 'object' || Array.isArray(days)) {
    throw new Error('Invalid notebook snapshot')
  }
  return { days, etag: snapshot.etag }
}

export async function handleApi(request, store, authorize) {
  const url = new URL(request.url)
  const origin = request.headers.get('origin')
  const site = request.headers.get('sec-fetch-site')
  if ((origin && origin !== url.origin) || (site && site !== 'same-origin' && site !== 'none')) {
    return apiResponse({ error: 'forbidden' }, 403)
  }

  try {
    if (!await authorize(request)) return apiResponse({ error: 'sign_in_required' }, 401)
    if (url.pathname === '/api/days') {
      if (request.method !== 'GET') return apiResponse({ error: 'method_not_allowed' }, 405)
      const { days } = await readNotebook(store)
      return apiResponse({ days })
    }

    const match = /^\/api\/days\/([^/]+)$/.exec(url.pathname)
    if (!match) return apiResponse({ error: 'not_found' }, 404)
    if (request.method !== 'PUT') return apiResponse({ error: 'method_not_allowed' }, 405)
    const iso = match[1]
    if (!validIso(iso)) return apiResponse({ error: 'invalid_date' }, 400)
    if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type') ?? '')) {
      return apiResponse({ error: 'json_required' }, 415)
    }
    const input = await readDay(request)
    if (input instanceof Response) return input

    // The ETag protects the whole notebook. A revision, even on a deleted day,
    // lets another device retry an unrelated edit without overwriting this one.
    for (let attempt = 0; ; attempt++) {
      const { days, etag } = await readNotebook(store)
      const current = days[iso] ?? { rev: 0, day: null }
      if (current.rev !== input.rev) return apiResponse(current, 409)
      if (attempt === 3) return apiResponse({ error: 'storage_unavailable' }, 503)

      const rev = input.rev + 1
      const next = { ...days, [iso]: { rev, day: input.day } }
      if (new TextEncoder().encode(JSON.stringify({ days: next })).length > maxNotebookBytes) {
        return apiResponse({ error: 'notebook_full' }, 413)
      }
      const condition = etag ? { onlyIfMatch: etag } : { onlyIfNew: true }
      const saved = await store.setJSON(notebookKey, { days: next }, condition)
      if (saved.modified) return apiResponse({ rev })
    }
  } catch {
    return apiResponse({ error: 'storage_unavailable' }, 503)
  }
}
