import type { Base, Session, Task } from '../model'

export type Variant = 'creator' | 'exam' | 'wellness' | 'archive' | 'custom'
export type ModuleKey = 'tasks' | 'projects' | 'goals' | 'habits' | 'journal' | 'time' | 'money'
export type PostReview = {
  views?: number
  interactions?: number
  saves?: number
  growth?: number
  impressions?: number
  clicks?: number
  note?: string
  updated_at?: string
}
export type Publication = {
  id?: string
  date: string
  channel: string
  followers?: number
  url?: string
  status?: 'planned' | 'published' | 'withdrawn'
  time?: string
  account?: string
  draft_id?: string
  task_id?: string
  snapshot?: {
    title: string
    body: string
    at: string
    refs?: { title: string; role?: string; note?: string }[]
    legacy?: boolean
  }
  cover?: string
  covered_at?: string
  skip_cover?: boolean
  cover_history?: { cover: string; at: string; title: string }[]
  reviews?: { day1?: PostReview; day7?: PostReview }
}
export type StudioRef = {
  id: string
  title: string
  body: string
  updated_at: string
  role?: string
  note?: string
}
export type Revision = {
  title: string
  body: string
  date: string
  reason: string
  refs?: StudioRef[]
}
export type Manuscript = {
  title: string
  body: string
  updated_at: string
  revisions?: Revision[]
  finalized_at?: string
  linked_entries?: string[]
  refs?: StudioRef[]
  caret?: number
  scroll?: number
}
export type PlatformDraft = Manuscript & {
  id: string
  channel: string
  base_text?: string
  base_title?: string
}
export type StudioRecovery = {
  note: SpaceNote
  saved_at: string
  original?: string
  queue?: { next: Task; previous?: Task }[]
}
export type SpaceNote = Manuscript & {
  topic_id?: string
  audience?: string
  thesis?: string
  gaps?: string
  author?: string
  rights?: string
  verified?: boolean
  shelved?: boolean
  favorite?: boolean
  drafts?: PlatformDraft[]
  active_draft?: string
  font_size?: number
  leading?: number
  id: string
  date: string
  type: string
  tags?: string[]
  source?: string
  source_id?: string
  related?: string[]
  project_id?: string
  stage?: string
  goal_id?: string
  posts?: Publication[]
  subject?: string
  unit?: string
  total?: number
  correct?: number
  score?: number
  weight?: number
  waist?: number
  hip?: number
  minutes?: number
  photo?: string
  deleted_at?: string | null
}
export interface Space extends Base {
  kind: 'space'
  title: string
  enabled: boolean
  modules: string[]
  variant?: Variant
  icon?: string
  order?: number
  pin_order?: Partial<Record<'tasks' | 'goals', number>>
  entries?: SpaceNote[]
  recoveries?: StudioRecovery[]
}
export interface TimeFields {
  space_id?: string | null
}
export type PlanTemplate = {
  id: string
  title: string
  space_id?: string | null
  slots: {
    title: string
    area_id: string | null
    project_id: string | null
    at: string
    length: number
    space_id?: string | null
  }[]
}
export interface SpaceSettings {
  timeSnap?: number
  dailyCapacity?: number
  planTemplates?: PlanTemplate[]
  calendarPurposes?: Record<string, string>
  pausedTimer?: Pick<
    Session,
    'title' | 'area_id' | 'project_id' | 'task_id' | 'plan_id' | 'space_id' | 'note'
  > | null
}
