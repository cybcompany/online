import { emptyDay, fullDay, tentativeDay, slotsPerDay, slotStatus, slotTime } from './planner-slots.js'

export function mountDayEditor(dialog, onApply) {
  const heading = dialog.querySelector('#day-heading')
  const scroller = dialog.querySelector('.day-scroll')
  const timeline = dialog.querySelector('.day-timeline')
  const summary = dialog.querySelector('#day-selection')
  const modes = [...dialog.querySelectorAll('[name="day-mode"]')]
  const labels = Object.fromEntries(modes.map(input => [input.value, input.nextElementSibling.textContent]))
  timeline.innerHTML = Array.from({ length: 24 }, (_, hour) => `
    <div class="day-hour">
      <span aria-hidden="true">${slotTime(hour * 4)}</span>
      <div class="day-hour-slots">${Array.from({ length: 4 }, (_, quarter) => {
        const index = hour * 4 + quarter
        return `<button type="button" data-slot="${index}" tabindex="-1"></button>`
      }).join('')}</div>
    </div>`).join('')

  const cells = [...timeline.querySelectorAll('[data-slot]')]
  let draft = emptyDay
  let original = emptyDay
  let edited = false
  let active = 0
  let drag
  let frame
  let trigger

  const mode = () => modes.find(input => input.checked).value
  function paint(start, end, value) {
    const base = !edited && value === '0' ? original : draft
    return base.slice(0, start) + value.repeat(end - start) + base.slice(end)
  }
  const spanLabel = (start, end) => `${slotTime(start)}–${slotTime(end)}`

  function render() {
    const start = drag ? Math.min(drag.start, drag.end) : 0
    const end = drag ? Math.max(drag.start, drag.end) + 1 : 0
    const slots = drag ? paint(start, end, drag.value) : draft
    const ranges = []
    for (let index = 0; index < slotsPerDay; index++) {
      const value = slots[index]
      const cell = cells[index]
      const startsRange = value !== '0' && value !== slots[index - 1]
      if (startsRange) {
        let last = index + 1
        while (slots[last] === value) last++
        ranges.push(`${spanLabel(index, last)} (${labels[value]})`)
      }
      cell.dataset.status = slotStatus[value]
      cell.toggleAttribute('data-preview', Boolean(drag && index >= start && index < end))
      cell.tabIndex = index === active ? 0 : -1
      cell.setAttribute('aria-label', `${spanLabel(index, index + 1)}, ${value === '0' ? 'Не відмічено' : labels[value]}`)
      cell.textContent = startsRange ? slotTime(index) : ''
    }
    summary.textContent = drag
      ? `${spanLabel(start, end)} · ${labels[drag.value]}`
      : ranges.join(' · ') || (!edited && original !== emptyDay
        ? 'Без уточнення часу враховується весь день.'
        : 'Час ще не відмічено')
  }

  function slotAt(y) {
    const { top, height } = timeline.getBoundingClientRect()
    return Math.max(0, Math.min(slotsPerDay - 1, Math.floor((y - top) * slotsPerDay / height)))
  }

  function followPointer() {
    const { top, bottom } = scroller.getBoundingClientRect()
    const edge = 38
    const speed = drag.y < top + edge ? -(top + edge - drag.y) / 3
      : drag.y > bottom - edge ? (drag.y - bottom + edge) / 3 : 0
    scroller.scrollTop += Math.max(-22, Math.min(22, speed))
    const next = slotAt(drag.y)
    if (next !== drag.end) {
      drag.end = next
      render()
    }
    frame = requestAnimationFrame(followPointer)
  }

  function finishDrag(commit) {
    if (!drag) return
    if (commit) {
      const start = Math.min(drag.start, drag.end)
      const end = Math.max(drag.start, drag.end) + 1
      draft = paint(start, end, drag.value)
      edited = true
    }
    drag = undefined
    cancelAnimationFrame(frame)
    render()
  }

  timeline.addEventListener('pointerdown', event => {
    const cell = event.target.closest('[data-slot]')
    if (!cell || !event.isPrimary || event.button !== 0 || drag) return
    event.preventDefault()
    active = Number(cell.dataset.slot)
    drag = { pointer: event.pointerId, start: active, end: active, y: event.clientY, value: mode() }
    timeline.setPointerCapture(event.pointerId)
    render()
    frame = requestAnimationFrame(followPointer)
  })
  timeline.addEventListener('pointermove', event => {
    if (event.pointerId === drag?.pointer) drag.y = event.clientY
  })
  timeline.addEventListener('pointerup', event => {
    if (event.pointerId !== drag?.pointer) return
    drag.end = slotAt(event.clientY)
    finishDrag(true)
  })
  timeline.addEventListener('lostpointercapture', event => {
    if (event.pointerId === drag?.pointer) finishDrag(false)
  })
  timeline.addEventListener('click', event => {
    const cell = event.target.closest('[data-slot]')
    if (!cell || event.detail !== 0) return
    active = Number(cell.dataset.slot)
    draft = paint(active, active + 1, mode())
    edited = true
    render()
  })
  timeline.addEventListener('keydown', event => {
    if (!event.target.matches('[data-slot]') || !['ArrowUp', 'ArrowDown'].includes(event.key)) return
    event.preventDefault()
    const current = Number(event.target.dataset.slot)
    active = Math.max(0, Math.min(slotsPerDay - 1, current + (event.key === 'ArrowUp' ? -1 : 1)))
    if (event.shiftKey) {
      draft = paint(Math.min(current, active), Math.max(current, active) + 1, mode())
      edited = true
    }
    render()
    cells[active].focus()
  })

  dialog.querySelector('[data-day-cancel]').addEventListener('click', () => dialog.close())
  dialog.querySelector('[data-day-apply]').addEventListener('click', () => {
    onApply(edited ? draft : original)
    dialog.close()
  })
  dialog.addEventListener('close', () => {
    finishDrag(false)
    trigger?.()?.focus({ preventScroll: true })
  })

  return (dateLabel, slots, restoreFocus) => {
    heading.textContent = dateLabel
    original = slots
    draft = slots === fullDay || slots === tentativeDay ? emptyDay : slots
    edited = false
    active = Math.max(0, draft.search(/[12]/))
    if (draft === emptyDay) active = 32
    modes.find(input => input.value === '1').checked = true
    trigger = restoreFocus
    render()
    dialog.showModal()
    scroller.scrollTop = cells[active].getBoundingClientRect().top - timeline.getBoundingClientRect().top
  }
}
