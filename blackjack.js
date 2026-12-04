const maxBudget = 1_000_000_000
const payouts = new Map([['lose', 0], ['push', 1], ['win', 2], ['blackjack', 2.5]])

export function blackjackPlayer(name, token = crypto.randomUUID()) {
  return { id: crypto.randomUUID(), token, name, balance: 0, stake: 0, lastStake: 0, ready: false }
}

export function blackjackView(game, token) {
  return {
    host: token === game.host,
    me: game.players.find(player => player.token === token)?.id,
    phase: game.phase,
    round: game.round,
    revision: game.revision,
    lastResults: game.lastResults,
    players: game.players.map(({ id, name, balance, stake, lastStake, ready }) =>
      ({ id, name, balance, stake, lastStake: lastStake || 0, ready: Boolean(ready) }))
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
    game.phase = 'betting'
    return
  }

  if (body.round !== game.round) return 'Ця роздача вже завершилася.'

  if (body.type === 'bet') {
    if (game.phase !== 'betting') return 'Прийом ставок закрито.'
    const player = game.players.find(candidate => candidate.token === token)
    if (!player) return 'Сесія завершилася.'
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

    const active = game.players.filter(p => p.balance + p.stake > 0)
    if (active.length && active.every(p => p.stake > 0 && p.ready)) {
      game.phase = 'results'
    }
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

  if (!host) return 'Ця дія доступна лише ведучому.'

  if (body.type === 'rebuy' && game.phase === 'betting') {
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
  game.phase = 'betting'
  game.round++
  game.revision++
}
