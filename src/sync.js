const isoDate = /^\d{4}-\d{2}-\d{2}$/
const fields = ['rest', 'parts', 'note', 'exercises', 'name', 'weight', 'sets', 'reps']
const same = (a, b) => JSON.stringify(a, fields) === JSON.stringify(b, fields)

function validRecord(record) {
  const day = record?.day
  return Number.isSafeInteger(record?.rev) && record.rev >= 0 &&
    (day === null || (typeof day?.note === 'string' && Array.isArray(day.parts) &&
      Array.isArray(day.exercises) && (day.rest === undefined || typeof day.rest === 'boolean')))
}

export function createSync({ key, onUpdate, onStatus, onConflict }) {
  const prefix = 'repnote:v1:' + key + ':'
  const headers = { Authorization: 'Bearer ' + key }
  const records = new Map()
  const days = {}
  let storageFailed = false
  let timer
  let queue = Promise.resolve()

  function remember(iso, record, persist = true) {
    const previous = records.get(iso)
    records.set(iso, record)
    if (record.day) days[iso] = structuredClone(record.day)
    else delete days[iso]
    if (!persist) return
    try {
      // Never evict a draft another tab saved while this request was in flight.
      if (!record.pending) {
        const current = localStorage.getItem(prefix + iso)
        if (current && current !== JSON.stringify(previous)) {
          let saved
          try { saved = JSON.parse(current) } catch { /* Replace a damaged cache. */ }
          if (saved?.pending || saved?.rev > record.rev) return
        }
      }
      localStorage.setItem(prefix + iso, JSON.stringify(record))
    } catch {
      storageFailed = true
    }
  }

  try {
    for (let i = 0; i < localStorage.length; i++) {
      const name = localStorage.key(i)
      if (!name?.startsWith(prefix)) continue
      const iso = name.slice(prefix.length)
      if (!isoDate.test(iso)) continue
      try {
        const record = JSON.parse(localStorage.getItem(name))
        if (validRecord(record)) remember(iso, record, false)
      } catch { /* Skip just this damaged entry. */ }
    }
  } catch {
    storageFailed = true
  }

  function save(iso, day) {
    const rev = records.get(iso)?.rev ?? 0
    remember(iso, { rev, day: structuredClone(day), pending: true })
    onStatus(storageFailed ? 'storage' : 'syncing')
    clearTimeout(timer)
    timer = setTimeout(flush, 500)
  }

  async function reconcile(iso, remote, writeConflict = false) {
    if (!isoDate.test(iso) || !validRecord(remote)) throw new Error('Invalid day')
    const local = records.get(iso)
    // A GET may be stale. A rejected conditional write gives the revision
    // required for a retry, even when the server restored an older snapshot.
    if (!writeConflict && local && remote.rev <= local.rev) return false
    const changed = !same(local?.day ?? null, remote.day)
    if (local?.pending && changed) {
      const choice = await onConflict(iso, local.day, remote.day)
      // A choice only applies to the version shown in the dialog.
      if (records.get(iso) !== local) return reconcile(iso, remote, writeConflict)
      if (choice === 'local') {
        remember(iso, { ...local, rev: remote.rev })
        return false
      }
      if (choice !== 'remote') throw new Error('Unresolved conflict')
    }
    remember(iso, { rev: remote.rev, day: remote.day, pending: false })
    return changed
  }

  async function pull() {
    const response = await fetch('/api/days', { headers, cache: 'no-store', signal: AbortSignal.timeout(15000) })
    if (!response.ok) throw new Error('Read failed')
    const remote = await response.json()
    const changed = []
    for (const [iso, record] of Object.entries(remote.days)) {
      if (await reconcile(iso, record)) changed.push(iso)
    }
    if (changed.length) onUpdate(changed)
  }

  async function push(iso, retries = 2) {
    const sent = records.get(iso)
    const body = JSON.stringify({ rev: sent.rev, day: sent.day })
    const response = await fetch('/api/days/' + iso, {
      method: 'PUT',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body,
      keepalive: new Blob([body]).size < 60000,
      signal: AbortSignal.timeout(15000),
    })
    if (response.status === 409) {
      if (await reconcile(iso, await response.json(), true)) onUpdate([iso])
      if (records.get(iso).pending) {
        if (!retries) throw new Error('Repeated conflicts')
        await push(iso, retries - 1)
      }
      return
    }
    if (response.status === 413) throw new RangeError('Notebook full')
    if (!response.ok) throw new Error('Write failed')
    const { rev } = await response.json()
    if (rev !== sent.rev + 1) throw new Error('Invalid revision')
    // Edits made while this request was in flight must keep their pending flag.
    const latest = records.get(iso)
    remember(iso, { rev, day: latest.day, pending: !same(sent.day, latest.day) })
  }

  // Serialize reads and writes so a late response cannot undo a newer edit.
  function schedule(read) {
    queue = queue.then(async () => {
      try {
        if (read) await pull()
        for (const [iso, record] of records) {
          if (record.pending) await push(iso)
        }
        const pending = [...records.values()].some(record => record.pending)
        onStatus(storageFailed ? 'storage' : pending ? 'syncing' : 'synced')
      } catch (error) {
        if (error instanceof RangeError) return onStatus('full')
        const offline = error instanceof TypeError || error.name === 'TimeoutError'
        onStatus(storageFailed ? 'storage' : offline ? 'offline' : 'error')
      }
    })
    return queue
  }

  function flush() {
    clearTimeout(timer)
    return schedule(false)
  }

  return { days, save, flush, refresh: () => schedule(true) }
}
