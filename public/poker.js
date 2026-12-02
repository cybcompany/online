const chips = new Intl.NumberFormat('uk-UA')

export function renderPoker(screen, session, view, roomParam, escape) {
  if (!session) {
    screen.innerHTML = `
      <section class="hero"><h1>Покер</h1><p>Грайте за своїм столом. Тут кожен бачить баланс, ставки й банк.</p></section>
      <div class="grid">
        <section class="card"><h2>Приєднатися</h2><form id="join">
          <label for="code">Код кімнати</label>
          <input id="code" name="code" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" value="${/^\d{6}$/.test(roomParam || '') ? roomParam : ''}" required>
          <label for="name">Твоє ім’я</label>
          <input id="name" name="name" autocomplete="nickname" maxlength="28" required>
          <button>Увійти в кімнату</button>
        </form></section>
        <section class="card"><h2>Створити кімнату</h2><form id="create-poker">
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

  const fields = [...screen.querySelectorAll('input, select')].map(field => ({
    id: field.id, value: field.value, focused: field === document.activeElement
  }))
  const { host, players, pot, hand, lastResult } = view
  const me = players.find(player => player.id === view.me)

  if (view.phase === 'lobby') {
    screen.innerHTML = `
      <h1>Покер</h1>
      ${host ? `<section class="card invite"><div><div>Код кімнати</div><div class="code">${session.code}</div>
        <button class="quiet" data-action="copy">Копіювати посилання</button></div>
        <img src="/api/poker/${session.code}/qr" alt="QR-код для входу в кімнату"></section>` : ''}
      <section class="card"><h2>Гравці · ${players.length}</h2>
        <ul>${players.map(player => `<li>${escape(player.name)}${player === me ? ' (ти)' : ''}</li>`).join('')}</ul>
        ${host ? `<form id="poker-start">
          <label for="budget">Стартовий бюджет кожного гравця</label>
          <input id="budget" name="budget" type="number" inputmode="numeric" min="1" max="1000000000" step="1" required>
          <button ${players.length < 2 ? 'disabled' : ''}>Почати гру</button>
          ${players.length < 2 ? '<p>Для старту потрібно щонайменше двоє гравців.</p>' : ''}
        </form>` : '<p>Чекаємо, поки ведучий почне гру.</p>'}</section>`
  } else {
    screen.innerHTML = `
      <p class="kicker">Покер · Роздача ${hand}</p><h1>Банк · ${chips.format(pot)}</h1>
      ${lastResult ? `<p>${lastResult.winner
        ? `${escape(lastResult.winner)} отримує ${chips.format(lastResult.amount)} фішок.`
        : `Ставки на ${chips.format(lastResult.amount)} фішок повернено.`}</p>` : ''}
      <div class="grid">
        <section class="card"><h2>Твій баланс · ${chips.format(me.balance)}</h2>
        ${me.balance ? `<form id="poker-bet">
          <label for="amount">Сума ставки</label>
          <input id="amount" name="amount" type="number" inputmode="numeric" min="1" max="${me.balance}" step="1" required>
          <button>Зробити ставку</button>
        </form>` : '<p>У тебе немає фішок для ставки.</p>'}</section>
        ${host && pot ? `<section class="card"><h2>Завершити роздачу</h2>
        <form id="poker-award">
          <label for="winner">Переможець</label>
          <select id="winner" name="winner" required>
            <option value="">Обери гравця</option>
            ${players.map(player => `<option value="${player.id}">${escape(player.name)}</option>`).join('')}
          </select>
          <button>Віддати банк</button>
          <button type="button" class="quiet" data-action="refund">Повернути ставки</button>
        </form></section>` : ''}
      </div>
      <section class="card"><h2>Баланси гравців</h2>
        <ul>${players.map(player => `<li><span>${escape(player.name)}${player === me ? ' (ти)' : ''}</span>
          <span><strong>${chips.format(player.balance)}</strong> · ставка ${chips.format(player.stake)}</span></li>`).join('')}</ul>
      </section>`
  }

  for (const { id, value, focused } of fields) {
    const field = screen.querySelector('#' + id)
    if (!field) continue
    field.value = value
    if (focused) field.focus({ preventScroll: true })
  }
}
