import { dayTitle, periodTitle, shiftDate, todayISO } from './dates.js'
import { emptyDay, hasTraining, isEmptyDay, totalWeight } from './training.js'
import { renderCalendar } from './calendar.js'
import { createExerciseEditor } from './exercises.js'
import { setupPairing } from './pair.js'
import { createSync } from './sync.js'
import { createOverview } from './overview.js'

const $ = selector => document.querySelector(selector)
const small = matchMedia('(max-width: 959px)')
const colors = {
  胸部: '#477bf1', 背部: '#18b19a', 肩部: '#f59e42', 手臂: '#9366df',
  腿部: '#f06983', 臀部: '#d47ebf', 核心: '#36afcf', 其他: '#909caf',
}
const kg = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 3 })
const editor = $('#editor')
const calendar = $('#calendar')
const note = $('#note')
const modes = document.querySelectorAll('[data-view]')
const formatWeight = day => kg.format(totalWeight(day))
let today = todayISO()
let selected = today
let preferred = Number(selected.slice(-2))
let view = 'month'
let entry
let returnFocus
let dirty = false
let updateCell

const key = await setupPairing()
const overview = createOverview()
const sync = createSync({
  key,
  onUpdate(changed) {
    if (changed.includes(selected)) loadEntry()
    drawCalendar()
    if (!$('#overview').hidden) overview.render(sync.days, today)
  },
  onStatus(status) {
    const labels = {
      syncing: '正在同步', synced: '已同步', offline: '离线待同步',
      error: '同步失败，重试', storage: '本机存储不可用',
      full: '云端容量已满',
    }
    $('#sync span').textContent = labels[status]
    $('#sync').dataset.status = status
    dirty = status !== 'synced'
  },
  onConflict(iso, local, remote) {
    const describe = day => day ? [
      day.rest ? '休息日（已暂停计重）' : '', day.parts.join('、'), ...day.exercises.map(row =>
        (row.name || '未命名动作') + ' ' + (row.weight || '–') + ' kg × ' +
        (row.sets || '–') + ' 组 × ' + (row.reps || '–') + ' 次'
      ), day.note, '总计 ' + formatWeight(day) + ' kg',
    ].filter(Boolean).join('\n') : '无记录'
    const dialog = $('#clash')
    $('#clash-date').textContent = iso + '，请选择要保存的版本。'
    $('#mine').textContent = describe(local)
    $('#theirs').textContent = describe(remote)
    dialog.oncancel = event => event.preventDefault()
    return new Promise(resolve => {
      dialog.onclose = () => resolve(dialog.returnValue)
      dialog.showModal()
    })
  },
})
const renderRows = createExerciseEditor(exercises => {
  entry.exercises = exercises
  changed()
})

for (const [part, color] of Object.entries(colors)) {
  const tag = document.createElement('span')
  tag.className = 'tag'
  tag.textContent = part
  tag.style.setProperty('--color', color)
  $('.legend').append(tag)
  const button = document.createElement('button')
  button.append(tag.cloneNode(true))
  button.dataset.part = part
  button.style.setProperty('--color', color)
  button.onclick = () => {
    const chosen = new Set(entry.parts)
    if (!chosen.delete(part)) chosen.add(part)
    entry.parts = [...chosen]
    highlightParts()
    changed()
  }
  $('#parts').append(button)
}

function highlightParts() {
  for (const button of $('#parts').children) {
    button.setAttribute('aria-pressed', entry.parts.includes(button.dataset.part))
  }
}

function drawCalendar() {
  $('#period').textContent = periodTitle(selected, view)
  $('.planner').dataset.mode = view
  for (const button of modes) button.setAttribute('aria-pressed', button.dataset.view === view)
  const unit = { month: '月', week: '周', year: '年' }[view]
  $('[data-nav="prev"]').setAttribute('aria-label', '上一' + unit)
  $('[data-nav="next"]').setAttribute('aria-label', '下一' + unit)
  updateCell = renderCalendar(calendar, { view, selected, today, colors, days: sync.days,
    onSelect: (iso, edit = true) => selectDate(iso, edit),
    onMonth: month => {
      view = 'month'
      const delta = month - new Date(selected).getUTCMonth()
      selectDate(shiftDate(selected, view, delta, preferred), false, true)
    },
  })
}

function updateTotal() {
  const value = formatWeight(entry)
  $('#total').value = value
  $('#total').classList.toggle('compact', value.length > 10)
  $('#quick-summary').textContent = entry.rest ? '休息日' + (entry.note.trim() ? ' · ' + entry.note.trim() : '')
    : hasTraining(entry)
    ? (entry.parts.join('、') || '其他') + ' · ' + value + ' kg'
    : (entry.note.trim() || '还没有训练记录')
  $('.quick-action span').textContent = isEmptyDay(entry) ? '记一练' : '编辑'
}

function showDayMode() {
  const resting = entry.rest === true
  editor.classList.toggle('resting', resting)
  $('.note-head img').src = resting ? './assets/moon.svg' : './assets/dumbbell.svg'
  $('#rest').setAttribute('aria-pressed', resting)
  $('#rest span').textContent = resting ? '取消休息' : '休息'
  $('#part-heading').hidden = resting
  $('#entry-title').textContent = resting ? '休息日' : '训练便签'
  $('#parts').hidden = $('.exercise-section').hidden = resting
  const hint = $('#rest-explanation')
  hint.hidden = !resting
  if (resting) {
    hint.textContent = hasTraining({ ...entry, rest: false })
      ? '已保留动作和部位，取消休息即可恢复计重。'
      : '这一天不计入训练统计。'
  }
  note.placeholder = resting ? '记下今天的恢复情况…' : '写下今天的训练感受…'
}

$('#rest').onclick = () => {
  if (entry.rest) delete entry.rest
  else entry.rest = true
  showDayMode()
  changed()
}

function loadEntry() {
  const iso = selected
  const title = dayTitle(iso)
  entry = structuredClone(sync.days[iso] ?? emptyDay())
  $('#day-title').textContent = title
  $('#quick-date').textContent = (selected === today ? '今天 · ' : '') + title
  showDayMode()
  highlightParts()
  renderRows(entry.exercises)
  note.value = entry.note
  updateTotal()
}

function changed() {
  const record = isEmptyDay(entry) ? null : entry
  sync.save(selected, record)
  updateTotal()
  updateCell()
}

function flush() {
  if (dirty) sync.flush()
}

function selectDate(iso, edit = false, preserve = false) {
  if (iso !== selected) {
    flush()
    selected = iso
    $('.entry-body').scrollTop = 0
  }
  if (!preserve) preferred = Number(iso.slice(-2))
  drawCalendar()
  loadEntry()
  if (edit && small.matches) openEditor()
}

function openEditor() {
  returnFocus = document.activeElement
  editor.classList.add('open')
  editor.setAttribute('role', 'dialog')
  editor.setAttribute('aria-modal', 'true')
  for (const el of document.querySelectorAll('.site-head, .planner, #quick')) el.inert = true
  $('#close-editor').focus({ preventScroll: true })
}

function closeEditor() {
  flush()
  editor.classList.remove('open')
  editor.removeAttribute('role')
  editor.removeAttribute('aria-modal')
  for (const el of document.querySelectorAll('.site-head, .planner, #quick')) el.inert = false
  if (small.matches) {
    const target = returnFocus?.isConnected ? returnFocus : $('[data-date="' + selected + '"]')
    target?.focus({ preventScroll: true })
  }
}

note.addEventListener('input', () => {
  entry.note = note.value
  changed()
})
for (const button of modes) {
  button.onclick = () => {
    view = button.dataset.view
    drawCalendar()
  }
}
for (const button of document.querySelectorAll('[data-nav]')) {
  button.onclick = () => {
    const nav = button.dataset.nav
    if (nav === 'today') return selectDate(todayISO())
    selectDate(shiftDate(selected, view, nav === 'prev' ? -1 : 1, preferred), false, view !== 'week')
  }
}
$('#quick').onclick = openEditor
$('#done').onclick = $('#close-editor').onclick = closeEditor
editor.addEventListener('keydown', event => {
  if (event.key === 'Escape' && small.matches) closeEditor()
})
small.addEventListener('change', () => {
  if (editor.classList.contains('open')) closeEditor()
})
// Bring the focused field back above the mobile keyboard after it changes the viewport.
function keepInputVisible() {
  const active = document.activeElement
  if (!small.matches || !editor.contains(active) || !active.matches('input, textarea')) return
  requestAnimationFrame(() => {
    if (active === document.activeElement) active.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  })
}
window.addEventListener('resize', keepInputVisible)
window.visualViewport?.addEventListener('resize', keepInputVisible)
$('#sync').onclick = () => {
  $('#sync span').textContent = '正在同步'
  sync.refresh()
}
function refresh() {
  if (document.hidden) return
  const now = todayISO()
  if (today !== now) {
    const follow = selected === today && !editor.contains(document.activeElement) && !editor.classList.contains('open')
    today = now
    if (follow) selectDate(now)
    else drawCalendar()
    if (!$('#overview').hidden) overview.render(sync.days, today)
  }
  sync.refresh()
}
function route() {
  const statistics = location.hash === '#stats'
  if (editor.classList.contains('open')) closeEditor()
  $('#journal').hidden = statistics
  $('#overview').hidden = !statistics
  document.title = '练笺 RepNote · ' + (statistics ? '训练统计' : '训练日历')
  for (const link of document.querySelectorAll('.page-nav a')) {
    if (link.hash === (statistics ? '#stats' : '#log')) link.setAttribute('aria-current', 'page')
    else link.removeAttribute('aria-current')
  }
  if (statistics) {
    flush()
    overview.render(sync.days, today)
  }
}
window.addEventListener('hashchange', route)
window.addEventListener('online', refresh)
window.addEventListener('pagehide', flush)
document.addEventListener('visibilitychange', () => document.hidden ? flush() : refresh())
setInterval(refresh, 30000)
drawCalendar()
loadEntry()
route()
refresh()
