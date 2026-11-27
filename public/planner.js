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

function renderCreate() {
  main.innerHTML = `
    <section class="hero"><h1>Планувальник</h1><p>Запропонуй дати й поділися посиланням із друзями. Подія доступна 3 доби.</p></section>
    <section class="card">
      <h2>Створити подію</h2>
      <form id="create-event">
        <label for="title">Назва події</label>
        <input id="title" name="title" maxlength="100" required placeholder="Наприклад, вечеря з друзями">
        <label for="date">Запропоновані дати</label>
        <div class="planner-row"><input type="date" id="date" min="0001-01-01" max="9999-12-31"><button class="quiet" type="button" id="add-date">Додати дату</button></div>
        <div id="dates" class="date-list" aria-label="Додані дати"></div>
        <button type="submit">Створити подію</button>
      </form>
    </section>`
  const dates = new Set()
  const picker = document.querySelector('#date')
  const list = document.querySelector('#dates')
  const addDate = () => {
    if (!picker.value || !picker.reportValidity()) throw new Error('Вибери дату.')
    if (dates.has(picker.value)) throw new Error('Цю дату вже додано.')
    if (dates.size >= 31) throw new Error('Можна додати до 31 дати.')
    dates.add(picker.value)
    picker.value = ''
    renderDates()
  }
  function renderDates() {
    list.innerHTML = [...dates].sort().map(date =>
      `<button class="quiet date-chip" type="button" data-date="${date}" aria-label="Видалити ${formatDate(date)}">${formatDate(date)} ×</button>`).join('')
  }
  document.querySelector('#add-date').addEventListener('click', event => {
    run(event.currentTarget, async () => addDate())
  })
  list.addEventListener('click', event => {
    const button = event.target.closest('[data-date]')
    if (!button) return
    dates.delete(button.dataset.date)
    renderDates()
    picker.focus()
  })
  document.querySelector('#create-event').addEventListener('submit', event => {
    event.preventDefault()
    run(event.submitter, async () => {
      if (picker.value) addDate()
      if (!dates.size) { picker.focus(); throw new Error('Додай хоча б одну дату.') }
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
        <p class="planner-hint">Познач дати, коли можеш або коли зустріч небажана. Решта дат зарахується як «Не можу».</p>
        ${data.dates.map((date, index) => `
          <fieldset class="availability"><legend>${formatDate(date)}</legend>
            <div class="availability-options">${statuses.map(([key, label]) => `
              <label class="status-${key}">
                <input type="radio" name="date-${index}" value="${key}" ${(data.ownVote?.choices[index] ?? 'no') === key ? 'checked' : ''}>
                <span>${label}</span>
              </label>`).join('')}</div>
          </fieldset>`).join('')}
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
      const choices = data.dates.map((_, index) => fields.get('date-' + index))
      refreshButton.disabled = true
      try {
        renderResults(await api({ name: fields.get('name'), choices }))
        button.textContent = 'Оновити відповідь'
        saved.textContent = 'Відповідь збережено.'
      } finally {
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
