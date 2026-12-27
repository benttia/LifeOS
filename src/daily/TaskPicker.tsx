import { useMemo, useState } from 'react'
import type { Task } from '../model'
import { taskChoices, taskPageSize } from './taskViews'

interface Props {
  tasks: Task[]
  day: string
  value: string
  change: (v: string) => void
}

export function TaskPicker({ tasks, day, value, change }: Props) {
  const [query, setQuery] = useState('')
  const [all, setAll] = useState(false)
  const { rows, total, current, retained } = useMemo(
    () => taskChoices(tasks, day, value, query, all),
    [tasks, day, value, query, all],
  )
  const large = tasks.length > taskPageSize || !!query
  return (
    <div className="dy-task-picker">
      {large && (
        <>
          <input
            type="search"
            aria-label="筛选可关联的任务"
            placeholder="筛选任务，输入日期、名称或项目"
            value={query}
            onChange={(e) => {
              // Filtering is a local view action. It never changes the editor selection.
              e.stopPropagation()
              setAll(false)
              setQuery(e.target.value)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.preventDefault()
            }}
          />
          <div className="between wrap">
            <small className="muted">
              {total ? '匹配 ' + total + ' 件' : '没有匹配的任务'}
              {retained ? ' · 保留当前选择' : ' · 当日任务优先'}
            </small>
            {total > taskPageSize && (
              <button className="link" type="button" onClick={() => setAll(!all)}>
                {all ? '只看前 ' + taskPageSize + ' 件' : '展开全部任务'}
              </button>
            )}
          </div>
        </>
      )}
      <label>
        关联事项
        <select value={value} onChange={(e) => change(e.target.value)}>
          <option value="">不关联</option>
          {value && !current && <option value={value}>原事项已移除</option>}
          {rows.map(({ task, label }) => (
            <option key={task.id} value={task.id}>
              {label}
            </option>
          ))}
        </select>
      </label>
    </div>
  )
}
