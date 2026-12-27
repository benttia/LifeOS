import { newTask, base, today, addDays, iso, type Entry } from '../model'
import { blankGoal, blankProject, blankHabit, logHabit } from '../daily/rules'
import { createSpace, newNote } from '../spaces/data'
import { draftFrom, studioRef } from '../spaces/studio'

export function demoRecords(): Entry[] {
  const d = today()
  const space = createSpace('creator', true)
  space.enabled = true
  const goal = {
    ...blankGoal(space.id),
    title: '分享 12 篇读书笔记',
    target: 12,
    unit: '篇',
    home_rank: 1,
    events: [{ at: iso(d, '09:00'), mode: 'set' as const, value: 3, note: '已发布 3 篇' }],
  }
  const project = { ...blankProject(space.id), title: '冬日阅读', goal_id: goal.id }
  const task = {
    ...newTask('整理这周的阅读摘录', d),
    core_rank: 1,
    space_id: space.id,
    project_id: project.title,
    area_id: '学习',
  }
  // Only a newly created demo vault receives these connected records.
  const moments = [
    ['找不到那双鞋的退款', '退款到账时，我翻了好几页备注才找到上个月那笔消费。'],
    ['买菜两个字就够了', '一眼认出来的那笔，写的是买菜。'],
    ['分类相同的三笔钱', '三笔支出都叫购物日用，月底却想不起买了什么。'],
  ].map(([title, body]) => ({ ...newNote('灵感', d), title, body }))
  const insight = {
    ...newNote('观点', d),
    title: '分类用来统计，名字帮我回忆',
    body: '月底找一笔消费时，具体名称比大类更容易辨认。',
    refs: moments.map((m) => studioRef(m)),
  }
  const topic = {
    ...newNote('选题', d),
    title: '月底对账，怎么少翻几页备注？',
    audience: '每月对账却认不出某笔消费的人',
    thesis: insight.title,
    refs: [studioRef(insight)],
  }
  const example = {
    ...newNote('素材', d),
    title: '一笔支出的两种写法',
    body: '购物日用 → 购物日用 · 买鞋',
    topic_id: topic.id,
    source: '自制对照示例',
    verified: true,
  }
  const work = {
    ...newNote('稿件', d),
    title: '给每笔钱起个名字',
    body: '上个月买的鞋退款了。账单里全是购物日用，我又得翻备注。\n\n现在我保留分类，给每一笔支出再写一个简短名称。',
    topic_id: topic.id,
    refs: [studioRef(example, '举例')],
  }
  space.entries = [
    ...moments,
    insight,
    topic,
    example,
    {
      ...work,
      drafts: [
        {
          ...draftFrom('抖音', work, work),
          title: '退款到了，你能找到原来那笔账吗？',
          body: '上个月买的那双鞋，退款到账了。你能马上找到买鞋那笔账吗？\n\n［展示对照］我看了一排“购物日用”，又去翻备注了。\n\n后来，我多写了两个字，买鞋。',
        },
        {
          ...draftFrom('小红书', work, work),
          title: '月底少翻备注，我给支出多写了两个字',
          body: '这个月收到上个月的退款时，我才发现账本里有一排“购物日用”。\n\n我的记录清单\n01　照常选择分类。\n02　名称写“买鞋”或“买菜”。\n03　备注留给退款原因这类细节。',
        },
      ],
    },
  ]
  const habit = logHabit({ ...blankHabit(), title: '睡前阅读', group: '成长' }, addDays(d, -1), 1)
  return [
    space,
    goal,
    project,
    task,
    habit,
    { ...newTask('去菜市场买菜', d), core_rank: 2, area_id: '生活' },
    {
      ...base('plan'),
      title: '整理阅读摘录',
      status: 'planned',
      area_id: '学习',
      project_id: project.title,
      space_id: space.id,
      start_at: iso(d, '19:30'),
      end_at: iso(d, '20:00'),
      task_id: task.id,
    },
    {
      ...base('transaction'),
      name: '买菜',
      type: 'expense',
      amount_minor: 2680,
      account_id: 'cash',
      currency: 'CNY',
      occurred_at: iso(d, '08:00'),
      category_id: '餐饮',
      channel_id: null,
      merchant: null,
      note: null,
      status: 'posted',
      linked_transaction_id: null,
      target_account_id: null,
    },
  ]
}
