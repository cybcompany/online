const chips = new Intl.NumberFormat('uk-UA')
const changes = new Intl.NumberFormat('uk-UA', { signDisplay: 'exceptZero' })
const outcomes = {
  lose: 'Програш',
  push: 'Нічия',
  win: 'Перемога (1:1)',
  blackjack: 'Блекджек (3:2)'
}

function blackjackHostHint(phase, dealerName) {
  if (phase === 'lobby') {
    return 'Гравці приєднуються зі своїх телефонів. Дилер передаватиметься по колу між гравцями (кожен може відмовитись).'
  }
  if (phase === 'betting') {
    return `Зараз дилер: <strong>${dealerName}</strong>. Зачекайте, поки гравці поставлять фішки та натиснуть «Готовий ✓».`
  }
  return `Дилер <strong>${dealerName}</strong> роздає кожному гравцю та собі по <strong>2 карти</strong> (одна карта дилера — відкрита). Дилер добирає карти до <strong>16 включно</strong> і зупиняється на <strong>17+</strong>.`
}

function renderBlackjackGuide(open) {
  return `<details id="blackjack-guide" class="card guide-card" ${open ? 'open' : ''}>
    <summary>Пам’ятка дилера: правила та виплати</summary>
    <p class="guide-note"><strong>Цінність карт:</strong> 2–10 за номіналом; J, Q, K = 10; Туз (A) = 1 або 11.</p>
    <ul class="payout-list">
      <li><span><strong>Блекджек (3:2)</strong> — Туз + 10/J/Q/K з перших 2 карт</span><span class="combo-cards">×2.5 (+150%)</span></li>
      <li><span><strong>Перемога (1:1)</strong> — ближче до 21, ніж дилер, або в дилера перебір</span><span class="combo-cards">×2 (+100%)</span></li>
      <li><span><strong>Нічия (Push)</strong> — однакова сума очок із дилером</span><span class="combo-cards">×1 (повернення)</span></li>
      <li><span><strong>Програш</strong> — перебір (&gt; 21) або менше очок, ніж у дилера</span><span class="combo-cards">0 (−100%)</span></li>
    </ul>
  </details>`
}

export function renderBlackjack(screen, session, view, roomParam, escape) {
  if (!session) {
    screen.innerHTML = `
      <a class="back-link" href="/games">← Усі ігри</a>
      <section class="hero">
        <p class="kicker">Живі карти · Онлайн-облік</p>
        <h1>Блекджек</h1>
        <p>Роздавайте справжні карти за столом — дилер передається по колу, а ставки та виплати рахуються автоматично.</p>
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
          <p>Створіть кімнату на окремій вкладці: ведучий запускає гру й за потреби докуповує фішки, а дилер передається між гравцями по колу.</p>
          <button data-action="create">Створити стіл</button>
        </section>
      </div>`
    return
  }
  if (!view) {
    screen.innerHTML = '<p role="status">Завантажуємо стіл…</p>'
    return
  }

  const { host, players, phase, round, lastResults, dealerId } = view
  const me = players.find(player => player.id === view.me)
  const dealer = players.find(player => player.id === dealerId)
  const iAmDealer = Boolean(me && dealer && me.id === dealer.id)
  const canControlDealer = iAmDealer || host
  const dealerLabel = dealer ? escape(dealer.name) : 'Ведучий столу'

  const roundKey = session.code + '/' + phase + '/' + round
  const sameRound = screen.dataset.blackjackRound === roundKey
  const guideOpen = sameRound && screen.querySelector('#blackjack-guide')?.open
  const selectedOutcomes = sameRound
    ? Object.fromEntries(
        [...screen.querySelectorAll('[data-outcome-player][aria-pressed="true"]')]
          .map(btn => [btn.dataset.outcomePlayer, btn.dataset.outcomeValue])
      )
    : {}
  const draft = sameRound ? screen.querySelector('#stake') : null
  const keepFocus = draft && document.activeElement === draft
  screen.dataset.blackjackRound = roundKey

  if (phase === 'lobby') {
    screen.innerHTML = `
      <p class="kicker">${host ? 'Ведучий столу' : escape(me?.name || '')}</p>
      <h1>Блекджек · Лобі</h1>
      ${host ? `<div class="host-hint"><span class="host-hint-icon" aria-hidden="true">!</span><p>${blackjackHostHint(phase, dealerLabel)}</p></div>` : ''}
      ${host ? `<section class="card invite"><div><div>Код столу</div><div class="code">${session.code}</div>
        <button class="quiet" data-action="copy">Копіювати посилання</button></div>
        <img src="/api/blackjack/${session.code}/qr" alt="QR-код для входу за стіл"></section>` : ''}
      <section class="card"><h2>Гравці за столом · ${players.length}</h2>
        ${players.length ? `<ul>${players.map(player => `<li><span>${escape(player.name)}${player === me ? ' <strong>(ти)</strong>' : ''}</span></li>`).join('')}</ul>` : '<p>Поки ніхто не сів за стіл. Поділіться кодом або QR.</p>'}
        ${host ? `<form data-blackjack="start">
          <label for="budget">Стартовий бюджет кожного гравця</label>
          <div class="chip-presets">
            ${[500, 1000, 2000, 5000].map(v => `<button type="button" class="quiet chip-preset" data-fill-budget="${v}">${chips.format(v)}</button>`).join('')}
          </div>
          <input id="budget" name="budget" type="number" inputmode="numeric" value="1000" min="1" max="1000000000" step="1" required>
          <button ${!players.length ? 'disabled' : ''}>Почати гру</button>
          ${!players.length ? '<p>Для старту потрібен хоча б один гравець (ведучий не грає).</p>' : ''}
        </form>` : '<p>Чекаємо, поки ведучий почне гру.</p>'}</section>`
  } else {
    const betting = phase === 'betting'
    const bettors = players.filter(player => player.stake > 0)
    const limit = me ? Math.floor(me.balance + me.stake) : 0
    const allPicked = bettors.length > 0 && bettors.every(p => selectedOutcomes[p.id])

    screen.innerHTML = `
      <section class="poker-table card">
        <div class="table-top">
          <span class="kicker">Блекджек · Роздача #${round}</span>
          <span class="street-pill ${!betting ? 'street-showdown' : ''}">${betting ? 'Ставки відкрито' : 'Роздача карт'}</span>
          <span class="blinds-tag">Дилер: ${dealerLabel}</span>
        </div>
        <div class="table-pot">
          <span>Загалом у ставках</span>
          <strong>${chips.format(bettors.reduce((sum, p) => sum + p.stake, 0))}</strong>
        </div>
      </section>

      ${canControlDealer ? `<div class="host-hint"><span class="host-hint-icon" aria-hidden="true">!</span><p>${blackjackHostHint(phase, dealerLabel)}</p></div>` : ''}

      ${!host && me ? `<section class="card action-card ${betting && !iAmDealer && !me.ready ? 'my-turn' : ''}">
        <div class="action-head">
          <h2>Твій баланс · ${chips.format(me.balance)}</h2>
          <span>${iAmDealer ? 'Ти дилер у цій роздачі' : (me.stake > 0 ? `Ставка: ${chips.format(me.stake)}` : '')}</span>
        </div>
        ${iAmDealer ? `
          <p class="turn-status">Ти роздаєш карти в цій роздачі та фіксуєш результати нижче.</p>
          ${betting ? `<div class="dealer-actions-inline">
            <button type="button" class="quiet btn-xs" data-action="decline-dealer">Відмовитись бути дилером</button>
          </div>` : ''}
        ` : betting ? (
          me.ready
            ? `<p class="turn-status">Ставка <strong>${chips.format(me.stake)}</strong> підтверджена. Чекаємо інших гравців…</p>
               <div class="dealer-actions-inline">
                 <button class="quiet" data-action="unready">Змінити ставку</button>
                 ${!me.canDeal ? '<button type="button" class="quiet btn-xs" data-action="opt-in-dealer">Можу бути дилером</button>' : ''}
               </div>`
            : limit > 0
              ? `<form data-blackjack="bet" class="poker-raise">
                  <div class="chip-presets">
                    ${[10, 25, 50, 100, 500].filter(v => v <= limit).map(v => `<button type="button" class="quiet chip-btn" data-add-chip="${v}">+${v}</button>`).join('')}
                    ${me.lastStake > 0 && me.lastStake <= limit ? `<button type="button" class="quiet" data-set-stake="${me.lastStake}">Повтор (${chips.format(me.lastStake)})</button>` : ''}
                    <button type="button" class="quiet" data-set-stake="${limit}">Ол-ін</button>
                    <button type="button" class="quiet" data-set-stake="0">Скинути</button>
                  </div>
                  <div class="poker-bet-form">
                    <label for="stake">Сума ставки (до ${chips.format(limit)})</label>
                    <input id="stake" name="stake" type="number" inputmode="numeric" min="1" max="${limit}" step="1"
                      value="${me.stake || me.lastStake || Math.min(25, limit)}" required>
                    <button>Готовий ✓</button>
                  </div>
                </form>
                ${!me.canDeal ? '<div class="dealer-actions-inline"><button type="button" class="quiet btn-xs" data-action="opt-in-dealer">Можу бути дилером</button></div>' : ''}`
              : `<p>У тебе закінчилися фішки. Попроси ведучого про докуп.</p>
                 ${!me.canDeal ? '<div class="dealer-actions-inline"><button type="button" class="quiet btn-xs" data-action="opt-in-dealer">Можу бути дилером</button></div>' : ''}`
        ) : `
          <p class="turn-status">${me.stake > 0 ? `Твоя ставка у грі: <strong>${chips.format(me.stake)}</strong>. Дилер внесе результат після роздачі.` : 'Ти пропускаєш цю роздачу.'}</p>
          ${me.stake > 0 && me.balance >= me.stake ? `<button class="quiet" data-action="double">Подвоїти ставку (×2 → ${chips.format(me.stake * 2)})</button>` : ''}
        `}
      </section>` : ''}

      <section class="poker-seats" aria-label="Гравці за столом">
        ${players.map(player => {
          const isD = player.id === dealerId
          return `
          <article class="seat ${player === me ? 'seat-me' : ''} ${isD || (betting && player.ready) ? 'seat-active' : ''}">
            <div class="seat-head">
              <strong class="seat-name">${escape(player.name)}${player === me ? ' (ти)' : ''}</strong>
              <span class="seat-badges">
                ${isD ? '<span class="badge badge-dealer" title="Дилер">D</span>' : ''}
                ${!isD && betting && player.ready ? '<span class="badge badge-turn">Готовий</span>' : ''}
              </span>
            </div>
            <div class="seat-stack">${chips.format(player.balance)}</div>
            <div class="seat-meta">
              <span>${isD ? 'Дилер роздачі' : `Ставка: ${chips.format(player.stake)}`}</span>
              <span>${isD ? 'Роздає' : player.stake > 0 ? (betting ? (player.ready ? '✓' : 'Обирає…') : 'У грі') : '—'}</span>
            </div>
          </article>`
        }).join('')}
      </section>

      ${canControlDealer ? `<section class="card ${!betting ? 'showdown-card' : ''}">
        <h2>${iAmDealer ? 'Керування роздачею (ти дилер)' : 'Керування столом (Ведучий)'}</h2>
        ${betting ? `
          <p>Коли всі гравці натиснуть «Готовий», роздача почнеться автоматично.</p>
          ${bettors.length ? '<button data-action="lock">Закрити ставки зараз →</button>' : '<p>Очікуємо першої ставки…</p>'}
          ${host ? `<details class="poker-raise">
            <summary>Докупити фішки гравцям</summary>
            <div class="tools-section">
              ${players.map(player => `<form class="poker-bet-form" data-rebuy="${player.id}">
                <label for="rebuy-${player.id}">${escape(player.name)} (баланс ${chips.format(player.balance)})</label>
                <input id="rebuy-${player.id}" name="amount" type="number" inputmode="numeric" value="1000" min="1" max="1000000000" step="1" required>
                <button class="quiet">+ Докупити</button>
              </form>`).join('')}
            </div>
          </details>` : ''}
        ` : `
          <form data-blackjack="settle" class="poker-raise">
            <p>Оберіть результат для кожного гравця:</p>
            ${bettors.map(player => `
              <div class="bj-player-outcome">
                <div class="bj-player-label"><strong>${escape(player.name)}</strong> · ставка ${chips.format(player.stake)}</div>
                <div class="outcome-grid">
                  ${Object.entries(outcomes).map(([value, label]) => `
                    <button type="button" class="quiet outcome-btn outcome-${value}"
                      data-outcome-player="${player.id}" data-outcome-value="${value}"
                      aria-pressed="${selectedOutcomes[player.id] === value ? 'true' : 'false'}">${label}</button>
                  `).join('')}
                </div>
              </div>
            `).join('')}
            <button id="bj-settle-btn" ${allPicked ? '' : 'disabled'}>Завершити роздачу й виплатити</button>
          </form>
        `}
        ${bettors.length ? '<button class="quiet poker-refund" data-action="refund">Скасувати роздачу й повернути ставки</button>' : ''}
      </section>
      ${renderBlackjackGuide(guideOpen)}` : ''}

      ${lastResults ? `<details class="card" open><summary>Попередня роздача</summary><ul>${lastResults.map(result => `<li>
        <span>${escape(result.name)} · ${outcomes[result.outcome]}</span><strong>${changes.format(result.change)}</strong></li>`).join('')}</ul></details>` : ''}`
  }

  const field = screen.querySelector('#stake')
  if (field && draft?.id === field.id && draft.defaultValue === field.defaultValue) {
    field.value = draft.value
    if (keepFocus) field.focus({ preventScroll: true })
  }
}
