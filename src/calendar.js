import { hasTraining, totalWeight } from './training.js'

const weekdays = [...'一二三四五六日']
const kilograms = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 3 })

// Calendar keys are civil dates. Use UTC throughout so DST never shifts a cell.
function offset(date, days) {
  const result = new Date(date)
  result.setUTCDate(result.getUTCDate() + days)
  return result
}

function weekday(date) {
  return (date.getUTCDay() + 6) % 7
}

function element(tag, className, text) {
  const node = document.createElement(tag)
  node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

function partColor(colors, part) {
  return Object.hasOwn(colors, part) ? colors[part] : colors['其他']
}

function addParts(button, parts, colors) {
  const tags = element('span', 'cal-parts')
  for (const part of parts) {
    const tag = element('span', 'cal-part', part)
    tag.style.setProperty('--part', partColor(colors, part))
    tags.append(tag)
  }
  button.append(tags)
}

function markYearTraining(button, parts, colors) {
  const width = 100 / parts.length
  const segments = parts.map((part, i) =>
    `${partColor(colors, part)} ${i * width}% ${(i + 1) * width}%`
  )
  button.style.setProperty('--stripes', `linear-gradient(to right, ${segments.join(',')})`)
  button.classList.add('cal-trained')
}

function makeDay(date, { days, view, selected, today, colors }) {
  const iso = date.toISOString().slice(0, 10)
  const day = days[iso]
  const resting = day?.rest === true
  const trained = !resting && hasTraining(day)
  const parts = trained && !day.parts?.length ? ['其他'] : day?.parts
  const note = day?.note?.trim()
  const weight = trained ? totalWeight(day) : 0
  const volume = weight ? `${kilograms.format(weight)} kg` : ''
  const week = `周${weekdays[weekday(date)]}`
  const dayNumber = date.getUTCDate()
  const label = `${date.getUTCFullYear()}年${date.getUTCMonth() + 1}月${dayNumber}日 ${week}`

  const button = element('button', 'cal-day')
  button.type = 'button'
  button.dataset.date = iso
  button.tabIndex = iso === selected ? 0 : -1
  button.setAttribute('aria-pressed', String(iso === selected))
  if (iso === today) button.setAttribute('aria-current', 'date')
  if (resting) button.classList.add('cal-rest')
  const status = resting ? '休息' : trained ? parts.join('、') : '未训练'
  button.title = [label, status, volume, note && '有便签'].filter(Boolean).join(' · ')
  button.setAttribute('aria-label', button.title)
  button.append(element('span', 'cal-num', dayNumber))

  if (view === 'year') {
    if (trained) markYearTraining(button, parts, colors)
  } else {
    if (view === 'week') button.append(element('span', 'cal-weekday', week))
    if (resting) {
      const tags = element('span', 'cal-parts')
      tags.append(element('span', 'cal-part cal-rest-label', '休息'))
      button.append(tags)
    } else if (trained) addParts(button, parts, colors)
    if (view === 'week' && volume) button.append(element('span', 'cal-weight', volume))
  }
  if (note && !trained && !resting) button.append(element('span', 'cal-note'))
  return button
}

function renderMonth(first, options) {
  const mini = options.view === 'year'
  const month = element('div', mini ? 'cal-mini' : 'cal-month')
  const monthIndex = first.getUTCMonth()
  const next = new Date(first)
  next.setUTCMonth(monthIndex + 1)
  const lastDay = offset(next, -1).getUTCDate()
  const start = weekday(first)
  if (mini) {
    const heading = element('button', 'cal-month-label', `${monthIndex + 1}月`)
    heading.setAttribute('aria-label', `展开 ${monthIndex + 1} 月`)
    heading.onclick = () => options.onMonth(monthIndex)
    month.append(heading)
  }
  const header = element('div', 'cal-weekdays')
  header.setAttribute('aria-hidden', 'true')
  for (const day of weekdays) header.append(element('span', '', mini ? day : `周${day}`))
  month.append(header)

  const grid = element('div', 'cal-days')
  const weeks = Math.ceil((lastDay + start) / 7)
  grid.style.setProperty('--weeks', mini ? 6 : weeks)
  // Mini months stay aligned. The larger calendar also shows adjacent dates.
  for (let i = mini ? start : 0; i < (mini ? start + lastDay : weeks * 7); i++) {
    const button = makeDay(offset(first, i - start), options)
    if (mini && i === start) button.style.gridColumnStart = start + 1
    if (i < start || i >= start + lastDay) button.classList.add('cal-outside')
    grid.append(button)
  }
  month.append(grid)
  return month
}

export function renderCalendar(container, options) {
  const { selected, view, onSelect } = options
  const selectedDate = new Date(selected)
  const calendar = element('div', 'cal')
  const hadFocus = container.contains(document.activeElement)
  if (view === 'week') {
    const week = element('div', 'cal-week')
    const monday = offset(selectedDate, -weekday(selectedDate))
    for (let i = 0; i < 7; i++) week.append(makeDay(offset(monday, i), options))
    calendar.append(week)
  } else {
    const first = new Date(selectedDate)
    first.setUTCDate(1)
    if (view === 'year') {
      const year = element('div', 'cal-year')
      for (let i = 0; i < 12; i++) {
        first.setUTCMonth(i)
        year.append(renderMonth(first, options))
      }
      calendar.append(year)
    } else {
      calendar.append(renderMonth(first, options))
    }
  }
  calendar.addEventListener('click', event => {
    const date = event.target.closest('[data-date]')?.dataset.date
    if (date) onSelect(date)
  })
  calendar.addEventListener('keydown', event => {
    const row = view === 'week' ? 1 : 7
    const delta = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -row, ArrowDown: row }[event.key]
    if (!delta || event.ctrlKey || event.altKey || event.metaKey) return
    event.preventDefault()
    onSelect(offset(selectedDate, delta).toISOString().slice(0, 10), false)
  })
  container.replaceChildren(calendar)
  if (hadFocus) calendar.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true })
  // Typing a note or an exercise only changes the selected cell.
  return () => {
    const button = calendar.querySelector('[aria-pressed="true"]')
    const replacement = makeDay(selectedDate, options)
    replacement.style.gridColumnStart = button.style.gridColumnStart
    button.replaceWith(replacement)
  }
}
