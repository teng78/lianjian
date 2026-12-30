import test from 'node:test'
import assert from 'node:assert/strict'
import { dayTitle, periodTitle, shiftDate, todayISO } from '../src/dates.js'

test('今天按本机日期生成，月和日补零', () => {
  const date = new Date()
  const expected = [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map(n => String(n).padStart(2, '0')).join('-')
  assert.equal(todayISO(), expected)
})

test('日期和年月标题', () => {
  assert.equal(dayTitle('2026-12-30'), '12月30日 星期三')
  assert.equal(dayTitle('2027-01-03'), '1月3日 星期日')
  assert.equal(periodTitle('2026-12-30', 'year'), '2026年')
  assert.equal(periodTitle('2026-12-30', 'month'), '2026年12月')
})

test('周一至周日同属一周，周切换可跨年', () => {
  for (const iso of ['2026-12-28', '2026-12-30', '2027-01-03']) {
    assert.equal(periodTitle(iso, 'week'), '12月28日 – 1月3日')
  }
  assert.equal(shiftDate('2026-12-30', 'week', 1), '2027-01-06')
  assert.equal(shiftDate('2027-01-06', 'week', -1), '2026-12-30')
})

test('月末夹在当月最后一天，保留原日期偏好', () => {
  assert.equal(shiftDate('2027-01-31', 'month', 1), '2027-02-28')
  assert.equal(shiftDate('2027-02-28', 'month', 1, 31), '2027-03-31')
  assert.equal(shiftDate('2028-03-31', 'month', -1), '2028-02-29')
  assert.equal(shiftDate('2028-01-31', 'month', -1), '2027-12-31')
})

test('闰年切至平年以及回到闰年', () => {
  assert.equal(shiftDate('2028-02-29', 'year', 1), '2029-02-28')
  assert.equal(shiftDate('2029-02-28', 'year', -1, 29), '2028-02-29')
})
