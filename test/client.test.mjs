/**
 * Client-half tests: the standing list folded from the Session log, and the two
 * registrations that put it in the Session panel.
 *
 * The browser half is a classic script that hands its factory to
 * `window.__ModuleLoader__`, so the test installs that hook, imports the file
 * for its side effect, and asks the captured factory for its partial module.
 * No browser, no module table: the factory only needs `react` names to exist.
 */

import assert from 'node:assert/strict'
import test from 'node:test'

/** Every `load()` call the bundle made while it was imported. */
const loaded = []
globalThis.window = { __ModuleLoader__: { load: spec => loaded.push(spec) } }

await import('../client.js')

/** React is not rendered here; the factory only binds these names. */
const reactStub = {
  createElement: () => undefined,
  useEffect: () => undefined,
  useState: () => undefined,
  useSyncExternalStore: () => undefined,
}

assert.equal(loaded.length, 1, 'the bundle registers exactly one client module')
const [spec] = loaded
const client = spec.factory(requireName => {
  assert.equal(requireName, 'react', 'the bundle imports nothing but react')
  return reactStub
})

/** One todo item. */
function todo(content, status) {
  return { content, status }
}

test('the bundle identifies itself as the plugin package', () => {
  assert.equal(spec.id, 'dsh-tasks-tweaks')
  assert.equal(typeof client.apply, 'function')
  assert.deepEqual(client.inject, ['slots', 'locale', 'remote', 'remote:session'])
})

test('the fold keeps first-appearance order and the newest status', () => {
  const rows = client.internals.foldTodoHistory([
    [todo('Первый шаг', 'in_progress'), todo('Второй шаг', 'pending')],
    [todo('Первый шаг', 'completed'), todo('Второй шаг', 'in_progress'), todo('Третий шаг', 'pending')],
  ])
  assert.deepEqual(rows, [
    { content: 'Первый шаг', status: 'completed' },
    { content: 'Второй шаг', status: 'in_progress' },
    { content: 'Третий шаг', status: 'pending' },
  ])
})

test('completed rows survive a later list that drops them, unfinished ones do not', () => {
  const rows = client.internals.foldTodoHistory([
    [todo('Сделано', 'completed'), todo('Брошено', 'pending'), todo('Начато и брошено', 'in_progress')],
    [todo('Новый шаг', 'pending')],
  ])
  assert.deepEqual(rows, [
    { content: 'Сделано', status: 'completed' },
    { content: 'Новый шаг', status: 'pending' },
  ])
})

test('a list replaced by an empty write keeps only what was completed', () => {
  const rows = client.internals.foldTodoHistory([
    [todo('Сделано', 'completed'), todo('Осталось', 'pending')],
    [],
  ])
  assert.deepEqual(rows, [{ content: 'Сделано', status: 'completed' }])
})

test('one snapshot naming a row twice counts it once, and unknown statuses read as pending', () => {
  const rows = client.internals.foldTodoHistory([
    [todo(' Шаг ', 'in_progress'), todo('Шаг', 'pending'), todo('  ', 'completed'), { content: 'Без статуса' }],
    [todo('Шаг', 'completed'), todo('Без статуса', 'pending')],
  ])
  assert.deepEqual(rows, [
    { content: 'Шаг', status: 'completed' },
    { content: 'Без статуса', status: 'pending' },
  ])
})

test('the counter reports completed of total', () => {
  const rows = [{ content: 'a', status: 'completed' }, { content: 'b', status: 'in_progress' }, { content: 'c', status: 'completed' }]
  assert.deepEqual(client.internals.summarise(rows), { done: 2, total: 3 })
  assert.deepEqual(client.internals.summarise([]), { done: 0, total: 0 })
})

test('pages through remote.session.events instead of the removed page endpoint', async () => {
  const calls = []
  const remote = {
    session: {
      async events(request) {
        calls.push(request)
        if (calls.length === 1) {
          return {
            ok: true,
            value: {
              cursor: 5,
              hasMore: true,
              records: [{ event: { seq: 5, type: 'turn/start', data: {} } }],
            },
          }
        }
        return {
          ok: true,
          value: {
            cursor: 5,
            hasMore: false,
            records: [{ event: { seq: 1, type: 'turn/start', data: {} } }],
          },
        }
      },
      async page() {
        throw new Error('session page is unavailable in DSH 0.4')
      },
    },
  }
  const readTodos = client.internals.createReader({ remote })
  const rows = await readTodos('s1', new AbortController().signal)
  assert.deepEqual(rows, [])
  assert.equal(calls.length, 2)
  assert.equal(calls[1].address.kind, 'session')
  assert.equal(calls[1].throughSeq, 5)
  assert.equal(calls[1].beforeSeq, 5)
})

/** A plugin context that records what the client half registers. */
function fakeContext(language = 'ru') {
  const dictionaries = {}
  const sections = []
  const actions = []
  const translate = (namespace, key, params) => {
    const dict = dictionaries[namespace] ?? {}
    const template = dict[language]?.[key] ?? dict.en?.[key] ?? key
    return template.replace(/\{(\w+)\}/g, (whole, name) => (params?.[name] === undefined ? whole : String(params[name])))
  }
  const ctx = {
    effect: run => run(),
    locale: {
      register(namespace, dicts) {
        dictionaries[namespace] = dicts
        return () => {}
      },
      bind: namespace => (key, params) => translate(namespace, key, params),
    },
    slots: {
      inject(_slot, register) {
        register()
        return () => {}
      },
      register(options, component) {
        if (options.name === 'conversation.session.panel.section') sections.push({ options, component })
        if (options.name === 'conversation.session.panel.section.actions') actions.push({ options, component })
        return () => {}
      },
    },
    remote: {},
  }
  return { ctx, dictionaries, sections, actions }
}

test('the client half registers the to-dos section and its count under the same id', () => {
  const { ctx, sections, actions } = fakeContext('ru')
  client.apply(ctx)
  assert.equal(sections.length, 1)
  assert.equal(actions.length, 1)
  const [section] = sections
  assert.equal(section.options.id, 'todos')
  assert.equal(section.options.order, 5)
  assert.equal(section.options.locale, 'tasksTweaks')
  assert.equal(typeof section.options.label, 'function')
  assert.equal(section.options.label(), 'Дела')
  assert.equal(typeof section.component, 'function')
  assert.equal(actions[0].options.key, 'todos')
  assert.equal(typeof actions[0].component, 'function')
})

test('the section title follows the active locale', () => {
  for (const [language, title] of [['ru', 'Дела'], ['en', 'To-dos'], ['zh', '任务']]) {
    const { ctx, sections } = fakeContext(language)
    client.apply(ctx)
    assert.equal(sections[0].options.label(), title, language)
  }
})

test('every dictionary carries the same keys', () => {
  const { ctx, dictionaries } = fakeContext('ru')
  client.apply(ctx)
  const [dict] = Object.values(dictionaries)
  const expected = Object.keys(dict.en).sort()
  for (const language of ['ru', 'zh']) {
    assert.deepEqual(Object.keys(dict[language]).sort(), expected, language)
    for (const key of expected) {
      assert.equal(typeof dict[language][key], 'string', `${language}: ${key}`)
    }
  }
})
