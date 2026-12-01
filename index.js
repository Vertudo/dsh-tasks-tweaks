/**
 * Keeps the open todo list in front of the model on every step.
 *
 * The `todo_write` tool is a whole-list replacement: the Tasks panel only moves
 * when the model calls it again. In long turns the call and its result end up
 * dozens of steps back in the history, and the model stops considering the list
 * at all until the final answer — the panel then jumps from "1 of 5" to "5 of 5".
 * Telling the model to update more often does not survive that distance.
 *
 * Two reminders, both appended as one short user-role context message:
 *
 * - progress: the list exists and has open items, so its state repeats at the
 *   tail of the context instead of only near the start;
 * - create: a long turn is running with no list at all (the `todos` projection
 *   is cleared by every `turn/start`), so the panel is empty and nothing can be
 *   ticked — the model is asked to start one.
 *
 * The plugin imports no Harness package, so a profile-linked checkout resolves
 * nothing from the archive.
 *
 * @module dsh-todo-reminder
 */

import { randomUUID } from 'node:crypto'

/** Cordis plugin name used by loader diagnostics and message sources. */
export const name = 'todo-reminder'

/** Services this plugin reads; without them it stays inactive instead of throwing. */
export const inject = ['agents']

/** Section name that marks the progress reminder. */
const PROGRESS_SECTION = 'todo-progress'

/** Section name that marks the "no list yet" reminder. */
const CREATE_SECTION = 'todo-create'

/** How many open items are quoted before the rest collapse into a count. */
const MAX_ITEMS_SHOWN = 3

/** Longest quoted item content; the full text already sits in the tool call. */
const MAX_ITEM_CHARS = 48

/** Default step count after which an empty panel is reported. */
const DEFAULT_CREATE_AFTER_STEPS = 4

/** Freeze a message the way the Harness message factories do. */
function deepFreeze(value) {
  if (value === null || typeof value !== 'object') return value
  Object.freeze(value)
  for (const key of Object.keys(value)) deepFreeze(value[key])
  return value
}

/** Cut an item text to a readable length without splitting a surrogate pair. */
function clip(text) {
  const flat = String(text ?? '').replace(/\s+/g, ' ').trim()
  if (flat.length <= MAX_ITEM_CHARS) return flat
  return `${flat.slice(0, MAX_ITEM_CHARS - 1).trimEnd()}…`
}

/** Quote one item content for the reminder line. */
function quote(item) {
  return `«${clip(item.content)}»`
}

/**
 * Read the open turn's todo list and whether the previous turn had one.
 *
 * Mirrors the `todos` projection fold: `turn/start` clears the list and the
 * latest `todo/write` before the current cursor is the whole state. The scan
 * walks back from the end, stops at the second `turn/start`, and notes any write
 * in the previous turn on the way — one pass, bounded by two turns.
 * @param session - agent session whose committed events are read.
 * @returns the current list (null when this turn has none) and whether the previous turn wrote one.
 */
function readState(session) {
  const end = typeof session?.seq === 'number' ? session.seq : 0
  let crossedTurnStart = false
  let captured = false
  let todos = null
  let previousHadList = false
  for (let seq = end - 1; seq >= 0; seq -= 1) {
    const event = session.eventAt(seq)
    if (event === undefined || event === null) continue
    if (event.type === 'turn/start') {
      if (crossedTurnStart) break
      crossedTurnStart = true
      continue
    }
    if (event.type !== 'todo/write') continue
    if (!crossedTurnStart) {
      if (!captured) {
        const list = event.data?.todos
        todos = Array.isArray(list) ? list : null
        captured = true
      }
      continue
    }
    previousHadList = true
    break
  }
  return { todos, previousHadList }
}

/**
 * Build the progress reminder for a list that has open items.
 * @param todos - current list, already known to hold at least one open item.
 * @returns the reminder text.
 */
function renderProgress(todos) {
  const done = todos.filter(todo => todo.status === 'completed').length
  const active = todos.filter(todo => todo.status === 'in_progress')
  const pending = todos.filter(todo => todo.status === 'pending')
  const parts = [`Задачи: ${done} из ${todos.length} закрыто.`]
  if (active.length > 0) {
    parts.push(`В работе: ${active.map(quote).join(', ')}.`)
  }
  if (pending.length > 0) {
    const shown = pending.slice(0, MAX_ITEMS_SHOWN).map(quote).join(', ')
    const rest = pending.length - MAX_ITEMS_SHOWN
    parts.push(`Не закрыто: ${shown}${rest > 0 ? ` и ещё ${rest}` : ''}.`)
  }
  parts.push('Закрыл пункт — сразу вызови todo_write с обновлённым статусом, не откладывая к концу хода.')
  return parts.join(' ')
}

/** Build the reminder for a long turn that has no list at all. */
function renderCreateNudge(step) {
  return `Список задач в этом ходе не заведён, а идёт уже ${step} шаг(ов). Если работа многошаговая — `
    + 'заведи список через todo_write и отмечай пункты по ходу: без списка панель задач пуста и прогресс не виден.'
}

/** Build the durable user-role message that carries a reminder. */
function reminderMessage(text, section) {
  return deepFreeze({
    id: randomUUID(),
    role: 'user',
    content: [{ type: 'text', text }],
    source: { kind: name, form: 'snapshot', sections: [{ name: section, text }] },
  })
}

/**
 * Register the pre-step listener for the lifetime of `ctx`.
 * @param ctx - plugin context; the listener is disposed with it.
 * @param config - row configuration from cordis.patch.yml.
 */
export function apply(ctx, config = {}) {
  if (config.enabled === false) return
  const createAfterSteps = Number.isFinite(config.createAfterSteps)
    ? config.createAfterSteps
    : DEFAULT_CREATE_AFTER_STEPS
  const requirePreviousTurnList = config.requirePreviousTurnList !== false
  const nudgedTurns = new WeakMap()
  let reportedFailure = false

  const report = (error) => {
    if (reportedFailure) return
    reportedFailure = true
    ctx.logger?.warn?.(`todo-reminder: ${error instanceof Error ? error.message : String(error)}`)
  }

  ctx.on('agent/pre-step', async ({ agent, turn, step, signal }, next) => {
    const decision = await next()
    if (decision.kind === 'reject' || signal.aborted) return decision
    try {
      const { todos, previousHadList } = readState(agent.session)
      if (todos !== null && todos.length > 0) {
        if (todos.every(todo => todo.status === 'completed')) return decision
        return {
          ...decision,
          messages: [...decision.messages, reminderMessage(renderProgress(todos), PROGRESS_SECTION)],
        }
      }
      if (createAfterSteps <= 0) return decision
      if (!Number.isFinite(step) || step < createAfterSteps) return decision
      if (requirePreviousTurnList && !previousHadList) return decision
      if (nudgedTurns.get(agent.session) === turn) return decision
      nudgedTurns.set(agent.session, turn)
      return {
        ...decision,
        messages: [...decision.messages, reminderMessage(renderCreateNudge(step), CREATE_SECTION)],
      }
    } catch (error) {
      report(error)
      return decision
    }
  }, { prepend: true })
}
