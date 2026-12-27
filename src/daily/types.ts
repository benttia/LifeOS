import type { Base } from '../model'

interface NamedRecord extends Base {
  title: string
  space_id?: string | null
}
export interface GoalStage {
  title: string
  weight: number
  current: number
  target: number | null
}
export interface GoalEvent {
  at: string
  note: string
  source?: string
  mode: 'set' | 'increment' | 'review'
  value?: number
}
export interface Goal extends NamedRecord {
  kind: 'goal'
  type: 'numeric' | 'staged'
  area_id: string | null
  status: 'active' | 'paused' | 'completed' | 'abandoned'
  start: number
  target: number
  unit: string
  deadline: string | null
  // The interval includes both start and deadline. Counts live in Habit.logs only.
  habit_link?: { habit_id: string; start: string } | null
  home_rank: number | null
  stages: GoalStage[]
  events: GoalEvent[]
}
export type Milestone = { title: string; done: boolean }
export interface Project extends NamedRecord {
  kind: 'project'
  area_id: string | null
  goal_id: string | null
  deadline: string | null
  archived: boolean
  note: string
  milestones: Milestone[]
}
export interface HabitLog {
  result: 'completed' | 'missed' | 'partial'
  value: number
  at: string
}
export interface Habit extends NamedRecord {
  kind: 'habit'
  group: string
  reminder: string
  promptAfter?: 'none' | 'task' | 'ledger'
  taskKeyword?: string
  schedule: 'daily' | 'weekdays' | 'weekly'
  weekdays: number[]
  weeklyTarget: number
  target: number
  archived: boolean
  pauses: { start: string; end?: string }[]
  logs: Record<string, HabitLog>
}
export interface Journal extends NamedRecord {
  kind: 'journal'
  date: string
  body: string
  mood: number | null
  energy: number | null
  tags: string[]
  status: 'draft' | 'completed'
}
export type Repeat = 'none' | 'daily' | 'weekday' | 'weekly' | 'monthly'
export interface TaskFields {
  space_id?: string | null
  core_rank?: number | null
  goal_id?: string | null
  priority?: 'low' | 'normal' | 'high'
  due_date?: string | null
  repeat?: Repeat
  repeated_from?: string
  monthly_day?: number
  subtasks?: Milestone[]
}
export interface DailySettings {
  reviewedLedgerDates?: Record<string, string>
}
