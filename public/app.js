const screen = document.querySelector('#screen')
const error = document.querySelector('#error')
const leave = document.querySelector('#leave')
const roomParam = new URL(location.href).searchParams.get('room')
const escape = value => String(value).replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[char])

let session = JSON.parse(sessionStorage.getItem('game') || 'null')
if (roomParam && session?.code !== roomParam) session = null
let socket
let retry
let view
let busy = false
let refreshId = 0

async function api(path, body) {
  const response = await fetch('/api/' + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json', ...(session && { Authorization: session.token }) },
    body: body === undefined ? undefined : JSON.stringify(body)
  })
  const data = await response.json()
  if (!response.ok) throw Object.assign(new Error(data.message), { status: response.status })
  return data
}

function enter(code, token) {
  session = { code, token }
  sessionStorage.setItem('game', JSON.stringify(session))
  history.replaceState(null, '', '/?room=' + code)
  connect()
  return refresh()
}

async function refresh() {
  if (!session) return
  const active = session
  const id = ++refreshId
  const data = await api(active.code + '/state')
  if (active !== session || id !== refreshId) return
  const changed = JSON.stringify(view) !== JSON.stringify(data)
  view = data
  if (changed) render()
}

function connect() {
  if (!session) return
  const address = new URL('/api/' + session.code + '/live', location.href)
  address.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
  socket = new WebSocket(address)
  socket.onopen = sync
  socket.onmessage = sync
  socket.onclose = () => {
    if (session) retry = setTimeout(() => { sync(); connect() }, 1800)
  }
}

async function sync() {
  try { await refresh() } catch (problem) {
    if ([403, 404].includes(problem.status)) reset(false)
    error.textContent = problem.message
  }
}

function reset(home) {
  session = null
  view = null
  clearTimeout(retry)
  if (socket) {
    socket.onclose = null
    socket.close()
  }
  sessionStorage.removeItem('game')
  if (home) location.assign('/')
  else render()
}

function render() {
  leave.hidden = !session
  const previousQuestion = screen.querySelector('textarea')
  const draft = previousQuestion?.value
  const editing = previousQuestion && document.activeElement === previousQuestion
  const selection = editing ? [previousQuestion.selectionStart, previousQuestion.selectionEnd] : null
  if (!session) {
    screen.innerHTML = `
      <section class="hero"><p class="kicker">Гра для компанії</p><h1>Хто з нас?</h1>
      <p>Вигадайте питання, голосуйте одне за одного й дізнайтеся, хто опиниться на подіумі.</p></section>
      <div class="grid">
      <section class="card"><h2>Приєднатися</h2><form id="join">
      <label for="code">Код кімнати</label><input id="code" name="code" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" placeholder="123456" value="${/^\d{6}$/.test(roomParam || '') ? roomParam : ''}" required>
      <label for="name">Твоє ім’я</label><input id="name" name="name" autocomplete="nickname" maxlength="28" required>
      <button>Увійти в кімнату</button></form></section>
      <section class="card"><h2>Ведеш гру?</h2><p>Створи кімнату й запроси друзів за кодом або QR.</p><button data-action="create">Створити кімнату</button></section></div>`
    return
  }
  if (!view) {
    screen.innerHTML = '<p>Завантажуємо кімнату…</p>'
    return
  }
  const { host, phase, players, index, total } = view
  const ready = players.filter(p => p.ready).length
  if (phase === 'lobby') {
    screen.innerHTML = `
      <p class="kicker">${host ? 'Ведучий' : escape(view.me)}</p><h1>Кімната</h1>
      ${host ? `<section class="card invite"><div><div>Код кімнати</div><div class="code">${session.code}</div><button class="quiet" data-action="copy">Копіювати посилання</button></div>
      <img src="/api/${session.code}/qr" alt="QR-код для входу в кімнату"></section>` : `
      <section class="card"><h2>Твоє питання</h2><form id="question">
      <label for="prompt">Що запитаємо в компанії?</label><textarea name="question" id="prompt" maxlength="240" rows="3" placeholder="Хто з нас найімовірніше запізниться на літак?" required>${escape(view.myQuestion || '')}</textarea>
      <button>${view.myQuestion ? 'Оновити питання' : 'Додати питання'}</button></form>
      <p>${view.myQuestion ? 'Питання збережено. Чекаємо на старт.' : 'Можна додати одне питання до початку гри.'}</p></section>`}
      <section class="card"><h2>Гравці · ${players.length}</h2><p>Питань додано: ${ready}</p>
      <ul>${players.map(p => `<li>${escape(p.name)}<span>${p.ready ? '✓' : '…'}</span></li>`).join('')}</ul>
      ${host ? `<button data-action="start" ${players.length < 2 || !ready ? 'disabled' : ''}>Почати гру</button><p>Для старту потрібно двоє гравців і хоча б одне питання.</p>` : ''}</section>`
    const textarea = screen.querySelector('textarea')
    if (textarea && draft !== undefined) textarea.value = draft
    if (textarea && selection) {
      textarea.focus()
      textarea.setSelectionRange(...selection)
    }
    return
  }
  const label = phase === 'final' ? 'Фінал' : `Раунд ${index + 1} із ${total}`
  const heading = phase === 'vote' ? escape(view.question) : phase === 'final' ? 'Загальний подіум' : 'Подіум раунду'
  const results = [...(view.results || [])].sort((a, b) => b.score - a.score)
  const ranks = [...new Set(results.map(result => result.score))]
  screen.innerHTML = `<p class="kicker">${label}</p><h1>${heading}</h1>` + (phase === 'vote' ? `
    <section class="card"><p>Проголосували ${view.voteCount} із ${players.length}</p>
    ${host ? '<button data-action="reveal">Завершити голосування</button>' : view.voted ?
      '<p>Твій голос враховано. Чекаємо на результати.</p>' :
      `<div class="grid">${players.map(p => `<button class="option" data-action="vote" data-target="${p.id}">${escape(p.name)}</button>`).join('')}</div>`}
    </section>` : `
    <section class="card">${phase === 'results' ? `<p>${escape(view.question)}</p>` : ''}
    ${results.length ? `<ol>${results.filter(r => ranks.indexOf(r.score) < 3).map(r => `<li><span>${['🥇','🥈','🥉'][ranks.indexOf(r.score)]} ${escape(r.name)}</span><strong>${r.score} б.</strong></li>`).join('')}</ol>` : '<p>У цьому раунді ще ніхто не проголосував.</p>'}
    ${phase === 'results' && host ? `<button data-action="next">${index + 1 === total ? 'Показати фінал' : 'Наступне питання'}</button>` : ''}
    </section>`)
}

async function run(button, work) {
  if (busy) return
  busy = true
  if (button) button.disabled = true
  error.textContent = ''
  try { await work() } catch (problem) { error.textContent = problem.message }
  finally {
    if (button?.isConnected) button.disabled = false
    busy = false
  }
}

screen.addEventListener('submit', event => {
  event.preventDefault()
  const form = event.target
  const fields = Object.fromEntries(new FormData(form))
  run(event.submitter, async () => {
    if (form.id === 'join') {
      const { token } = await api(fields.code + '/join', { name: fields.name })
      await enter(fields.code, token)
    } else {
      await api(session.code + '/action', { type: 'question', question: fields.question })
      await refresh()
    }
  })
})

screen.addEventListener('click', event => {
  const button = event.target.closest('button[data-action]')
  if (!button) return
  const type = button.dataset.action
  run(button, async () => {
    if (type === 'create') {
      const { code, token } = await api('create', {})
      await enter(code, token)
    } else if (type === 'copy') {
      await navigator.clipboard.writeText(location.href)
      button.textContent = 'Посилання скопійовано'
    } else {
      await api(session.code + '/action', { type, target: button.dataset.target, index: view.index })
      await refresh()
    }
  })
})
leave.addEventListener('click', () => reset(true))
render()
if (session) { connect(); sync() }
