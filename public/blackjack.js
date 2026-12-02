const chips = new Intl.NumberFormat('uk-UA')
const changes = new Intl.NumberFormat('uk-UA', { signDisplay: 'exceptZero' })
const outcomes = {
  win: 'Перемога (1:1)',
  blackjack: 'Блекджек (3:2)',
  push: 'Нічия',
  lose: 'Поразка'
}

export function renderBlackjack(screen, session, view, roomParam, escape) {
  if (!session) {
    screen.innerHTML = `
      <section class="hero"><h1>Блекджек</h1><p>Роздавайте карти за столом і ведіть ставки та баланси тут.</p></section>
      <div class="grid">
        <section class="card"><h2>Приєднатися</h2><form id="join">
          <label for="code">Код кімнати</label>
          <input id="code" name="code" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" value="${/^\d{6}$/.test(roomParam || '') ? roomParam : ''}" required>
          <label for="name">Твоє ім’я</label>
          <input id="name" name="name" autocomplete="nickname" maxlength="28" required>
          <button>Увійти в кімнату</button>
        </form></section>
        <section class="card"><h2>Створити кімнату</h2><form id="create-blackjack">
          <label for="host-name">Твоє ім’я</label>
          <input id="host-name" name="name" autocomplete="nickname" maxlength="28" required>
          <button>Створити кімнату</button>
        </form></section>
      </div>`
    return
  }
  if (!view) {
    screen.innerHTML = '<p role="status">Завантажуємо кімнату…</p>'
    return
  }

  const { host, players, phase, round, lastResults } = view
  const me = players.find(player => player.id === view.me)
  const roundKey = session.code + '/' + phase + '/' + round
  const draft = screen.dataset.blackjackRound === roundKey ? screen.querySelector('input[type="number"]') : null
  const keepFocus = draft && document.activeElement === draft
  screen.dataset.blackjackRound = roundKey
  if (phase === 'lobby') {
    screen.innerHTML = `
      <h1>Блекджек</h1>
      ${host ? `<section class="card invite"><div><div>Код кімнати</div><div class="code">${session.code}</div>
        <button class="quiet" data-action="copy">Копіювати посилання</button></div>
        <img src="/api/blackjack/${session.code}/qr" alt="QR-код для входу в кімнату"></section>` : ''}
      <section class="card"><h2>Гравці · ${players.length}</h2>
        <ul>${players.map(player => `<li>${escape(player.name)}${player === me ? ' (ти)' : ''}</li>`).join('')}</ul>
        ${host ? `<form data-blackjack="start">
          <label for="budget">Стартовий бюджет кожного гравця</label>
          <input id="budget" name="budget" type="number" inputmode="numeric" min="1" max="1000000000" step="1" required>
          <button ${players.length < 2 ? 'disabled' : ''}>Почати гру</button>
          ${players.length < 2 ? '<p>Для старту потрібно щонайменше двоє гравців.</p>' : ''}
        </form>` : '<p>Чекаємо, поки ведучий почне гру.</p>'}
      </section>`
  } else {
    const betting = phase === 'betting'
    const bettors = players.filter(player => player.stake > 0)
    const limit = Math.floor(me.balance + me.stake)
    screen.innerHTML = `
      <p class="kicker">Блекджек · Роздача ${round}</p>
      <h1>${betting ? 'Ставки відкрито' : 'Ставки закрито'}</h1>
      <section class="card"><h2>Твій баланс · ${chips.format(me.balance)}</h2>
        <p>Твоя ставка · <strong>${chips.format(me.stake)}</strong></p>
        ${betting && limit > 0 ? `<form data-blackjack="bet" class="poker-bet-form">
          <label for="stake">Сума ставки</label>
          <input id="stake" name="stake" type="number" inputmode="numeric" min="1" max="${limit}" step="1"
            value="${me.stake || ''}" required>
          <button>${me.stake ? 'Змінити ставку' : 'Поставити'}</button>
        </form>${me.stake ? '<button class="quiet poker-refund" data-action="withdraw">Зняти ставку</button>' : ''}
        ` : !betting ? '<p>Ведучий внесе результати після роздачі.</p>' : '<p>У тебе недостатньо фішок для ставки.</p>'}
      </section>
      ${host && bettors.length ? `<section class="card"><h2>Керування роздачею</h2>
        ${betting ? '<button data-action="lock">Закрити ставки</button>' : `<form data-blackjack="settle">
          ${bettors.map(player => `<label for="result-${player.id}">${escape(player.name)} · ставка ${chips.format(player.stake)}</label>
            <select id="result-${player.id}" name="${player.id}" required>
              <option value="">Обери результат</option>
              ${Object.entries(outcomes).map(([value, label]) => `<option value="${value}">${label}</option>`).join('')}
            </select>`).join('')}
          <button>Завершити роздачу</button>
        </form>`}
        <button class="quiet poker-refund" data-action="refund">Скасувати роздачу й повернути ставки</button>
      </section>` : ''}
      <section class="card"><h2>Гравці</h2><ul>${players.map(player => `<li>
        <span>${escape(player.name)}${player === me ? ' (ти)' : ''}</span>
        <span><strong>${chips.format(player.balance)}</strong> · ставка ${chips.format(player.stake)}</span></li>`).join('')}</ul></section>
      ${lastResults ? `<details class="card"><summary>Попередня роздача</summary><ul>${lastResults.map(result => `<li>
        <span>${escape(result.name)} · ${outcomes[result.outcome]}</span><strong>${changes.format(result.change)}</strong></li>`).join('')}</ul></details>` : ''}`
  }
  const field = screen.querySelector('input[type="number"]')
  if (field && draft?.id === field.id && draft.defaultValue === field.defaultValue) {
    field.value = draft.value
    if (keepFocus) field.focus({ preventScroll: true })
  }
}
