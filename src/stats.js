import { shiftDate } from './dates.js'
import { hasTraining, totalWeight } from './training.js'

const iso = date => date.toISOString().slice(0, 10)

// Periods have inclusive calendar boundaries. Only count training through today.
export function getPeriods(days, today, unit, count = 4, offset = 0) {
  if (unit !== 'week' && unit !== 'month') throw new RangeError('无效的统计周期')
  if (![count, offset].every(n => Number.isInteger(n) && n >= 0)) {
    throw new RangeError('周期数量和偏移量必须为非负整数')
  }
  const anchor = new Date(today)
  if (unit === 'week') {
    anchor.setUTCDate(anchor.getUTCDate() - (anchor.getUTCDay() + 6) % 7)
  } else {
    anchor.setUTCDate(1)
  }

  return Array.from({ length: count }, (_, index) => {
    const start = shiftDate(iso(anchor), unit, index + 1 - count - offset)
    const last = new Date(shiftDate(start, unit, 1))
    last.setUTCDate(last.getUTCDate() - 1)
    const end = iso(last)
    let trainingDays = 0
    const exercises = []
    for (const date = new Date(start); date <= last; date.setUTCDate(date.getUTCDate() + 1)) {
      const key = iso(date)
      if (key > today) break
      const day = days[key]
      if (day?.rest === true || !hasTraining(day)) continue
      trainingDays++
      if (Array.isArray(day.exercises)) exercises.push(...day.exercises)
    }
    // Let the same integer-gram calculation used by daily notes sum the whole period.
    return { start, end, trainingDays, weight: totalWeight({ exercises }) }
  })
}
