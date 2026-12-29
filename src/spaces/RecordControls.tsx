import { NotebookText, Search, SearchX } from 'lucide-react'

export function RecordTypes<T extends string>({
  types,
  value,
  onChange,
}: {
  types: T[]
  value: T
  onChange: (type: T) => void
}) {
  return (
    <div className="row wrap sp-filter" role="group" aria-label="筛选记录">
      {types.map((type) => (
        <button key={type} className="badge" aria-pressed={value === type} onClick={() => onChange(type)}>
          {type || '全部'}
        </button>
      ))}
    </div>
  )
}

export function RecordSearch({
  value,
  onChange,
  label = '搜索专属记录',
  placeholder = '标题、正文、标签或出处',
}: {
  value: string
  onChange: (query: string) => void
  label?: string
  placeholder?: string
}) {
  return (
    <label className="row sp-search">
      <Search size={16} />
      <input
        aria-label={label}
        type="search"
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  )
}

export function RecordEmpty({ hint, clear }: { hint: string; clear?: () => void }) {
  const Icon = clear ? SearchX : NotebookText
  return (
    <div className="sp-empty">
      <Icon size={24} aria-hidden="true" />
      <p>{clear ? '没有符合条件的记录。' : hint}</p>
      {clear && (
        <button className="link" onClick={clear}>
          清除筛选
        </button>
      )}
    </div>
  )
}
