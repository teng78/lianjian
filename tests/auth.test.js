import assert from 'node:assert/strict'
import { randomBytes, createHash } from 'node:crypto'
import test from 'node:test'
import { handleNotebook } from '../worker/auth.js'
import { createStore } from './store.js'

const origin = 'https://example.test'
const date = '2026-12-30'
const makeKey = () => randomBytes(32).toString('base64url')

function read(store, key, query = '') {
  return handleNotebook(new Request(origin + '/api/days' + query, {
    headers: { authorization: 'Bearer ' + key },
  }), store)
}

function write(store, key, day) {
  return handleNotebook(new Request(origin + '/api/days/' + date, {
    method: 'PUT',
    headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' },
    body: JSON.stringify({ rev: 0, day }),
  }), store)
}

test('拒绝匿名、无效及非标准编码的配对密钥，响应不回显密钥', async () => {
  const store = createStore()
  const key = makeKey()
  const anonymous = new Request(origin + '/api/days?key=' + key)
  assert.equal((await handleNotebook(anonymous, store)).status, 401)
  for (const invalid of [key + '=', key.slice(1), key.slice(0, 42) + 'B', '../' + key.slice(3)]) {
    const response = await read(store, invalid)
    assert.equal(response.status, 401)
    assert.equal((await response.text()).includes(invalid), false)
    assert.equal((await write(store, invalid, null)).status, 401)
  }
})

test('同一密钥可跨设备读写，独立访客的同日记录互不影响', async () => {
  const store = createStore()
  const one = makeKey()
  const two = makeKey()
  const first = { parts: ['胸部'], note: '周三', exercises: [] }
  const second = { parts: ['腿部'], note: '周四', exercises: [] }
  assert.equal((await write(store, one, first)).status, 200)
  const prefix = createHash('sha256').update(one).digest('hex')
  const blob = await store.getWithMetadata(prefix + '/notebook-v1')
  assert.deepEqual(blob.data.days[date], { rev: 1, day: first })
  assert.equal(await store.getWithMetadata(one + '/notebook-v1'), null)
  assert.equal(await store.getWithMetadata('notebook-v1'), null)
  const other = await read(store, two, '?prefix=' + prefix + '&key=' + one)
  assert.deepEqual(await other.json(), { days: {} })
  assert.equal((await write(store, two, second)).status, 200)
  for (const [key, day] of [[one, first], [two, second]]) {
    const response = await read(store, key)
    assert.deepEqual(await response.json(), { days: { [date]: { rev: 1, day } } })
    assert.match(response.headers.get('cache-control'), /no-store/)
  }
})
