const main = document.querySelector('#planner')
const error = document.querySelector('#error')
const id = new URLSearchParams(location.search).get('event')
const statuses = [['yes', 'Можу'], ['maybe', 'Небажано'], ['no', 'Не можу']]
const formatter = new Intl.DateTimeFormat('uk-UA', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
const formatDate = date => formatter.format(new Date(date + 'T00:00:00Z'))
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

function mountCalendar(element, initialMonth, getDay, onSelect, { paint = false } = {}) {
  let month = initialMonth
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
      const { selected, status, summary } = getDay(date)
      const label = formatDate(date) + (summary
        ? statuses.map(([key, name]) => `, ${name}: ${summary[key]}`).join('')
        : ', ' + statusLabels[status ?? 'no'])
      const total = summary ? summary.yes + summary.maybe + summary.no : 0
      return `<button type="button" class="calendar-day ${status ? 'status-' + status : ''}" data-day="${date}"
        ${summary?.yes ? `data-score="${summary.yes === total ? 'all' : 'some'}"` : ''}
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
      const date = new Date(month + '-01T00:00:00Z')
      date.setUTCMonth(date.getUTCMonth() + Number(button.dataset.step))
      month = date.toISOString().slice(0, 7)
      render()
    } else if (button.dataset.day && (!paint || event.detail === 0)) {
      onSelect([button.dataset.day])
      render()
      days.querySelector(`[data-day="${button.dataset.day}"]`).focus()
    }
  })
  if (paint) {
    let pointer
    let lastDate
    days.addEventListener('pointerdown', event => {
      const button = event.target.closest('[data-day]')
      if (!event.isPrimary || event.button !== 0 || !button || button.disabled) return
      event.preventDefault()
      pointer = event.pointerId
      lastDate = button.dataset.day
      days.setPointerCapture(pointer)
      onSelect([lastDate])
      render()
      days.querySelector(`[data-day="${lastDate}"]`).focus({ preventScroll: true })
    })
    days.addEventListener('pointermove', event => {
      if (event.pointerId !== pointer) return
      const button = document.elementFromPoint(event.clientX, event.clientY)?.closest('[data-day]')
      if (!button || !days.contains(button) || button.dataset.day === lastDate) return
      const date = button.dataset.day
      const [first, last] = [lastDate, date].sort()
      const range = [...days.querySelectorAll('[data-day]')].map(cell => cell.dataset.day)
        .filter(day => day >= first && day <= last)
      lastDate = date
      onSelect(range)
      render()
    })
    days.addEventListener('lostpointercapture', event => {
      if (event.pointerId === pointer) pointer = undefined
    })
  }
  render()
  return render
}

function currentMonth() {
  const now = new Date()
  return now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0')
}

function renderCreate() {
  main.innerHTML = `
    <section class="hero"><h1>Планувальник</h1><p>Запропонуй дати й поділися посиланням із друзями. Подія доступна 3 доби.</p></section>
    <section class="card">
      <h2>Створити подію</h2>
      <form id="create-event">
        <label for="title">Назва події</label>
        <input id="title" name="title" maxlength="100" required placeholder="Наприклад, вечеря з друзями">
        <button type="submit">Створити подію</button>
      </form>
    </section>`
  document.querySelector('#create-event').addEventListener('submit', event => {
    event.preventDefault()
    run(event.submitter, async () => {
      const title = event.target.elements.title.value
      const created = await api({ title })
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
  let selectedDate

  function groupsFor(date) {
    const groups = { yes: [], maybe: [], no: [] }
    for (const person of participants) groups[person.choices[date] ?? 'no'].push(person.name)
    return groups
  }

  function renderDetails() {
    if (!participants.length) {
      details.innerHTML = '<p>Поки що ніхто не зберіг доступність.</p>'
      return
    }
    if (!selectedDate) {
      details.innerHTML = '<p>Натисни на день, щоб побачити відповіді за іменами.</p>'
      return
    }
    const groups = groupsFor(selectedDate)
    details.innerHTML = `<h3>${formatDate(selectedDate)}</h3><div class="result-groups">
      ${statuses.map(([key, label]) => `<section class="result-group status-${key}">
        <h4>${label} <span>${groups[key].length}</span></h4>
        ${groups[key].length ? `<ul>${groups[key].map(name => `<li>${escape(name)}</li>`).join('')}</ul>` : ''}
      </section>`).join('')}
    </div>`
  }

  const refreshCalendar = mountCalendar(calendar, currentMonth(), date => {
    const groups = groupsFor(date)
    const summary = Object.fromEntries(statuses.map(([key]) => [key, groups[key].length]))
    return { summary, selected: selectedDate === date }
  }, ([date]) => {
    selectedDate = date
    renderDetails()
  })

  return data => {
    participants = data.participants
    count.textContent = 'Відповідей: ' + participants.length
    refreshCalendar()
    renderDetails()
  }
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
          <p class="planner-hint">Вибери статус і проведи по датах пальцем або мишею. Можна також натискати на окремі дні. Пропущені дати зарахуються як «Не можу».</p>
          <div class="availability-options">${statuses.map(([key, label]) => `
            <label class="status-${key}">
              <input type="radio" name="status" value="${key}" ${key === 'yes' ? 'checked' : ''}>
              <span>${statusMarks[key]} ${label}</span>
            </label>`).join('')}</div>
          <div id="vote-calendar" class="planner-calendar" role="group" aria-label="Календар доступності"></div>
        </fieldset>
        <button type="submit">${data.ownVote ? 'Оновити відповідь' : 'Зберегти відповідь'}</button>
        <output id="saved" aria-live="polite"></output>
      </form>
    </section>
    <section class="card">
      <div class="results-head"><div><h2>Підсумки</h2><p id="response-count" aria-live="polite"></p></div>
      <button class="quiet" id="refresh-results">Оновити підсумки</button></div>
      <p class="result-hint">Число в клітинці показує, скільки учасників можуть. Натисни на день, щоб побачити імена.</p>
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
  const choices = new Map(Object.entries(data.ownVote?.choices ?? {}))
  mountCalendar(document.querySelector('#vote-calendar'), currentMonth(), date => ({
    status: choices.get(date)
  }), dates => {
    const status = voteForm.elements.status.value
    for (const date of dates) {
      if (status === 'no') choices.delete(date)
      else choices.set(date, status)
    }
    saved.textContent = ''
  }, { paint: true })
  voteForm.addEventListener('input', () => { saved.textContent = '' })
  voteForm.addEventListener('submit', event => {
    event.preventDefault()
    if (refreshButton.disabled) return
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
        renderResults(await api({ name: fields.get('name'), choices: Object.fromEntries(choices) }))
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
