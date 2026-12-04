export const maxBudget = 1_000_000_000

export function pokerPlayer(name, token = crypto.randomUUID()) {
  return {
    id: crypto.randomUUID(),
    token,
    name,
    balance: 0,
    stake: 0,
    streetStake: 0,
    folded: false,
    acted: false,
    lastAction: ''
  }
}

function nextEligibleIndex(players, fromIndex, predicate) {
  if (!players.length) return -1
  const start = fromIndex >= 0 ? fromIndex : -1
  for (let i = 1; i <= players.length; i++) {
    const idx = (start + i) % players.length
    if (predicate(players[idx])) return idx
  }
  return -1
}

function postBlind(game, player, amount, label) {
  const paid = Math.min(amount, player.balance)
  player.balance -= paid
  player.stake += paid
  player.streetStake += paid
  player.lastAction = label
  game.pot += paid
  return paid
}

function startHand(game) {
  game.pot = 0
  game.price = 0
  game.street = 1
  game.roundClosed = false
  game.sbId = null
  game.bbId = null

  for (const player of game.players) {
    player.stake = 0
    player.streetStake = 0
    player.acted = false
    player.folded = player.balance <= 0
    player.lastAction = player.folded ? 'Без фішок' : ''
  }

  const active = game.players.filter(p => !p.folded)
  if (active.length < 2) {
    game.phase = 'waiting'
    game.turnIndex = -1
    return
  }

  game.phase = 'playing'
  if (game.hand === 1 && game.dealerIndex >= 0 && !game.players[game.dealerIndex]?.folded) {
    // keep initial dealer if valid
  } else {
    game.dealerIndex = nextEligibleIndex(game.players, game.dealerIndex ?? -1, p => !p.folded)
  }

  const sbIndex = active.length === 2
    ? game.dealerIndex
    : nextEligibleIndex(game.players, game.dealerIndex, p => !p.folded)
  const bbIndex = nextEligibleIndex(game.players, sbIndex, p => !p.folded)

  game.sbId = game.players[sbIndex].id
  game.bbId = game.players[bbIndex].id

  const sb = game.smallBlind || 0
  const bb = game.bigBlind || 0
  let maxBlind = 0
  if (sb > 0) maxBlind = Math.max(maxBlind, postBlind(game, game.players[sbIndex], sb, 'Малий блайнд'))
  if (bb > 0) maxBlind = Math.max(maxBlind, postBlind(game, game.players[bbIndex], bb, 'Великий блайнд'))
  game.price = maxBlind

  const firstActorStart = bb > 0 || active.length > 2 ? bbIndex : game.dealerIndex
  game.turnIndex = nextEligibleIndex(game.players, firstActorStart, p => !p.folded && p.balance > 0)
  if (game.turnIndex === -1) {
    game.phase = 'showdown'
  }
}

function advanceAfterAction(game) {
  const notFolded = game.players.filter(p => !p.folded)
  if (notFolded.length === 1) {
    const soleWinner = notFolded[0]
    const won = game.pot
    soleWinner.balance += won
    game.lastResult = { winners: [soleWinner.name], amount: won, byFold: true }
    game.hand++
    startHand(game)
    return
  }

  const canBet = notFolded.filter(p => p.balance > 0)
  const allMatched = canBet.every(p => p.streetStake === game.price && p.acted)

  if (allMatched || canBet.length === 0) {
    if (game.street < 4 && canBet.length >= 2) {
      game.street++
      game.price = 0
      for (const p of game.players) {
        p.streetStake = 0
        p.acted = false
        if (!p.folded) p.lastAction = p.balance === 0 ? 'Ол-ін' : ''
      }
      game.turnIndex = nextEligibleIndex(game.players, game.dealerIndex, p => !p.folded && p.balance > 0)
    } else {
      game.phase = 'showdown'
      game.turnIndex = -1
    }
    return
  }

  game.turnIndex = nextEligibleIndex(
    game.players,
    game.turnIndex,
    p => !p.folded && p.balance > 0 && !(p.streetStake === game.price && p.acted)
  )
}

export function pokerView(game, token) {
  const me = game.players.find(player => player.token === token)
  const active = game.players.filter(p => !p.folded && (p.balance > 0 || p.stake > 0))
  const turnPlayer = game.phase === 'playing' && game.turnIndex >= 0 ? game.players[game.turnIndex] : null
  const dealer = game.dealerIndex >= 0 ? game.players[game.dealerIndex] : null
  const maxRaiseTo = me ? me.streetStake + me.balance : 0

  return {
    host: token === game.host,
    me: me?.id,
    phase: game.phase,
    hand: game.hand,
    street: game.street,
    price: game.price,
    pot: game.pot,
    smallBlind: game.smallBlind || 0,
    bigBlind: game.bigBlind || 0,
    dealerId: dealer?.id ?? null,
    sbId: game.sbId ?? null,
    bbId: game.bbId ?? null,
    turnId: turnPlayer?.id ?? null,
    maxRaiseTo,
    complete: game.phase === 'showdown',
    lastResult: game.lastResult ?? null,
    canAward: game.phase === 'showdown' && active.length > 0,
    players: game.players.map(({ id, name, balance, stake, streetStake, folded, acted, lastAction }) =>
      ({ id, name, balance, stake, streetStake, folded, acted, lastAction }))
  }
}

export function playPoker(game, token, body) {
  const host = token === game.host
  if (game.phase === 'lobby') {
    if (!host || body.type !== 'start') return 'Спочатку ведучий має почати гру.'
    if (game.players.length < 2) return 'Потрібні щонайменше двоє гравців.'
    if (!Number.isSafeInteger(body.budget) || body.budget < 1 || body.budget > maxBudget) {
      return 'Введи цілий стартовий бюджет від 1 до 1 000 000 000.'
    }
    const sb = Number.isSafeInteger(body.smallBlind) && body.smallBlind >= 0 ? body.smallBlind : 0
    const bb = Number.isSafeInteger(body.bigBlind) && body.bigBlind >= 0 ? body.bigBlind : 0
    if (sb > body.budget || bb > body.budget || (sb > 0 && bb > 0 && sb > bb)) {
      return 'Блайнди мають бути не більші за стартовий бюджет, а великий блайнд — не менший за малий.'
    }
    game.smallBlind = sb
    game.bigBlind = bb
    game.dealerIndex = 0
    for (const player of game.players) player.balance = body.budget
    startHand(game)
    return
  }

  if (host && body.type === 'rebuy') {
    const player = game.players.find(candidate => candidate.id === body.player)
    if (!player) return 'Гравця не знайдено.'
    if (!Number.isSafeInteger(body.amount) || body.amount < 1 || body.amount > maxBudget) {
      return 'Введи цілу суму докупу.'
    }
    player.balance += body.amount
    if (game.phase === 'waiting') {
      const withChips = game.players.filter(p => p.balance > 0)
      if (withChips.length >= 2) startHand(game)
    }
    return
  }

  if (game.phase === 'waiting') {
    return 'Потрібні щонайменше двоє гравців із фішками. Ведучий може докупити фішки.'
  }

  if (body.hand !== game.hand) return 'Ця роздача вже завершилася.'

  if (['check', 'call', 'raise', 'fold'].includes(body.type)) {
    if (game.phase !== 'playing') return 'Коло ставок уже завершено.'
    if (body.street !== game.street) return 'Це коло ставок уже завершилося.'
    const turnPlayer = game.players[game.turnIndex]
    if (!turnPlayer || turnPlayer.token !== token) return 'Зараз хід іншого гравця.'
    if (body.price !== game.price) return 'Ставка за столом змінилася. Перевір суму.'

    const due = Math.max(0, game.price - turnPlayer.streetStake)
    if (body.type === 'fold') {
      turnPlayer.acted = true
      turnPlayer.folded = true
      turnPlayer.lastAction = 'Фолд'
      advanceAfterAction(game)
      return
    }
    if (body.type === 'check') {
      if (due > 0) return 'Чек зараз недоступний.'
      turnPlayer.acted = true
      turnPlayer.lastAction = 'Чек'
      advanceAfterAction(game)
      return
    }

    let amount = Math.min(due, turnPlayer.balance)
    if (body.type === 'raise') {
      const maxRaiseTo = turnPlayer.streetStake + turnPlayer.balance
      if (!Number.isSafeInteger(body.target) || body.target <= game.price || body.target > maxRaiseTo) {
        return 'Вкажи нову ставку в межах доступного діапазону.'
      }
      amount = body.target - turnPlayer.streetStake
      game.price = body.target
      for (const other of game.players) {
        if (!other.folded && other.balance > 0 && other !== turnPlayer) other.acted = false
      }
      turnPlayer.lastAction = amount === turnPlayer.balance ? 'Ол-ін' : (due === 0 ? 'Ставка' : 'Рейз')
    } else {
      if (amount <= 0) return 'Кол зараз недоступний.'
      turnPlayer.lastAction = amount === turnPlayer.balance ? 'Ол-ін' : 'Кол'
    }

    turnPlayer.balance -= amount
    turnPlayer.streetStake += amount
    turnPlayer.stake += amount
    turnPlayer.acted = true
    game.pot += amount
    advanceAfterAction(game)
    return
  }

  if (!host) return 'Ця дія доступна лише ведучому.'

  if (body.type === 'finish-round') {
    if (game.phase !== 'playing') return 'Раунд уже завершено.'
    game.phase = 'showdown'
    game.turnIndex = -1
    return
  }

  if (body.type === 'edit-stake') {
    const player = game.players.find(candidate => candidate.id === body.player)
    if (!player) return 'Гравця не знайдено.'
    if (body.previous !== player.streetStake) return 'Ставка гравця змінилася. Перевір суму.'
    const limit = player.balance + player.streetStake
    if (!Number.isSafeInteger(body.amount) || body.amount < 0 || body.amount > limit) {
      return 'Введи цілу суму в межах доступного діапазону.'
    }
    const difference = body.amount - player.streetStake
    if (!difference) return
    player.streetStake = body.amount
    player.stake += difference
    player.balance -= difference
    game.pot += difference

    const maxPrice = Math.max(0, ...game.players.filter(p => !p.folded).map(p => p.streetStake))
    if (game.phase === 'playing' && maxPrice !== game.price) {
      for (const candidate of game.players) {
        if (!candidate.folded && candidate.balance > 0) candidate.acted = false
      }
    }
    game.price = maxPrice
    return
  }

  if (body.type === 'award') {
    if (game.phase !== 'showdown') return 'Спочатку завершіть торги.'
    if (body.pot !== game.pot) return 'Банк змінився. Перевір суму перед підтвердженням.'
    const winnerIds = Array.isArray(body.winners) ? body.winners : (body.winner ? [body.winner] : [])
    const eligible = game.players.filter(p => !p.folded && (p.balance > 0 || p.stake > 0))
    const selected = eligible.filter(p => winnerIds.includes(p.id))
    if (!selected.length) return 'Обери хоча б одного переможця.'

    const share = Math.floor(game.pot / selected.length)
    let remainder = game.pot % selected.length
    for (const winner of selected) {
      winner.balance += share + (remainder > 0 ? 1 : 0)
      if (remainder > 0) remainder--
    }
    game.lastResult = {
      winners: selected.map(w => w.name),
      amount: game.pot,
      byFold: false
    }
    game.hand++
    startHand(game)
    return
  }

  if (body.type === 'refund') {
    if (body.pot !== game.pot) return 'Банк змінився. Перевір суму перед підтвердженням.'
    const refunded = game.pot
    for (const player of game.players) {
      player.balance += player.stake
    }
    game.lastResult = { winners: [], amount: refunded, byFold: false }
    game.hand++
    startHand(game)
    return
  }

  return 'Ця дія зараз недоступна.'
}
