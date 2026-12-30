import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Folder } from 'lucide-react'
import { useLife } from '../life'
import { duration, type Project, type Session, type Task, type Transaction } from '../model'
import { occurredDay, types, yuan } from '../money/finance'
import { isRunning } from '../time'
import { SearchBox } from './shared'

interface Source {
  tasks: Task[]
  projects?: Project[]
  sessions?: Session[]
  costs?: Transaction[]
  spent?: Map<string, number>
}

type RecordLink = Task | Session | Transaction
const labels = { task: '任务', session: '时间', transaction: '流水' }
const limit = 10
function describe(record: RecordLink) {
  if (record.kind === 'transaction')
    return {
      date: occurredDay(record),
      title: record.name || record.merchant || record.category_id || '流水',
      detail: types[record.type] + ' ' + yuan(record.amount_minor),
    }
  if (record.kind === 'session')
    return {
      date: record.date,
      title: record.title,
      detail: isRunning(record) ? '计时中' : '时间 ' + duration(record.duration_minutes ?? 0),
    }
  const done = record.status === 'completed'
  return {
    date: (done && record.completed_at?.slice(0, 10)) || record.planned_date || '',
    title: record.title,
    detail: done
      ? '已完成'
      : record.status === 'cancelled'
        ? '已取消'
        : record.planned_date
          ? '计划任务'
          : '收件箱',
  }
}

export function RecordList({ tasks, sessions, costs, spent }: Source) {
  const { open } = useLife()
  const [query, setQuery] = useState('')
  const [kind, setKind] = useState('')
  const [page, setPage] = useState(0)
  const rows = useMemo(
    () =>
      [...tasks, ...(sessions || []), ...(costs || [])]
        .map((record) => ({ record, ...describe(record) }))
        .sort((a, b) => b.date.localeCompare(a.date)),
    [tasks, sessions, costs],
  )
  const kinds = (Object.keys(labels) as RecordLink['kind'][]).filter((key) =>
    rows.some((r) => r.record.kind === key),
  )
  const filter = kinds.includes(kind as RecordLink['kind']) ? kind : ''
  const words = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean)
  const visible = rows.filter(({ record, date, title, detail }) => {
    if (filter && record.kind !== filter) return false
    if (!words.length) return true
    const text = [date, title, detail, record.note].join(' ').toLocaleLowerCase()
    return words.every((w) => text.includes(w))
  })
  const pages = Math.max(1, Math.ceil(visible.length / limit))
  const index = Math.min(page, pages - 1)
  const edit = (record: RecordLink) => {
    if (record.kind === 'task') open({ mode: 'task', task: record })
    else if (record.kind === 'session') open({ mode: 'time', type: record.precision, session: record })
    else open({ mode: 'money', record })
  }
  return (
    <div className="dy-related">
      {(rows.length > limit || query || filter) && (
        <>
          <div className="row wrap">
            <SearchBox
              hint="搜索关联明细"
              placeholder="搜日期、名称或备注"
              value={query}
              change={(v) => {
                setQuery(v)
                setPage(0)
              }}
            />
            {kinds.length > 1 && (
              <select
                className="dy-input"
                aria-label="关联记录类型"
                value={filter}
                onChange={(e) => {
                  setKind(e.target.value)
                  setPage(0)
                }}
              >
                <option value="">全部类型</option>
                {kinds.map((key) => (
                  <option key={key} value={key}>
                    {labels[key]}
                  </option>
                ))}
              </select>
            )}
          </div>
          <div className="between wrap">
            <small className="muted">
              {visible.length ? '共 ' + visible.length + ' 条' : '没有匹配的记录'}
            </small>
            {pages > 1 && (
              <div className="row">
                <button
                  className="icon-btn"
                  aria-label="上一页关联明细"
                  disabled={!index}
                  onClick={() => setPage(index - 1)}
                >
                  <ChevronLeft />
                </button>
                <small>
                  {index + 1} / {pages} 页
                </small>
                <button
                  className="icon-btn"
                  aria-label="下一页关联明细"
                  disabled={index + 1 === pages}
                  onClick={() => setPage(index + 1)}
                >
                  <ChevronRight />
                </button>
              </div>
            )}
          </div>
        </>
      )}
      {!rows.length && <p className="muted">暂无关联记录。</p>}
      {visible.slice(index * limit, index * limit + limit).map(({ record, date, title, detail }) => {
        const minutes = record.kind === 'task' && spent?.get(record.id)
        return (
          <button key={record.id} className="link" onClick={() => edit(record)}>
            {date && <small>{date}</small>}
            <span className="ellipsis" title={title}>
              {title}
            </span>
            <small>
              {detail}
              {minutes ? ' · ' + duration(minutes) : ''}
            </small>
          </button>
        )
      })}
    </div>
  )
}

export function LinkedRecords({ projects, ...source }: Source) {
  const { navigate, spaceId } = useLife()
  const [expanded, setExpanded] = useState(false)
  return (
    <details onToggle={(e) => setExpanded(e.currentTarget.open)}>
      <summary>{projects ? '查看关联项目与任务' : '查看关联明细'}</summary>
      {expanded && (
        <>
          {projects?.map((p) => (
            <button
              className="link"
              key={p.id}
              onClick={() => navigate('projects', p.space_id === spaceId ? spaceId : '', p.id)}
            >
              <Folder />
              {p.title}
            </button>
          ))}
          <RecordList {...source} />
        </>
      )}
    </details>
  )
}
