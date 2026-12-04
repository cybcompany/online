const chips = new Intl.NumberFormat('uk-UA')
const streetNames = { 1: 'Префлоп', 2: 'Флоп', 3: 'Терн', 4: 'Рівер' }
const pokerCombos = [
  ['Роял-флеш', 'A K Q J 10 однієї масті'],
  ['Стріт-флеш', '5 карт поспіль однієї масті'],
  ['Каре', '4 карти одного рангу'],
  ['Фул-хаус', 'Трійка + пара'],
  ['Флеш', '5 карт однієї масті'],
  ['Стріт', '5 карт поспіль різних мастей'],
  ['Трійка (Сет)', '3 карти одного рангу'],
  ['Дві пари', 'Дві пари одного рангу'],
  ['Пара', '2 карти одного рангу'],
  ['Старша карта', 'Найстарша карта в руці']
]

function pokerHostHint(view) {
  if (view.phase === 'lobby') {
    return 'Поділіться кодом або QR із гравцями. Після старту налаштуйте стеки та блайнди — карти роздаватимете наживо.'
  }
  if (view.phase === 'waiting') {
    return 'Менше двох гравців мають фішки. Докупіть фішки у додаткових діях, щоб почати наступну роздачу.'
  }
  if (view.phase === 'showdown') {
    return 'Шоудаун: попросіть гравців відкрити карти. Визначте найсильнішу комбінацію та оберіть переможця (або кількох при нічиїй).'
  }
  if (view.street === 1) return 'Префлоп: роздайте кожному гравцю по <strong>2 закриті карти</strong>. Блайнди вже списано автоматично.'
  if (view.street === 2) return 'Флоп: викладіть на стіл перші <strong>3 відкриті карти</strong>.'
  if (view.street === 3) return 'Терн: відкрийте <strong>4-ту карту</strong> на стіл.'
  return 'Рівер: відкрийте <strong>5-ту (останню) карту</strong> на стіл.'
}

function renderPokerGuide(open) {
  return `<details id="poker-guide" class="card guide-card" ${open ? 'open' : ''}>
    <summary>Пам’ятка ведучого: старшинство комбінацій (від найсильнішої)</summary>
    <ol class="combo-list">
      ${pokerCombos.map(([name, desc], i) => `<li>
        <span class="combo-rank">${i + 1}</span>
        <span><strong>${name}</strong></span>
        <span class="combo-cards">${desc}</span>
      </li>`).join('')}
    </ol>
  </details>`
}

export function renderPoker(screen, session, view, roomParam, escape) {
  if (!session) {
    screen.innerHTML = `
      <a class="back-link" href="/games">← Усі ігри</a>
      <section class="hero">
        <p class="kicker">Живі карти · Онлайн-облік</p>
        <h1>Покер</h1>
        <p>Роздавайте справжні карти за столом — тут зручний облік фішок, блайндів, ставок і банку.</p>
      </section>
      <div class="grid">
        <section class="card"><h2>Приєднатися як гравець</h2><form id="join">
          <label for="code">Код кімнати</label>
          <input id="code" name="code" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" placeholder="123456" value="${/^\d{6}$/.test(roomParam || '') ? roomParam : ''}" required>
          <label for="name">Твоє ім’я</label>
          <input id="name" name="name" autocomplete="nickname" maxlength="28" required>
          <button>Сісти за стіл</button>
        </form></section>
        <section class="card"><h2>Ведучий столу</h2>
          <p>Створіть стіл на окремій вкладці або екрані: ведучий бачить банк і визначає переможця, але не грає з цієї вкладки.</p>
          <button data-action="create">Створити стіл</button>
        </section>
      </div>`
    return
  }

  if (!view) {
    screen.innerHTML = '<p role="status">Завантажуємо стіл…</p>'
    return
  }

  const round = session.code + '/' + view.phase + '/' + view.hand + '/' + view.street
  const sameRound = screen.dataset.round === round
  const toolsOpen = sameRound && screen.querySelector('#host-tools')?.open
  const guideOpen = sameRound && screen.querySelector('#poker-guide')?.open
  const selectedWinners = sameRound
    ? [...screen.querySelectorAll('[data-winner-toggle][aria-pressed="true"]')].map(el => el.dataset.winnerToggle)
    : []
  const previousFields = sameRound ? screen.querySelectorAll('input, select') : []
  screen.dataset.round = round
  const fields = [...previousFields].map(field => ({
    id: field.id, value: field.value, original: field.defaultValue, focused: field === document.activeElement
  }))

  const { host, players, pot, hand, street, price, lastResult } = view
  const me = players.find(player => player.id === view.me)

  if (view.phase === 'lobby') {
    screen.innerHTML = `
      <p class="kicker">${host ? 'Ведучий столу' : escape(me?.name || '')}</p>
      <h1>Покер · Лобі</h1>
      ${host ? `<div class="host-hint"><span class="host-hint-icon" aria-hidden="true">!</span><p>${pokerHostHint(view)}</p></div>` : ''}
      ${host ? `<section class="card invite"><div><div>Код столу</div><div class="code">${session.code}</div>
        <button class="quiet" data-action="copy">Копіювати посилання</button></div>
        <img src="/api/poker/${session.code}/qr" alt="QR-код для входу за стіл"></section>` : ''}
      <section class="card"><h2>Гравці за столом · ${players.length}</h2>
        ${players.length ? `<ul>${players.map(p => `<li><span>${escape(p.name)}${p === me ? ' <strong>(ти)</strong>' : ''}</span></li>`).join('')}</ul>` : '<p>Поки ніхто не сів за стіл. Поділіться кодом або QR.</p>'}
        ${host ? `<form id="poker-start">
          <label for="budget">Стартовий стек кожного гравця</label>
          <div class="chip-presets">
            ${[500, 1000, 2000, 5000].map(v => `<button type="button" class="quiet chip-preset" data-fill-budget="${v}">${chips.format(v)}</button>`).join('')}
          </div>
          <input id="budget" name="budget" type="number" inputmode="numeric" value="1000" min="1" max="1000000000" step="1" required>
          <div class="blinds-row">
            <div>
              <label for="smallBlind">Малий блайнд (SB)</label>
              <input id="smallBlind" name="smallBlind" type="number" inputmode="numeric" value="10" min="0" max="500000000" step="1" required>
            </div>
            <div>
              <label for="bigBlind">Великий блайнд (BB)</label>
              <input id="bigBlind" name="bigBlind" type="number" inputmode="numeric" value="20" min="0" max="500000000" step="1" required>
            </div>
          </div>
          <button ${players.length < 2 ? 'disabled' : ''}>Почати гру</button>
          ${players.length < 2 ? '<p>Для старту потрібно щонайменше двоє гравців (ведучий не грає).</p>' : ''}
        </form>` : '<p>Чекаємо, поки ведучий налаштує стеки й почне гру.</p>'}</section>`
  } else {
    const streetLabel = view.phase === 'showdown' ? 'Шоудаун' : view.phase === 'waiting' ? 'Пауза' : (streetNames[street] || `Коло ${street}`)
    const turnPlayer = players.find(p => p.id === view.turnId)
    const eligibleWinners = players.filter(p => !p.folded && (p.balance > 0 || p.stake > 0))
    const canAct = Boolean(!host && me && view.phase === 'playing' && view.turnId === me.id && me.balance > 0)
    const due = me ? Math.max(0, price - me.streetStake) : 0
    const callAmount = me ? Math.min(due, me.balance) : 0
    const minRaise = me ? Math.min(view.maxRaiseTo, price + Math.max(1, view.bigBlind || 1)) : 0
    const halfPot = me ? Math.min(view.maxRaiseTo, Math.max(minRaise, price + Math.floor((pot + due) / 2))) : 0
    const fullPot = me ? Math.min(view.maxRaiseTo, Math.max(minRaise, price + pot + due)) : 0

    screen.innerHTML = `
      <section class="poker-table card">
        <div class="table-top">
          <span class="kicker">Роздача #${hand}</span>
          <span class="street-pill ${view.phase === 'showdown' ? 'street-showdown' : ''}">${streetLabel}</span>
          ${view.bigBlind > 0 ? `<span class="blinds-tag">Блайнди ${chips.format(view.smallBlind)}/${chips.format(view.bigBlind)}</span>` : ''}
        </div>
        <div class="table-pot">
          <span>Банк</span>
          <strong>${chips.format(pot)}</strong>
          ${price > 0 ? `<small>Ставка столу: ${chips.format(price)}</small>` : ''}
        </div>
        ${lastResult ? `<div class="last-result">${
          lastResult.winners?.length
            ? `${lastResult.winners.map(escape).join(', ')} ${lastResult.winners.length > 1 ? 'ділять' : 'забирає'} банк ${chips.format(lastResult.amount)}${lastResult.byFold ? ' (усі скинули)' : ''}.`
            : `Ставки на ${chips.format(lastResult.amount)} повернено.`
        }</div>` : ''}
      </section>

      ${host ? `<div class="host-hint"><span class="host-hint-icon" aria-hidden="true">!</span><p>${pokerHostHint(view)}</p></div>` : ''}
      <section class="poker-seats" aria-label="Гравці за столом">
        ${players.map(player => {
          const isTurn = player.id === view.turnId
          const isDealer = player.id === view.dealerId
          const isSb = player.id === view.sbId
          const isBb = player.id === view.bbId
          const cls = [
            'seat',
            isTurn ? 'seat-active' : '',
            player.folded ? 'seat-folded' : '',
            player === me ? 'seat-me' : ''
          ].filter(Boolean).join(' ')
          return `<article class="${cls}">
            <div class="seat-head">
              <strong class="seat-name">${escape(player.name)}${player === me ? ' (ти)' : ''}</strong>
              <span class="seat-badges">
                ${isDealer ? '<span class="badge badge-dealer" title="Дилер">D</span>' : ''}
                ${isSb ? '<span class="badge badge-blind">SB</span>' : ''}
                ${isBb ? '<span class="badge badge-blind">BB</span>' : ''}
                ${isTurn ? '<span class="badge badge-turn">Хід</span>' : ''}
              </span>
            </div>
            <div class="seat-stack">${chips.format(player.balance)}</div>
            <div class="seat-meta">
              <span>${player.streetStake > 0 ? `Коло: ${chips.format(player.streetStake)}` : (player.stake > 0 ? `У банку: ${chips.format(player.stake)}` : '—')}</span>
              <span>${escape(player.lastAction || (player.folded ? 'Фолд' : ''))}</span>
            </div>
          </article>`
        }).join('')}
      </section>

      ${!host && me ? `<section class="card action-card ${canAct ? 'my-turn' : ''}">
        <div class="action-head">
          <h2>Твій стек · ${chips.format(me.balance)}</h2>
          <span>${me.streetStake > 0 ? `У цьому колі: ${chips.format(me.streetStake)}` : ''}</span>
        </div>
        ${canAct ? `
          <div class="poker-actions">
            <button class="btn-fold" data-action="fold">Фолд</button>
            ${due > 0
              ? `<button data-action="call">${callAmount === me.balance ? `Ол-ін · ${chips.format(callAmount)}` : `Кол · ${chips.format(callAmount)}`}</button>`
              : '<button data-action="check">Чек</button>'}
          </div>
          ${view.maxRaiseTo > price ? `<form id="poker-raise" class="poker-raise">
            <div class="bet-presets">
              <button type="button" class="quiet" data-raise-preset="${minRaise}">Мін (${chips.format(minRaise)})</button>
              ${halfPot > minRaise && halfPot < view.maxRaiseTo ? `<button type="button" class="quiet" data-raise-preset="${halfPot}">½ Банку</button>` : ''}
              ${fullPot > minRaise && fullPot < view.maxRaiseTo ? `<button type="button" class="quiet" data-raise-preset="${fullPot}">Банк</button>` : ''}
              <button type="button" class="quiet" data-raise-preset="${view.maxRaiseTo}">Ол-ін (${chips.format(view.maxRaiseTo)})</button>
            </div>
            <input id="target-range" type="range" min="${price + 1}" max="${view.maxRaiseTo}" value="${minRaise}" step="1">
            <div class="raise-submit-row">
              <button type="button" class="quiet step-btn" data-step="-${Math.max(1, view.bigBlind || 10)}">−</button>
              <input id="target" name="target" type="number" inputmode="numeric" value="${minRaise}" min="${price + 1}" max="${view.maxRaiseTo}" step="1" required>
              <button type="button" class="quiet step-btn" data-step="${Math.max(1, view.bigBlind || 10)}">+</button>
              <button id="raise-btn">${price ? 'Рейз до' : 'Ставка'} ${chips.format(minRaise)}</button>
            </div>
          </form>` : ''}
        ` : `<p class="turn-status">${
          view.phase === 'showdown' ? 'Шоудаун — ведучий визначає переможця.'
            : view.phase === 'waiting' ? 'Пауза — недостатньо гравців із фішками.'
              : me.folded ? 'Ти скинув карти в цій роздачі.'
                : !me.balance ? 'Ти в ол-іні! Чекаємо на завершення роздачі.'
                  : turnPlayer ? `Зараз ходить ${escape(turnPlayer.name)}.` : 'Чекаємо на хід.'
        }</p>`}
      </section>` : ''}

      ${host ? `<section class="card ${view.phase === 'showdown' ? 'showdown-card' : ''}">
        <h2>Керування столом</h2>
        ${view.phase === 'showdown' && eligibleWinners.length ? `<form id="poker-award" class="poker-raise">
          <p>Обери переможця (або кількох для спліт-банку):</p>
          <div class="winner-grid">
            ${eligibleWinners.map(player => {
              const active = selectedWinners.includes(player.id) || (eligibleWinners.length === 1)
              return `<button type="button" class="quiet winner-chip" data-winner-toggle="${player.id}" aria-pressed="${active ? 'true' : 'false'}">${escape(player.name)}</button>`
            }).join('')}
          </div>
          <button id="award-btn">${pot ? `Віддати банк · ${chips.format(pot)}` : 'Наступна роздача'}</button>
        </form>` : ''}
        ${view.phase === 'playing' ? `
          <p>Зараз ходить: <strong>${turnPlayer ? escape(turnPlayer.name) : '—'}</strong> · Вулиця автоматично перемкнеться після всіх ставок.</p>
          <button class="quiet" data-action="finish-round">Завершити торги достроково → Шоудаун</button>
        ` : ''}
        ${view.phase === 'waiting' ? '<p>Менше двох гравців із фішками. Докупіть фішки гравцям нижче.</p>' : ''}
        <details id="host-tools" class="poker-raise" ${toolsOpen ? 'open' : ''}>
          <summary>Додаткові дії (докуп, правки, скасування)</summary>
          <div class="tools-section">
            <h3>Докупити фішки</h3>
            ${players.map(player => `<form class="poker-bet-form" data-rebuy="${player.id}">
              <label for="rebuy-${player.id}">${escape(player.name)} (зараз ${chips.format(player.balance)})</label>
              <input id="rebuy-${player.id}" name="amount" type="number" inputmode="numeric" value="1000" min="1" max="1000000000" step="1" required>
              <button class="quiet">+ Докупити</button>
            </form>`).join('')}
          </div>
          <div class="tools-section">
            <h3>Редагувати ставку поточного кола</h3>
            ${players.map(player => `<form class="poker-bet-form" data-edit-stake="${player.id}">
              <label for="stake-${player.id}">${escape(player.name)} · стек ${chips.format(player.balance)}</label>
              <input id="stake-${player.id}" name="amount" type="number" inputmode="numeric" value="${player.streetStake}" min="0" max="${player.balance + player.streetStake}" step="1" required>
              <button class="quiet">Зберегти</button>
            </form>`).join('')}
          </div>
          <button class="quiet poker-refund" data-action="refund">${pot ? 'Скасувати роздачу й повернути ставки' : 'Скасувати роздачу'}</button>
        </details>
      </section>
      ${renderPokerGuide(guideOpen)}` : ''}`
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
