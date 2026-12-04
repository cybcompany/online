const maxBudget = 1_000_000_000
const payouts = new Map([['lose', 0], ['push', 1], ['win', 2], ['blackjack', 2.5]])

export function blackjackPlayer(name, token = crypto.randomUUID()) {
  return { id: crypto.randomUUID(), token, name, balance: 0, stake: 0, lastStake: 0, ready: false, canDeal: true }
}

function pickNextDealer(game, fromIndex) {
  if (game.players.length < 2) {
    game.dealerIndex = -1
    return
  }
  const start = fromIndex >= 0 ? fromIndex : -1
  for (let i = 1; i <= game.players.length; i++) {
    const idx = (start + i) % game.players.length
    if (game.players[idx].canDeal !== false) {
      game.dealerIndex = idx
      return
    }
  }
  game.dealerIndex = -1
}

function maybeStartResults(game) {
  const eligible = game.players.filter((p, idx) => idx !== game.dealerIndex && p.balance + p.stake > 0)
  if (eligible.length && eligible.every(p => p.stake > 0 && p.ready)) {
    game.phase = 'results'
  }
}

export function blackjackView(game, token) {
  const dealer = game.dealerIndex >= 0 ? game.players[game.dealerIndex] : null
  return {
    host: token === game.host,
    me: game.players.find(player => player.token === token)?.id,
    dealerId: dealer?.id ?? null,
    phase: game.phase,
    round: game.round,
    revision: game.revision,
    lastResults: game.lastResults,
    players: game.players.map(({ id, name, balance, stake, lastStake, ready, canDeal }) =>
      ({ id, name, balance, stake, lastStake: lastStake || 0, ready: Boolean(ready), canDeal: canDeal !== false }))
  }
}

export function playBlackjack(game, token, body) {
  const host = token === game.host
  if (game.phase === 'lobby') {
    if (!host || body.type !== 'start') return 'Спочатку ведучий має почати гру.'
    if (!game.players.length) return 'Потрібен хоча б один гравець.'
    if (!Number.isSafeInteger(body.budget) || body.budget < 1 || body.budget > maxBudget) {
      return 'Введи цілий стартовий бюджет від 1 до 1 000 000 000.'
    }
    for (const player of game.players) player.balance = body.budget
    game.dealerIndex = -1
    pickNextDealer(game, -1)
    game.phase = 'betting'
    return
  }

  if (body.round !== game.round) return 'Ця роздача вже завершилася.'

  const currentDealer = game.dealerIndex >= 0 ? game.players[game.dealerIndex] : null
  const isCurrentDealer = (currentDealer && currentDealer.token === token) || host

  if (body.type === 'decline-dealer') {
    if (game.phase !== 'betting') return 'Змінити дилера можна лише до початку роздачі.'
    if (!currentDealer || currentDealer.token !== token) return 'Ти зараз не дилер.'
    currentDealer.canDeal = false
    currentDealer.balance += currentDealer.stake
    currentDealer.stake = 0
    currentDealer.ready = false
    pickNextDealer(game, game.dealerIndex)
    const nextDealer = game.dealerIndex >= 0 ? game.players[game.dealerIndex] : null
    if (nextDealer && nextDealer.stake > 0) {
      nextDealer.balance += nextDealer.stake
      nextDealer.stake = 0
      nextDealer.ready = false
    }
    maybeStartResults(game)
    game.revision++
    return
  }

  if (body.type === 'opt-in-dealer') {
    const player = game.players.find(candidate => candidate.token === token)
    if (!player) return 'Сесія завершилася.'
    player.canDeal = true
    if (game.dealerIndex === -1 && game.players.length >= 2 && game.phase === 'betting') {
      game.dealerIndex = game.players.indexOf(player)
      if (player.stake > 0) {
        player.balance += player.stake
        player.stake = 0
        player.ready = false
      }
    }
    game.revision++
    return
  }

  if (body.type === 'bet') {
    if (game.phase !== 'betting') return 'Прийом ставок закрито.'
    const player = game.players.find(candidate => candidate.token === token)
    if (!player) return 'Сесія завершилася.'
    if (currentDealer === player) return 'Дилер не робить ставку в цій роздачі.'
    if (body.previous !== player.stake) return 'Твоя ставка змінилася. Перевір суму.'
    if (!Number.isSafeInteger(body.amount) || body.amount < 0 || body.amount > player.balance + player.stake) {
      return 'Введи цілу ставку в межах свого балансу.'
    }
    const ready = Boolean(body.ready)
    if (ready && body.amount === 0) return 'Спочатку постав фішки.'
    player.balance += player.stake - body.amount
    player.stake = body.amount
    player.ready = ready
    game.revision++
    maybeStartResults(game)
    return
  }

  if (body.type === 'double') {
    if (game.phase !== 'results') return 'Подвоєння доступне під час роздачі.'
    const player = game.players.find(candidate => candidate.token === token)
    if (!player || player.stake <= 0) return 'У тебе немає активної ставки.'
    if (player.balance < player.stake) return 'Недостатньо фішок для подвоєння.'
    player.balance -= player.stake
    player.stake *= 2
    game.revision++
    return
  }

  if (!isCurrentDealer) return 'Ця дія доступна лише дилеру або ведучому.'

  if (body.type === 'rebuy' && game.phase === 'betting') {
    if (!host) return 'Докупити фішки може лише ведучий.'
    const player = game.players.find(candidate => candidate.id === body.player)
    if (!player) return 'Гравця не знайдено.'
    if (!Number.isSafeInteger(body.amount) || body.amount < 1 || body.amount > maxBudget) {
      return 'Введи цілу суму докупу.'
    }
    player.balance += body.amount
    game.revision++
    return
  }

  if (body.revision !== game.revision) return 'Ставки змінилися. Перевір суми.'
  const bettingPlayers = game.players.filter(player => player.stake > 0)

  if (body.type === 'lock' && game.phase === 'betting') {
    if (!bettingPlayers.length) return 'Потрібна хоча б одна ставка.'
    game.phase = 'results'
    game.revision++
    return
  }

  if (body.type === 'settle' && game.phase === 'results') {
    const outcomes = body.outcomes
    if (!outcomes || bettingPlayers.some(player => !payouts.has(outcomes[player.id]))) {
      return 'Обери результат для кожного гравця зі ставкою.'
    }
    game.lastResults = bettingPlayers.map(player => {
      const outcome = outcomes[player.id]
      const payout = Math.floor(player.stake * payouts.get(outcome))
      const change = payout - player.stake
      player.balance += payout
      player.lastStake = player.stake
      return { name: player.name, outcome, change }
    })
  } else if (body.type === 'refund' && bettingPlayers.length) {
    for (const player of bettingPlayers) {
      player.balance += player.stake
      player.lastStake = player.stake
    }
    game.lastResults = null
  } else return 'Ця дія зараз недоступна.'

  for (const player of game.players) {
    player.stake = 0
    player.ready = false
  }
  pickNextDealer(game, game.dealerIndex)
  game.phase = 'betting'
  game.round++
  game.revision++
}
