/**
 * Client half of dsh-tasks-tweaks: the **To-dos** section of the Session panel.
 *
 * The Host half keeps the open list in front of the model; this half shows the
 * list the human was promised — every ``todo_write`` the Session made, folded
 * into one standing list, beside the Environment and Context sections.
 *
 * Data comes from the Session log, not from the `todos` projection: the
 * projection is a whole-value replacement cleared by every `turn/start`, so it
 * answers "what is the plan right now" and forgets the earlier turns. The panel
 * wants the Session's record — what was planned, what got done — so the reader
 * walks the log backwards and folds each `todo/write` snapshot
 * (`{ todos: { content, status }[] }`) into one list:
 *
 * - a row enters on its first appearance and keeps that position;
 * - its status is the last one any snapshot gave it;
 * - a row that never completed and is absent from the newest snapshot is
 *   dropped — the model replaced or cancelled it, and a stale pending row
 *   would keep the counter from ever reaching its total;
 * - completed rows stay, which is the point of reading the log at all.
 *
 * The read is incremental: the newest folded `seq` is remembered per Session,
 * and a refresh stops as soon as it reaches it, so one new `todo_write` costs
 * one page instead of the whole log walk.
 *
 * The section owns no state the app already has: the `todos` projection is used
 * only as the change signal that a write happened.
 */
window.__ModuleLoader__.load({
  id: 'dsh-tasks-tweaks',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useEffect, useState, useSyncExternalStore } = React

    /** Dictionary namespace; also the `locale` seat of both registrations. */
    const NS = 'tasksTweaks'
    /** Section id in the panel roster; also the key of its trailing count. */
    const SECTION_ID = 'todos'
    /** Rows shown before the fold control holds the rest back. */
    const FOLD_LIMIT = 5
    /** Page budget of one read; a Session deeper than this shows its newest part. */
    const MAX_PAGES = 40
    /** Style element id, so a reload replaces instead of stacking sheets. */
    const STYLE_ID = 'dsh-tasks-tweaks-styles'
    /** Stable empty list, so "nothing to show" keeps one array identity. */
    const NO_ROWS = []

    const en = {
      'section.title': 'To-dos',
      'status.completed': 'Completed',
      'status.inProgress': 'In progress',
      'status.pending': 'Pending',
      'fold.more': 'Show {count} more',
      'fold.less': 'Show less',
      'count.value': '{done}/{total}',
      'count.label': '{done} of {total} done',
    }

    const ru = {
      'section.title': 'Дела',
      'status.completed': 'Завершено',
      'status.inProgress': 'В процессе',
      'status.pending': 'Ожидается',
      'fold.more': 'Показать ещё {count}',
      'fold.less': 'Свернуть',
      'count.value': '{done}/{total}',
      'count.label': 'Выполнено {done} из {total}',
    }

    const zh = {
      'section.title': '任务',
      'status.completed': '已完成',
      'status.inProgress': '进行中',
      'status.pending': '待处理',
      'fold.more': '再显示 {count} 项',
      'fold.less': '收起',
      'count.value': '{done}/{total}',
      'count.label': '{total} 项中已完成 {done} 项',
    }

    /** Panel rows: 12px type, one row per line, status carried by a dot. */
    const STYLES = `
.dtt-list { display: flex; flex-direction: column; }
.dtt-items { display: flex; flex-direction: column; gap: 2px; margin: 0; padding: 0; list-style: none; }
.dtt-item { display: flex; align-items: flex-start; gap: 8px; padding: 2px 0; font-size: 12px; line-height: 16px; color: var(--dsw-alias-label-primary); }
.dtt-dot { flex: none; width: 6px; height: 6px; margin-top: 5px; border-radius: 50%; background: var(--dsw-alias-state-idle-primary); }
.dtt-item[data-status="in_progress"] .dtt-dot { background: var(--dsw-alias-brand-primary); }
.dtt-item[data-status="completed"] .dtt-dot { background: var(--dsw-alias-state-success-primary); }
.dtt-text { min-width: 0; overflow-wrap: anywhere; }
.dtt-item[data-status="completed"] .dtt-text { color: var(--dsw-alias-label-secondary); text-decoration: line-through; }
.dtt-fold { align-self: flex-start; margin-top: 4px; padding: 0; border: 0; background: none; font: inherit; font-size: 12px; line-height: 16px; color: var(--dsw-alias-label-secondary); cursor: pointer; }
.dtt-fold:hover { color: var(--dsw-alias-label-primary); }
.dtt-count { font-size: 12px; line-height: 16px; color: var(--dsw-alias-label-secondary); font-variant-numeric: tabular-nums; }
`

    /** One status the domain knows; anything else reads as still pending. */
    function normaliseStatus(value) {
      return value === 'completed' || value === 'in_progress' ? value : 'pending'
    }

    /** The dictionary key announcing one status. */
    function statusKey(status) {
      if (status === 'completed') return 'status.completed'
      if (status === 'in_progress') return 'status.inProgress'
      return 'status.pending'
    }

    /** The trimmed content of one item, or empty when it has none. */
    function contentOf(item) {
      return typeof item?.content === 'string' ? item.content.trim() : ''
    }

    /**
     * Fold chronological `todo/write` snapshots into the Session's standing list.
     * @param snapshots - each write's whole list, oldest first.
     * @returns rows in first-appearance order, completed ones kept to the end.
     */
    function foldTodoHistory(snapshots) {
      const order = []
      const status = new Map()
      for (const snapshot of snapshots) {
        if (!Array.isArray(snapshot)) continue
        const seen = new Set()
        for (const item of snapshot) {
          const content = contentOf(item)
          if (content === '' || seen.has(content)) continue
          seen.add(content)
          if (!status.has(content)) order.push(content)
          status.set(content, normaliseStatus(item.status))
        }
      }
      const newest = Array.isArray(snapshots[snapshots.length - 1]) ? snapshots[snapshots.length - 1] : []
      const planned = new Set()
      for (const item of newest) {
        const content = contentOf(item)
        if (content !== '') planned.add(content)
      }
      const rows = []
      for (const content of order) {
        const state = status.get(content)
        if (state !== 'completed' && !planned.has(content)) continue
        rows.push({ content, status: state })
      }
      return rows
    }

    /** Counters over one folded list: what the title shows and the reader reads. */
    function summarise(rows) {
      let done = 0
      for (const row of rows) if (row.status === 'completed') done += 1
      return { done, total: rows.length }
    }

    /**
     * Reader over one Session's log, with the folded high-water mark kept per
     * Session so a refresh only walks the pages written since the last one.
     * @param ctx - client root context, read once for `remote.session`.
     * @returns `(sessionId, signal) => Promise<rows>`.
     */
    function createReader(ctx) {
      const cache = new Map()
      return async function readTodos(sessionId, signal) {
        const remote = ctx.remote?.session
        if (remote === undefined || typeof remote.events !== 'function') {
          throw new Error('session events are unavailable')
        }
        const cached = cache.get(sessionId) ?? { writes: [], newestSeq: 0 }
        const address = { kind: 'session', sessionId }
        const first = await remote.events({ address }, signal)
        if (!first.ok) throw new Error(first.error?.message ?? 'session events are unavailable')
        const throughSeq = first.value?.cursor
        let page = { records: first.value?.records ?? [], hasMore: first.value?.hasMore === true }
        const fresh = []
        for (let read = 0; read < MAX_PAGES; read += 1) {
          for (const entry of page.records) {
            const event = entry?.event
            if (event?.type !== 'todo/write') continue
            const seq = typeof event.seq === 'number' ? event.seq : 0
            if (seq <= cached.newestSeq) continue
            fresh.push({ seq, todos: Array.isArray(event.data?.todos) ? event.data.todos : [] })
          }
          const beforeSeq = page.records[0]?.event?.seq
          if (!page.hasMore || beforeSeq === undefined || beforeSeq <= cached.newestSeq) break
          const next = await remote.events({ address, throughSeq, beforeSeq }, signal)
          if (!next.ok) throw new Error(next.error?.message ?? 'session events are unavailable')
          page = { records: next.value?.records ?? [], hasMore: next.value?.hasMore === true }
        }
        fresh.sort((left, right) => left.seq - right.seq)
        const writes = [...cached.writes, ...fresh]
        const newestSeq = writes.length > 0 ? writes[writes.length - 1].seq : cached.newestSeq
        cache.set(sessionId, { writes, newestSeq })
        return foldTodoHistory(writes.map(entry => entry.todos))
      }
    }

    /** Rows of the Session the panel currently shows, shared by both occupants. */
    function createStore() {
      let snapshot = { sessionId: undefined, rows: NO_ROWS }
      const listeners = new Set()
      return {
        getSnapshot: () => snapshot,
        subscribe: (listener) => {
          listeners.add(listener)
          return () => {
            listeners.delete(listener)
          }
        },
        set: (next) => {
          if (next.rows === snapshot.rows && next.sessionId === snapshot.sessionId) return
          snapshot = next
          for (const listener of [...listeners]) listener()
        },
      }
    }

    const store = createStore()

    /** Assigned by `apply`; the occupants call it, so the module needs no context of its own. */
    let readTodos = async () => NO_ROWS

    /** Rows the store holds for exactly this Session. */
    function rowsOf(sessionId, snapshot) {
      return snapshot.sessionId === sessionId ? snapshot.rows : NO_ROWS
    }

    /** The section body: the standing list, folded after five rows. */
    function TodoSection({ sessionId, useProjection, t }) {
      const projection = useProjection('todos')
      const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)
      const [expanded, setExpanded] = useState(false)

      useEffect(() => {
        if (typeof sessionId !== 'string' || sessionId === '') return undefined
        const controller = new AbortController()
        let live = true
        readTodos(sessionId, controller.signal).then(
          (rows) => {
            if (live && !controller.signal.aborted) store.set({ sessionId, rows })
          },
          () => {
            // A failed read keeps the rows already on screen: a transient page
            // error must not blank a list the Session did complete.
          },
        )
        return () => {
          live = false
          controller.abort()
        }
      }, [sessionId, projection])

      const rows = rowsOf(sessionId, snapshot)
      if (rows.length === 0) return null
      const shown = expanded ? rows : rows.slice(0, FOLD_LIMIT)
      const hidden = rows.length - shown.length

      return h(
        'div',
        { className: 'dtt-list' },
        h(
          'ul',
          { className: 'dtt-items' },
          shown.map(row =>
            h(
              'li',
              { key: row.content, className: 'dtt-item', 'data-status': row.status },
              h('span', { className: 'dtt-dot', role: 'img', 'aria-label': t(statusKey(row.status)) }),
              h('span', { className: 'dtt-text' }, row.content),
            ),
          ),
        ),
        rows.length > FOLD_LIMIT &&
          h(
            'button',
            {
              type: 'button',
              className: 'dtt-fold',
              'aria-expanded': expanded,
              onClick: () => {
                setExpanded(value => !value)
              },
            },
            expanded ? t('fold.less') : t('fold.more', { count: hidden }),
          ),
      )
    }

    /** The trailing count in the section's title row: done of total. */
    function TodoCount({ sessionId, t }) {
      const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)
      const rows = rowsOf(sessionId, snapshot)
      if (rows.length === 0) return null
      const { done, total } = summarise(rows)
      return h('span', { className: 'dtt-count', 'aria-label': t('count.label', { done, total }) }, t('count.value', { done, total }))
    }

    /** One sheet per page, replaced on reload and removed with the plugin. */
    function injectStyles() {
      if (typeof document === 'undefined') return () => {}
      document.getElementById(STYLE_ID)?.remove()
      const sheet = document.createElement('style')
      sheet.id = STYLE_ID
      sheet.textContent = STYLES
      document.head.appendChild(sheet)
      return () => {
        sheet.remove()
      }
    }

    return {
      inject: ['slots', 'locale', 'remote', 'remote:session'],
      apply(ctx) {
        ctx.effect(() => injectStyles(), 'dsh-tasks-tweaks: styles')
        ctx.effect(() => ctx.locale.register(NS, { ru, en, zh }), 'dsh-tasks-tweaks: dictionaries')
        const t = ctx.locale.bind(NS)
        readTodos = createReader(ctx)

        // `order: 5` — under the built-in Environment section and above Context:
        // the list the human acts on outranks the meters that describe it. The
        // reader can still drag it elsewhere; the panel persists that order.
        ctx.slots.inject('conversation.session.panel.section', () => ctx.slots.register({
          name: 'conversation.session.panel.section',
          id: SECTION_ID,
          order: 5,
          // A thunk is re-read on every projection, so the title follows the
          // active locale without re-registering.
          label: () => t('section.title'),
          locale: NS,
        }, TodoSection))

        // The title row's trailing content, keyed by the section id. It renders
        // nothing while the list is empty, and the panel collapses the empty
        // seat, so the count never floats over a hidden section.
        ctx.slots.inject('conversation.session.panel.section.actions', () => ctx.slots.register({
          name: 'conversation.session.panel.section.actions',
          key: SECTION_ID,
          locale: NS,
        }, TodoCount))
      },
      internals: { createReader, foldTodoHistory, summarise, normaliseStatus },
    }
  },
})
