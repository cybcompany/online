import { emptyDay, slotsPerDay } from './public/planner-slots.js'

const retention = 3 * 86_400_000
const maxDays = 366
const votePrefix = 'vote:'
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/
const json = (data, status = 200) => Response.json(data, {
  status, headers: { 'Cache-Control': 'no-store' }
})
const fail = (message, status = 400) => json({ message }, status)

function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(value + 'T00:00:00Z')
  return Number.isFinite(+date) && date.toISOString().slice(0, 10) === value
}

async function readBody(request) {
  if (!request.body) return null
  const reader = request.body.getReader()
  const decoder = new TextDecoder()
  let raw = ''
  let size = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) return JSON.parse(raw + decoder.decode())
      size += value.length
      if (size > 48_000) {
        await reader.cancel()
        return null
      }
      raw += decoder.decode(value, { stream: true })
    }
  } catch {
    return null
  }
}

async function readVotes(storage, event) {
  const votes = new Map(Object.entries(event.votes ?? {}).map(([key, vote]) => {
    const choices = Object.fromEntries(event.dates.flatMap((date, index) => {
      const status = vote.choices[index]
      return status === 'yes' || status === 'maybe' ? [[date, status]] : []
    }))
    return [key, { name: vote.name, choices }]
  }))
  for (const [key, vote] of await storage.list({ prefix: votePrefix })) {
    votes.set(key.slice(votePrefix.length), vote)
  }
  return votes
}

function view(event, token, votes) {
  return {
    title: event.title, expiresAt: event.expiresAt, withTime: true,
    isHost: token === event.host, ownVote: votes.get(token) ?? null,
    participants: [...votes.values()]
  }
}

export async function handlePlanner(ctx, request, url) {
  const [, , action, id] = url.pathname.split('/')
  if (!uuid.test(id)) return fail('Подію не знайдено.', 404)
  const token = request.headers.get('Authorization') ?? ''
  if (action === 'event' && request.method === 'GET') {
    const event = await ctx.storage.get('event')
    if (!event || event.expiresAt <= Date.now()) return fail('Подію не знайдено або минуло 3 доби.', 404)
    return json(view(event, token, await readVotes(ctx.storage, event)))
  }
  if (request.method !== 'POST') return fail('Метод недоступний.', 405)
  const body = await readBody(request)
  if (!body || typeof body !== 'object') return fail('Некоректний запит.')

  if (action === 'create') {
    const title = typeof body.title === 'string' ? body.title.trim() : ''
    if (!title || title.length > 100) return fail('Введи назву до 100 символів.')
    const host = crypto.randomUUID()
    const expiresAt = Date.now() + retention
    await ctx.storage.transaction(async storage => {
      await storage.put('event', { title, host, expiresAt })
      await storage.setAlarm(expiresAt)
    })
    return json({ id, token: host }, 201)
  }

  if (!uuid.test(token)) return fail('Не вдалося визначити учасника.', 403)
  const name = typeof body.name === 'string' ? body.name.trim() : ''
  if (!name || name.length > 50) return fail('Введи ім’я до 50 символів.')
  return ctx.storage.transaction(async storage => {
    const event = await storage.get('event')
    if (!event || event.expiresAt <= Date.now()) return fail('Подію не знайдено або минуло 3 доби.', 404)
    const field = body.slots === undefined ? 'choices' : 'slots'
    const availability = body[field]
    if (!availability || typeof availability !== 'object' || Array.isArray(availability)) {
      return fail('Перевір доступність у календарі.')
    }
    const days = Object.entries(availability)
    if (days.length > maxDays) return fail('Можна відмітити до 366 днів в одній відповіді.')
    const validDay = field === 'slots'
      ? value => typeof value === 'string' && value.length === slotsPerDay && !/[^012]/.test(value)
      : value => value === 'yes' || value === 'maybe'
    if (!days.every(([date, value]) => validDate(date) && validDay(value))) {
      return fail('Перевір доступність у календарі.')
    }
    const votes = await readVotes(storage, event)
    const guests = votes.size - Number(votes.has(event.host))
    if (!votes.has(token) && token !== event.host && guests >= 100) {
      return fail('Подія досягла ліміту в 100 гостей.', 409)
    }
    const vote = { name, [field]: Object.fromEntries(days.filter(([, value]) => value !== emptyDay)) }
    await storage.put(votePrefix + token, vote)
    votes.set(token, vote)
    return json(view(event, token, votes))
  })
}
