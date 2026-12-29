import type { ReactNode } from 'react'

type ToolbarProps = {
  start: ReactNode
  end?: ReactNode
  className?: string
}

/** Stable reading order: view and scope, then local search and actions. */
export function PageToolbar({ start, end, className = '' }: ToolbarProps) {
  return (
    <div className={('page-toolbar ' + className).trim()}>
      <div className="page-tools-start">{start}</div>
      {end != null && <div className="page-tools-end">{end}</div>}
    </div>
  )
}

export function PageHeading({
  title,
  navigation,
  children,
}: {
  title: string
  navigation?: ReactNode
  children?: ReactNode
}) {
  return (
    <header className="page-head">
      <div className="heading-content">
        <h1>{title}</h1>
        {navigation}
        {children}
      </div>
    </header>
  )
}
