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

function mountCalendar(element, initialMonth, getDay, onSelect, bounds = ['0000-01', '9999-12']) {
  let month = initialMonth
  const [firstMonth, lastMonth] = bounds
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
    previous.setAttribute('aria-disabled', String(month <= firstMonth))
    next.setAttribute('aria-disabled', String(month >= lastMonth))
    const offset = (first.getUTCDay() + 6) % 7
    const end = new Date(first)
    end.setUTCMonth(end.getUTCMonth() + 1, 0)
    const cells = Array.from({ length: 42 }, (_, index) => {
      const day = index - offset + 1
      if (day < 1 || day > end.getUTCDate()) return '<span aria-hidden="true"></span>'
      const date = month + '-' + String(day).padStart(2, '0')
      const state = getDay(date)
      if (!state) return `<span class="calendar-unavailable" aria-hidden="true">${day}</span>`
      const { selected, status } = state
      const label = formatDate(date) + (status ? ', ' + statusLabels[status] : '')
      return `<button type="button" class="calendar-day ${status ? 'status-' + status : ''}" data-day="${date}"
        aria-label="${label}" ${selected === undefined ? '' : `aria-pressed="${selected}"`}>
        <span>${day}</span>${status ? `<small aria-hidden="true">${statusMarks[status]}</small>` : ''}</button>`
    })
    days.setAttribute('aria-label', title.textContent)
    days.innerHTML = cells.join('')
  }

  element.addEventListener('click', event => {
    const button = event.target.closest('button')
    if (!button || button.getAttribute('aria-disabled') === 'true') return
    if (button.dataset.step) {
      const date = new Date(month + '-01T00:00:00Z')
      date.setUTCMonth(date.getUTCMonth() + Number(button.dataset.step))
      month = date.toISOString().slice(0, 7)
      render()
    } else if (button.dataset.day) {
      onSelect(button.dataset.day)
      render()
      days.querySelector(`[data-day="${button.dataset.day}"]`).focus()
    }
  })
  render()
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
        <h3 class="calendar-label">Запропоновані дати</h3>
        <p class="planner-hint">Натискай на дні в календарі, щоб вибрати або прибрати їх.</p>
        <div id="event-calendar" class="planner-calendar" role="group" aria-label="Календар запропонованих дат"></div>
        <p id="date-count" class="planner-hint" role="status">Вибрано 0 із 31</p>
        <button type="submit">Створити подію</button>
      </form>
    </section>`
  const dates = new Set()
  const calendar = document.querySelector('#event-calendar')
  const count = document.querySelector('#date-count')
  mountCalendar(calendar, currentMonth(), date => ({ selected: dates.has(date) }), date => {
    error.textContent = ''
    if (dates.has(date)) dates.delete(date)
    else if (dates.size < 31) dates.add(date)
    else error.textContent = 'Можна вибрати до 31 дати.'
    count.textContent = 'Вибрано ' + dates.size + ' із 31'
  })
  document.querySelector('#create-event').addEventListener('submit', event => {
    event.preventDefault()
    run(event.submitter, async () => {
      if (!dates.size) {
        calendar.querySelector('[data-day]').focus()
        throw new Error('Вибери хоча б один день у календарі.')
      }
      const title = event.target.elements.title.value
      const created = await api({ title, dates: [...dates] })
      localStorage.setItem(storageKey(created.id), created.token)
      location.assign('/planner?event=' + created.id)
    })
  })
}

function renderResults(data) {
  document.querySelector('#response-count').textContent = 'Відповідей: ' + data.responseCount
  document.querySelector('#results').innerHTML = data.results.map(result => `
    <li><span>${formatDate(result.date)}</span><div class="result-counts">
      ${statuses.map(([key, label]) => `<span class="status-${key}" aria-label="${label}: ${result[key]}">${label} <b>${result[key]}</b></span>`).join('')}
    </div></li>`).join('')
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
          <p class="planner-hint">Вибери статус, а потім натисни на потрібні дні. Пропущені дати зарахуються як «Не можу».</p>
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
      <ul id="results" class="planner-results"></ul>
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
  renderResults(data)

  const voteForm = document.querySelector('#vote')
  const refreshButton = document.querySelector('#refresh-results')
  const saved = document.querySelector('#saved')
  const availability = voteForm.querySelector('.calendar-vote')
  const choices = new Map(data.dates.map((date, index) => [date, data.ownVote?.choices[index] ?? 'no']))
  const firstMonth = data.dates[0].slice(0, 7)
  const lastMonth = data.dates.at(-1).slice(0, 7)
  mountCalendar(document.querySelector('#vote-calendar'), firstMonth, date => {
    if (choices.has(date)) return { status: choices.get(date) }
  }, date => {
    choices.set(date, voteForm.elements.status.value)
    saved.textContent = ''
  }, [firstMonth, lastMonth])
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
        renderResults(await api({ name: fields.get('name'), choices: data.dates.map(date => choices.get(date)) }))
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
