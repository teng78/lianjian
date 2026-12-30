import test from 'node:test'
import assert from 'node:assert/strict'
import { getPeriods } from '../src/stats.js'

const lift = (weight, sets = '1', reps = '1') => ({ name: '卧推', weight, sets, reps })

test('跨年周从周一到周日，忽略未来记录，多个动作只计一天', () => {
  const days = {
    '2026-12-27': { parts: ['手臂'] },
    '2026-12-28': { parts: ['胸部', '肩部'], exercises: [lift('60', '4', '8'), lift('12.5', '3', '10')] },
    '2026-12-29': { rest: true, exercises: [lift('30')], parts: ['腿部'] },
    '2026-12-30': { note: '只写便签' },
    '2026-12-31': { exercises: [lift('0')] },
    '2027-01-01': { exercises: [lift('0.1')] },
    '2027-01-02': { exercises: [lift('0.2')] },
    '2027-01-03': { exercises: [lift('40')] },
  }
  assert.deepEqual(getPeriods(days, '2027-01-02', 'week', 2), [
    { start: '2026-12-21', end: '2026-12-27', trainingDays: 1, weight: 0 },
    { start: '2026-12-28', end: '2027-01-03', trainingDays: 4, weight: 2295.3 },
  ])
  assert.deepEqual(getPeriods(days, '2027-01-02', 'month', 1), [
    { start: '2027-01-01', end: '2027-01-31', trainingDays: 2, weight: 0.3 },
  ])
})

test('按自然月连续比较，补齐空月、跨年和闰日，月末不溢出', () => {
  const days = {
    '2027-12-31': { parts: ['腿部'] },
    '2028-01-01': { rest: true },
    '2028-02-29': { exercises: [lift('.125', '3', '5')] },
    '2028-03-31': { exercises: [{ name: '引体向上' }] },
  }
  const expected = [
    { start: '2027-12-01', end: '2027-12-31', trainingDays: 1, weight: 0 },
    { start: '2028-01-01', end: '2028-01-31', trainingDays: 0, weight: 0 },
    { start: '2028-02-01', end: '2028-02-29', trainingDays: 1, weight: 1.875 },
    { start: '2028-03-01', end: '2028-03-31', trainingDays: 1, weight: 0 },
  ]
  assert.deepEqual(getPeriods(days, '2028-03-31', 'month'), expected)
  assert.deepEqual(getPeriods(days, '2028-03-31', 'month', 2, 2), expected.slice(0, 2))
})

test('周日当天计入本周，周一开始下一周，偏移一周可回看', () => {
  const days = {
    '2026-03-08': { exercises: [lift('3.002', '2', '10')] },
    '2026-03-09': { exercises: [lift('20')] },
  }
  const expected = [{ start: '2026-03-02', end: '2026-03-08', trainingDays: 1, weight: 60.04 }]
  assert.deepEqual(getPeriods(days, '2026-03-08', 'week', 1), expected)
  assert.deepEqual(getPeriods(days, '2026-03-09', 'week', 1, 1), expected)
})

test('空白训练簿仍展示四个零值周期，不接受无效周期或负偏移', () => {
  const empty = getPeriods({}, '2026-12-30', 'week')
  assert.equal(empty.length, 4)
  assert.ok(empty.every(period => period.trainingDays === 0 && period.weight === 0))
  assert.deepEqual(getPeriods({}, '2026-12-30', 'week', 0), [])
  assert.throws(() => getPeriods({}, '2026-12-30', 'day'), RangeError)
  assert.throws(() => getPeriods({}, '2026-12-30', 'month', 2, -1), RangeError)
})
