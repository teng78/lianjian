const emptyRow = () => ({ name: '', weight: '', sets: '', reps: '' })
const maxRows = 200

export function createExerciseEditor(onChange) {
  const rows = document.querySelector('#rows')
  const add = document.querySelector('#add-action')
  const template = document.querySelector('#exercise-row')
  let entries = []

  function updateRows() {
    add.disabled = entries.length >= maxRows
    add.title = add.disabled ? '每天最多记录 200 个动作' : ''
    Array.from(rows.children).forEach((row, index) => {
      row.setAttribute('aria-label', '第 ' + (index + 1) + ' 个动作')
    })
  }

  function append(entry) {
    const row = template.content.firstElementChild.cloneNode(true)
    row.setAttribute('role', 'group')
    for (const input of row.querySelectorAll('input')) {
      input.value = entry[input.name]
      input.enterKeyHint = 'next'
    }
    rows.append(row)
    return row
  }

  function renderRows(exercises = []) {
    entries = exercises.length ? exercises.slice() : [emptyRow()]
    rows.replaceChildren()
    entries.forEach(append)
    updateRows()
  }

  function commit(input) {
    const index = Array.prototype.indexOf.call(rows.children, input.parentElement)
    if (index < 0) return
    const key = input.name
    const previous = entries[index][key]
    input.setCustomValidity('')
    if (key !== 'name') {
      // Validate the whole value. Stripping non-digits could turn a pasted -2.5 into 25.
      const decimal = key === 'weight'
      const pattern = decimal ? /^\d{0,6}(?:\.\d{0,3})?$/ : /^\d{0,6}$/
      if (!pattern.test(input.value)) {
        input.value = previous
        input.setCustomValidity(decimal
          ? '请输入非负重量，整数最多 6 位，小数最多 3 位。'
          : '请输入不超过 6 位的非负整数。')
        input.reportValidity()
        return
      }
    }
    if (input.value === previous) return
    entries[index] = { ...entries[index], [key]: input.value }
    onChange(entries.slice())
  }

  rows.addEventListener('input', event => {
    if (!event.isComposing) commit(event.target)
  })
  rows.addEventListener('compositionend', event => commit(event.target))
  rows.addEventListener('focusout', event => event.target.setCustomValidity(''))
  rows.addEventListener('keydown', event => {
    if (event.key !== 'Enter' || event.isComposing || !event.target.matches('input')) return
    event.preventDefault()
    const fields = Array.from(rows.querySelectorAll('input'))
    const next = fields[fields.indexOf(event.target) + 1] ?? document.querySelector('#note')
    next.focus()
  })

  add.addEventListener('click', () => {
    if (entries.length >= maxRows) return
    const entry = emptyRow()
    entries.push(entry)
    const row = append(entry)
    updateRows()
    onChange(entries.slice())
    row.querySelector('input').focus({ preventScroll: true })
    row.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  })

  rows.addEventListener('click', event => {
    const button = event.target.closest('[data-remove]')
    if (!button) return
    const row = button.closest('.exercise')
    const index = Array.prototype.indexOf.call(rows.children, row)
    const next = row.nextElementSibling ?? row.previousElementSibling
    entries.splice(index, 1)
    row.remove()
    const remaining = entries.slice()
    if (!remaining.length) renderRows()
    else updateRows()
    onChange(remaining)
    if (event.detail === 0) (next ?? rows.firstElementChild).querySelector('input').focus()
  })

  return renderRows
}
