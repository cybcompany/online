import { DurableObject } from 'cloudflare:workers'
import QRCode from 'qrcode'
import { handlePlanner } from './planner.js'
import { playPoker, pokerPlayer, pokerView } from './poker.js'
import { playBlackjack, blackjackPlayer, blackjackView } from './blackjack.js'

const fail = (message, status = 400) => Response.json({ message }, { status })
const clean = (value, limit) => typeof value === 'string' ? value.trim().slice(0, limit) : ''
const questionsOf = player => player.questions ?? (player.question ? [player.question] : [])
const submittedQuestions = game => game.players.flatMap(player =>
  questionsOf(player).map(question => ({ author: player.name, question }))
)
const day = 86_400_000

export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    if (url.pathname === '/api/recover-162444') {
      const secret = env.ROOM_RECOVERY_TOKEN
      if (!secret || request.method !== 'GET' || request.headers.get('Authorization') !== 'Bearer ' + secret) {
        return fail('Невідомий запит.', 404)
      }
      return env.ROOMS.getByName('162444').fetch(new Request(url.origin + '/recover'))
    }
    const planner = url.pathname.match(/^\/api\/planner(?:\/([a-f0-9-]{36}))?$/)
    if (planner) {
      const id = planner[1] ?? crypto.randomUUID()
      const action = planner[1] ? 'event' : 'create'
      return env.ROOMS.getByName('planner:' + id).fetch(new Request(url.origin + '/planner/' + action + '/' + id, request))
    }
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request)
    const table = url.pathname.match(/^\/api\/(poker|blackjack)\//)?.[1]
    const apiPath = url.pathname.slice(table ? '/api/'.length + table.length : '/api'.length)
    const roomName = code => table ? table + ':' + code : code
    if (apiPath === '/create' && request.method === 'POST') {
      const createPath = url.origin + (table ? '/' + table + '-create' : '/create')
      for (let attempt = 0; attempt < 8; attempt++) {
        const code = String(100000 + crypto.getRandomValues(new Uint32Array(1))[0] % 900000)
        const result = await env.ROOMS.getByName(roomName(code)).fetch(table
          ? new Request(createPath, request.clone())
          : new Request(createPath, { method: 'POST' }))
        if (result.status === 409) continue
        if (!result.ok) return result
        const session = await result.json()
        return Response.json({ ...session, code })
      }
      return fail('Не вдалося створити кімнату. Спробуй ще раз.', 503)
    }
    const match = apiPath.match(/^\/(\d{6})\/(join|action|live|state|qr)$/)
    if (!match) return fail('Невідомий запит.', 404)
    if (match[2] === 'qr' && request.method === 'GET') {
      const { modules } = QRCode.create(url.origin + (table ? '/' + table : '/games') + '?room=' + match[1])
      const size = modules.size + 8
      const cells = []
      for (let row = 0; row < modules.size; row++) {
        for (let col = 0; col < modules.size; col++) {
          if (modules.get(row, col)) cells.push(`M${col + 4} ${row + 4}h1v1h-1z`)
        }
      }
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="white"/><path d="${cells.join('')}"/></svg>`
      return new Response(svg, { headers: { 'Content-Type': 'image/svg+xml' } })
    }
    return env.ROOMS.getByName(roomName(match[1])).fetch(new Request(url.origin + '/' + match[2] + url.search, request))
  }
}

export class Room extends DurableObject {
  async fetch(request) {
    const url = new URL(request.url)
    if (url.pathname.startsWith('/planner/')) return handlePlanner(this.ctx, request, url)
    const action = url.pathname.slice(1)
    if (action === 'recover') {
      const game = await this.ctx.storage.get('game')
      return Response.json(game ? { questions: submittedQuestions(game) } : { message: 'Запис game відсутній.' }, {
        status: game ? 200 : 404,
        headers: { 'Cache-Control': 'no-store' }
      })
    }
    if (action === 'live') {
      if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return fail('Потрібне WebSocket-з’єднання.', 426)
      if (!(await this.ctx.storage.get('game'))) return fail('Кімнату не знайдено.', 404)
      const [client, server] = Object.values(new WebSocketPair())
      this.ctx.acceptWebSocket(server)
      return new Response(null, { status: 101, webSocket: client })
    }
    const token = request.headers.get('Authorization')
    if (action === 'state' && request.method === 'GET') {
      const game = await this.ctx.storage.get('game')
      if (!game) return fail('Кімнату не знайдено.', 404)
      if (token !== game.host && !game.players.some(p => p.token === token)) return fail('Сесія завершилася.', 403)
      const state = game.blackjack ? blackjackView(game, token)
        : game.poker ? pokerView(game, token) : this.view(game, token)
      return Response.json(state, { headers: { 'Cache-Control': 'no-store' } })
    }
    if (request.method !== 'POST') return fail('Метод недоступний.', 405)
    let body = {}
    if (action !== 'create') {
      const reader = request.body?.getReader()
      const decoder = new TextDecoder()
      let raw = ''
      let bytes = 0
      try {
        while (reader) {
          const { done, value } = await reader.read()
          if (done) break
          bytes += value.length
          if (bytes > 4096) {
            await reader.cancel()
            return fail('Запит завеликий.', 413)
          }
          raw += decoder.decode(value, { stream: true })
        }
        body = JSON.parse(raw + decoder.decode())
        if (!body || typeof body !== 'object') return fail('Некоректний запит.')
      } catch {
        return fail('Некоректний запит.')
      }
    }
    return this.ctx.blockConcurrencyWhile(async () => {
      let game = await this.ctx.storage.get('game')
      if (['create', 'poker-create', 'blackjack-create'].includes(action)) {
        if (game) return fail('Код зайнятий.', 409)
        game = { host: crypto.randomUUID(), phase: 'lobby', players: [], rounds: [], index: 0 }
        if (action === 'poker-create') {
          const name = clean(body.name, 28)
          if (!name) return fail('Введи своє ім’я.')
          game = {
            poker: true, host: game.host, phase: 'lobby', pot: 0, hand: 1, street: 1, price: 0,
            players: [pokerPlayer(name, game.host)]
          }
        }
        if (action === 'blackjack-create') {
          const name = clean(body.name, 28)
          if (!name) return fail('Введи своє ім’я.')
          game = {
            blackjack: true, host: game.host, phase: 'lobby', round: 1, revision: 0,
            players: [blackjackPlayer(name, game.host)]
          }
        }
        await this.ctx.storage.setAlarm(Date.now() + day)
        await this.ctx.storage.put('game', game)
        return Response.json({ token: game.host })
      }
      if (!game) return fail('Кімнату не знайдено.', 404)
      let result = {}
      if (action === 'join') {
        const name = clean(body.name, 28)
        if (game.phase !== 'lobby') return fail('Гра вже почалася.')
        if (!name) return fail('Введи своє ім’я.')
        if (game.players.some(p => p.name.toLowerCase() === name.toLowerCase())) return fail('Це ім’я вже зайняте.')
        if (game.players.length >= 40) return fail('Кімната заповнена.')
        const player = game.blackjack ? blackjackPlayer(name)
          : game.poker ? pokerPlayer(name)
          : { id: crypto.randomUUID(), token: crypto.randomUUID(), name, questions: [], score: 0 }
        game.players.push(player)
        result = { token: player.token }
      } else if (game.poker || game.blackjack) {
        if (action !== 'action') return fail('Невідомий запит.', 404)
        if (!game.players.some(player => player.token === token)) return fail('Сесія завершилася.', 403)
        const problem = game.blackjack ? playBlackjack(game, token, body) : playPoker(game, token, body)
        if (problem) return fail(problem, 409)
      } else {
        const player = game.players.find(p => p.token === token)
        const host = token === game.host
        if (!player && !host) return fail('Сесія завершилася.', 403)
        const round = game.rounds[game.index]
        if (body.type === 'question' && player && game.phase === 'lobby') {
          const question = clean(body.question, 240)
          if (!question) return fail('Введи питання.')
          const questions = questionsOf(player)
          if (questions.length >= 20) return fail('Можна додати до 20 питань.')
          player.questions = [...questions, question]
        } else if (body.type === 'start' && host && game.phase === 'lobby') {
          if (game.players.length < 2 || !game.players.some(p => questionsOf(p).length)) return fail('Потрібні щонайменше двоє гравців і одне питання.')
          game.rounds = game.players.flatMap(p => questionsOf(p).map(question => ({ question, votes: {} })))
          for (let i = game.rounds.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1))
            const previous = game.rounds[i]
            game.rounds[i] = game.rounds[j]
            game.rounds[j] = previous
          }
          game.phase = 'vote'
        } else if (body.type === 'vote' && player && game.phase === 'vote' && body.index === game.index) {
          if (!game.players.some(p => p.id === body.target)) return fail('Обери гравця.')
          if (round.votes[player.id]) return fail('Твій голос уже враховано.')
          round.votes[player.id] = body.target
          if (Object.keys(round.votes).length === game.players.length) this.reveal(game, round)
        } else if (body.type === 'reveal' && host && game.phase === 'vote' && body.index === game.index) {
          this.reveal(game, round)
        } else if (body.type === 'next' && host && game.phase === 'results' && body.index === game.index) {
          if (game.index + 1 === game.rounds.length) game.phase = 'final'
          else {
            game.index++
            game.phase = 'vote'
          }
        } else return fail('Ця дія зараз недоступна.', 409)
      }
      await this.ctx.storage.put('game', game)
      for (const socket of this.ctx.getWebSockets()) {
        try { socket.send('update') } catch {}
      }
      return Response.json(result)
    })
  }

  reveal(game, round) {
    const counts = new Map()
    for (const target of Object.values(round.votes)) counts.set(target, (counts.get(target) || 0) + 1)
    round.results = game.players.filter(p => counts.has(p.id)).map(p => {
      const score = counts.get(p.id)
      p.score += score
      return { name: p.name, score }
    })
    game.phase = 'results'
  }

  view(game, token) {
    const me = game.players.find(p => p.token === token)
    const round = game.rounds[game.index]
    return {
      host: token === game.host,
      me: me?.name,
      myQuestions: me && questionsOf(me),
      submittedQuestions: token === game.host && game.phase === 'final'
        ? submittedQuestions(game)
        : undefined,
      players: game.players.map(p => ({ id: p.id, name: p.name, questionCount: questionsOf(p).length })),
      phase: game.phase,
      index: game.index,
      total: game.rounds.length,
      question: round?.question,
      voted: Boolean(me && round?.votes[me.id]),
      voteCount: round ? Object.keys(round.votes).length : 0,
      results: game.phase === 'final' ? game.players.map(p => ({ name: p.name, score: p.score })) : round?.results
    }
  }

  async alarm() {
    for (const socket of this.ctx.getWebSockets()) socket.close(1000, 'Room expired')
    await this.ctx.storage.deleteAll()
  }
}
