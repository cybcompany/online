const retention = 3 * 86_400_000
const statuses = ['yes', 'maybe', 'no']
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
      if (size > 4096) {
        await reader.cancel()
        return null
      }
      raw += decoder.decode(value, { stream: true })
    }
  } catch {
    return null
  }
}

function view(event, token) {
  const votes = Object.values(event.votes)
  const results = event.dates.map((date, index) => {
    const counts = { yes: 0, maybe: 0, no: 0 }
    for (const vote of votes) counts[vote.choices[index]]++
    return { date, ...counts }
  })
  return {
    title: event.title, dates: event.dates, expiresAt: event.expiresAt,
    isHost: token === event.host, ownVote: event.votes[token] ?? null,
    responseCount: votes.length, results
  }
}

export async function handlePlanner(ctx, request, url) {
  const [, , action, id] = url.pathname.split('/')
  if (!uuid.test(id)) return fail('Подію не знайдено.', 404)
  const token = request.headers.get('Authorization') ?? ''
  if (action === 'event' && request.method === 'GET') {
    const event = await ctx.storage.get('event')
    if (!event || event.expiresAt <= Date.now()) return fail('Подію не знайдено або минуло 3 доби.', 404)
    return json(view(event, uuid.test(token) ? token : ''))
  }
  if (request.method !== 'POST') return fail('Метод недоступний.', 405)
  const body = await readBody(request)
  if (!body || typeof body !== 'object') return fail('Некоректний запит.')

  if (action === 'create') {
    const title = typeof body.title === 'string' ? body.title.trim() : ''
    if (!title || title.length > 100) return fail('Введи назву до 100 символів.')
    if (!Array.isArray(body.dates) || body.dates.length < 1 || body.dates.length > 31 || !body.dates.every(validDate)) {
      return fail('Додай від 1 до 31 коректної дати.')
    }
    const dates = [...new Set(body.dates)].sort()
    const host = crypto.randomUUID()
    const expiresAt = Date.now() + retention
    await ctx.storage.transaction(async storage => {
      await storage.put('event', { title, dates, host, expiresAt, votes: {} })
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
    if (!Array.isArray(body.choices) || body.choices.length !== event.dates.length ||
        !body.choices.every(choice => statuses.includes(choice))) return fail('Перевір відповіді для всіх дат.')
    if (!event.votes[token] && token !== event.host &&
        Object.keys(event.votes).filter(key => key !== event.host).length >= 100) {
      return fail('Подія досягла ліміту в 100 гостей.', 409)
    }
    event.votes[token] = { name, choices: body.choices }
    await storage.put('event', event)
    return json(view(event, token))
  })
}
