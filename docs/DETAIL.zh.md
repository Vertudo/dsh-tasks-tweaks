# dsh-tasks-tweaks

在回合的每一步把未完成的任务清单放在模型眼前，让 DeepSeek Harness 的
**Tasks** 面板随工作推进，而不是在回合结束时从第一项跳到最后一页。

包名 `dsh-tasks-tweaks` 取自它所服务的 **Tasks** 面板；`dsh-todo-reminder`
这个名字已属于一个无关的 npm 包。

## 机制

`todo_write` 是整表替换，而 Tasks 面板只依据 `todo/write` 事件绘制，所以面板
显示的永远是模型上次写入的内容。在长回合里，这次写入退到几十步之前，模型便
不再考虑清单。插件于是在上下文末尾重新陈述清单。

每次向模型发请求之前（`agent/pre-step`），它从会话日志读取当前清单，并追加
一条简短的用户角色消息：

- **进度** —— 清单存在且仍有未完成项：计数、进行中的项、最多三个未完成项，
  以及关掉一项就立刻调用 `todo_write` 的要求；
- **创建** —— 本回合完全没有清单，且已经走过 `createAfterSteps` 步：请模型
  建一个。

分段名称为 `todo-progress` 与 `todo-create`，消息来源为 `todo-reminder`。

## 会话面板

浏览器侧在会话面板中「环境」之下增加**任务**区域：把日志里全部 `todo_write`
汇总成一份会话清单，标题行显示「已完成 / 总数」，超过五行可收起。行按首次出现
顺序排列并保留最后一个状态；已完成的行即使被后来的写入去掉也保留，而未完成、
又不在最新清单里的行会消失。清单取自会话日志，而不是 `todos` 投影，因为投影
每次 `turn/start` 都会清空。该区域没有自己的配置，语言跟随界面；从未写过清单
的会话不显示这个区域。

## 配置

| 键 | 默认值 | 含义 |
|---|---|---|
| `enabled` | `true` | `false` 完全关闭插件 |
| `language` | `en` | 提醒文本语言：`en`、`ru`、`zh`；不支持的标签回退到 `en` |
| `createAfterSteps` | `4` | 本回合从第几步开始、在无清单时发出创建提醒；`0` 关闭第二个触发条件 |
| `requirePreviousTurnList` | `true` | 仅当上一回合有清单时才提醒；`false` 则任何长回合都提醒 |

```yaml
- id: todo-reminder
  name: dsh-tasks-tweaks
  config:
    language: zh
    createAfterSteps: 4
    requirePreviousTurnList: true
```

## 状态

清单按 `todos` 投影的规则读取：`turn/start` 清空清单，当前位置之前的最后一次
`todo/write` 即为状态。扫描从会话末尾向前走，遇到这两个事件中较早的一个就停
—— 代价是 O(当前回合的步数)，而不是 O(整个会话)。

## 代价与限制

- 每步约 40 个 token；96 步的回合大约四千个 token。
- 能提高模型更新清单的概率，但不作保证。
- 写入后的下一步也会加上这一行，那里它是多余的。
- 创建提醒每个回合最多触发一次。
- 提醒文本由 `language` 决定（`en`、`ru`、`zh`）；不支持的标签回退到英文，
  并在启用时记录一条警告。

## 集成

- 扩展点：`agent/pre-step`，以 `prepend: true` 注册，随插件上下文一起释放。
- 注入的服务：`agents`。没有它时插件保持不激活，而不是抛错。
- 不导入任何 Harness 包：以链接方式接入的检出目录不会从应用归档中解析任何东西。
- 失败只记录一次（`ctx.logger.warn`），绝不打断这一步：决定原样返回。
