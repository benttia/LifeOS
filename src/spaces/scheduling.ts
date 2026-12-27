import { base, hm, iso, minutes, now, shanghai, type Session, type Plan } from '../model'
import { isRunning, newTimer, type Agenda } from '../time'
import type { PlanTemplate, SpaceSettings } from './types'
export function templateFromDay(title: string, date: string, items: Agenda[], spaceId: string): PlanTemplate {
  const plans = items.filter(
    (a): a is Plan =>
      a.kind === 'plan' && a.status !== 'cancelled' && shanghai(Date.parse(a.start_at)).slice(0, 10) === date,
  )
  if (!plans.length) throw Error('这一天还没有开始的本地计划。')
  if (!title.trim()) throw Error('请填写模板名称。')
  return {
    id: base('plan').id,
    title: title.trim(),
    space_id: spaceId || null,
    slots: plans.map((p) => ({
      title: p.title,
      at: hm(shanghai(Date.parse(p.start_at))),
      length: minutes(p.start_at, p.end_at),
      project_id: p.project_id,
      area_id: p.area_id,
      space_id: p.space_id ?? null,
    })),
  }
}
export function applyTemplate(template: PlanTemplate, target: string, items: Agenda[]): Plan[] {
  const plans: Plan[] = []
  for (const slot of template.slots) {
    const start_at = iso(target, slot.at)
    const end_at = shanghai(Date.parse(start_at) + slot.length * 60000)
    if (
      items.some(
        (p) =>
          p.kind === 'plan' &&
          p.title === slot.title &&
          Date.parse(p.start_at) === Date.parse(start_at) &&
          Date.parse(p.end_at) === Date.parse(end_at) &&
          p.project_id === slot.project_id &&
          (p.space_id ?? null) === (slot.space_id ?? null),
      )
    )
      continue
    plans.push({
      ...base('plan'),
      title: slot.title,
      area_id: slot.area_id,
      project_id: slot.project_id,
      space_id: slot.space_id,
      start_at,
      end_at,
      status: 'planned',
      task_id: null,
    })
  }
  if (!plans.length) throw Error('当天已有相同的计划。')
  return plans
}
export function pauseSession(s: Session, stamp = now()) {
  if (!isRunning(s) || !s.start_at) throw Error('这段计时已经结束。')
  const end_at = iso(stamp.slice(0, 10), hm(stamp))
  const length = minutes(s.start_at, end_at)
  if (length < 0 || length > 720) throw Error('计时异常，请先核对结束时间。')
  const { title, area_id, project_id, task_id, plan_id, space_id, note } = s
  const pausedTimer = { title, area_id, project_id, task_id, plan_id, space_id, note }
  const stopped: Session =
    length > 0
      ? { ...s, end_at, duration_minutes: length, updated_at: stamp }
      : { ...s, deleted_at: stamp, updated_at: stamp }
  return { stopped, pausedTimer }
}
export function resumePaused(paused: NonNullable<SpaceSettings['pausedTimer']>): Session {
  const { title, area_id, project_id, task_id, plan_id, space_id, note } = paused
  return { ...newTimer(title, area_id, project_id, task_id, plan_id), space_id: space_id || null, note }
}
