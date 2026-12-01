[English](README.md) · [Русский](README.ru.md)

# dsh-tasks-tweaks

在每一步都把未完成的任务清单摆在模型眼前，让 DeepSeek Harness 的 **Tasks** 面板随工作推进而变化，而不是在长回合结束时从「1 / 5」直接跳到「5 / 5」。

> 包名为 `dsh-tasks-tweaks`，取自它服务的 **Tasks** 面板。`dsh-todo-reminder` 已被一个无关的 npm 包占用，因此这个仓库和这个包都不再使用它。

- 无运行时依赖，也不导入任何 Harness 包：以链接方式接入的检出目录不会从应用归档中解析任何东西
- 两个触发条件：清单已存在且仍有未完成项时的进度提醒；长回合里完全没有清单时的创建提醒
- 每步约 40 个 token，且从不代替模型调用工具
- 配置项：`enabled`、`createAfterSteps`、`requirePreviousTurnList`

## 为什么需要

`todo_write` 是整表替换：没有「勾掉一项」这种操作，而 Tasks 面板只依据 `todo/write` 事件绘制，所以面板显示的永远是模型上次写入的内容。

在长回合里，这次写入及其结果会退到几十步之前，模型便不再考虑清单。写在指令文件里的「边做边更新清单」对短回合有效，对长回合会被遗忘。

在一个 78 步的会话上的实测：其中 61 步完全没有清单，因为 `todos` 投影在每个 `turn/start` 会被清空 —— 新回合从空面板开始，模型并不总会重新建清单。同一次会话里，进度提醒触发了 17 次，清单写入从原来的 2 次变成 13 次。

## 做什么

每次向模型发请求之前（`agent/pre-step`），插件从会话日志读取当前清单，并在上下文末尾追加一条简短的用户角色消息。触发条件有两个。

**清单存在且仍有未完成项** —— 进度提醒：

```text
Задачи: 2 из 5 закрыто. В работе: «Реализовать плавающую кнопку».
Не закрыто: «Стили виджета», «Локали ru/en», «Документация».
Закрыл пункт — сразу вызови todo_write с обновлённым статусом, не откладывая к концу хода.
```

*已关闭 5 项中的 2 项。进行中：「实现悬浮按钮」。未关闭：「组件样式」「ru/en 本地化」「文档」。关掉一项就立刻用新状态调用 `todo_write`。*

**完全没有清单，而回合已经很长** —— 建清单的提醒：

```text
Список задач в этом ходе не заведён, а идёт уже 4 шаг(ов). Если работа многошаговая —
заведи список через todo_write и отмечай пункты по ходу: без списка панель задач пуста
и прогресс не виден.
```

*本回合还没有建立清单，却已经走了 4 步。若工作分多步，请用 `todo_write` 建立清单并边走边勾。*

于是清单落在上下文的最新位置，而不只停在写入它的那一步 —— 与内置的 `@deepseek-ai/dsh-time-context` 用「Time sampled while preparing turn N, step M」那一行所做的把戏相同。

它不做什么：从不代替模型调用工具，也不自行勾选条目 —— 哪一步关掉哪一项只有模型知道。它只负责不让清单从注意力里滑走，并在没有清单时提醒建一个。

### 提醒文本是俄语

上面的文字就是插件实际发出的内容：字符串写死为俄语，与界面语言无关。消息来源为 `todo-reminder`，分段为 `todo-progress` 与 `todo-create`，所以钩子或日志读取器能区分两种提醒。下一步显然是加一个 `language` 配置项；其他部分都不依赖它。

## 安装

```sh
dsh plugin --profile <profile> add dsh-tasks-tweaks
dsh plugin --profile <profile> remove dsh-tasks-tweaks
```

该包是一个 dsh 捆绑包（`dsh.bundle.patch` → `cordis.patch.yml`）：安装后它把自己的 Host 行插入插件树，并在下次启动 dsh 时开始提醒。

从本地检出安装（开发用）：

```sh
dsh plugin --profile <profile> add link:/path/to/dsh-tasks-tweaks
```

并把 `dsh-tasks-tweaks` 加入 `~/.dsh/profiles/<profile>/package.json` 的 `dsh.profile.bundles`，随后安装该配置的依赖并重启 dsh：运行中的应用仍按旧路径持有模块。

## 配置

捆绑包会插入这一行；在配置自己的 `cordis.patch.yml` 里按 `id` 覆盖它：

```yaml
- id: todo-reminder
  name: dsh-tasks-tweaks
  config:
    enabled: true
    createAfterSteps: 4
    requirePreviousTurnList: true
```

| 键 | 默认值 | 含义 |
|---|---|---|
| `enabled` | `true` | `false` 完全关闭插件 |
| `createAfterSteps` | `4` | 本回合从第几步开始、在无清单时发出创建提醒；`0` 关闭第二个触发条件 |
| `requirePreviousTurnList` | `true` | 仅当上一回合有清单时才提醒；`false` 则任何长回合都提醒 |

## 状态如何读取

清单按 `todos` 投影的规则读取：`turn/start` 清空清单，当前位置之前的最后一次 `todo/write` 即为状态。扫描从会话末尾向前走，遇到这两个事件中较早的一个就停，因此代价是 O(当前回合的步数)，而不是 O(整个会话)。

## 限制

- 每步约 40 个 token；96 步的回合大约四千个 token。
- 提醒能提高模型更新清单的概率，但不保证 —— 真正的保证需要一个知道哪一步关掉哪一项的 harness。
- 写入后的下一步也会加上这一行，那里它是多余的。比计算增量更简单，代价很小。
- 创建提醒每个回合最多触发一次，且默认只在此前回合有清单时触发。
- 提醒文本只有俄语。

## 开发

```sh
node --test          # 16 个测试
npm pack --dry-run   # 查看包内容
```

## 许可证

MIT
