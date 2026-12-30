import test from 'node:test'
import assert from 'node:assert/strict'
import { emptyDay, hasTraining, isEmptyDay, totalWeight } from '../src/training.js'

test('空日互不影响，空白行和空白笔记不算训练', () => {
  const day = emptyDay()
  day.note = '  '
  day.exercises.push({ name: ' ', weight: '', sets: '', reps: '' })
  assert.equal(hasTraining(day), false)
  assert.equal(isEmptyDay(day), true)
  day.parts.push('胸部', '肩部')
  assert.equal(hasTraining(day), true)
  assert.deepEqual(emptyDay(), { parts: [], note: '', exercises: [] })
})

test('只有笔记也有内容，但日历不将其标记为训练日', () => {
  const day = { ...emptyDay(), note: '休息\n明天练背' }
  assert.equal(hasTraining(day), false)
  assert.equal(isEmptyDay(day), false)
})

test('休息标记单独保存，取消后恢复空白日期', () => {
  const day = { ...emptyDay(), rest: true }
  assert.equal(hasTraining(day), false)
  assert.equal(isEmptyDay(day), false)
  assert.equal(totalWeight(day), 0)
  day.rest = false
  assert.equal(isEmptyDay(day), true)
})

test('标为休息暂停训练统计，取消后恢复原动作和部位', () => {
  const day = {
    rest: true, note: '调整一天', parts: ['胸部'],
    exercises: [{ name: '卧推', weight: '12.5', sets: '3', reps: '10' }],
  }
  const original = structuredClone(day)
  assert.equal(hasTraining(day), false)
  assert.equal(isEmptyDay(day), false)
  assert.equal(totalWeight(day), 0)
  assert.deepEqual(day, original)
  day.rest = false
  assert.equal(hasTraining(day), true)
  assert.equal(totalWeight(day), 375)
})

test('动作名称、单个数字或自重 0 kg 都算训练，未填完整不增加重量', () => {
  for (const row of [{ name: '俯卧撑' }, { reps: '8' }, { sets: '2' }, { weight: '0' }, { weight: 0 }]) {
    const day = { exercises: [row] }
    assert.equal(hasTraining(day), true)
    assert.equal(totalWeight(day), 0)
  }
})

test('每个动作按 kg × 组数 × 每组次数计算，按克精确累加', () => {
  assert.equal(totalWeight({ exercises: [
    { weight: '60', sets: '4', reps: '8' },
    { weight: '12.5', sets: '3', reps: '10' },
    { weight: '.125', sets: '1', reps: '3' },
  ] }), 2295.375)
  assert.equal(totalWeight({ exercises: [
    { weight: '0.1', sets: '1', reps: '3' },
    { weight: '0.001', sets: '1', reps: '1' },
  ] }), 0.301)
})

test('兼容带前导零、尾点的输入，以及数字形式的重量', () => {
  assert.equal(totalWeight({ exercises: [
    { weight: '00001.', sets: '002', reps: '8' },
    { weight: ' 0.099 ', sets: '010', reps: '001' },
    { weight: 1.005, sets: 2, reps: 2 },
  ] }), 21.01)
})

test('空行、异常值和未填完的动作不影响其余动作总重量', () => {
  const row = { weight: '12', sets: '3', reps: '8' }
  assert.equal(totalWeight(), 0)
  assert.equal(totalWeight({ exercises: [
    row, null, {}, { ...row, weight: '0' }, { ...row, weight: '12kg' },
    { ...row, weight: '-2' }, { ...row, weight: '0.0001' }, { ...row, sets: '1.5' },
    { ...row, reps: '' }, { ...row, sets: '9'.repeat(400) }, { ...row, reps: Infinity },
    { ...row, weight: '.' }, { ...row, weight: '1e3' }, { ...row, sets: '0' },
    { ...row, weight: '1000000' }, { ...row, sets: '1000000' }, { ...row, reps: '1000000' },
  ] }), 288)
})

test('整克乘积和累计值超过安全整数时仍计入全部动作', () => {
  const large = { weight: '100000.001', sets: '100000', reps: '1000' }
  const small = { weight: '2.5', sets: '3', reps: '4' }
  assert.equal(totalWeight({ exercises: [large, small] }), 10_000_000_100_030)
  assert.equal(totalWeight({ exercises: [small, large] }), 10_000_000_100_030)
  const max = { weight: '999999.999', sets: '999999', reps: '999999' }
  assert.equal(totalWeight({ exercises: Array(200).fill(max) }), Number('199999599800200399999.8'))
})
