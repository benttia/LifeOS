import { useMemo } from 'react'
import type { Transaction } from '../model'
import { occurredDay, type Range } from './finance'

export type DateFilter = Range & { year?: string }

export const calendarYear = (year: string): DateFilter => ({
  year,
  start: year + '-01-01',
  end: year + '-12-31',
})

type Props = {
  value?: DateFilter
  records: Transaction[]
  period: Range
  onChange: (next?: DateFilter) => void
}

export function LedgerDates({ value, records, period, onChange }: Props) {
  const years = useMemo(() => {
    const options = new Set(records.map((r) => occurredDay(r).slice(0, 4)).filter(Boolean))
    // Changing the date of the last transaction in a year must not silently widen the export.
    if (value?.year) options.add(value.year)
    return [...options].sort().reverse()
  }, [records, value?.year])
  return (
    <>
      <select
        aria-label="流水日期范围"
        value={value ? value.year || 'custom' : ''}
        onChange={(event) => {
          const year = event.target.value
          if (year === 'custom') {
            const { start, end } = value || period
            onChange({ start, end })
          } else if (year) onChange(calendarYear(year))
          else onChange()
        }}
      >
        <option value="">全部日期</option>
        {years.map((year) => (
          <option value={year} key={year}>
            {year} 年
          </option>
        ))}
        <option value="custom">自定义日期</option>
      </select>
      {value && !value.year && (
        <div className="m-dates row wrap">
          <input
            type="date"
            aria-label="流水开始日期"
            value={value.start}
            onChange={(e) => onChange({ ...value, start: e.target.value })}
          />
          至
          <input
            type="date"
            aria-label="流水结束日期"
            value={value.end}
            onChange={(e) => onChange({ ...value, end: e.target.value })}
          />
        </div>
      )}
    </>
  )
}
