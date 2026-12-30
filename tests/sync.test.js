import assert from 'node:assert/strict'
import { AsyncLocalStorage } from 'node:async_hooks'
import { randomBytes } from 'node:crypto'
import test from 'node:test'
import { createSync } from '../src/sync.js'
import { handleNotebook } from '../worker/auth.js'
import { createStore } from './store.js'

const date = '2026-12-30'
const workout = note => ({
  parts: ['胸部'], note,
  exercises: [{ name: '卧推', weight: '62.5', sets: '4', reps: '8' }],
})

function setup(t) {
  const key = randomBytes(32).toString('base64url')
  const network = { store: createStore(), offline: false, beforeWrite: null }
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (network.offline) throw new TypeError('offline')
    if (options.method === 'PUT') await network.beforeWrite?.()
    return handleNotebook(new Request('https://example.test' + url, options), network.store)
  })

  // A shared server with independent browser storage, even inside async callbacks.
  const context = new AsyncLocalStorage()
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get: () => context.getStore() })
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'localStorage', original)
    else delete globalThis.localStorage
  })

  function device(choose) {
    const data = new Map()
    const cache = {
      get length() { return data.size },
      key: i => [...data.keys()][i],
      getItem: name => data.get(name) ?? null,
      setItem: (name, value) => data.set(name, value),
    }
    function open() {
      const statuses = [], changes = [], conflicts = []
      const sync = context.run(cache, () => createSync({
        key,
        onStatus: state => statuses.push(state),
        onUpdate: dates => changes.push(dates),
        onConflict: (...args) => { conflicts.push(args); return choose },
      }))
      return {
        statuses, changes, conflicts, days: sync.days, reload: open,
        save: day => context.run(cache, () => sync.save(date, day)),
        refresh: () => context.run(cache, sync.refresh),
        flush: () => context.run(cache, sync.flush),
      }
    }
    return open()
  }
  return { device, network }
}

test('离线编辑后重开页面，从缓存恢复草稿，联网后传到另一台设备', async t => {
  const { device, network } = setup(t)
  const phone = device()
  network.offline = true
  phone.save(workout('离线录入'))
  await phone.flush()
  assert.equal(phone.statuses.at(-1), 'offline')
  const reopened = phone.reload()
  assert.deepEqual(reopened.days[date], workout('离线录入'))
  network.offline = false
  await reopened.refresh()
  assert.equal(reopened.statuses.at(-1), 'synced')
  const computer = device()
  assert.deepEqual(computer.days, {})
  await computer.refresh()
  assert.deepEqual(computer.days, reopened.days)
  assert.deepEqual(computer.changes, [[date]])
})

test('只切换休息状态，配对设备也会刷新，取消后恢复原动作', async t => {
  const { device } = setup(t)
  const phone = device(), computer = device()
  const day = workout('明天继续')
  phone.save(day)
  await phone.flush()
  await computer.refresh()
  phone.save({ ...day, rest: true })
  await phone.flush()
  await computer.refresh()
  assert.equal(computer.days[date].rest, true)
  assert.deepEqual(computer.changes, [[date], [date]])
  computer.save(day)
  await computer.flush()
  await phone.refresh()
  assert.deepEqual(phone.changes, [[date]])
  assert.deepEqual(phone.reload().days[date], day)
})

test('写入请求未完成时连续修改，旧响应不会抹掉新内容', async t => {
  const { device, network } = setup(t)
  const phone = device()
  phone.save(workout('初稿'))
  network.beforeWrite = () => {
    network.beforeWrite = null
    phone.save(workout('改动'))
    phone.save(workout('最终稿'))
  }
  await phone.flush()
  assert.deepEqual(phone.reload().days[date], workout('最终稿'))
  await phone.flush()
  assert.equal(phone.statuses.at(-1), 'synced')
  const computer = device()
  await computer.refresh()
  assert.deepEqual(computer.days[date], workout('最终稿'))
  assert.deepEqual(phone.conflicts, [])
})

for (const choice of ['local', 'remote']) {
  test('云端重置后用服务器实际版本解决写入冲突，选择' + choice, async t => {
    const { device, network } = setup(t)
    const phone = device(choice)
    phone.save(workout('重置前'))
    await phone.flush()
    network.store = createStore()
    const edit = workout('重置后的编辑')
    phone.save(edit)
    await phone.flush()
    assert.deepEqual(phone.conflicts, [[date, edit, null]])
    assert.equal(phone.statuses.at(-1), 'synced')
    const computer = device()
    await computer.refresh()
    assert.deepEqual(computer.days, choice === 'local' ? { [date]: edit } : {})
    const reopened = phone.reload()
    assert.deepEqual(reopened.days, computer.days)
    reopened.save(workout('后续编辑'))
    await reopened.flush()
    assert.deepEqual(reopened.conflicts, [])
    assert.equal(reopened.statuses.at(-1), 'synced')
  })

  test('双端同日冲突，按用户选择保留' + (choice === 'local' ? '本机' : '云端'), async t => {
    const { device } = setup(t)
    const phone = device(choice), computer = device()
    const mine = workout('手机'), theirs = workout('电脑')
    computer.save(theirs)
    await computer.flush()
    phone.save(mine)
    await phone.flush()
    assert.deepEqual(phone.conflicts, [[date, mine, theirs]])
    assert.equal(phone.statuses.at(-1), 'synced')
    await computer.refresh()
    assert.deepEqual(computer.days[date], choice === 'local' ? mine : theirs)
    assert.deepEqual(phone.reload().days, computer.days)
  })
}

test('普通刷新读到较低版本时保留最新缓存', async t => {
  const { device, network } = setup(t)
  const phone = device()
  phone.save(workout('第一版'))
  await phone.flush()
  phone.save(workout('第二版'))
  await phone.flush()
  network.store = createStore()
  const computer = device()
  computer.save(workout('回退快照'))
  await computer.flush()
  await phone.refresh()
  assert.deepEqual(phone.days[date], workout('第二版'))
  assert.deepEqual(phone.reload().days, phone.days)
  assert.deepEqual(phone.changes, [])
})

test('删除传到另一设备后缓存也清空，原日期可重新录入', async t => {
  const { device } = setup(t)
  const phone = device(), computer = device()
  phone.save(workout('旧记录'))
  await phone.flush()
  await computer.refresh()
  assert.deepEqual(computer.days[date], workout('旧记录'))
  phone.save(null)
  await phone.flush()
  await computer.refresh()
  assert.deepEqual(computer.days, {})
  const reopened = computer.reload()
  assert.deepEqual(reopened.days, {})
  reopened.save(workout('重新录入'))
  await reopened.flush()
  assert.deepEqual(reopened.conflicts, [])
  await phone.refresh()
  assert.deepEqual(phone.days[date], workout('重新录入'))
})
