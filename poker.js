export const maxBudget = 1_000_000_000

export function pokerPlayer(name, token = crypto.randomUUID()) {
  return { id: crypto.randomUUID(), token, name, balance: 0, stake: 0, streetStake: 0, folded: false, acted: false }
}

function restorePokerRound(game) {
  if (game.street !== undefined) return
  game.street = 1
  game.price = 0
  for (const player of game.players) {
    player.streetStake = 0
    player.folded = false
    player.acted = game.pot > 0
  }
}

function bettingState(game) {
  const active = game.players.filter(player => !player.folded && (player.balance || player.stake))
  const maxRaiseTo = active.length ? Math.min(...active.map(player => player.streetStake + player.balance)) : 0
  const complete = game.roundClosed || active.length < 2 || active.every(player => player.streetStake === game.price &&
    (player.acted || player.balance === 0))
  return { active, maxRaiseTo, complete }
}

export function pokerView(game, token) {
  restorePokerRound(game)
  const me = game.players.find(player => player.token === token)
  const { active, maxRaiseTo, complete } = bettingState(game)
  return {
    host: token === game.host,
    canAdvance: complete && active.length > 1 && active.every(player => player.balance > 0),
    me: me?.id,
    phase: game.phase,
    hand: game.hand,
    street: game.street,
    price: game.price,
    pot: game.pot,
    maxRaiseTo,
    complete,
    roundClosed: Boolean(game.roundClosed),
    lastResult: game.lastResult,
    players: game.players.map(({ id, name, balance, stake, streetStake, folded, acted }) =>
      ({ id, name, balance, stake, streetStake, folded, acted }))
  }
}

export function playPoker(game, token, body) {
  restorePokerRound(game)
  const host = token === game.host
  if (game.phase === 'lobby') {
    if (!host || body.type !== 'start') return 'Спочатку ведучий має почати гру.'
    if (game.players.length < 2) return 'Потрібні щонайменше двоє гравців.'
    if (!Number.isSafeInteger(body.budget) || body.budget < 1 || body.budget > maxBudget) {
      return 'Введи цілий стартовий бюджет від 1 до 1 000 000 000.'
    }
    for (const player of game.players) player.balance = body.budget
    game.phase = 'playing'
    return
  }

  if (body.hand !== game.hand || body.street !== game.street) return 'Це коло ставок уже завершилося.'
  const { active, complete, maxRaiseTo } = bettingState(game)
  if (['check', 'call', 'raise', 'fold'].includes(body.type)) {
    const player = active.find(candidate => candidate.token === token)
    if (!player || !player.balance || player.acted || complete) return 'Ця дія зараз недоступна.'
    if (body.price !== game.price) return 'Ставка за столом змінилася. Перевір суму.'
    const due = game.price - player.streetStake
    if (body.type === 'check' || body.type === 'fold') {
      if (body.type === 'check' && due) return 'Чек зараз недоступний.'
      player.acted = true
      player.folded = body.type === 'fold'
      return
    }

    let amount = due
    if (body.type === 'raise') {
      if (!Number.isSafeInteger(body.target) || body.target <= game.price || body.target > maxRaiseTo) {
        return 'Вкажи нову ставку в межах доступного діапазону.'
      }
      amount = body.target - player.streetStake
      game.price = body.target
      for (const opponent of active) opponent.acted = false
    }
    if (amount <= 0 || amount > player.balance) return 'Кол зараз недоступний.'
    player.balance -= amount
    player.streetStake += amount
    player.stake += amount
    player.acted = true
    game.pot += amount
    return
  }

  if (!host) return 'Ця дія зараз недоступна.'
  if (body.type === 'finish-round') {
    if (complete) return 'Раунд уже завершено.'
    game.roundClosed = true
    return
  }

  if (body.type === 'edit-stake') {
    const player = game.players.find(candidate => candidate.id === body.player)
    if (!player) return 'Гравця не знайдено.'
    if (body.previous !== player.streetStake) return 'Ставка гравця змінилася. Перевір суму.'
    const limit = active.includes(player) && !complete
      ? maxRaiseTo
      : player.balance + player.streetStake
    if (!Number.isSafeInteger(body.amount) || body.amount < 0 || body.amount > limit) {
      return 'Введи цілу суму в межах доступного діапазону.'
    }

    const difference = body.amount - player.streetStake
    if (!difference) return
    player.streetStake = body.amount
    player.stake += difference
    player.balance -= difference
    game.pot += difference

    const price = Math.max(0, ...active.map(candidate => candidate.streetStake))
    if (!complete && price !== game.price) {
      for (const candidate of active) candidate.acted = false
    } else if (!complete && active.includes(player)) {
      player.acted = false
    }
    if (complete) game.roundClosed = true
    game.price = price
    return
  }

  if (body.type === 'next-street') {
    if (!complete || active.length < 2 || !maxRaiseTo || active.some(player => !player.balance)) {
      return 'Наступне коло ставок зараз недоступне.'
    }
    game.street++
    game.roundClosed = false
    game.price = 0
    for (const player of game.players) {
      player.streetStake = 0
      player.acted = false
    }
    return
  }

  if (!['award', 'refund'].includes(body.type)) return 'Ця дія зараз недоступна.'
  if (body.pot !== game.pot) return 'Банк змінився. Перевір суму перед підтвердженням.'
  const winner = active.find(player => player.id === body.winner)
  if (body.type === 'award' && (!complete || !winner)) return 'Заверши коло ставок і обери переможця.'
  for (const player of game.players) {
    if (body.type === 'refund') player.balance += player.stake
    else if (player === winner) player.balance += game.pot
    player.stake = 0
    player.streetStake = 0
    player.folded = false
    player.acted = false
  }
  game.lastResult = { winner: body.type === 'award' ? winner.name : null, amount: game.pot }
  game.pot = 0
  game.price = 0
  game.street = 1
  game.roundClosed = false
  game.hand++
}
