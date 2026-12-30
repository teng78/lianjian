import test from 'node:test'
import assert from 'node:assert/strict'
import { handleApi } from '../worker/api.js'
import { createStore } from './store.js'

const iso = '2028-02-29'
const day = {
  parts: ['胸部', '手臂'], note: '试试 2.5 kg\n最后一组留力',
  exercises: [{ name: '卧推', weight: '22.5', sets: '3', reps: '8' }],
}

function client(store = createStore()) {
  const authorize = async req => req.headers.get('authorization') === 'Bearer paired-device'
  return async ({ token = 'paired-device', date = iso, input, headers = {} } = {}) => {
    const write = input !== undefined
    const path = write ? '/api/days/' + date : '/api/days'
    const request = new Request('https://repnote.test' + path, {
      method: write ? 'PUT' : 'GET',
      headers: {
        ...(token && { authorization: 'Bearer ' + token }),
        'content-type': 'application/json',
        ...headers,
      },
      body: typeof input === 'string' ? input : JSON.stringify(input),
    })
    const response = await handleApi(request, store, authorize)
    assert.match(response.headers.get('cache-control'), /no-store/)
    return { status: response.status, body: await response.json() }
  }
}

test('未配对、凭据无效和跨站请求无法读取或删除已保存的记录', async () => {
  const call = client()
  assert.equal((await call({ input: { rev: 0, day } })).status, 200)
  for (const input of [undefined, { rev: 1, day: null }]) {
    assert.equal((await call({ input, token: null })).status, 401)
    assert.equal((await call({ input, token: 'wrong' })).status, 401)
    assert.equal((await call({ input, headers: { origin: 'https://other.test' } })).status, 403)
    assert.equal((await call({ input, headers: { 'sec-fetch-site': 'cross-site' } })).status, 403)
  }
  assert.deepEqual((await call()).body.days, { [iso]: { rev: 1, day } })
})

test('旧格式和休息记录可跨设备读写，切换休息保留便签、部位和动作', async () => {
  const store = createStore()
  const phone = client(store)
  const desktop = client(store)
  const versions = [day, { ...day, rest: true }, { ...day, rest: false }, { ...day }]
  for (const [rev, record] of versions.entries()) {
    assert.equal((await phone({ input: { rev, day: record } })).status, 200)
    assert.deepEqual((await desktop()).body.days[iso], { rev: rev + 1, day: record })
  }
  const rest = { parts: [], note: '', exercises: [], rest: true }
  const date = '2028-03-01'
  assert.equal((await desktop({ date, input: { rev: 0, day: rest } })).status, 200)
  assert.deepEqual((await phone()).body.days[date], { rev: 1, day: rest })
})

test('不同日期争用同一份文档时重新读取并合并，另一台设备能看到两条记录', async () => {
  const store = createStore()
  const phone = client(store)
  const desktop = client(store)
  const draft = { parts: [], note: '', exercises: [{ name: '深蹲', weight: '10.', sets: '', reps: '' }] }
  for (const rev of [0, 1]) {
    const first = { ...day, note: '手机' + rev }
    const second = { ...draft, note: '电脑' + rev }
    const responses = await Promise.all([
      phone({ input: { rev, day: first } }),
      desktop({ date: '2028-03-01', input: { rev, day: second } }),
    ])
    assert.deepEqual(responses.map(r => r.status), [200, 200])
    const expected = {
      [iso]: { rev: rev + 1, day: first },
      '2028-03-01': { rev: rev + 1, day: second },
    }
    assert.deepEqual((await phone()).body.days, expected)
    assert.deepEqual((await desktop()).body.days, expected)
  }
})

test('两个设备同时创建或编辑同一天，仅一次写入成功，另一个读回最新记录', async () => {
  const call = client()
  for (const rev of [0, 1]) {
    const drafts = ['手机', '电脑'].map(device => ({ ...day, note: device + rev }))
    const responses = await Promise.all(drafts.map(day => call({ input: { rev, day } })))
    const winner = responses.findIndex(r => r.status === 200)
    assert.notEqual(winner, -1)
    assert.deepEqual(responses[winner].body, { rev: rev + 1 })
    const current = { rev: rev + 1, day: drafts[winner] }
    assert.deepEqual(responses[1 - winner], { status: 409, body: current })
    assert.deepEqual((await call()).body.days[iso], current)
  }
})

test('删除后保留版本，拒绝另一台设备过期的写入，仅接受基于新版本的修改', async () => {
  const call = client()
  await call({ input: { rev: 0, day } })
  assert.deepEqual(await call({ input: { rev: 1, day: null } }), { status: 200, body: { rev: 2 } })
  const deleted = { rev: 2, day: null }
  for (const rev of [0, 1]) {
    assert.deepEqual(await call({ input: { rev, day } }), { status: 409, body: deleted })
  }
  assert.deepEqual((await call()).body.days[iso], deleted)
  assert.deepEqual(await call({ input: { rev: 2, day } }), { status: 200, body: { rev: 3 } })
})

test('读取失败和损坏的快照不会被误认为空文档', async () => {
  for (const getWithMetadata of [
    async () => { throw new Error('离线') },
    async () => ({ data: {}, etag: '"1"' }),
    async () => ({ data: { days: {} } }),
  ]) {
    let writes = 0
    const call = client({ getWithMetadata, setJSON: async () => { writes++; return { modified: true } } })
    assert.equal((await call()).status, 503)
    assert.equal((await call({ input: { rev: 0, day } })).status, 503)
    assert.equal(writes, 0)
  }
})

test('无效日期、缺失字段、格式和超大输入均被拒绝且不产生记录', async () => {
  const call = client()
  const input = { rev: 0, day }
  assert.equal((await call({ input, date: '2027-02-29' })).status, 400)
  assert.equal((await call({ input, headers: { 'content-type': 'text/plain' } })).status, 415)
  assert.equal((await call({ input: ' '.repeat(256 * 1024 + 1) })).status, 413)
  for (const invalid of [
    '{', { rev: -1, day }, { rev: 0.5, day }, { rev: 0 }, { day },
    { rev: 0, day: { parts: [], exercises: [] } },
    { rev: 0, day: { ...day, exercises: [{ name: '硬拉', weight: '50', sets: '5' }] } },
    { rev: 0, day: { ...day, note: 'a'.repeat(5001) } },
    { rev: 0, day: { ...day, parts: [null] } },
    { rev: 0, day: { ...day, extra: true } },
    { rev: 0, day: { ...day, rest: false, extra: true } },
    { rev: 0, day: { parts: [], note: '', rest: true } },
    ...[null, 0, 1, 'true', {}, []].map(rest => ({ rev: 0, day: { ...day, rest } })),
    ...[{ weight: '-5' }, { weight: '1.2345' }, { reps: '1.5' }, { sets: 3 }].map(fields => ({
      rev: 0, day: { ...day, exercises: [{ ...day.exercises[0], ...fields }] },
    })),
  ]) {
    assert.equal((await call({ input: invalid })).status, 400)
  }
  assert.deepEqual((await call()).body.days, {})
})
