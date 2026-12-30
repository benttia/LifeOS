import { useState } from 'react'
import { ArchiveRestore, FileDown } from 'lucide-react'
import { exportText, useLife } from '../life'
import { active, today, type Feedback } from '../model'
import { Modal, useAction } from '../ui'
import packageInfo from '../../package.json'
import './feedback.css'

export const VERSION = packageInfo.version

// V1 feedback remains available for historical export only.
const headings = ['日期', '版本', '反馈类型', '所属模块', '影响程度', '标题', '反馈内容']
function columns(f: Feedback) {
  // Both the classic four-block format and the newer optional labels live in the same plain text.
  const [version, labels, title, ...details] = f.body.split(/\r?\n\r?\n/)
  if (!version.startsWith('LifeOS ') || title !== f.title || !details.length)
    return [f.date, '', '', '', '', f.title, f.body]
  const [kind, module = '', impact = ''] = labels.split(' · ')
  return [f.date, version.slice(7), kind, module, impact, f.title, details.join('\n\n')]
}
function csvCell(value: string) {
  const escaped = value.replaceAll('"', '""')
  return '"' + (/^[\s\u0000-\u001f\u200b]*[=+@\-＝＋＠－]/u.test(value) ? "'" : '') + escaped + '"'
}

export function SavedFeedback() {
  const { records, focusId, notify, busy: saving } = useLife()
  const [ids, select] = useState<string[]>([])
  const [preview, show] = useState<string[][]>()
  const { busy, run, error } = useAction()
  const rows = active(records, 'feedback').reverse()
  const chosen = rows.filter((f) => ids.includes(f.id))
  if (!rows.length) return null
  return (
    <section className="card stack">
      <h2>
        <ArchiveRestore />
        历史反馈
      </h2>
      <div className="between wrap">
        <label className="fb-check">
          <input
            type="checkbox"
            aria-label="全选反馈"
            disabled={saving || busy}
            checked={chosen.length === rows.length}
            onChange={(e) => select(e.target.checked ? rows.map((f) => f.id) : [])}
          />
          全选 · 已选 {chosen.length} 条
        </label>
        <button
          className="btn"
          disabled={!chosen.length || saving || busy}
          onClick={() => show(chosen.map(columns))}
        >
          预览导出 CSV
        </button>
      </div>
      {rows.map((f) => (
        <div key={f.id} className="fb-item">
          <input
            type="checkbox"
            aria-label={'选择反馈 · ' + f.title}
            disabled={saving || busy}
            checked={ids.includes(f.id)}
            onChange={(e) => select(e.target.checked ? [...ids, f.id] : ids.filter((id) => id !== f.id))}
          />
          <details open={f.id === focusId}>
            <summary>
              {f.title} · {f.date}
            </summary>
            <pre>{f.body}</pre>
            <button
              className="link"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  await exportText('LifeOS-反馈-' + f.date + '.txt', f.body)
                })
              }
            >
              导出此条
            </button>
          </details>
        </div>
      ))}
      {preview ? (
        <Modal
          title="预览导出 CSV"
          onClose={() => {
            if (!busy) show(undefined)
          }}
        >
          <div className="stack fb-preview">
            <small className="muted">
              仅导出以下 {preview.length} 条反馈。请检查是否含敏感信息。以公式符号开头的字段会添加单引号保护。
            </small>
            <div className="fb-scroll" tabIndex={0} role="region" aria-label="所选反馈明细">
              {preview.map((r, i) => (
                <dl key={i}>
                  {headings.map((title, j) => (
                    <div key={title}>
                      <dt>{title}</dt>
                      <dd>{r[j] || '—'}</dd>
                    </div>
                  ))}
                </dl>
              ))}
            </div>
            {error}
            <div className="between">
              <button className="link" disabled={busy} onClick={() => show(undefined)}>
                返回选择
              </button>
              <button
                className="btn primary"
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    const content =
                      '\uFEFF' +
                      [headings, ...preview].map((row) => row.map(csvCell).join(',')).join('\r\n') +
                      '\r\n'
                    if (await exportText('LifeOS-反馈-' + today() + '.csv', content)) {
                      show(undefined)
                      notify('已导出 ' + preview.length + ' 条反馈')
                    }
                  })
                }
              >
                <FileDown />
                确认导出 CSV
              </button>
            </div>
          </div>
        </Modal>
      ) : (
        error
      )}
    </section>
  )
}
