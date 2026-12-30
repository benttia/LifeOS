import { useEffect, useRef, useState, type ReactNode } from 'react'
import { CalendarClock, Check, Plus, Search, Trash2, X } from 'lucide-react'
import { useLife } from '../life'
import { active, addDays, md, today } from '../model'
import { Modal, useAction } from '../ui'
import type { Milestone } from './types'

export function DailyForm({
  title,
  children,
  close,
  submit,
  submitLabel = '保存',
  projectForm,
  destructive,
}: {
  title: string
  children: ReactNode
  close: () => void
  submit: () => Promise<void>
  submitLabel?: string
  projectForm?: boolean
  destructive?: boolean
}) {
  const { busy, run, error } = useAction()
  const [dirty, setDirty] = useState(false)
  const [confirm, setConfirm] = useState(false)
  function cancel() {
    if (!busy) dirty ? setConfirm(true) : close()
  }
  return (
    <Modal title={title} onClose={cancel}>
      <form
        className={'fields dy-fields' + (projectForm ? ' project-form' : '')}
        onChange={() => setDirty(true)}
        onSubmit={(e) => {
          e.preventDefault()
          void run(async () => {
            await submit()
            close()
          })
        }}
      >
        {projectForm ? <div className="project-form-fields">{children}</div> : children}
        {error}
        <div className={projectForm ? 'row project-form-footer' : 'between'}>
          <button className={projectForm ? 'btn' : 'link'} type="button" disabled={busy} onClick={cancel}>
            取消
          </button>
          <button className={destructive ? 'btn destructive' : 'btn primary'} type="submit" disabled={busy}>
            {destructive ? <Trash2 /> : <Check />}
            {submitLabel}
          </button>
        </div>
      </form>
      {confirm && (
        <Modal title="要放弃刚才的修改吗？" closeLabel="返回编辑" onClose={() => setConfirm(false)}>
          <div className="between">
            <button className="btn" onClick={() => setConfirm(false)}>
              继续编辑
            </button>
            <button className="btn destructive" onClick={close}>
              放弃修改
            </button>
          </div>
        </Modal>
      )}
    </Modal>
  )
}
export function SearchBox({
  value,
  change,
  hint,
  placeholder = hint,
}: {
  value: string
  change: (q: string) => void
  hint: string
  placeholder?: string
}) {
  return (
    <label className="dy-query">
      <Search size={15} />
      <input
        type="search"
        aria-label={hint}
        value={value}
        placeholder={placeholder}
        onChange={(e) => change(e.target.value)}
      />
    </label>
  )
}

export function DailyEmpty({
  icon,
  children,
  reset,
  inset = false,
}: {
  icon: ReactNode
  children: ReactNode
  reset?: () => void
  inset?: boolean
}) {
  return (
    <div className={inset ? 'quiet' : 'card quiet'}>
      {icon}
      <span>{children}</span>
      {reset && (
        <button type="button" className="link" onClick={reset}>
          清除筛选
        </button>
      )}
    </div>
  )
}

// Only a successful create should change the list. Existing matches keep their filters.
export function useRevealCreated(page: 'tasks' | 'projects' | 'goals' | 'habits') {
  const { records, spaceId, navigate } = useLife()
  const pending = useRef('')
  useEffect(() => {
    const id = pending.current
    if (!id) return
    const item = records.find((r) => r.id === id && !r.deleted_at)
    if (!item) return
    pending.current = ''
    const row = document.getElementById('daily-' + id)
    if (row) row.scrollIntoView({ block: 'nearest' })
    else navigate(page, 'space_id' in item && item.space_id === spaceId ? spaceId : '', id)
  }, [records, page, spaceId, navigate])
  return function track<T extends { id: string }>(draft: T) {
    pending.current = draft.id
    return draft
  }
}

export function SpaceField({
  module,
  value,
  onChange,
}: {
  module: string
  value?: string | null
  onChange: (value: string | null) => void
}) {
  const { records } = useLife()
  const choices = active(records, 'space').filter(
    (s) => s.id === value || (s.enabled && s.modules.includes(module)),
  )
  if (!choices.length && !value) return null
  return (
    <label>
      所属工作区
      <select value={value || ''} onChange={(e) => onChange(e.target.value || null)}>
        <option value="">不关联</option>
        {choices.map((s) => (
          <option key={s.id} value={s.id}>
            {s.title}
            {!s.enabled ? '（停用）' : ''}
          </option>
        ))}
        {value && !choices.some((s) => s.id === value) && <option value={value}>原工作区已移除</option>}
      </select>
    </label>
  )
}
export function GoalField({
  value,
  onChange,
}: {
  value?: string | null
  onChange: (value: string | null) => void
}) {
  const { records } = useLife()
  const goals = active(records, 'goal').filter((g) => g.status === 'active' || g.id === value)
  return (
    <label>
      关联目标
      <select value={value || ''} onChange={(e) => onChange(e.target.value || null)}>
        <option value="">不关联</option>
        {goals.map((g) => (
          <option key={g.id} value={g.id}>
            {g.title}
          </option>
        ))}
        {value && !goals.some((g) => g.id === value) && <option value={value}>原目标已移除</option>}
      </select>
    </label>
  )
}
export function Checklist({
  name,
  rows,
  onChange,
}: {
  name: string
  rows: Milestone[]
  onChange: (rows: Milestone[]) => void
}) {
  return (
    <div className="dy-checklist">
      <div className="between">
        <small className="muted">
          {name} · {rows.filter((s) => s.done).length} / {rows.length}
        </small>
        <button
          type="button"
          className="link"
          onClick={() => onChange([...rows, { title: '', done: false }])}
        >
          <Plus />
          添加{name}
        </button>
      </div>
      {rows.map((m, i) => {
        const update = (patch: Partial<Milestone>) =>
          onChange(rows.map((s, j) => (j === i ? { ...s, ...patch } : s)))
        return (
          <div className="row" key={i}>
            <input
              type="checkbox"
              aria-label={'完成' + name + (i + 1)}
              checked={m.done}
              onChange={(e) => update({ done: e.target.checked })}
            />
            <input
              maxLength={120}
              required
              aria-label={name + (i + 1)}
              placeholder={name + '名称'}
              value={m.title}
              onChange={(e) => update({ title: e.target.value })}
            />
            <button
              type="button"
              aria-label={'删除' + name + (i + 1)}
              className="icon-btn"
              onClick={() => onChange(rows.filter((_, j) => i !== j))}
            >
              <X />
            </button>
          </div>
        )
      })}
    </div>
  )
}
export function Deadline({ value }: { value?: string | null }) {
  if (!value) return null
  const d = today()
  const label = value < d ? '已逾期' : value === d ? '今天截止' : value <= addDays(d, 7) ? '即将截止' : '截止'
  return (
    <small className={'dy-deadline ' + (value <= d ? 'danger' : 'muted')} title={value}>
      <CalendarClock size={13} />
      {label} · {value.slice(0, 4) === d.slice(0, 4) ? md(value) : value}
    </small>
  )
}
export function useLocate(id: string) {
  const { focusId } = useLife()
  const current = id === focusId
  useEffect(() => {
    if (current) document.getElementById('daily-' + id)?.scrollIntoView({ block: 'center' })
  }, [current, id])
  return { id: 'daily-' + id, 'data-focus-record': current || undefined }
}
export function Progress({ percent }: { percent: number | null }) {
  return percent === null ? null : (
    <div
      className="dy-track"
      role="progressbar"
      aria-label="完成度"
      aria-valuenow={percent}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <i style={{ width: percent + '%' }} />
    </div>
  )
}
