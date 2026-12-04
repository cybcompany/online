import { renderPoker } from './poker.js'
import { renderBlackjack } from './blackjack.js'

const screen = document.querySelector('#screen')
const error = document.querySelector('#error')
const leave = document.querySelector('#leave')
const roomParam = new URL(location.href).searchParams.get('room')
const poker = screen.hasAttribute('data-poker')
const blackjack = screen.hasAttribute('data-blackjack')
const table = blackjack ? 'blackjack' : poker ? 'poker' : ''
const gamePath = '/' + (table || 'who-from-us')
const apiRoot = table ? '/api/' + table + '/' : '/api/'
const sessionKey = table || 'game'
const escape = value => String(value).replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[char])

let session = JSON.parse(sessionStorage.getItem(sessionKey) || 'null')
if (roomParam && session?.code !== roomParam) session = null
let socket
let retry
let view
let busy = false
let refreshId = 0

async function api(path, body) {
  const response = await fetch(apiRoot + path, {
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
  sessionStorage.setItem(sessionKey, JSON.stringify(session))
  history.replaceState(null, '', gamePath + '?room=' + code)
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
  const address = new URL(apiRoot + session.code + '/live', location.href)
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
  sessionStorage.removeItem(sessionKey)
  if (home) location.assign(gamePath)
  else render()
}

function render() {
  leave.hidden = !session
  if (blackjack) return renderBlackjack(screen, session, view, roomParam, escape)
  if (poker) return renderPoker(screen, session, view, roomParam, escape)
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
  const ready = players.reduce((total, player) => total + player.questionCount, 0)
  if (phase === 'lobby') {
    screen.innerHTML = `
      <p class="kicker">${host ? 'Ведучий' : escape(view.me)}</p><h1>Кімната</h1>
      ${host ? `<section class="card invite"><div><div>Код кімнати</div><div class="code">${session.code}</div><button class="quiet" data-action="copy">Копіювати посилання</button></div>
      <img src="/api/${session.code}/qr" alt="QR-код для входу в кімнату"></section>` : `
      <section class="card"><h2>Твої питання · ${view.myQuestions.length}/20</h2>
      ${view.myQuestions.length < 20 ? `<form id="question">
      <label for="prompt">Що запитаємо в компанії?</label><textarea name="question" id="prompt" maxlength="240" rows="3" placeholder="Хто з нас найімовірніше запізниться на літак?" required></textarea>
      <button>Додати питання</button></form>` : '<p>Ти вже додав 20 питань.</p>'}
      <ol>${view.myQuestions.map(question => `<li>${escape(question)}</li>`).join('')}</ol></section>`}
      <section class="card"><h2>Гравці · ${players.length}</h2>${host ? `<p aria-live="polite">Питань додано: <strong>${ready}</strong></p>` : ''}
      <ul>${players.map(p => `<li>${escape(p.name)}${host ? `<span aria-label="Питань: ${p.questionCount}">${p.questionCount}</span>` : ''}</li>`).join('')}</ul>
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
  const ranks = [...new Set(results.map(result => result.score))].slice(0, 3)
  const podium = ranks.map((score, rank) => `
    <li class="place place-${rank + 1}">
      <span class="medal" aria-hidden="true">${['🏆', '🥈', '🥉'][rank]}</span>
      <span class="winners">${results.filter(result => result.score === score).map(result => `<span>${escape(result.name)}</span>`).join('')}</span>
      <div class="step"><b aria-label="Місце ${rank + 1}">${rank + 1}</b><span>${score} б.</span></div>
    </li>`).join('')
  screen.innerHTML = `<p class="kicker">${label}</p><h1>${heading}</h1>` + (phase === 'vote' ? `
    <section class="card"><p>Проголосували ${view.voteCount} із ${players.length}</p>
    ${host ? '<button data-action="reveal">Завершити голосування</button>' : view.voted ?
      '<p>Твій голос враховано. Чекаємо на результати.</p>' :
      `<div class="grid">${players.map(p => `<button class="option" data-action="vote" data-target="${p.id}">${escape(p.name)}</button>`).join('')}</div>`}
    </section>` : `
    <section class="card">${phase === 'results' ? `<p>${escape(view.question)}</p>` : ''}
    ${results.length ? `<ol class="podium" aria-label="Призові місця">${podium}</ol>` : '<p>У цьому раунді ще ніхто не проголосував.</p>'}
    ${phase === 'results' && host ? `<button data-action="next">${index + 1 === total ? 'Показати фінал' : 'Наступне питання'}</button>` : ''}
    </section>`) + (view.submittedQuestions?.length ? `
    <details class="card">
      <summary>Хто задав питання</summary>
      <ul>${view.submittedQuestions.map(({ author, question }) =>
        `<li><span>${escape(question)}</span><span>${escape(author)}</span></li>`
      ).join('')}</ul>
    </details>` : '')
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
    } else if (form.matches('[data-rebuy]')) {
      const extra = blackjack ? { round: view.round, revision: view.revision } : { hand: view.hand }
      await api(session.code + '/action', { type: 'rebuy', player: form.dataset.rebuy, amount: Number(fields.amount), ...extra })
      await refresh()
    } else if (blackjack) {
      const type = form.dataset.blackjack
      const { round, revision } = view
      const player = view.players.find(player => player.id === view.me)
      let fieldsForAction = {}
      if (type === 'start') {
        fieldsForAction = { budget: Number(fields.budget) }
      } else if (type === 'bet') {
        fieldsForAction = { amount: Number(fields.stake), previous: player.stake, ready: true }
      } else if (type === 'settle') {
        const outcomes = Object.fromEntries(
          [...form.querySelectorAll('[data-outcome-player][aria-pressed="true"]')]
            .map(btn => [btn.dataset.outcomePlayer, btn.dataset.outcomeValue])
        )
        fieldsForAction = { outcomes }
      }
      await api(session.code + '/action', { type, round, revision, ...fieldsForAction })
      await refresh()
    } else if (poker) {
      if (form.id === 'poker-start') {
        await api(session.code + '/action', {
          type: 'start',
          budget: Number(fields.budget),
          smallBlind: Number(fields.smallBlind || 0),
          bigBlind: Number(fields.bigBlind || 0)
        })
      } else if (form.id === 'poker-raise') {
        const { hand, street, price } = view
        await api(session.code + '/action', { type: 'raise', target: Number(fields.target), hand, street, price })
      } else if (form.matches('[data-edit-stake]')) {
        const { hand, street } = view
        await api(session.code + '/action', {
          type: 'edit-stake', player: form.dataset.editStake, hand, street,
          previous: Number(form.elements.amount.defaultValue), amount: Number(fields.amount)
        })
      } else if (form.id === 'poker-award') {
        const { hand, street, pot } = view
        const winners = [...form.querySelectorAll('[data-winner-toggle][aria-pressed="true"]')]
          .map(btn => btn.dataset.winnerToggle)
        await api(session.code + '/action', { type: 'award', winners, hand, street, pot })
      }
      await refresh()
    } else {
      await api(session.code + '/action', { type: 'question', question: fields.question })
      const textarea = screen.querySelector('textarea')
      if (textarea && textarea.value === fields.question) textarea.value = ''
      await refresh()
    }
  })
})

function syncRaiseValue(val) {
  const input = screen.querySelector('#target')
  const range = screen.querySelector('#target-range')
  const btn = screen.querySelector('#raise-btn')
  if (!input) return
  const clamped = Math.max(Number(input.min), Math.min(Number(input.max), Number(val) || Number(input.min)))
  input.value = clamped
  if (range) range.value = clamped
  if (btn) btn.textContent = (view?.price ? 'Рейз до ' : 'Ставка ') + new Intl.NumberFormat('uk-UA').format(clamped)
}

screen.addEventListener('input', event => {
  if (event.target.id === 'target-range' || event.target.id === 'target') {
    syncRaiseValue(event.target.value)
  }
})

screen.addEventListener('click', event => {
  const presetBtn = event.target.closest('[data-fill-budget], [data-raise-preset], [data-step], [data-winner-toggle], [data-add-chip], [data-set-stake], [data-outcome-player]')
  if (presetBtn) {
    if (presetBtn.dataset.fillBudget) {
      const budget = screen.querySelector('#budget')
      if (budget) budget.value = presetBtn.dataset.fillBudget
    } else if (presetBtn.dataset.raisePreset) {
      syncRaiseValue(presetBtn.dataset.raisePreset)
    } else if (presetBtn.dataset.step) {
      const input = screen.querySelector('#target')
      if (input) syncRaiseValue(Number(input.value) + Number(presetBtn.dataset.step))
    } else if (presetBtn.dataset.winnerToggle) {
      const pressed = presetBtn.getAttribute('aria-pressed') === 'true'
      presetBtn.setAttribute('aria-pressed', pressed ? 'false' : 'true')
    } else if (presetBtn.dataset.addChip) {
      const stake = screen.querySelector('#stake')
      if (stake) stake.value = Math.min(Number(stake.max), (Number(stake.value) || 0) + Number(presetBtn.dataset.addChip))
    } else if (presetBtn.dataset.setStake !== undefined) {
      const stake = screen.querySelector('#stake')
      if (stake) stake.value = presetBtn.dataset.setStake
    } else if (presetBtn.dataset.outcomePlayer) {
      const pid = presetBtn.dataset.outcomePlayer
      for (const btn of screen.querySelectorAll(`[data-outcome-player="${pid}"]`)) {
        btn.setAttribute('aria-pressed', btn === presetBtn ? 'true' : 'false')
      }
      const settleBtn = screen.querySelector('#bj-settle-btn')
      if (settleBtn) {
        const playersCount = new Set([...screen.querySelectorAll('[data-outcome-player]')].map(b => b.dataset.outcomePlayer)).size
        const pickedCount = screen.querySelectorAll('[data-outcome-player][aria-pressed="true"]').length
        settleBtn.disabled = pickedCount < playersCount
      }
    }
    return
  }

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
    } else if (blackjack) {
      const { round, revision } = view
      const me = view.players.find(player => player.id === view.me)
      const action = type === 'unready'
        ? { type: 'bet', amount: me.stake, previous: me.stake, ready: false }
        : { type }
      await api(session.code + '/action', { ...action, round, revision })
      await refresh()
    } else if (poker) {
      const { hand, street, pot, price } = view
      await api(session.code + '/action', { type, hand, street, pot, price })
      await refresh()
    } else {
      await api(session.code + '/action', { type, target: button.dataset.target, index: view.index })
      await refresh()
    }
  })
})
leave.addEventListener('click', () => reset(true))
render()
if (session) { connect(); sync() }
