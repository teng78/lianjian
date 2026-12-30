export function todayISO() {
  const now = new Date()
  const pad = n => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

// Date-only ISO strings start at UTC midnight. Keep calendar math in UTC
// so the user's timezone and daylight-saving changes cannot shift a day.
function monthDay(date) {
  return `${date.getUTCMonth() + 1}月${date.getUTCDate()}日`
}

export function dayTitle(selected) {
  const date = new Date(selected)
  return `${monthDay(date)} 星期${'日一二三四五六'[date.getUTCDay()]}`
}

export function periodTitle(selected, view) {
  const date = new Date(selected)
  if (view === 'year') return `${date.getUTCFullYear()}年`
  if (view === 'month') return `${date.getUTCFullYear()}年${date.getUTCMonth() + 1}月`
  date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7)
  const monday = monthDay(date)
  date.setUTCDate(date.getUTCDate() + 6)
  return `${monday} – ${monthDay(date)}`
}

export function shiftDate(selected, view, direction, preferredDay) {
  const date = new Date(selected)
  if (view === 'week') {
    date.setUTCDate(date.getUTCDate() + direction * 7)
  } else {
    const day = preferredDay ?? date.getUTCDate()
    const months = direction * (view === 'year' ? 12 : 1)
    // Day zero of the following month gives the target month's last day.
    date.setUTCMonth(date.getUTCMonth() + months + 1, 0)
    date.setUTCDate(Math.min(day, date.getUTCDate()))
  }
  return date.toISOString().slice(0, 10)
}
