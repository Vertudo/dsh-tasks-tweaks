[简体中文](README.zh.md) · [Русский](README.ru.md)

# dsh-tasks-tweaks

Keeps the open todo list in front of the model on every step, so the **Tasks**
block of DeepSeek Harness moves while the work is happening instead of jumping
from "1 of 5" to "5 of 5" at the end of a long turn.

> The package is named `dsh-tasks-tweaks` after the **Tasks** block it serves. The
> name `dsh-todo-reminder` already belongs to an unrelated npm package, so it is used
> neither by this repository nor by the package.

- The Host half has no runtime dependencies and imports nothing from Harness
  packages; the browser half takes React from the page's module table and the
  slot, locale and session-log services, and nothing else
- Two triggers: a progress reminder while a list is open, and a nudge to create
  one when a long turn has none
- A **To-dos** section in the Session panel: the Session's standing list folded
  from every `todo_write` in its log, with a done-of-total counter
- About 40 tokens per step, and it never calls a tool on the model's behalf
- Settings: `enabled`, `language`, `createAfterSteps`, `requirePreviousTurnList`

## Why

`todo_write` is a whole-list replacement: there is no "check one item off"
operation, and the Tasks block renders only from `todo/write` events, so it
shows exactly what the model wrote last.

Inside a long turn that write and its result end up dozens of steps back in the
history, and the model stops thinking about the list at all. A rule in the user's
instruction file ("update the todo list as you go") helps on a short turn and is
forgotten in a long one.

Measured on one 78-step session: 61 steps ran with no list at all, because the
`todos` projection is cleared by every `turn/start` — a new turn opens with an
empty block, and the model does not always create a list again. In that same
session the progress reminder fired 17 times and produced 13 list writes where
there had been 2.

## What it does

Before every model request (`agent/pre-step`) the plugin reads the current list
from the session log and appends one short user-role message to the end of the
context. Two triggers.

**The list exists and has open items** — a progress reminder:

```text
Tasks: 2 of 5 done. In progress: “Implement the floating button”.
Open: “Widget styles”, “ru/en locales”, “Documentation”.
When you close an item, call todo_write with the new status right away, not at the end of the turn.
```

**There is no list at all and the turn is already long** — a nudge to start one:

```text
No todo list has been created in this turn, and it is already step 4. If the work has
several steps, create a list with todo_write and tick items off as you go: without a
list the Tasks panel stays empty and progress is invisible.
```

The list therefore sits in the fresh part of the context, not only on the step
where it was written — the same trick as the built-in
`@deepseek-ai/dsh-time-context` with its "Time sampled while preparing turn N,
step M" line.

What it does not do: it never calls tools for the model and never checks items
off itself — only the model knows which step closes which item. It keeps the list
from slipping out of attention and asks for one when there is none.

### Language

The reminder follows `language`: `en` (default), `ru` or `zh`. A tag with a region
such as `zh-CN` resolves to its base language; an unsupported tag falls back to
English and logs one warning at activation. The message source is `todo-reminder`
and the sections are `todo-progress` and `todo-create`, so a hook or a log reader
can tell the two reminders apart.

## The Session panel

The browser half adds one section to the Session panel — the one behind the
toggle in the Session header, where **Environment** and **Context** already sit.
It is titled **To-dos** and stands directly under Environment; the reader can drag
it elsewhere, and the panel remembers the order.

The section shows the Session's standing list, not the current turn's:

- rows keep the order in which they first appeared;
- a status is the last one any write gave the row;
- completed rows stay after later writes drop them — the record of what the
  Session did is the reason for reading the log at all;
- a row that never completed and is absent from the newest list is dropped: the
  model cancelled or replaced it, and a stale pending row would keep the counter
  from ever reaching its total.

The title row carries `done/total`. Past five rows the rest folds under
"Show N more". A Session that never wrote a list renders no section at all: the
panel hides a section whose body is empty, title included, and the section
appears by itself once a list is written.

The list comes from the Session log (`remote.session`), not from the `todos`
projection: the projection is a whole-value replacement cleared by every
`turn/start`, so it answers "what is the plan right now" and forgets the earlier
turns. The read is incremental — the folded high-water `seq` is kept per Session,
so a new write costs one page instead of a walk of the whole log — and bounded to
40 pages, so a very deep Session shows its newest part.

## Install

```sh
dsh plugin --profile <profile> add dsh-tasks-tweaks
dsh plugin --profile <profile> remove dsh-tasks-tweaks
```

The package is a dsh bundle (`dsh.bundle.patch` → `cordis.patch.yml`): once
added, it inserts its Host row into the plugin tree and starts reminding on the
next run of dsh.

From a checkout, for development:

```sh
dsh plugin --profile <profile> add link:/path/to/dsh-tasks-tweaks
```

and add `dsh-tasks-tweaks` to `dsh.profile.bundles` of
`~/.dsh/profiles/<profile>/package.json`, then install the profile's
dependencies and restart dsh: a running application keeps modules by their old
paths.

## Configuration

The bundle inserts this row; override it by id in the profile's own
`cordis.patch.yml`:

```yaml
- id: todo-reminder
  name: dsh-tasks-tweaks
  config:
    enabled: true
    language: en
    createAfterSteps: 4
    requirePreviousTurnList: true
```

| Key | Default | Meaning |
|---|---|---|
| `enabled` | `true` | `false` disables the plugin entirely |
| `language` | `en` | reminder text language: `en`, `ru` or `zh`; an unsupported tag falls back to `en` |
| `createAfterSteps` | `4` | from which step of a turn without a list the nudge fires; `0` disables the second trigger |
| `requirePreviousTurnList` | `true` | nudge only when the previous turn had a list; `false` nudges in any long turn |

## How the state is read

The list is read by the rules of the `todos` projection: `turn/start` clears it,
and the last `todo/write` before the current position is the state. The scan
walks back from the end of the session and stops at the earlier of those two
events, so it costs O(steps of the current turn), not O(session).

## Limits

- About 40 tokens per step; on a 96-step turn that is roughly four thousand tokens.
- The reminder raises the chance that the model updates the list, it does not
  guarantee it — a guarantee would need a harness that knows which step closes
  which item.
- The line is also added on the step right after a write, where it is redundant.
  Simpler than tracking a delta, and it costs next to nothing.
- The nudge fires at most once per turn, and only when the previous turn had a
  list unless `requirePreviousTurnList` is turned off.
- The panel section reads the Session log while the panel is open and a write
  lands, so the first open of a very long Session costs one bounded walk of 40
  pages.

## Development

```sh
node --test          # 32 tests
npm pack --dry-run   # package contents
```

## License

MIT
