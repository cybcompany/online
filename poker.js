export const maxBudget = 1_000_000_000

export function pokerPlayer(name, token = crypto.randomUUID()) {
  return { id: crypto.randomUUID(), token, name, balance: 0, stake: 0 }
}

export function pokerView(game, token) {
  const me = game.players.find(player => player.token === token)
  return {
    host: token === game.host,
    me: me?.id,
    phase: game.phase,
    startingBudget: game.startingBudget,
    hand: game.hand,
    pot: game.pot,
    lastResult: game.lastResult,
    players: game.players.map(({ id, name, balance, stake }) => ({ id, name, balance, stake }))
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
    game.startingBudget = body.budget
    for (const player of game.players) player.balance = body.budget
    game.phase = 'playing'
    return
  }

  if (body.hand !== game.hand) return 'Ця роздача вже завершилася.'
  if (body.type === 'bet') {
    const player = game.players.find(candidate => candidate.token === token)
    if (body.balance !== player.balance) return 'Твій баланс змінився. Перевір ставку.'
    if (!Number.isSafeInteger(body.amount) || body.amount < 1 || body.amount > player.balance) {
      return 'Введи цілу ставку від 1 до суми твого балансу.'
    }
    player.balance -= body.amount
    player.stake += body.amount
    game.pot += body.amount
    return
  }

  if (!host || !['award', 'refund'].includes(body.type)) return 'Ця дія зараз недоступна.'
  if (!game.pot || body.pot !== game.pot) return 'Банк змінився. Перевір суму перед підтвердженням.'
  const winner = game.players.find(player => player.id === body.winner)
  if (body.type === 'award' && !winner) return 'Обери переможця.'
  for (const player of game.players) {
    if (body.type === 'refund') player.balance += player.stake
    else if (player === winner) player.balance += game.pot
    player.stake = 0
  }
  game.lastResult = { winner: body.type === 'award' ? winner.name : null, amount: game.pot }
  game.pot = 0
  game.hand++
}
