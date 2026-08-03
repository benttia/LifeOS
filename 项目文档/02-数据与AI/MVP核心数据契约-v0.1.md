---
title: LifeOS MVP 核心数据契约 v0.1
created: 2026-07-30
updated: 2026-08-01
status: 部分废止；项目、笔记、目标、任务由 Obsidian Vault 数据契约 v1.0 取代
schema_version: 0.1
tags:
  - 数据设计
  - 数据字典
  - 产品开发
  - 人生系统
---

# 🧱 LifeOS MVP 核心数据契约 v0.1

> [!warning] 已被部分取代
> 本文的全局目标库、全局当前任务池、目标进展事件与任务级 revision 不再作为正式实现依据。项目、笔记、目标和行动统一执行 [[Obsidian-Vault数据契约-v1.0]]；时间、习惯、财务和日记章节保留为后续模块参考。

> 本页把 [[数据架构原则]] 落到可开发的数据对象。它是第一版评审稿，用户确认后才升级为冻结契约。

> [!info] 试行状态
> 用户已确认先按本页的集中存储方案试用：当前任务池、月度时间/习惯/账目分片、日记按日独立、派生数据不重复落盘。具体字段和业务规则仍需逐项验证。

## 📌 设计结论

- Obsidian Markdown 是事实源，SQLite 只保存可重建索引。
- 结构化数据按模块集中保存，不为每一条任务、打卡或账目单独建文件。
- 当前任务集中在一个任务池；时间、习惯和账目按月分片，避免单文件无限增长。
- 日记继续采用“一天一篇”，长文本保存在正文。
- 配置与事实记录分开：习惯规则、账户和分类属于配置；每天发生的事情属于事实。
- 所有对象使用稳定 ID 关联，不依赖标题和文件路径。
- 工作台删除默认是软删除；MVP 不提供无痕物理删除。

## 📁 文件映射

```text
00-系统/LifeOS/
├── 配置/
│   ├── 用户配置.md
│   ├── 生活领域.md
│   ├── 习惯配置.md
│   └── 财务配置.md
03-领域/个人管理/目标管理/
└── 目标库.md
20-日志/
├── LifeOS/
│   ├── 任务/
│   │   ├── 当前任务.md
│   │   └── 归档/YYYY/YYYY-MM.md
│   ├── 时间/YYYY/YYYY-MM.md
│   ├── 习惯/YYYY/YYYY-MM.md
│   ├── 账目/YYYY/YYYY-MM.md
│   └── 目标进展/YYYY/YYYY-MM.md
└── 日记/YYYY/MM/YYYY-MM-DD.md
```

以上是运行期数据的目标结构，不在本轮直接创建。现有日记仍保留原路径，不做批量迁移。

每篇运行期 Markdown 都保留仓库要求的 `title`、`created`、`updated` 和中文 `tags`。`schema`、`date`、`records` 等是 LifeOS 额外字段，不取代仓库基础字段。

首页、今日列表和周月数字属于派生视图，默认只缓存在 SQLite，不再各写一份 Markdown。只有用户确认保留的周报、月报和分析结论才写回 Obsidian。

## 📦 文件数量与去重原则

不计算本来就需要独立阅读的日记，结构化事实数据每年约增加：

| 类型 | 预计文件数/年 |
|---|---:|
| 当前任务池 | 1 个常驻文件 |
| 任务归档 | 最多 12 个 |
| 时间记录 | 12 个 |
| 习惯打卡 | 12 个 |
| 账目 | 12 个 |
| 目标进展 | 12 个 |
| 目标库 | 1 个常驻文件 |
| 配置 | 约 4 个常驻文件 |

也就是说，任务、时间、习惯、账目和目标进展一年约为 66 个文件，而不是每条记录一个文件。

同一事实只保存一次：

- 任务的标题、状态和计划日期只在任务池或归档中存在；
- 日程通过 `task_id` 引用任务，不复制任务全文；
- 首页和周月图表通过计算生成，不重复落盘；
- SQLite 保存查询索引，但可以随时删除并从 Markdown 重建；
- 用户确认的周报、月报属于新的分析结论，不视为原始事实副本。

## 🪪 通用字段规则

| 字段 | 类型 | 规则 |
|---|---|---|
| `id` | string | 必填；格式为 `{type}_{ULID}`；创建后永不修改 |
| `schema` | string | 文件级必填，如 `lifeos.tasks/v1` |
| `created_at` | datetime | 必填；ISO 8601，包含时区 |
| `updated_at` | datetime | 必填；每次用户确认写入时更新 |
| `deleted_at` | datetime/null | 默认 `null`；有值即软删除 |
| 日期 | date | 使用用户本地时区的 `YYYY-MM-DD` |
| 金额 | integer | 使用最小货币单位，人民币 12.50 元保存为 `1250` 分 |
| 时长 | integer | 统一保存分钟数 |

稳定 ID 解决文件改名和移动问题；SQLite 维护 `id → 当前路径` 映射。

## 🎯 目标与进展

目标定义集中保存在 `目标库.md`，数值或阶段变化按月写入目标进展文件。同一目标只保存一份定义，首页进度由进展事件计算。

### 目标 `records[]`

| 字段 | 类型 | 必填 | 默认值 | 说明 |
|---|---|---:|---|---|
| `id` | string | 是 | — | 稳定目标 ID |
| `title` | string | 是 | — | 目标名称 |
| `type` | enum | 是 | — | `numeric/staged` |
| `area_id` | string | 是 | — | 所属生活领域 |
| `status` | enum | 是 | `active` | `active/paused/completed/abandoned` |
| `start_value` | number/null | 否 | `null` | 数值型起点 |
| `target_value` | number/null | 否 | `null` | 数值型目标值 |
| `unit` | string/null | 否 | `null` | 期、粉丝、kg 等 |
| `deadline` | date/null | 否 | `null` | 截止日期 |
| `home_rank` | integer/null | 否 | `null` | 首页序号，只允许 1—4 |
| `stages` | array | 是 | `[]` | 阶段型目标的阶段、模块与权重 |
| `created_at` | datetime | 是 | — | 创建时间 |
| `updated_at` | datetime | 是 | — | 更新时间 |
| `deleted_at` | datetime/null | 否 | `null` | 软删除时间 |

### 进展事件 `records[]`

| 字段 | 类型 | 必填 | 默认值 | 说明 |
|---|---|---:|---|---|
| `id` | string | 是 | — | 进展事件 ID |
| `goal_id` | string | 是 | — | 关联目标 |
| `event_type` | enum | 是 | — | `set_value/increment/stage_update` |
| `value` | number/null | 否 | `null` | 数值或增量 |
| `stage_id` | string/null | 否 | `null` | 阶段更新时必填 |
| `source_ref` | string/null | 否 | `null` | 可关联发布、测量或其他事实 ID |
| `occurred_at` | datetime | 是 | — | 进展发生时间 |
| `note` | string/null | 否 | `null` | 简短说明 |
| `created_at` | datetime | 是 | — | 实际录入时间 |

关键约束：

- 首页最多 4 个有效 `home_rank`，序号不得重复；
- 数值目标的当前值由最近 `set_value` 或累计事件计算，不用任务完成数代替；
- 阶段型目标按模块和权重计算，没有自定义权重时等权；
- 暂停和放弃目标不进入首页；
- 百日计划、粉丝和体重保留每次变化历史；
- 百日计划以“独立内容正式发布”为增量事件，同一期跨平台发布不重复计数；
- 公考在完整上岸作战室开发前允许手动更新阶段和模块；
- 公考不导入旧整体百分比，缺少明确总量的模块不参与阶段总体进度；
- 图形推理作为判断推理子模块保存。

## ✅ 任务

所有未归档任务集中保存在 `当前任务.md` 的 `records[]`。完成和取消任务先保留在任务池，月度整理时再移动到对应归档文件；同一任务任何时刻只存在一份。

| 字段 | 类型 | 必填 | 默认值 | 说明 |
|---|---|---:|---|---|
| `id` | string | 是 | — | 稳定任务 ID |
| `title` | string | 是 | — | 1—120 字 |
| `status` | enum | 是 | `planned` | `inbox/planned/in_progress/completed/cancelled` |
| `planned_date` | date/null | 否 | `null` | 进入某日工作台的计划日期 |
| `core_rank` | integer/null | 否 | `null` | 当天核心任务序号，只允许 1、2、3 |
| `priority` | enum | 否 | `normal` | `low/normal/high` |
| `area_id` | string/null | 否 | `null` | 生活领域 ID |
| `goal_id` | string/null | 否 | `null` | 目标 ID |
| `project_id` | string/null | 否 | `null` | 项目 ID |
| `estimate_minutes` | integer/null | 否 | `null` | 大于 0 |
| `due_at` | datetime/null | 否 | `null` | 真正截止时间，不等同计划日期 |
| `completed_at` | datetime/null | 否 | `null` | 完成时由系统填写 |
| `note` | string/null | 否 | `null` | 简短补充，不承载长文 |
| `created_at` | datetime | 是 | — | 创建时间 |
| `updated_at` | datetime | 是 | — | 更新时间 |
| `deleted_at` | datetime/null | 否 | `null` | 软删除时间 |
| `revision` | integer | 是 | `1` | 每次修改加 1，用于并发校验 |

关键约束：

- 同一天最多 3 个未取消的 `core_rank`，且序号不得重复。
- 一个任务可以关联多个实际时间段。
- 没有 `planned_date` 的任务进入任务收集箱。
- 到期未完成的任务进入“昨日遗留”，不自动修改 `planned_date`。
- 用户需要明确选择安排到今天、改到其他日期、标记完成或取消。
- 改期只改变 `planned_date`，不复制一条新任务。
- 已完成任务重新打开时，`completed_at` 清空；如果已归档，则把原记录移回当前任务池。
- MVP 不为每次字段修改保存一份业务副本；修改恢复依赖写前备份和文件版本。

## 🕰️ 时间

时间数据按自然月存放。月文件中分为计划块 `plans` 和实际执行段 `sessions`；二者分开，才能分析计划与实际，而不会覆盖原计划。

### `plans[]`

| 字段 | 类型 | 必填 | 默认值 | 说明 |
|---|---|---:|---|---|
| `id` | string | 是 | — | 计划块 ID |
| `title` | string | 是 | — | 日程名称 |
| `task_id` | string/null | 否 | `null` | 可关联任务 |
| `area_id` | string/null | 否 | `null` | 统计领域 |
| `project_id` | string/null | 否 | `null` | 统计项目 |
| `start_at` | datetime | 是 | — | 计划开始 |
| `end_at` | datetime | 是 | — | 必须晚于开始 |
| `status` | enum | 是 | `planned` | `planned/completed/cancelled` |
| `created_at` | datetime | 是 | — | 创建时间 |
| `updated_at` | datetime | 是 | — | 更新时间 |
| `deleted_at` | datetime/null | 否 | `null` | 软删除时间 |

### `sessions[]`

| 字段 | 类型 | 必填 | 默认值 | 说明 |
|---|---|---:|---|---|
| `id` | string | 是 | — | 实际时间段 ID |
| `title` | string | 是 | — | 实际做的事情 |
| `task_id` | string/null | 否 | `null` | 可关联任务 |
| `plan_id` | string/null | 否 | `null` | 可关联计划块 |
| `area_id` | string/null | 否 | `null` | 统计领域 |
| `project_id` | string/null | 否 | `null` | 统计项目 |
| `date` | date | 是 | — | 实际记录归属日期 |
| `start_at` | datetime/null | 否 | `null` | 精确记录或计时时使用 |
| `end_at` | datetime/null | 否 | `null` | 计时中允许为空 |
| `duration_minutes` | integer/null | 否 | `null` | 仅记录时长时必填；精确记录时由系统计算 |
| `precision` | enum | 是 | `exact` | `exact/approximate` |
| `capture_mode` | enum | 是 | `manual` | `timer/manual/backfill` |
| `note` | string/null | 否 | `null` | 中断或补录说明 |
| `created_at` | datetime | 是 | — | 创建时间 |
| `updated_at` | datetime | 是 | — | 更新时间 |
| `deleted_at` | datetime/null | 否 | `null` | 软删除时间 |

关键约束：

- 同一时刻只能有一个已经开始但 `end_at = null` 的计时器记录；仅有估算时长的补录不算运行中。
- 实际时间必须满足其一：存在完整开始/结束时间，或存在大于 0 的 `duration_minutes`。
- 允许精确补录时间段，也允许只补大概时长；补录保留真实 `created_at`。
- `approximate` 记录参与领域、项目和总时长统计，但不绘制到精确时间轴位置。
- 跨午夜的时间段不拆记录，统计时按分钟切分到两个自然日。
- 重叠实际时间不自动删除，标为数据异常；修正前重叠分钟不重复累计。
- 已取消计划不计计划时长和兑现率。
- 计时器连续运行超过 12 小时标为异常，不直接进入统计；应用恢复后询问真实结束时间。
- 缺少分类的实际时间保留并进入“待分类”。
- 05:00—24:00 是日程界面默认展示范围，不是数据存储限制。
- 日程时间轴以 30 分钟为显示格和默认拖动吸附粒度，但手动输入和实际计时精确到分钟。
- 估算补录允许填写任意整数分钟，不按 30 分钟取整。
- 默认每天 22:00 提供一次轻提醒，列出有计划但没有实际记录的日程；用户可以关闭或修改提醒时间。

## 🌱 习惯

习惯由配置和月度打卡事实组成。一个月的所有习惯打卡集中在同一文件的 `records[]`，MVP 先支持手动确认达标，后续再增加数值阈值。

### 习惯配置

| 字段 | 类型 | 必填 | 默认值 | 说明 |
|---|---|---:|---|---|
| `id` | string | 是 | — | 习惯 ID |
| `name` | string | 是 | — | 习惯名称 |
| `area_id` | string | 是 | — | 所属生活领域 |
| `rule_type` | enum | 是 | `manual` | `manual/quantity/duration/time_before` |
| `target_value` | number/null | 否 | `null` | 阈值 |
| `unit` | string/null | 否 | `null` | 次、分钟等 |
| `frequency` | enum | 是 | `daily` | MVP 支持 `daily/weekly` |
| `schedule` | array/null | 否 | `null` | 指定星期或每周目标次数 |
| `active_from` | date | 是 | — | 开始追踪日期 |
| `paused_from` | date/null | 否 | `null` | 暂停日期 |
| `archived_at` | datetime/null | 否 | `null` | 归档时间 |

### 每日 `records[]`

| 字段 | 类型 | 必填 | 默认值 | 说明 |
|---|---|---:|---|---|
| `id` | string | 是 | — | 打卡记录 ID |
| `habit_id` | string | 是 | — | 关联习惯 |
| `date` | date | 是 | — | 归属日期 |
| `result` | enum | 是 | `completed` | `completed/skipped/voided` |
| `value` | number/null | 否 | `null` | 可选实际值 |
| `unit` | string/null | 否 | `null` | 与配置一致 |
| `occurred_at` | datetime/null | 否 | `null` | 实际发生时间 |
| `recorded_at` | datetime | 是 | — | 实际录入时间 |
| `note` | string/null | 否 | `null` | 补录或异常说明 |
| `updated_at` | datetime | 是 | — | 更新时间 |

关键约束：

- 同一习惯、同一日期只保留一个当前有效结果。
- 同一天发生多次仍只增加一个累计坚持日；次数可保存在 `value`。
- 当日无记录表示“未记录”，不自动等于失败。
- 补录以 `date` 计入累计天数，以 `recorded_at` 保留补录事实。
- 首页累计天数＝所有有效 `completed` 日期去重后的数量。
- 暂停日期不算完成，也不算失败；30 天格子显示为暂停态。
- 30 天格子区分完成、未完成、未记录、暂停和当天不要求。
- 习惯可以按每日、指定星期或每周目标次数配置。
- 服药等计次习惯只有达到当日目标次数才算完成。
- 健身和羽毛球等频率习惯不强制每日打卡。

初始九个习惯沿用 [[习惯追踪]]；通用规则和 MVP 达标条件已经确认。

九个习惯的 MVP 达标条件已经确认，正式初始化值以 [[习惯追踪]] 中的表格为准。健身、羽毛球的每周次数和服药计划次数属于可配置值，不在数据契约中写死。

## 💰 账目

文件级字段为 `schema`、`month` 和 `records`。每月一个文件，`records[]` 保存当月交易。

| 字段 | 类型 | 必填 | 默认值 | 说明 |
|---|---|---:|---|---|
| `id` | string | 是 | — | 账目 ID |
| `type` | enum | 是 | — | `expense/income/transfer/refund` |
| `occurred_at` | datetime | 是 | — | 交易发生时间 |
| `amount_minor` | integer | 是 | — | 大于 0，以分为单位 |
| `currency` | string | 是 | `CNY` | ISO 4217 |
| `account_id` | string | 是 | — | 支出来源、收入去向或转出账户 |
| `target_account_id` | string/null | 否 | `null` | 转账时必填 |
| `channel_id` | string/null | 否 | `null` | 可选支付渠道，如微信、支付宝 |
| `category_id` | string/null | 否 | `null` | 收支时必填，转账为空 |
| `merchant` | string/null | 否 | `null` | 商户或来源 |
| `note` | string/null | 否 | `null` | 备注 |
| `status` | enum | 是 | `posted` | `posted/voided` |
| `linked_transaction_id` | string/null | 否 | `null` | 退款、冲正或关联记录 |
| `created_at` | datetime | 是 | — | 创建时间 |
| `updated_at` | datetime | 是 | — | 更新时间 |
| `deleted_at` | datetime/null | 否 | `null` | 软删除时间 |

关键约束：

- MVP 初始账户为现金、银行卡和一张信用卡。
- 微信、支付宝属于可选支付渠道，不作为需要单独对账的资金账户。
- 信用卡消费记录为 `expense`，账户指向信用卡。
- 信用卡还款记录为 `transfer`，不重复计入支出。
- 退款使用 `refund` 新记录关联原消费，不直接改小历史金额。
- 自然月消费和信用卡账期消费是两个独立统计视图。
- MVP 没有完整期初余额，不计算净资产，只展示已记录流水。

信用卡配置至少包含 `account_id`、`billing_start_day: 11`、`billing_end_day: 10` 和 `due_day: 29`。账期按结束月份命名，例如 7 月 11 日至 8 月 10 日属于 8 月账期，还款日为 8 月 29 日。

## 🪞 日记

日记保持一日一篇，YAML 只放索引字段，正文保存表达内容。

### YAML 字段

| 字段 | 类型 | 必填 | 默认值 | 说明 |
|---|---|---:|---|---|
| `schema` | string | 是 | `lifeos.journal/v1` | 数据版本 |
| `id` | string | 是 | — | 日记 ID |
| `title` | string | 是 | — | 通常为日期 |
| `date` | date | 是 | — | 日记日期，单日唯一 |
| `mood` | integer/null | 否 | `null` | 1—5 |
| `energy` | integer/null | 否 | `null` | 1—5 |
| `prompt_version` | string | 是 | `daily-v1` | 问题版本 |
| `status` | enum | 是 | `draft` | `draft/completed` |
| `created` | date | 是 | — | 兼容仓库规范 |
| `updated` | date | 是 | — | 兼容仓库规范 |
| `tags` | array | 是 | `[日记, 自我觉察]` | 中文标签 |

### 正文固定结构

```markdown
## 🌿 今天发生了什么？

## 🌊 我今天的情绪、能量和身体感受如何？

## ✨ 今天最值得肯定的一件事是什么？

## 🪞 什么事情让我卡住或被触发？我真正需要的是什么？

## 💡 我今天有什么反思、收获，或想分享的观点？

## 🧭 明天最重要的调整是什么？

## 📝 自由书写
```

所有问题允许留空，系统只提醒未填写，不阻止保存。“反思、收获或想分享的观点”是未来候选卡片的主要来源，但 AI 仍可在整篇日记中发现候选内容。

以上问题和记录规则已经确认为 MVP 基础日记契约。时间、金钱和习惯摘要只在界面中读取，不复制进日记正文。

## 🤖 AI 权限

| 数据 | 默认权限 |
|---|---|
| 原始任务、时间、打卡、账目 | 只读分析，不静默修改 |
| 原始日记正文 | 只读分析，不覆盖 |
| 状态、分类、关联建议 | 生成候选，用户确认后写入 |
| 周月摘要 | 可生成新文件，必须标注来源范围 |
| 候选卡片 | 可生成候选，用户确认后进入正式卡片盒 |

具体回写边界遵循 [[AI分析与回写边界]]。

MVP 的业务记录和确定性统计不依赖 AI。报告正文可以整份保存，但目标、任务、分类和正式卡片等业务变更必须逐项确认；被拒绝建议保留轻量指纹，避免反复出现。

## 🔗 相关资料

- [[数据设计状态]]
- [[MVP状态与计算规则-v0.1]]
- [[产品范围与版本计划]]
- [[测试与验收框架]]
