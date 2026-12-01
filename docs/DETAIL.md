# dsh-tasks-tweaks

Keeps the open todo list in front of the model on every step of a turn, so the
**Tasks** block of DeepSeek Harness moves while the work is happening instead of
jumping from the first item to the last one at the end.

The package is named `dsh-tasks-tweaks` after the **Tasks** block it serves; the
name `dsh-todo-reminder` already belongs to an unrelated npm package.

## Mechanism

`todo_write` is a whole-list replacement and the Tasks block renders only from
`todo/write` events, so the block shows exactly what the model wrote last. In a
long turn that write is dozens of steps back, and the model stops considering
the list. The plugin re-states the list at the tail of the context.

Before every model request (`agent/pre-step`) it reads the current list from the
session log and appends one short user-role message:

- **progress** — the list exists and has open items: counts, the item in
  progress, up to three unfinished items, and the instruction to call
  `todo_write` as soon as an item closes;
- **create** — the turn has no list at all and has already run
  `createAfterSteps` steps: asks the model to start one.

Section names are `todo-progress` and `todo-create`; the message source is
`todo-reminder`.

## Session panel

The browser half adds a **To-dos** section to the Session panel, under
Environment. It shows the Session's standing list — every `todo_write` of the log
folded into one — with a done-of-total counter in the title row and a fold after
five rows. Rows keep first-appearance order and their last status; completed rows
survive later writes that drop them, while an unfinished row that the newest list
no longer names disappears. The list is read from the Session log rather than the
`todos` projection, because the projection is cleared by every `turn/start`. The
section has no configuration of its own and follows the interface language. A
Session that never wrote a list shows no section at all.

## Configuration

| Key | Default | Meaning |
|---|---|---|
| `enabled` | `true` | `false` disables the plugin entirely |
| `language` | `en` | reminder text language: `en`, `ru` or `zh`; an unsupported tag falls back to `en` |
| `createAfterSteps` | `4` | from which step of a turn without a list the nudge fires; `0` disables the second trigger |
| `requirePreviousTurnList` | `true` | nudge only when the previous turn had a list; `false` nudges in any long turn |

```yaml
- id: todo-reminder
  name: dsh-tasks-tweaks
  config:
    language: en
    createAfterSteps: 4
    requirePreviousTurnList: true
```

## State

The list is read by the rules of the `todos` projection: `turn/start` clears it,
and the last `todo/write` before the current position is the state. The scan
walks back from the end of the session and stops at the earlier of those two
events — O(steps of the current turn), not O(session).

## Cost and limits

- About 40 tokens per step; roughly four thousand tokens over a 96-step turn.
- Raises the chance that the model updates the list; guarantees nothing.
- The line is also added right after a write, where it is redundant.
- The nudge fires at most once per turn.
- Reminder text follows `language` (`en`, `ru` or `zh`); an unsupported tag falls
  back to English with one warning at activation.

## Integration

- Extension point: `agent/pre-step`, registered with `prepend: true`, disposed
  with the plugin context.
- Injected service: `agents`. Without it the plugin stays inactive instead of
  throwing.
- No imports from Harness packages: a profile-linked checkout resolves nothing
  from the application archive.
- Failures are logged once (`ctx.logger.warn`) and never break the step: the
  decision is returned unchanged.
