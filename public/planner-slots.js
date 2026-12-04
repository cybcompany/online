export const slotsPerDay = 96
export const emptyDay = '0'.repeat(slotsPerDay)
export const fullDay = '1'.repeat(slotsPerDay)
export const tentativeDay = '2'.repeat(slotsPerDay)
export const slotStatus = ['no', 'yes', 'maybe']

export function slotTime(index) {
  const minutes = index * 15
  const hour = String(Math.floor(minutes / 60)).padStart(2, '0')
  return hour + ':' + String(minutes % 60).padStart(2, '0')
}

export function voteDays(vote) {
  if (vote?.slots) return vote.slots
  const days = {}
  for (const [key, status] of Object.entries(vote?.choices ?? {})) {
    if (status !== 'yes' && status !== 'maybe') continue
    if (/^\d{4}-\d{2}-\d{2}$/.test(key)) {
      days[key] = status === 'yes' ? fullDay : tentativeDay
      continue
    }
    if (!/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d$/.test(key)) continue
    const date = key.slice(0, 10)
    const index = Math.floor((Number(key.slice(11, 13)) * 60 + Number(key.slice(14))) / 15)
    const day = days[date] ?? emptyDay
    const next = String(slotStatus.indexOf(status))
    if (day[index] !== '1') days[date] = day.slice(0, index) + next + day.slice(index + 1)
  }
  return days
}

export function dayRangeLabel(start, end) {
  return start === 0 && end === slotsPerDay ? 'Весь день' : `${slotTime(start)}–${slotTime(end)}`
}
