/**
 * Logic tests for the todo-reminder pre-step hook.
 *
 * The plugin is a plain ES module with no Harness imports, so the whole unit is
 * exercisable with a fake session and a fake context: no profile, no archive.
 */

import assert from 'node:assert/strict'
import test from 'node:test'

import { apply, name } from '../index.js'

/** Build a fake session that serves events by sequence number. */
function sessionOf(events) {
  return {
    seq: events.length,
    eventAt(seq) {
      return events[seq]
    },
  }
}

/** Build a fake plugin context that exposes only the pre-step listener. */
function contextOf() {
  const captured = { handler: undefined, warnings: [] }
  const ctx = {
    on(event, handler) {
      assert.equal(event, 'agent/pre-step')
      captured.handler = handler
    },
    logger: {
      warn(message) {
        captured.warnings.push(String(message))
      },
    },
  }
  return { ctx, captured }
}

/** One todo item. */
function todo(content, status) {
  return { content, status }
}

/**
 * Run one pre-step.
 * @param events - session events for the fake log.
 * @param config - plugin config.
 * @param at - turn and step numbers the pre-step reports.
 */
async function run(events, config = {}, at = {}) {
  const { ctx, captured } = contextOf()
  apply(ctx, config)
  assert.ok(captured.handler, 'apply must register a pre-step listener')
  const session = sessionOf(events)
  const decision = await captured.handler(
    { agent: { session }, turn: at.turn, step: at.step, signal: { aborted: false } },
    async () => ({ kind: 'continue', messages: [] }),
  )
  return { decision, captured, session }
}

/** A log where the previous turn had a list and the current one has none. */
function afterListedTurn() {
  return [
    { type: 'turn/start', data: { turn: 1 } },
    { type: 'todo/write', data: { todos: [todo('Раз', 'completed')] } },
    { type: 'turn/start', data: { turn: 2 } },
  ]
}

test('no list in the open turn adds nothing', async () => {
  const { decision } = await run([{ type: 'turn/start', data: { turn: 1 } }])
  assert.equal(decision.messages.length, 0)
})

test('a finished list adds nothing', async () => {
  const { decision } = await run([
    { type: 'todo/write', data: { todos: [todo('Раз', 'completed'), todo('Два', 'completed')] } },
  ])
  assert.equal(decision.messages.length, 0)
})

test('an open list adds one progress reminder with counts and the active item', async () => {
  const { decision } = await run([
    { type: 'todo/write', data: { todos: [todo('Раз', 'completed'), todo('Два', 'in_progress'), todo('Три', 'pending')] } },
  ], { language: 'ru' })
  assert.equal(decision.messages.length, 1)
  const message = decision.messages[0]
  assert.equal(message.role, 'user')
  assert.equal(message.source.kind, name)
  assert.equal(message.source.sections[0].name, 'todo-progress')
  const text = message.content[0].text
  assert.match(text, /Задачи: 1 из 3 закрыто\./)
  assert.match(text, /В работе: «Два»\./)
  assert.match(text, /Не закрыто: «Три»\./)
  assert.match(text, /todo_write/)
})

test('turn/start clears an earlier list', async () => {
  const { decision } = await run([
    { type: 'todo/write', data: { todos: [todo('Раз', 'pending')] } },
    { type: 'turn/start', data: { turn: 2 } },
  ])
  assert.equal(decision.messages.length, 0)
})

test('the latest write wins over an older one', async () => {
  const { decision } = await run([
    { type: 'turn/start', data: { turn: 1 } },
    { type: 'todo/write', data: { todos: [todo('Раз', 'pending'), todo('Два', 'pending')] } },
    { type: 'todo/write', data: { todos: [todo('Раз', 'completed'), todo('Два', 'in_progress')] } },
  ], { language: 'ru' })
  const text = decision.messages[0].content[0].text
  assert.match(text, /Задачи: 1 из 2 закрыто\./)
  assert.match(text, /В работе: «Два»\./)
  assert.doesNotMatch(text, /Не закрыто/)
})

test('long item text is clipped and the overflow collapses into a count', async () => {
  const long = 'Очень длинный пункт списка, который не нужно пересказывать целиком в напоминании, потому что он уже есть в вызове инструмента'
  const { decision } = await run([
    {
      type: 'todo/write',
      data: {
        todos: [
          todo('Раз', 'in_progress'),
          todo(long, 'pending'),
          todo('Три', 'pending'),
          todo('Четыре', 'pending'),
          todo('Пять', 'pending'),
        ],
      },
    },
  ], { language: 'ru' })
  const text = decision.messages[0].content[0].text
  assert.match(text, /…/)
  assert.match(text, /и ещё 1/)
  assert.ok(text.length < 400, `reminder must stay short, got ${text.length}`)
})

test('enabled: false registers nothing', async () => {
  const { ctx, captured } = contextOf()
  apply(ctx, { enabled: false })
  assert.equal(captured.handler, undefined)
})

test('a throwing read still returns the decision', async () => {
  const { ctx, captured } = contextOf()
  apply(ctx, {})
  const broken = {
    seq: 3,
    eventAt() {
      throw new Error('boom')
    },
  }
  const decision = await captured.handler(
    { agent: { session: broken }, turn: 1, step: 1, signal: { aborted: false } },
    async () => ({ kind: 'continue', messages: [] }),
  )
  assert.equal(decision.messages.length, 0)
  assert.equal(captured.warnings.length, 1)
})

test('a long turn without a list is nudged when the previous turn had one', async () => {
  const { decision } = await run(afterListedTurn(), { language: 'ru' }, { turn: 2, step: 4 })
  assert.equal(decision.messages.length, 1)
  const message = decision.messages[0]
  assert.equal(message.source.sections[0].name, 'todo-create')
  assert.match(message.content[0].text, /не заведён/)
  assert.match(message.content[0].text, /4 шаг/)
})

test('the nudge waits for the threshold', async () => {
  const { decision } = await run(afterListedTurn(), {}, { turn: 2, step: 3 })
  assert.equal(decision.messages.length, 0)
})

test('the first turn is not nudged without a previous list', async () => {
  const { decision } = await run(
    [{ type: 'turn/start', data: { turn: 1 } }],
    {},
    { turn: 1, step: 6 },
  )
  assert.equal(decision.messages.length, 0)
})

test('requirePreviousTurnList: false nudges on the first turn too', async () => {
  const { decision } = await run(
    [{ type: 'turn/start', data: { turn: 1 } }],
    { requirePreviousTurnList: false, language: 'ru' },
    { turn: 1, step: 5 },
  )
  assert.equal(decision.messages.length, 1)
  assert.match(decision.messages[0].content[0].text, /5 шаг/)
})

test('createAfterSteps: 0 switches the nudge off', async () => {
  const { decision } = await run(afterListedTurn(), { createAfterSteps: 0 }, { turn: 2, step: 9 })
  assert.equal(decision.messages.length, 0)
})

test('the nudge fires once per turn, the progress reminder does not', async () => {
  const { ctx, captured } = contextOf()
  apply(ctx, {})
  const session = sessionOf(afterListedTurn())
  const call = turn => captured.handler(
    { agent: { session }, turn, step: 6, signal: { aborted: false } },
    async () => ({ kind: 'continue', messages: [] }),
  )
  const first = await call(2)
  const second = await call(2)
  assert.equal(first.messages.length, 1)
  assert.equal(second.messages.length, 0)

  const listed = sessionOf([
    { type: 'turn/start', data: { turn: 3 } },
    { type: 'todo/write', data: { todos: [todo('Раз', 'in_progress')] } },
  ])
  const repeat = turn => captured.handler(
    { agent: { session: listed }, turn, step: 6, signal: { aborted: false } },
    async () => ({ kind: 'continue', messages: [] }),
  )
  assert.equal((await repeat(3)).messages.length, 1)
  assert.equal((await repeat(3)).messages.length, 1)
})

test('an empty list counts as no list and is nudged', async () => {
  const { decision } = await run(
    [
      { type: 'turn/start', data: { turn: 1 } },
      { type: 'todo/write', data: { todos: [todo('Раз', 'completed')] } },
      { type: 'turn/start', data: { turn: 2 } },
      { type: 'todo/write', data: { todos: [] } },
    ],
    {},
    { turn: 2, step: 4 },
  )
  assert.equal(decision.messages.length, 1)
  assert.equal(decision.messages[0].source.sections[0].name, 'todo-create')
})

test('a completed list is not nudged', async () => {
  const { decision } = await run(
    [
      { type: 'turn/start', data: { turn: 2 } },
      { type: 'todo/write', data: { todos: [todo('Раз', 'completed')] } },
    ],
    {},
    { turn: 2, step: 9 },
  )
  assert.equal(decision.messages.length, 0)
})

test('the default language is English', async () => {
  const { decision } = await run([
    { type: 'todo/write', data: { todos: [todo('One', 'completed'), todo('Two', 'in_progress'), todo('Three', 'pending')] } },
  ])
  const text = decision.messages[0].content[0].text
  assert.match(text, /Tasks: 1 of 3 done\./)
  assert.match(text, /In progress: “Two”\./)
  assert.match(text, /Open: “Three”\./)
})

test('language: zh renders the Chinese text with Chinese quotes', async () => {
  const { decision } = await run([
    { type: 'todo/write', data: { todos: [todo('一', 'completed'), todo('二', 'in_progress'), todo('三', 'pending')] } },
  ], { language: 'zh' })
  const text = decision.messages[0].content[0].text
  assert.match(text, /任务：3 项中已完成 1 项。/)
  assert.match(text, /进行中：「二」。/)
  assert.match(text, /未完成：「三」。/)
})

test('a region tag resolves to its base language', async () => {
  const { decision } = await run([
    { type: 'todo/write', data: { todos: [todo('一', 'pending')] } },
  ], { language: 'zh-CN' })
  assert.match(decision.messages[0].content[0].text, /未完成：「一」。/)
})

test('an unsupported language falls back to English and warns once', async () => {
  const { decision, captured } = await run([
    { type: 'todo/write', data: { todos: [todo('One', 'pending')] } },
  ], { language: 'de' })
  assert.match(decision.messages[0].content[0].text, /Open: “One”\./)
  assert.equal(captured.warnings.length, 1)
  assert.match(captured.warnings[0], /"de"/)
})

test('the create nudge follows the language', async () => {
  const { decision } = await run(afterListedTurn(), {}, { turn: 2, step: 4 })
  assert.match(decision.messages[0].content[0].text, /already step 4/)
})

test('an inherited property name is not a language', async () => {
  const { decision, captured } = await run([
    { type: 'todo/write', data: { todos: [todo('One', 'pending')] } },
  ], { language: 'constructor' })
  assert.match(decision.messages[0].content[0].text, /Open: “One”\./)
  assert.equal(captured.warnings.length, 1)
})
