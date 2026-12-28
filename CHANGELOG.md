# Changelog

## 0.6.0 — 2026-12-28

Compatibility with DeepSeek Harness 0.4. `engines.dsh` moves from
`>= 0.2.2 < 0.3.0` to `^ 0.4.0-rc.1`, the client bundle now declares the
associated service key as `remote:session`, and the Session log pager uses
`remote.session.events` for older pages — the unary `session/page` endpoint was
removed in DSH 0.3.0-rc.3. No behaviour change for the reminder or the To-dos
section. 33 tests (was 32): a paging test checks that the reader never calls the
removed `page` method.

## 0.5.0 — 2026-12-01

The Session panel gains a **To-dos** section (`Дела` in Russian, `任务` in
Chinese): the Session's standing list, folded from every `todo_write` in its log,
with a done-of-total counter in the title row and a fold after five rows. It reads
the log rather than the `todos` projection on purpose — the projection is cleared
by every `turn/start`, so it forgets the earlier turns — and reads it
incrementally, so one new write costs one page instead of a walk of the whole
journal. Rows keep first-appearance order and their last status; completed rows
survive later writes that drop them, and an unfinished row that the newest list no
longer names disappears. The section follows the interface language through the
client locale service, has no configuration of its own, and vanishes together with
its title when a Session never wrote a list. `package.json` gains the browser
half: a `./client` export, `client.js` in `files`, and a `dsh.client` block naming
the packages it loads after. The Host half is unchanged. 32 tests (was 23): the
fold's order and status rules, the dropped-row rule, the empty-write case, the
counter, both registrations and dictionary parity.

## 0.4.0 — 2026-12-01

Reminder text is no longer Russian-only. A new `language` option renders it in
English (default), Russian or Chinese; the dictionaries sit in `index.js` as
templates with `{name}` placeholders, so the plugin still imports nothing and has
no runtime dependency. A region tag such as `zh-CN` resolves to its base language;
an unsupported tag falls back to English with one warning at activation. All three
READMEs now show the text of their own language (the English and Chinese ones used
to translate the Russian output), the plugin card and the detail document no
longer say "Russian for now", and a Chinese card (`locale/zh.json` with
`docs/DETAIL.zh.md`) joins the English and Russian ones. 23 tests (was 16),
including a check that every declared detail document exists.

## 0.3.0 — 2026-12-01

First public release. The package is published to npm as **`dsh-tasks-tweaks`**,
named after the **Tasks** block it serves, and the repository carries the same name.
The name `dsh-todo-reminder` already belongs to an unrelated npm package. `package.json`: `repository` / `homepage` /
`bugs` / `author` / `publishConfig`, `engines.dsh >=0.2.2 <0.3.0`, plugin-card
fields (`icon`, `locale/*.json`, `docs/DETAIL.md` + `docs/DETAIL.ru.md`),
`CHANGELOG.md` and `LICENSE` added to `files`, `private` removed. Plugin card
texts in English and Russian. README in three languages: English (default),
Russian, Chinese; installing now goes through npm or a `link:` checkout instead
of a local absolute path. Wording corrected: the UI block is called *Tasks* — the
Russian README called it «Дела», which is not a label the interface uses.
Repository infrastructure: `.gitignore`, `LICENSE` (MIT), CI
(`.github/workflows/check.yml`, Linux and Windows, Node 18 and 22). 16 tests.

## Earlier internal iterations

No public versions were published before 0.3.0; the versions below describe the
iterations the code went through, without release dates.

- **0.2.0** — second trigger: a long turn without a list is nudged to create one
  (`createAfterSteps`, `requirePreviousTurnList`), after a measured session where
  61 of 78 steps ran with an empty list.
- **0.1.0** — progress reminder: the open list with its unfinished items is
  repeated at the tail of the context on every step of a turn.
