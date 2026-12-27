import { useState } from 'react'
import { ArchiveRestore, FileDown, MessageSquare } from 'lucide-react'
import { exportText, useLife } from '../life'
import { active, base, today, type Feedback } from '../model'
import { Modal, useAction } from '../ui'
import './feedback.css'

export const VERSION = '1.9.0'
const modules = [
  '今日工作台',
  '任务管理',
  '目标管理',
  '全部项目',
  '时间管理',
  '金钱管理',
  '家庭资产',
  '习惯追踪',
  '日记与复盘',
  '综合报告',
  '工作区管理',
  '桌面小组件',
  '个人创作室',
  '我的工作区',
  '全局搜索',
  'AI 账户与助手',
  '帮助与反馈',
  '设置与数据',
  '其他',
]
export function emptyFeedback(module = '其他') {
  return {
    module: modules.includes(module) ? module : '其他',
    kind: '需求建议',
    impact: '',
    title: '',
    notes: '',
  }
}
export type FeedbackDraft = ReturnType<typeof emptyFeedback>

export function FeedbackForm({
  draft,
  change,
  done,
}: {
  draft: FeedbackDraft
  change: (draft: FeedbackDraft) => void
  done?: () => void
}) {
  const { save, notify, busy: saving } = useLife()
  const { busy, run, error } = useAction()
  const edit = (patch: Partial<FeedbackDraft>) => change({ ...draft, ...patch })
  const title = draft.title.trim()
  const body = [
    'LifeOS ' + VERSION,
    [draft.kind, draft.module, draft.impact].filter(Boolean).join(' · '),
    title,
    draft.notes.trim(),
  ].join('\n\n')
  return (
    <section className={(done ? '' : 'card ') + 'fields sys-page fb-form'}>
      {!done && (
        <h2>
          <MessageSquare />
          记录反馈
        </h2>
      )}
      <div className="fb-options">
        <label>
          反馈类型
          <select disabled={busy} value={draft.kind} onChange={(e) => edit({ kind: e.target.value })}>
            {['需求建议', '缺陷', '体验问题', '其他'].map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </label>
        <label>
          所属模块
          <select disabled={busy} value={draft.module} onChange={(e) => edit({ module: e.target.value })}>
            {modules.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </label>
        <label>
          影响程度
          <select disabled={busy} value={draft.impact} onChange={(e) => edit({ impact: e.target.value })}>
            <option value="">选填</option>
            {['轻微不便', '影响效率', '无法继续'].map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </label>
      </div>
      <label>
        标题
        <input
          data-focus
          aria-label="反馈标题"
          disabled={busy}
          value={draft.title}
          placeholder="用一句话概括问题或想法"
          onChange={(e) => edit({ title: e.target.value })}
        />
      </label>
      <label>
        操作、实际表现与期望
        <textarea
          rows={5}
          aria-label="反馈内容"
          disabled={busy}
          value={draft.notes}
          placeholder="当时做了什么？发生了什么？你希望怎样改进？"
          onChange={(e) => edit({ notes: e.target.value })}
        />
      </label>
      <details>
        <summary>预览要保存或导出的内容</summary>
        <pre>{body}</pre>
      </details>
      <small className="muted">
        反馈只保存到本地，不会自动发送或附带其他记录。切换页面可继续填写，退出应用前请保存。
      </small>
      <div className="row wrap">
        <button
          className="btn primary"
          disabled={busy || saving || !title || !draft.notes.trim()}
          onClick={() =>
            run(async () => {
              await save({ ...base('feedback'), date: today(), title, body })
              change(emptyFeedback())
              done?.()
              notify('反馈已保存到本地，可在“帮助与反馈”中查看')
            })
          }
        >
          保存反馈
        </button>
        <button
          className="btn"
          disabled={busy || !title}
          onClick={() =>
            run(async () => {
              await exportText('LifeOS-反馈-' + today() + '.txt', body)
            })
          }
        >
          <FileDown />
          导出反馈
        </button>
      </div>
      {error}
    </section>
  )
}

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
        本地反馈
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
