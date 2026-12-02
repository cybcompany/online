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

  const round = session.code + '/' + view.phase + '/' + view.hand + '/' + view.street
  const sameRound = screen.dataset.round === round
  const editingStakes = sameRound && screen.querySelector('#edit-stakes')?.open
  const previousFields = sameRound ? screen.querySelectorAll('input, select') : []
  screen.dataset.round = round
  const fields = [...previousFields].map(field => ({
    id: field.id, value: field.value, original: field.defaultValue, focused: field === document.activeElement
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
    const due = view.price - me.streetStake
    const canAct = me.balance > 0 && !me.folded && !me.acted && !view.complete
    const winners = players.filter(player => !player.folded && (player.balance || player.stake))
    screen.innerHTML = `
      <p class="kicker">Покер · Роздача ${hand} · Коло ${view.street}</p>
      <h1>Банк · ${chips.format(pot)}</h1>
      ${lastResult ? `<p>${lastResult.winner
        ? `${escape(lastResult.winner)} отримує ${chips.format(lastResult.amount)} фішок.`
        : `Ставки на ${chips.format(lastResult.amount)} фішок повернено.`}</p>` : ''}
      <section class="card">
        <h2>Твій баланс · ${chips.format(me.balance)}</h2>
        <p>Ставка за столом <strong>${chips.format(view.price)}</strong> · Ти вніс цього кола <strong>${chips.format(me.streetStake)}</strong></p>
        ${canAct ? `
          <div class="poker-actions">
            ${due > 0 ? `<button data-action="call">Кол · ${chips.format(due)}</button>`
              : '<button data-action="check">Чек</button>'}
            <button class="quiet" data-action="fold">Фолд</button>
          </div>
          ${view.maxRaiseTo > view.price ? `<form id="poker-raise" class="poker-raise poker-bet-form">
            <label for="target">${view.price ? 'Підняти ставку до' : 'Поставити'} · ${chips.format(view.price + 1)}–${chips.format(view.maxRaiseTo)}</label>
            <input id="target" name="target" type="number" inputmode="numeric" value="${view.price + 1}" min="${view.price + 1}" max="${view.maxRaiseTo}" step="1" required>
            <button>${view.price ? 'Рейз' : 'Ставка'}</button>
          </form>` : ''}
        ` : `<p>${me.folded ? 'Ти вийшов із цієї роздачі.' : view.roundClosed ? 'Ведучий завершив раунд.' : view.complete ? 'Коло ставок завершено.'
          : !me.balance ? 'У тебе немає фішок для ставки.' : 'Чекаємо на дії інших гравців.'}</p>`}
      </section>
      <section class="card"><h2>Гравці</h2>
        <ul>${players.map(player => `<li>
          <span>${escape(player.name)}${player === me ? ' (ти)' : ''}${player.folded ? ' · фолд'
            : !player.balance ? (player.stake ? ' · ол-ін' : ' · поза роздачею') : ''}</span>
          <span><strong>${chips.format(player.balance)}</strong> · внесок ${chips.format(player.stake)}</span></li>`).join('')}</ul>
      </section>
      ${host ? `<section class="card"><h2>Керування роздачею</h2>
        ${!view.complete ? '<button data-action="finish-round">Завершити раунд</button>' : ''}
        ${view.canAdvance ? '<button class="quiet" data-action="next-street">Наступне коло ставок</button>' : ''}
        ${view.complete && winners.length ? `<form id="poker-award" class="poker-raise">
          ${winners.length === 1 ? `<input type="hidden" name="winner" value="${winners[0].id}">` : `
            <label for="winner">Переможець</label>
            <select id="winner" name="winner" required>
              <option value="">Обери гравця</option>
              ${winners.map(player => `<option value="${player.id}">${escape(player.name)}</option>`).join('')}
            </select>`}
          <button>${pot ? (winners.length === 1 ? 'Віддати банк · ' + escape(winners[0].name) : 'Віддати банк') : 'Нова роздача'}</button>
        </form>` : ''}
        <details id="edit-stakes" class="poker-raise" ${editingStakes ? 'open' : ''}>
          <summary>Редагувати ставки</summary>
          <p>Зміни суму, яку гравець вніс у поточному колі.</p>
          ${players.map(player => {
            const max = !view.complete && winners.includes(player)
              ? view.maxRaiseTo
              : player.balance + player.streetStake
            return `<form class="poker-raise poker-bet-form" data-edit-stake="${player.id}">
              <label for="stake-${player.id}">${escape(player.name)} · баланс ${chips.format(player.balance)}</label>
              <input id="stake-${player.id}" name="amount" type="number" inputmode="numeric"
                value="${player.streetStake}" min="0" max="${max}" step="1" required>
              <button class="quiet">Зберегти</button>
            </form>`
          }).join('')}
        </details>
        <button class="quiet poker-refund" data-action="refund">${pot ? 'Скасувати роздачу й повернути ставки' : 'Скасувати роздачу'}</button>
      </section>` : ''}`
  }

  for (const { id, value, original, focused } of fields) {
    if (!id) continue
    const field = screen.querySelector('#' + id)
    if (!field) continue
    const editableStake = field.name === 'amount' && field.form?.matches('[data-edit-stake]')
    const validRaise = field.id !== 'target' || (Number(value) >= Number(field.min) && Number(value) <= Number(field.max))
    if (validRaise && (!editableStake || original === field.defaultValue)) {
      field.value = value
    }
    if (focused) field.focus({ preventScroll: true })
  }
}
