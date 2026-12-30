import { getPeriods } from './stats.js'

const $ = selector => document.querySelector(selector)
const number = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 3 })
const signed = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 3, signDisplay: 'exceptZero' })
const labels = { week: '周', month: '月' }
const month = iso => Number(iso.slice(5, 7))
const day = iso => Number(iso.slice(8))
const shortDate = iso => month(iso) + '/' + day(iso)

function rangeLabel(start, end) {
  const year = start.slice(0, 4)
  return year + '/' + shortDate(start) + ' – ' +
    (year === end.slice(0, 4) ? '' : end.slice(0, 4) + '/') + shortDate(end)
}

function metric(title, current, previous, suffix, unit) {
  const change = Math.round((current - previous) * 1000) / 1000
  const delta = change ? '较上' + unit + ' ' + signed.format(change) + ' ' + suffix : '与上' + unit + '持平'
  const value = number.format(current)
  return `<div class="metric">
    <div class="metric-label">${title}</div>
    <div class="metric-value${value.length > 8 ? ' long-number' : ''}"><strong>${value}</strong> ${suffix}</div>
    <div class="change" data-sign="${Math.sign(change)}">${delta}</div>
  </div>`
}

function summary(unit, [previous, current], today) {
  const label = labels[unit]
  const dates = shortDate(current.start) + ' – ' + shortDate(today)
  $('#' + unit + '-summary').innerHTML = `
    <div class="summary-heading">
      <h2>本${label}<span>训练</span></h2>
      <span title="${rangeLabel(current.start, today)}">${dates}</span>
    </div>
    ${metric('训练天数', current.trainingDays, previous.trainingDays, '天', label)}
    ${metric('总重量', current.weight, previous.weight, 'kg', label)}
  `
}

function chart(target, periods, field, unit, offset) {
  const suffix = field === 'weight' ? ' kg' : ' 天'
  const max = Math.max(...periods.map(item => item[field]), 1)
  const columns = periods.map(({ start, end, [field]: value }, index) => {
    const current = offset === 0 && index === periods.length - 1
    const dateLabel = unit === 'week' ? shortDate(start) + '–' +
      (month(end) === month(start) ? day(end) : shortDate(end)) : month(start) + '月'
    const column = document.createElement('li')
    column.className = 'column'
    if (current) column.setAttribute('aria-current', 'date')
    const amount = number.format(value)
    column.title = rangeLabel(start, end) + '，' + amount + suffix
    column.setAttribute('aria-label', column.title)
    const label = current ? '本' + labels[unit] : dateLabel
    const printed = amount.length > 11 ? value.toExponential(2) : amount
    column.innerHTML = `<div class="bar-space">
      <div class="bar" style="--level:${value / max * 100}%">
        <span class="bar-value${amount.length > 7 ? ' long-number' : ''}">${printed}</span>
      </div>
    </div>
    <span class="chart-date">${label}</span>`
    return column
  })
  $(target + ' .plot').replaceChildren(...columns)
}

export function createOverview() {
  let unit = 'week'
  let offset = 0
  let days, today
  const count = 4
  const switches = document.querySelectorAll('[data-unit]')
  function compare() {
    const periods = getPeriods(days, today, unit, count, offset)
    for (const button of switches) button.setAttribute('aria-pressed', button.dataset.unit === unit)
    const lastDate = offset ? periods.at(-1).end : today
    $('#range').textContent = rangeLabel(periods[0].start, lastDate)
    $('#earlier').setAttribute('aria-label', '往前一' + labels[unit])
    $('#later').setAttribute('aria-label', '往后一' + labels[unit])
    $('#later').disabled = offset === 0
    $('#latest').hidden = offset === 0
    chart('#days-chart', periods, 'trainingDays', unit, offset)
    chart('#weight-chart', periods, 'weight', unit, offset)
  }
  function move(value) {
    offset = Math.max(0, value)
    compare()
  }
  for (const button of switches) {
    button.onclick = () => {
      unit = button.dataset.unit
      move(0)
    }
  }
  $('#earlier').onclick = () => move(offset + 1)
  $('#later').onclick = () => move(offset - 1)
  $('#latest').onclick = () => move(0)

  return {
    render(records, now) {
      days = records
      today = now
      for (const type of ['week', 'month']) summary(type, getPeriods(days, today, type, 2), today)
      compare()
    },
  }
}
