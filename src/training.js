export function emptyDay() {
  return { parts: [], note: '', exercises: [] }
}

function asText(value) {
  if (typeof value === 'string') return value.trim()
  return Number.isFinite(value) ? String(value) : ''
}

export function hasTraining(day) {
  if (day?.rest === true) return false
  if (Array.isArray(day?.parts) && day.parts.some(part => typeof part === 'string' && part.trim())) {
    return true
  }
  return Array.isArray(day?.exercises) && day.exercises.some(row =>
    row && [row.name, row.weight, row.sets, row.reps].some(asText)
  )
}

export function isEmptyDay(day) {
  return day?.rest !== true && !hasTraining(day) && !asText(day?.note)
}

export function totalWeight(day) {
  if (day?.rest === true || !Array.isArray(day?.exercises)) return 0
  // Multiply and sum in whole grams. Even valid six-digit inputs can
  // exceed Number.MAX_SAFE_INTEGER when multiplied together.
  let grams = 0n
  for (const row of day.exercises) {
    const weight = asText(row?.weight)
    const sets = asText(row?.sets)
    const reps = asText(row?.reps)
    if (!/^(?:\d{1,6}(?:\.\d{0,3})?|\.\d{1,3})$/.test(weight)) continue
    if (!/^\d{1,6}$/.test(sets) || !/^\d{1,6}$/.test(reps)) continue
    const [kg, fraction = ''] = weight.split('.')
    grams += BigInt(kg + fraction.padEnd(3, '0')) * BigInt(sets) * BigInt(reps)
  }
  return Number(grams + 'e-3')
}
