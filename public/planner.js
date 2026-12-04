import { emptyDay, fullDay, tentativeDay, slotsPerDay, slotStatus, dayRangeLabel, voteDays } from './planner-slots.js'
import { mountDayEditor } from './planner-day.js'

const main = document.querySelector('#planner')
const error = document.querySelector('#error')
const id = new URLSearchParams(location.search).get('event')
const statuses = [['yes', 'Можу'], ['maybe', 'Небажано'], ['no', 'Не можу']]
const formatter = new Intl.DateTimeFormat('uk-UA', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
const formatDate = date => formatter.format(new Date(date + 'T00:00:00Z'))
const todayInKyiv = () => {
  const parts = new Intl.DateTimeFormat('uk-UA', {
    timeZone: 'Europe/Kyiv', year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts()
  const { year, month, day } = Object.fromEntries(parts.map(({ type, value }) => [type, value]))
  return `${year}-${month}-${day}`
}
const escape = value => String(value).replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[char])
const storageKey = eventId => 'planner:' + eventId
let token = id ? localStorage.getItem(storageKey(id)) : null

async function api(body) {
  if (id === '') throw Object.assign(new Error('Посилання на подію неповне.'), { status: 404 })
  const response = await fetch('/api/planner' + (id ? '/' + encodeURIComponent(id) : ''), {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: token }) },
    body: body ? JSON.stringify(body) : undefined
  })
  const data = await response.json()
  if (!response.ok) throw Object.assign(new Error(data.message), { status: response.status })
  return data
}

async function run(button, work) {
  button.disabled = true
  error.textContent = ''
  try { await work() } catch (problem) { error.textContent = problem.message }
  finally { button.disabled = false }
}

const monthFormatter = new Intl.DateTimeFormat('uk-UA', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const weekdays = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд']
const statusLabels = Object.fromEntries(statuses)
const statusMarks = { yes: '✓', maybe: '~', no: '−' }
const clockIcon = '<span class="clock-icon" aria-hidden="true"></span>'

function mountCalendar(element, initialMonth, getDay, onSelect, { onOpen } = {}) {
  let month = initialMonth
  let lastTap
  element.toggleAttribute('data-paint', Boolean(onOpen))
  element.innerHTML = `
    <div class="calendar-head">
      <button type="button" class="quiet calendar-arrow" data-step="-1" aria-label="Попередній місяць">‹</button>
      <h3 class="calendar-month" aria-live="polite"></h3>
      <button type="button" class="quiet calendar-arrow" data-step="1" aria-label="Наступний місяць">›</button>
    </div>
    <div class="calendar-grid calendar-weekdays" aria-hidden="true">${weekdays.map(day => `<span>${day}</span>`).join('')}</div>
    <div class="calendar-grid calendar-days"></div>`
  const title = element.querySelector('.calendar-month')
  const days = element.querySelector('.calendar-days')
  const previous = element.querySelector('[data-step="-1"]')
  const next = element.querySelector('[data-step="1"]')

  function render() {
    const first = new Date(month + '-01T00:00:00Z')
    title.textContent = monthFormatter.format(first)
    previous.setAttribute('aria-disabled', String(month === '0000-01'))
    next.setAttribute('aria-disabled', String(month === '9999-12'))
    const offset = (first.getUTCDay() + 6) % 7
    const end = new Date(first)
    end.setUTCMonth(end.getUTCMonth() + 1, 0)
    const cells = Array.from({ length: 42 }, (_, index) => {
      const day = index - offset + 1
      if (day < 1 || day > end.getUTCDate()) return '<span aria-hidden="true"></span>'
      const date = month + '-' + String(day).padStart(2, '0')
      const { selected, current, status, summary } = getDay(date)
      const label = formatDate(date) + (summary
        ? statuses.map(([key, name]) => `, ${name}: ${summary[key]}`).join('')
        : ', ' + statusLabels[status ?? 'no'])
      const total = summary ? summary.yes + summary.maybe + summary.no : 0
      return `<button type="button" class="calendar-day ${status ? 'status-' + status : ''}" data-day="${date}"
        ${current ? 'data-current' : ''} ${summary?.yes ? `data-score="${summary.yes === total ? 'all' : 'some'}"` : ''}
        aria-label="${label}" ${selected === undefined ? '' : `aria-pressed="${selected}"`}>
        <span>${day}</span>${status ? `<small aria-hidden="true">${statusMarks[status]}</small>` : ''}
        ${total ? `<b class="calendar-count" aria-hidden="true">${summary.yes}/${total}</b>
          <span class="calendar-bar" aria-hidden="true">${statuses.map(([key]) => `<i class="status-${key}" style="flex:${summary[key]}"></i>`).join('')}</span>` : ''}
      </button>`
    })
    const focusedDay = days.contains(document.activeElement) ? document.activeElement.dataset.day : null
    days.setAttribute('aria-label', title.textContent)
    days.innerHTML = cells.join('')
    if (focusedDay) days.querySelector(`[data-day="${focusedDay}"]`)?.focus({ preventScroll: true })
  }

  element.addEventListener('click', event => {
    const button = event.target.closest('button')
    if (!button || button.getAttribute('aria-disabled') === 'true') return
    if (button.dataset.step) {
      lastTap = undefined
      const date = new Date(month + '-01T00:00:00Z')
      date.setUTCMonth(date.getUTCMonth() + Number(button.dataset.step))
      month = date.toISOString().slice(0, 7)
      render()
    } else if (button.dataset.day && (!onOpen || event.detail === 0)) {
      lastTap = undefined
      onSelect([button.dataset.day], button.dataset.day)
      render()
      days.querySelector(`[data-day="${button.dataset.day}"]`).focus()
    }
  })
  if (onOpen) {
    let gesture
    days.addEventListener('pointerdown', event => {
      const button = event.target.closest('[data-day]')
      if (gesture || !event.isPrimary || event.button !== 0 || !button || button.matches(':disabled')) return
      event.preventDefault()
      gesture = { pointer: event.pointerId, date: button.dataset.day, moved: false }
      days.setPointerCapture(event.pointerId)
    })
    days.addEventListener('pointermove', event => {
      if (event.pointerId !== gesture?.pointer) return
      const button = document.elementFromPoint(event.clientX, event.clientY)?.closest('[data-day]')
      if (!button || !days.contains(button) || button.dataset.day === gesture.date) return
      const date = button.dataset.day
      const [first, last] = [gesture.date, date].sort()
      const range = [...days.querySelectorAll('[data-day]')].map(cell => cell.dataset.day)
        .filter(day => day >= first && day <= last)
      gesture.date = date
      gesture.moved = true
      lastTap = undefined
      onSelect(range, date)
      render()
    })
    days.addEventListener('pointerup', event => {
      if (event.pointerId !== gesture?.pointer) return
      const { date, moved } = gesture
      gesture = undefined
      if (!moved) {
        const target = document.elementFromPoint(event.clientX, event.clientY)?.closest('[data-day]')
        if (target?.dataset.day !== date || !days.contains(target)) return
        if (lastTap?.date === date && lastTap.type === event.pointerType && event.timeStamp - lastTap.at < 360) {
          lastTap.undo?.()
          lastTap = undefined
          onOpen(date)
          return
        }
        lastTap = { date, type: event.pointerType, at: event.timeStamp, undo: onSelect([date], date) }
        render()
      }
      days.querySelector(`[data-day="${date}"]`)?.focus({ preventScroll: true })
    })
    days.addEventListener('lostpointercapture', event => {
      if (event.pointerId === gesture?.pointer) gesture = undefined
    })
  }
  render()
  return render
}

function renderCreate() {
  main.innerHTML = `
    <section class="hero"><h1>Планувальник</h1><p>Збери доступність друзів за посиланням. Подія доступна 3 доби.</p></section>
    <section class="card">
      <h2>Створити подію</h2>
      <form id="create-event">
        <label for="title">Назва події</label>
        <input id="title" name="title" maxlength="100" required placeholder="Наприклад, вечеря з друзями">
        <button type="submit">Створити подію</button>
      </form>
    </section>`
  const form = document.querySelector('#create-event')
  form.addEventListener('submit', event => {
    event.preventDefault()
    run(event.submitter, async () => {
      const fields = new FormData(form)
      const created = await api({ title: fields.get('title') })
      localStorage.setItem(storageKey(created.id), created.token)
      location.assign('/planner?event=' + created.id)
    })
  })
}

function mountResults(initialData) {
  const calendar = document.querySelector('#results-calendar')
  const details = document.querySelector('#results-details')
  const count = document.querySelector('#response-count')
  let participants = initialData.participants
  let snapshots = []
  let selectedDate
  const cache = new Map()

  function timedPeriods(date) {
    if (cache.has(date)) return cache.get(date)
    const days = snapshots.map(days => days[date] ?? emptyDay)
    const periods = []
    if (days.some(day => day !== emptyDay)) {
      for (let index = 0; index < slotsPerDay; index++) {
        const statuses = days.map(day => day[index]).join('')
        if (!/[12]/.test(statuses)) continue
        const previous = periods.at(-1)
        if (previous?.end === index && previous.statuses === statuses) {
          previous.end++
        } else {
          const counts = { yes: 0, maybe: 0, no: 0 }
          for (const status of statuses) counts[slotStatus[status]]++
          periods.push({ start: index, end: index + 1, statuses, counts })
        }
      }
    }
    cache.set(date, periods)
    return periods
  }

  function groupsFor(period) {
    const groups = { yes: [], maybe: [], no: [] }
    for (const [index, person] of participants.entries()) {
      const status = slotStatus[period.statuses[index]]
      groups[status].push(person.name)
    }
    return groups
  }

  function renderGroups(groups) {
    return `<div class="result-groups">
      ${statuses.map(([key, label]) => `<section class="result-group status-${key}">
        <h4>${label} <span>${groups[key].length}</span></h4>
        ${groups[key].length ? `<ul>${groups[key].map(name => `<li>${escape(name)}</li>`).join('')}</ul>` : ''}
      </section>`).join('')}
    </div>`
  }

  function renderDetails() {
    if (!participants.length) {
      details.innerHTML = '<p>Поки що ніхто не зберіг доступність.</p>'
      return
    }
    if (!selectedDate) {
      details.innerHTML = ''
      return
    }
    const periods = timedPeriods(selectedDate)
    details.innerHTML = `<h3>${formatDate(selectedDate)}</h3>` + (periods.length
      ? periods.map(period => `<details class="time-result">
          <summary><strong class="clock-label">${clockIcon}${dayRangeLabel(period.start, period.end)}</strong>
            <span>${period.counts.yes}/${participants.length} можуть · ${period.counts.maybe} небажано</span></summary>
          ${renderGroups(groupsFor(period))}
        </details>`).join('')
      : '<p>На цей день ще немає доступних інтервалів.</p>')
  }

  const refreshCalendar = mountCalendar(calendar, todayInKyiv().slice(0, 7), date => {
    const summary = timedPeriods(date).reduce((best, { counts }) => {
      const moreYes = counts.yes - best.yes
      return moreYes > 0 || (moreYes === 0 && counts.maybe > best.maybe) ? counts : best
    }, { yes: 0, maybe: 0, no: 0 })
    return { summary, selected: selectedDate === date }
  }, ([date]) => {
    selectedDate = date
    renderDetails()
  })

  return data => {
    participants = data.participants
    snapshots = participants.map(voteDays)
    cache.clear()
    count.textContent = 'Відповідей: ' + participants.length
    refreshCalendar()
    renderDetails()
  }
}

function mountAvailability(calendar, choices, onChange) {
  const options = document.querySelector('#day-options')
  const title = document.querySelector('#selected-day')
  const availability = document.querySelector('#selected-availability')
  const edit = document.querySelector('#edit-day')
  const editLabel = edit.querySelector('.edit-day-label')
  const dateMode = document.querySelector('#vote').elements['date-mode']
  const dateModes = { yes: fullDay, maybe: tentativeDay, no: emptyDay }
  let selectedDate = [...choices.keys()].sort()[0]

  function renderOptions() {
    options.hidden = !selectedDate
    if (!selectedDate) return
    const day = choices.get(selectedDate)
    const allDay = day === fullDay || day === tentativeDay
    title.textContent = formatDate(selectedDate)
    editLabel.textContent = allDay || !day ? 'Уточнити час' : 'Змінити час'
    if (!day || allDay) {
      availability.textContent = day ? statusLabels[day === fullDay ? 'yes' : 'maybe'] + ' весь день' : statusLabels.no
      return
    }
    const ranges = []
    for (let start = 0; start < slotsPerDay;) {
      const status = day[start]
      let end = start + 1
      while (day[end] === status) end++
      if (status !== '0') ranges.push(`${statusLabels[slotStatus[status]]} ${dayRangeLabel(start, end)}`)
      start = end
    }
    availability.textContent = ranges.join(' · ')
  }

  function updateDay(date, day) {
    if (day === emptyDay) choices.delete(date)
    else choices.set(date, day)
  }

  const openDay = mountDayEditor(document.querySelector('#day-editor'), day => {
    if ((choices.get(selectedDate) ?? emptyDay) === day) return
    updateDay(selectedDate, day)
    refreshCalendar()
    renderOptions()
    onChange()
  })

  function editDate(date, restoreFocus) {
    selectedDate = date
    refreshCalendar()
    renderOptions()
    const day = choices.get(date) ?? emptyDay
    openDay(formatDate(date), day, restoreFocus)
  }

  const month = (selectedDate ?? todayInKyiv()).slice(0, 7)
  const refreshCalendar = mountCalendar(calendar, month, date => {
    const day = choices.get(date)
    return {
      current: date === selectedDate, selected: Boolean(day),
      status: day?.includes('1') ? 'yes' : day?.includes('2') ? 'maybe' : undefined
    }
  }, (dates, date) => {
    selectedDate = date
    const previous = choices.get(date) ?? emptyDay
    const next = dateModes[dateMode.value]
    const changed = dates.filter(day => (choices.get(day) ?? emptyDay) !== next)
    for (const day of changed) updateDay(day, next)
    if (changed.length) onChange()
    renderOptions()
    return () => updateDay(date, previous)
  }, { onOpen: date => editDate(date, () => calendar.querySelector(`[data-day="${date}"]`)) })
  renderOptions()
  edit.addEventListener('click', () => editDate(selectedDate, () => edit))

}

function renderEvent(data) {
  main.innerHTML = `
    <section class="hero">
      <p class="kicker">${data.isHost ? 'Ти організатор' : 'Опитування про зустріч'}</p>
      <h1>${escape(data.title)}</h1>
      <p>Подія доступна до ${new Intl.DateTimeFormat('uk-UA', { dateStyle: 'medium', timeStyle: 'short' }).format(data.expiresAt)}.</p>
    </section>
    ${data.isHost ? `<section class="card"><h2>Запросити друзів</h2><div class="planner-row">
      <input id="invite-link" aria-label="Посилання на подію" readonly>
      <button class="quiet" id="copy-link">Скопіювати</button>
    </div></section>` : ''}
    <section class="card">
      <h2>Твоя відповідь</h2>
      <form id="vote">
        <label for="name">Твоє ім’я</label>
        <input id="name" name="name" maxlength="50" autocomplete="given-name" required value="${escape(data.ownVote?.name ?? '')}">
        <fieldset class="calendar-vote">
          <legend>Доступність</legend>
          <p class="planner-hint">Обери статус і відміть дні. Щоб уточнити години, натисни «Уточнити час» або двічі натисни на дату.</p>
          <div class="availability-options date-modes" role="group" aria-label="Статус для днів">
            ${statuses.map(([value, label]) => `<label class="status-${value}">
              <input type="radio" name="date-mode" value="${value}" ${value === 'yes' ? 'checked' : ''}>
              <span>${label}</span>
            </label>`).join('')}
          </div>
          <div id="vote-calendar" class="planner-calendar" role="group" aria-label="Календар доступності"></div>
          <section id="day-options" class="day-options" aria-labelledby="selected-day" hidden>
            <div>
              <h3 id="selected-day"></h3>
              <p id="selected-availability" aria-live="polite"></p>
            </div>
            <button type="button" id="edit-day" class="quiet clock-label" aria-haspopup="dialog" aria-controls="day-editor">
              ${clockIcon}<span class="edit-day-label">Уточнити час</span>
            </button>
          </section>
          <dialog id="day-editor" class="day-dialog" aria-labelledby="day-heading" aria-describedby="day-hint">
            <div class="day-dialog-head">
              <div><h3 class="clock-label">${clockIcon}<span id="day-heading"></span></h3><p id="day-hint">Проведи по шкалі. Щоб прокрутити, гортай по колонці годин. Час за Києвом.</p></div>
              <button type="button" class="quiet" data-day-cancel aria-label="Закрити без змін" autofocus>×</button>
            </div>
            <div class="availability-options" role="group" aria-label="Режим виділення">
              ${[['1', 'yes', 'Можу'], ['2', 'maybe', 'Небажано'], ['0', 'no', 'Не можу']].map(([value, status, label]) => `
                <label class="status-${status}">
                  <input type="radio" name="day-mode" value="${value}" ${value === '1' ? 'checked' : ''}>
                  <span>${label}</span>
                </label>`).join('')}
            </div>
            <div class="day-scroll">
              <div class="day-timeline" role="group" aria-label="Шкала дня з кроком 15 хвилин"></div>
              <div class="day-end" aria-hidden="true">24:00</div>
            </div>
            <div class="clock-label day-selection-line">${clockIcon}<p id="day-selection" class="day-selection" aria-live="polite"></p></div>
            <button type="button" data-day-apply>Готово</button>
          </dialog>
        </fieldset>
        <button type="submit">${data.ownVote ? 'Оновити відповідь' : 'Зберегти відповідь'}</button>
        <output id="saved" aria-live="polite"></output>
      </form>
    </section>
    <section class="card">
      <div class="results-head"><div><h2>Підсумки</h2><p id="response-count" aria-live="polite"></p></div>
      <button class="quiet" id="refresh-results">Оновити підсумки</button></div>
      <p class="result-hint">Число в клітинці показує, скільки учасників можуть зустрітися одночасно. Натисни на день, щоб побачити спільний час за Києвом.</p>
      <div class="results-legend" aria-label="Кольори відповідей">
        ${statuses.map(([key, label]) => `<span class="status-${key}">${label}</span>`).join('')}
      </div>
      <div id="results-calendar" class="planner-calendar results-calendar" role="group" aria-label="Календар результатів"></div>
      <div id="results-details" class="results-details" aria-live="polite"></div>
    </section>`
  if (data.isHost) {
    const link = document.querySelector('#invite-link')
    link.value = new URL('/planner?event=' + id, location.origin).href
    link.addEventListener('click', () => link.select())
    document.querySelector('#copy-link').addEventListener('click', event => {
      const button = event.currentTarget
      run(button, async () => {
        await navigator.clipboard.writeText(link.value)
        button.textContent = 'Скопійовано'
      })
    })
  }
  const renderResults = mountResults(data)
  renderResults(data)

  const voteForm = document.querySelector('#vote')
  const refreshButton = document.querySelector('#refresh-results')
  const saved = document.querySelector('#saved')
  const availability = voteForm.querySelector('.calendar-vote')
  const choices = new Map(Object.entries(voteDays(data.ownVote)))
  mountAvailability(document.querySelector('#vote-calendar'), choices, () => { saved.textContent = '' })
  voteForm.elements.name.addEventListener('input', () => { saved.textContent = '' })
  voteForm.addEventListener('submit', event => {
    event.preventDefault()
    if (refreshButton.disabled) return
    if (voteForm.querySelector('dialog[open]')) return
    const button = event.submitter
    run(button, async () => {
      saved.textContent = ''
      if (!token) {
        token = crypto.randomUUID()
        localStorage.setItem(storageKey(id), token)
      }
      const fields = new FormData(voteForm)
      availability.disabled = true
      refreshButton.disabled = true
      try {
        const updated = await api({
          name: fields.get('name'), slots: Object.fromEntries(choices)
        })
        renderResults(updated)
        button.textContent = 'Оновити відповідь'
        saved.textContent = 'Відповідь збережено.'
      } finally {
        availability.disabled = false
        refreshButton.disabled = false
      }
    })
  })
  refreshButton.addEventListener('click', () => {
    const submit = voteForm.querySelector('button[type="submit"]')
    run(refreshButton, async () => {
      submit.disabled = true
      try { renderResults(await api()) }
      finally { submit.disabled = false }
    })
  })
}

if (id === null) {
  renderCreate()
} else {
  api().then(renderEvent).catch(problem => {
    main.innerHTML = `<section class="hero"><h1>${problem.status === 404 ? 'Подія недоступна' : 'Не вдалося відкрити подію'}</h1>
      <p>${escape(problem.message)}</p><a class="header-link" href="/planner">До планувальника</a></section>`
  })
}
